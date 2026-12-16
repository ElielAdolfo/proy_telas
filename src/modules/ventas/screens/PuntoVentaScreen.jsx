// ============================================================================
// PUNTO DE VENTA TEXTIL (POS) — Módulo Ventas (Fuente: textil_stock + Tesorería)
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { AbrirRolloModal } from '../../../shared/components/ventas/AbrirRolloModal'
import { actorFromSession, listarTextil, TEXTIL_COLS } from '../../../shared/services/textilService'
import { listWhere } from '../../../shared/services/firestoreService'
import { getPanelTesoreria } from '../../../shared/services/ventas/tesoreriaService'
import {
  listarInventarioSucursal,
  metrosDisponiblesDe,
  esProductoVisible,
} from '../../../shared/services/ventas/inventarioService'
import { listarPreciosSucursal, mapaPrecios } from '../../../shared/services/ventas/preciosService'
import {
  registrarVenta,
  anularVenta,
  listarVentasDeJornada,
  validarCarrito,
  ESTADO_VENTA,
  puedeAnularVenta,
} from '../../../shared/services/ventas/ventasService'
import {
  formatBs,
  formatMetros,
  redondearMetros,
  redondearBs,
} from '../../../shared/services/ventas/arqueo'
// CLASES NUEVAS: venta sin conexión (cola local) y estado de conectividad
import {
  registrarVentaResiliente,
  listarCola,
  reintentarRegistro,
  eliminarRegistroCola,
  contarVentasPendientes,
} from '../../../shared/services/ventas/ventasOfflineService'
import { useConnectividad } from '../../../shared/contexts/ConnectividadContext'

const MODULE_KEY = 'ventas_pos'

/** Redondea hacia arriba a 2 decimales (ej: 1.3333 -> 1.34, 4.2111 -> 4.22) */
function redondearArriba2(valor) {
  const n = Number(valor)
  if (!Number.isFinite(n) || n <= 0) return 0
  const escalado = Number((n * 100).toFixed(7))
  return Math.ceil(escalado) / 100
}

/** Calcula el precio unitario de un rollo según su metraje y la tarifa por metro de rollo */
function calcularPrecioUnitarioRollo(precioObj, rolloObj = {}, fallbackEstandar = 50) {
  const metRollo = Number(rolloObj?.metraje) || 0
  const estandar =
    Number(precioObj?.metrajeEstandar) > 0
      ? Number(precioObj.metrajeEstandar)
      : Number(fallbackEstandar) > 0
        ? Number(fallbackEstandar)
        : 50

  const tarifaMetroRollo =
    Number(precioObj?.precioMetroRollo) > 0
      ? Number(precioObj.precioMetroRollo)
      : (Number(precioObj?.precioRolloTotal) || 0) > 0 && estandar > 0
        ? (Number(precioObj.precioRolloTotal) || 0) / estandar
        : 0

  if (metRollo > 0 && tarifaMetroRollo > 0) {
    return redondearArriba2(metRollo * tarifaMetroRollo)
  }
  return redondearArriba2(Number(precioObj?.precioRolloTotal) || 0)
}

function subtotalItemPOS(item) {
  if (item.tipo === 'ROLLO_CERRADO') {
    if (item.precioEditadoManual) {
      return redondearArriba2(
        (Number(item.cantidadRollos) || 0) * (Number(item.precioRolloTotal) || 0)
      )
    }
    const rollosSel = Array.isArray(item.rollosSeleccionados) ? item.rollosSeleccionados : []
    if (rollosSel.length > 0 && rollosSel.length === Number(item.cantidadRollos)) {
      const suma = rollosSel.reduce((acc, r) => {
        const m = Number(r?.metraje) || 0
        if (m > 0 && (Number(item.tarifaMetroRollo) || 0) > 0) {
          return acc + redondearArriba2(m * Number(item.tarifaMetroRollo))
        }
        return acc + redondearArriba2(Number(item.precioRolloTotal) || 0)
      }, 0)
      return redondearArriba2(suma)
    }
    return redondearArriba2(
      (Number(item.cantidadRollos) || 0) * (Number(item.precioRolloTotal) || 0)
    )
  }
  const metrosRed = redondearArriba2(item.metros)
  const precioRed = redondearArriba2(item.precioMetro)
  return redondearArriba2(metrosRed * precioRed)
}

function totalCarritoPOS(items = []) {
  return redondearArriba2(items.reduce((acc, i) => acc + subtotalItemPOS(i), 0))
}

function PosStyles() {
  return (
    <style>{`
      .pos-screen .pos-shell {
        display: grid;
        grid-template-columns: minmax(0, 1.65fr) minmax(300px, 1fr);
        gap: 16px;
        align-items: start;
      }
      .pos-screen .pos-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(245px, 1fr));
        gap: 12px;
      }
      .pos-screen .pos-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 12px;
        padding: 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pos-screen .pos-card-title { font-weight: 700; font-size: 0.96rem; line-height: 1.25; }
      .pos-screen .pos-card-sub { font-size: 0.78rem; color: var(--text-muted, #64748b); }
      .pos-screen .pos-card-sinprecio {
        font-size: 0.78rem;
        color: #b45309;
        background: #fffbeb;
        border: 1px solid #fde68a;
        border-radius: 8px;
        padding: 6px 8px;
      }
      .pos-screen .pos-precio { font-size: 1.02rem; font-weight: 800; }
      .pos-screen .pos-precio-sub { font-size: 0.76rem; font-weight: 500; color: var(--text-muted, #64748b); }
      .pos-screen .pos-stock-chip { font-size: 0.75rem; }
      .pos-screen .pos-vars { display: flex; flex-direction: column; gap: 6px; }
      .pos-screen .pos-metros-input { display: flex; gap: 6px; align-items: center; }
      .pos-screen .pos-metros-input .input { flex: 1; min-width: 0; }
      .pos-screen .pos-carrito {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 12px;
        padding: 14px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 10px;
        position: sticky;
        top: 12px;
      }
      .pos-screen .pos-carrito-item {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px;
        background: var(--surface-2, #f8fafc);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pos-screen .pos-carrito-item-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 8px;
      }
      .pos-screen .pos-total {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-top: 1px solid var(--border-color, #e2e8f0);
        padding-top: 10px;
        font-size: 1.06rem;
        font-weight: 800;
      }
      .pos-screen .pos-hist-badge-anulada {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 0.74rem;
        font-weight: 700;
        color: #b91c1c;
        background: #fef2f2;
        border: 1px solid #fecaca;
        border-radius: 999px;
        padding: 2px 8px;
      }
      .pos-screen .pos-desktop-only { display: block; }
      .pos-screen .pos-mobile-only { display: none; }
      .pos-screen .pos-btn-label { display: inline; }
      .pos-screen .pos-monto-acciones {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .pos-screen .pos-efectivo-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .pos-screen .pos-efectivo-row .input {
        flex: 1;
        min-width: 0;
      }
      @media (max-width: 960px) {
        .pos-screen .pos-shell { grid-template-columns: 1fr; }
        .pos-screen .pos-carrito { position: static; }
      }
      @media (max-width: 720px) {
        .pos-screen .toolbar { flex-direction: column; align-items: stretch; }
        .pos-screen .toolbar .search, .pos-screen .toolbar .select, .pos-screen .toolbar .btn { width: 100%; }
        .pos-screen .pos-grid { grid-template-columns: 1fr; max-height: none !important; overflow-y: visible !important; padding-right: 0 !important; }
        .pos-screen .pos-cobro-linea { grid-template-columns: minmax(0, 1fr) auto; }
        .pos-screen .pos-cobro-qr-monto-wrap {
          grid-column: 1 / -1;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .pos-screen .pos-cobro-qr-monto-wrap .input {
          flex: 1;
          min-width: 0;
        }
        .pos-screen .pos-btn-label { display: none; }
        .pos-desktop-only { display: none; }
        .pos-mobile-only { display: flex; flex-direction: column; gap: 8px; }
      }
      .pos-bloqueo-panel { display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
      .pos-meta { font-size: 0.78rem; color: var(--text-muted, #64748b); }
      .pos-rollo-select { width: 100%; }
      .pos-cobro-linea { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; align-items: center; }
      .pos-cobro-qr-monto-wrap { display: inline-flex; align-items: center; gap: 6px; }
      .pos-cobro-qr-monto-wrap .input { width: 112px; }
      .pos-cambio { display: flex; justify-content: space-between; align-items: center; background: var(--surface-2, #f8fafc); border-radius: 8px; padding: 8px 10px; font-weight: 700; }
      .pos-edit-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
        margin-top: 2px;
      }
      .pos-edit-cell {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pos-edit-cell label {
        font-size: 0.72rem;
        color: var(--text-muted, #64748b);
        font-weight: 600;
      }
      .pos-edit-cell .input {
        padding: 6px 8px;
        font-size: 0.85rem;
      }
      .pos-inline-edit {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .pos-inline-edit .input {
        width: 96px;
        padding: 4px 8px;
        font-size: 0.85rem;
        text-align: right;
      }
      .pos-info-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        border-radius: 999px;
        border: 1px solid #2563eb;
        background: #eff6ff;
        color: #1d4ed8;
        font-size: 0.72rem;
        font-weight: 800;
        cursor: pointer;
        padding: 0;
        flex-shrink: 0;
        line-height: 1;
      }
      .pos-info-btn:hover {
        background: #dbeafe;
      }
      .pos-rollos-popover {
        margin-top: 2px;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--surface-card, #ffffff);
        border: 1px solid var(--border-color, #cbd5e1);
        font-size: 0.78rem;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .pos-rollos-popover-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        padding: 3px 0;
        border-bottom: 1px dashed var(--border-color, #e2e8f0);
      }
      .pos-rollos-popover-row:last-child {
        border-bottom: none;
      }
      .pos-modal-rollo-item {
        width: 100%;
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 10px 12px;
        text-align: left;
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 8px;
        background: var(--surface-card, #ffffff);
        cursor: pointer;
        gap: 10px;
      }
      .pos-modal-rollo-item.is-selected {
        border-color: var(--primary, #059669);
        background: var(--primary-soft, #ecfdf5);
      }
    `}</style>
  )
}

function normalizarClave(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function esRolloAbiertoStockDoc(r = {}) {
  const estado = String(r?.estadoRollo || r?.tipoRollo || r?.estado || '').toUpperCase()
  if (
    r?.esRolloAbierto === true ||
    r?.rolloAbierto === true ||
    estado.includes('ABIERTO') ||
    estado === 'OPEN'
  ) {
    return true
  }
  const metInicial =
    r?.metrajeInicial != null && r?.metrajeInicial !== '' ? Number(r.metrajeInicial) : null
  const metActual =
    r?.metrajeActual != null && r?.metrajeActual !== ''
      ? Number(r.metrajeActual)
      : r?.metrosRestantes != null && r?.metrosRestantes !== ''
        ? Number(r.metrosRestantes)
        : null
  const metRollo =
    r?.metrajePorRollo != null && r?.metrajePorRollo !== '' ? Number(r.metrajePorRollo) : null
  if (
    Number.isFinite(metInicial) &&
    Number.isFinite(metActual) &&
    metActual < metInicial - 0.0001
  ) {
    return true
  }
  if (
    Number.isFinite(metActual) &&
    Number.isFinite(metRollo) &&
    metRollo > 0 &&
    metActual < metRollo - 0.0001
  ) {
    return true
  }
  return false
}

function resolverMetrajeStockDoc(r = {}, fallback = 0) {
  const candidatos = [
    r?.metrajeActual,
    r?.metrosRestantes,
    r?.metrajeDisponible,
    r?.metrajePorRollo,
    r?.metrajeInicial,
    r?.metraje,
    fallback,
  ]
  for (const c of candidatos) {
    if (c === null || c === undefined || c === '') continue
    const n = Number(c)
    if (Number.isFinite(n) && n > 0) return redondearArriba2(n)
  }
  return redondearArriba2(Number(fallback) || 0)
}

function perteneceASucursalDoc(r = {}, branchId = '', branchName = '') {
  const destinoObj =
    r?.destinoUbicacion && typeof r.destinoUbicacion === 'object' ? r.destinoUbicacion : null
  const rawId = String(
    destinoObj?.rawId ??
      destinoObj?.id ??
      r?.ubicacionDestinoId ??
      r?.sucursalId ??
      r?.branchId ??
      r?.ubicacionId ??
      r?.destinoId ??
      ''
  ).trim()
  const nombreRaw = String(
    destinoObj?.nombre ??
      destinoObj?.etiqueta ??
      r?.destinoTraspasoNombre ??
      r?.sucursalDestino ??
      r?.branchNombre ??
      r?.sucursalNombre ??
      r?.ubicacionNombre ??
      ''
  ).trim()

  const bId = String(branchId || '').trim()
  const bName = normalizarClave(branchName)
  if (bId && rawId && rawId === bId) return true
  if (bName && nombreRaw && normalizarClave(nombreRaw) === bName) return true
  return false
}

function mismoProductoStock(r = {}, inv = {}) {
  const sameProv =
    (inv.proveedorId && r.proveedorId && String(r.proveedorId) === String(inv.proveedorId)) ||
    normalizarClave(r.proveedorNombre) === normalizarClave(inv.proveedorNombre)
  const sameTela =
    (inv.telaId && r.telaId && String(r.telaId) === String(inv.telaId)) ||
    normalizarClave(r.telaNombre) === normalizarClave(inv.telaNombre)
  const sameColor =
    (inv.colorId && r.colorId && String(r.colorId) === String(inv.colorId)) ||
    normalizarClave(r.colorNombre) === normalizarClave(inv.colorNombre)
  return sameProv && sameTela && sameColor
}

function extraerRollosCerradosDeStock(stockDocs = [], inv = {}, branchId = '', branchName = '') {
  const idsAbiertosYaRegistrados = new Set(
    (inv.rollosAbiertos || [])
      .filter((ra) => ra.estado !== 'REVERTIDO' && !ra.deleted)
      .map((ra) => String(ra.origenStockId || ''))
      .filter(Boolean)
  )

  const docsProducto = (stockDocs || []).filter((r) => {
    if (!r || r.deleted || r.enabled === false) return false
    if (Boolean(r.bloqueadoEnTransito)) return false
    const cant = Number(r.cantidadRollos) || 0
    if (cant <= 0) return false
    if (!perteneceASucursalDoc(r, branchId, branchName)) return false
    if (!mismoProductoStock(r, inv)) return false
    if (esRolloAbiertoStockDoc(r)) return false
    if (idsAbiertosYaRegistrados.has(String(r.id))) return false
    return true
  })

  const rollos = []
  let idxGlobal = 0

  for (const docItem of docsProducto) {
    const cant = Math.max(1, Number(docItem.cantidadRollos) || 1)
    const metraje = resolverMetrajeStockDoc(docItem, inv.metrajeEstandar)
    const origenCodigo =
      docItem.traspasoCodigo ||
      docItem.codigoTrans ||
      docItem.presupuestoCodigo ||
      (docItem.codigoEnvio === 'DIRECTO-BOLIVIA'
        ? 'Entrada directa (Bolivia)'
        : docItem.codigoEnvio || '')
    const refSub = [docItem.numeroRollo, origenCodigo, metraje > 0 ? `${formatMetros(metraje)} m` : '']
      .filter(Boolean)
      .join(' · ')

    for (let u = 0; u < cant; u += 1) {
      idxGlobal += 1
      const numRolloBase = docItem.numeroRollo || `Rollo #${idxGlobal}`
      const label = origenCodigo ? `${numRolloBase} (${origenCodigo})` : numRolloBase

      rollos.push({
        id: `${docItem.id}__${u + 1}`,
        stockDocId: docItem.id,
        unidadIndex: u + 1,
        indice: idxGlobal,
        etiqueta: label,
        codigoTienda: docItem.codigoTienda || '',
        referencia: refSub || origenCodigo || 'Rollo cerrado',
        numeroRollo: numRolloBase,
        origenCodigo: origenCodigo || 'Stock',
        pedidoCodigo: docItem.pedidoCodigo || '',
        presupuestoCodigo: docItem.presupuestoCodigo || '',
        codigoEnvio: docItem.codigoEnvio || '',
        traspasoCodigo: docItem.traspasoCodigo || '',
        metraje,
        costoBase: docItem.costoTelaBase ?? docItem.costoBase ?? null,
        monedaId: docItem.monedaId ?? null,
      })
    }
  }

  if (rollos.length > 0) {
    return rollos
  }

  const maxCerradosPermitidos = Math.max(0, Number(inv.rollosCerrados) || 0)
  const metBase = redondearArriba2(Number(inv.metrajeEstandar) || 0)
  return Array.from({ length: maxCerradosPermitidos }, (_, i) => ({
    id: `${inv.id}__cerrado_${i + 1}`,
    stockDocId: null,
    unidadIndex: i + 1,
    indice: i + 1,
    etiqueta: `Rollo cerrado #${i + 1}`,
    referencia: inv.proveedorNombre || '',
    numeroRollo: `Rollo #${i + 1}`,
    origenCodigo: inv.proveedorNombre || 'Stock',
    metraje: metBase,
  }))
}

function resolverPrecioMetroCorte(precioObj, metros) {
  if (!precioObj) return 0
  const minorista = redondearArriba2(Number(precioObj.precioMetroMinorista) || 0)
  const minMayor = Number(precioObj.metrosMinMayorista) || 0
  const mayorista = redondearArriba2(Number(precioObj.precioMetroMayoristaCorte) || 0)
  if (minMayor >= 1 && mayorista > 0 && Number(metros) >= minMayor) {
    return mayorista
  }
  return minorista
}

function prorratearItemsCarrito(items, nuevoTotalObjetivo) {
  const objetivo = redondearArriba2(Number(nuevoTotalObjetivo) || 0)
  const totalActual = totalCarritoPOS(items)
  if (!items.length || totalActual <= 0 || Math.abs(objetivo - totalActual) < 0.005) {
    return items
  }

  const factor = objetivo / totalActual
  let acumulado = 0

  return items.map((item, idx) => {
    const subActual = subtotalItemPOS(item)
    const esUltimo = idx === items.length - 1
    const subObjetivo = esUltimo
      ? redondearArriba2(Math.max(0, objetivo - acumulado))
      : redondearArriba2(subActual * factor)

    acumulado = redondearArriba2(acumulado + subObjetivo)

    if (item.tipo === 'METROS') {
      const m = Number(item.metros) || 1
      const nuevoPrecioMetro = redondearArriba2(subObjetivo / m)
      return {
        ...item,
        precioMetro: nuevoPrecioMetro,
        precioMetroInput: String(nuevoPrecioMetro),
        precioEditadoManual: true,
      }
    }

    const cant = Number(item.cantidadRollos) || 1
    const nuevoPrecioRollo = redondearArriba2(subObjetivo / cant)
    return {
      ...item,
      precioRolloTotal: nuevoPrecioRollo,
      precioRolloInput: String(nuevoPrecioRollo),
      precioEditadoManual: true,
    }
  })
}

function SelectorColorBuscable({
  coloresDisponibles,
  valorSeleccionado,
  onChange,
  placeholderTodos = 'Color (todos)',
}) {
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')

  const actual = useMemo(
    () => coloresDisponibles.find((c) => String(c.id) === String(valorSeleccionado)) || null,
    [coloresDisponibles, valorSeleccionado]
  )

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return coloresDisponibles
    return coloresDisponibles.filter((c) => String(c.nombre || '').toLowerCase().includes(q))
  }, [coloresDisponibles, busqueda])

  const seleccionar = (id) => {
    onChange(id)
    setAbierto(false)
    setBusqueda('')
  }

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="select"
        onClick={() => setAbierto((prev) => !prev)}
        aria-expanded={abierto}
        aria-label="Filtrar por color"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          width: '100%',
          textAlign: 'left',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          {actual ? (
            <>
              <span
                className="color-dot"
                style={{ background: actual.hex || 'transparent', flexShrink: 0 }}
                aria-hidden="true"
              />
              <span
                style={{
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {actual.nombre}
              </span>
            </>
          ) : (
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {placeholderTodos}
            </span>
          )}
        </span>
        <span style={{ opacity: 0.65, fontSize: '0.78rem' }}>{abierto ? '▲' : '▼'}</span>
      </button>

      {abierto ? (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 30,
            background: 'var(--surface-card, #ffffff)',
            border: '1px solid var(--border-color, #cbd5e1)',
            borderRadius: 10,
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <input
            type="text"
            className="input"
            placeholder="Buscar color…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            autoFocus
            style={{ padding: '6px 10px', fontSize: '0.86rem' }}
          />

          <div
            style={{
              maxHeight: 210,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <button
              type="button"
              onClick={() => seleccionar('')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 8px',
                border: 'none',
                borderRadius: 7,
                background: !valorSeleccionado ? 'var(--surface-2, #f1f5f9)' : 'transparent',
                fontWeight: !valorSeleccionado ? 700 : 400,
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: '0.86rem',
              }}
            >
              {placeholderTodos}
            </button>

            {filtrados.length === 0 ? (
              <div style={{ padding: '8px', fontSize: '0.82rem', color: 'var(--text-muted, #64748b)' }}>
                Sin colores que coincidan
              </div>
            ) : (
              filtrados.map((c) => {
                const activo = String(c.id) === String(valorSeleccionado)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => seleccionar(c.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 8px',
                      border: 'none',
                      borderRadius: 7,
                      background: activo ? 'var(--surface-2, #f1f5f9)' : 'transparent',
                      fontWeight: activo ? 700 : 400,
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: '0.86rem',
                    }}
                  >
                    <span
                      className="color-dot"
                      style={{ background: c.hex || 'transparent', flexShrink: 0 }}
                      aria-hidden="true"
                    />
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {c.nombre}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function cobroVacio(totalInicial = 0) {
  return {
    efectivoRecibido: '',
    cuentas: [],
    totalObjetivoInput: totalInicial > 0 ? String(redondearArriba2(totalInicial)) : '',
    editandoTotal: false,
  }
}

export default function PuntoVentaScreen() {
  const { envId } = useEnvironment()
  const {
    user,
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    activeBranch,
    branchOptions,
    activeRoleRef,
    can,
  } = useAuth()
  const toast = useToast()

  // CONECTIVIDAD (clase nueva): ventas guardadas sin conexión + estado de red
  const conectividad = useConnectividad()
  const { pendientes, sincronizarAhora, sincronizando, sinConexion } = conectividad
  const [colaVisible, setColaVisible] = useState(false)
  const [colaRegistros, setColaRegistros] = useState([])
  const [colaCargando, setColaCargando] = useState(false)

  // Refresca la lista local cuando cambia la cantidad pendiente
  useEffect(() => {
    try {
      setColaRegistros(listarCola(envId))
    } catch {
      /* la cola local es opcional */
    }
  }, [pendientes, envId])

  const refrescarCola = () => {
    try {
      setColaRegistros(listarCola(envId))
    } catch {
      /* la cola local es opcional */
    }
  }

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [branchesList, setBranchesList] = useState([])
  const [panel, setPanel] = useState(null)
  const [inventario, setInventario] = useState(null)
  const [stockDocs, setStockDocs] = useState([])
  const [tiposTelaPos, setTiposTelaPos] = useState([])
  const [precios, setPrecios] = useState(null)
  const [variables, setVariables] = useState([])
  const [colores, setColores] = useState([])
  const [ventas, setVentas] = useState(null)

  const [search, setSearch] = useState('')
  const [buscarPorCodigo, setBuscarPorCodigo] = useState(false)
  const [codigoNumero, setCodigoNumero] = useState('')
  const [filtroTelaId, setFiltroTelaId] = useState('')
  const [filtroColorId, setFiltroColorId] = useState('')
  const [filtroProveedorId, setFiltroProveedorId] = useState('')
  const [cart, setCart] = useState([])
  const [infoAbiertaIdx, setInfoAbiertaIdx] = useState(null)
  const [modalSeleccionRollos, setModalSeleccionRollos] = useState(null)
  const [selectedRolloIdsModal, setSelectedRolloIdsModal] = useState([])
  const [editandoRolloIdx, setEditandoRolloIdx] = useState(null)
  const [varsSeleccionadas, setVarsSeleccionadas] = useState({})
  const [metrosPorProducto, setMetrosPorProducto] = useState({})
  const [rolloPorProducto, setRolloPorProducto] = useState({})
  const [cobro, setCobro] = useState(null)
  const [abrirRollo, setAbrirRollo] = useState(null)
  const [anulando, setAnulando] = useState(null)
  const [motivoAnulacion, setMotivoAnulacion] = useState('')
  const [errorAnulacion, setErrorAnulacion] = useState('')
  const [saving, setSaving] = useState(false)
  const [abriendoCobro, setAbriendoCobro] = useState(false)

  const ventaLockRef = useRef(false)
  const abrirCobroLockRef = useRef(false)

  const canVender = can(MODULE_KEY, 'create')
  const canAnular = can(MODULE_KEY, 'edit')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null
  const branch = isSuperAdmin
    ? branchesList.find((b) => String(b.id) === String(selectedBranchId)) || null
    : activeBranch || (branchOptions.length === 1 ? branchOptions[0] : null)
  const branchId = branch?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId || !branchId) {
      setPanel(null)
      setInventario(null)
      setStockDocs([])
      setPrecios(null)
      setVentas(null)
      return
    }
    try {
      const [panelRes, inventarioRes, stockRes, preciosRes, variablesRes, coloresRes, tiposTelaRes] =
        await Promise.all([
          getPanelTesoreria(envId, companyId, branchId, user.uid),
          listarInventarioSucursal(envId, companyId, branchId, branch?.name || ''),
          listarTextil(envId, TEXTIL_COLS.stock, companyId),
          listarPreciosSucursal(envId, companyId, branchId),
          listarTextil(envId, TEXTIL_COLS.variables, companyId),
          listarTextil(envId, TEXTIL_COLS.colores, companyId),
          listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        ])
      const ventasRes = panelRes.jornadaHoy
        ? await listarVentasDeJornada(envId, panelRes.jornadaHoy.id)
        : []

      const activosStock = (stockRes || []).filter((r) => r && !r.deleted && r.enabled !== false)
      const invEnriquecido = (inventarioRes.filter(esProductoVisible) || []).map((inv) => {
        const cerradosReales = extraerRollosCerradosDeStock(
          activosStock,
          inv,
          branchId,
          branch?.name || ''
        )
        const totalCerradosReales = Math.max(
          Number(inv.rollosCerrados) || 0,
          cerradosReales.length
        )
        return {
          ...inv,
          rollosCerrados: totalCerradosReales,
          rollosCerradosDetalle: cerradosReales,
        }
      })

      setPanel(panelRes)
      setInventario(invEnriquecido)
      setStockDocs(activosStock)
      setTiposTelaPos((tiposTelaRes || []).filter((t) => t && !t.deleted && t.enabled !== false))
      setPrecios(mapaPrecios(preciosRes))
      setVariables(
        variablesRes.filter((v) => v.mostrarEnCarrito === true && v.enabled !== false && !v.deleted)
      )
      setColores(coloresRes)
      setVentas(ventasRes)
    } catch (e) {
      toast.error(e?.message || 'No se pudo cargar el punto de venta.')
    }
  }

  useEffect(() => {
    if (!isSuperAdmin || !companyId) {
      setBranchesList([])
      return
    }
    listWhere(envId, 'branches', [['companyId', '=', companyId]])
      .then((bs) =>
        setBranchesList(
          bs
            .filter((b) => !b.deleted && b.enabled !== false)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'))
        )
      )
      .catch(() => setBranchesList([]))
  }, [envId, isSuperAdmin, companyId])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId])

  useEffect(() => {
    setSelectedCompanyId('')
    setSelectedBranchId('')
    setCart([])
  }, [envId])

  const colorHex = (colorId) => colores.find((c) => c.id === colorId)?.hex || 'transparent'
  const stockBase = useMemo(() => inventario || [], [inventario])

  const opcionesTelas = useMemo(() => {
    const mapa = new Map()
    for (const inv of stockBase) {
      if (filtroColorId && String(inv.colorId) !== String(filtroColorId)) continue
      if (filtroProveedorId && String(inv.proveedorId) !== String(filtroProveedorId)) continue
      if (inv.telaId && !mapa.has(String(inv.telaId))) {
        mapa.set(String(inv.telaId), { id: inv.telaId, nombre: inv.telaNombre || 'Sin nombre' })
      }
    }
    return Array.from(mapa.values()).sort((a, b) =>
      String(a.nombre).localeCompare(String(b.nombre), 'es')
    )
  }, [stockBase, filtroColorId, filtroProveedorId])

  const opcionesColores = useMemo(() => {
    const mapa = new Map()
    for (const inv of stockBase) {
      if (filtroTelaId && String(inv.telaId) !== String(filtroTelaId)) continue
      if (filtroProveedorId && String(inv.proveedorId) !== String(filtroProveedorId)) continue
      if (inv.colorId && !mapa.has(String(inv.colorId))) {
        const hex =
          colores.find((c) => String(c.id) === String(inv.colorId))?.hex ||
          inv.colorHex ||
          'transparent'
        mapa.set(String(inv.colorId), {
          id: inv.colorId,
          nombre: inv.colorNombre || 'Sin color',
          hex,
        })
      }
    }
    return Array.from(mapa.values()).sort((a, b) =>
      String(a.nombre).localeCompare(String(b.nombre), 'es')
    )
  }, [stockBase, filtroTelaId, filtroProveedorId, colores])

  const opcionesProveedores = useMemo(() => {
    const mapa = new Map()
    for (const inv of stockBase) {
      if (filtroTelaId && String(inv.telaId) !== String(filtroTelaId)) continue
      if (filtroColorId && String(inv.colorId) !== String(filtroColorId)) continue
      if (inv.proveedorId && !mapa.has(String(inv.proveedorId))) {
        mapa.set(String(inv.proveedorId), {
          id: inv.proveedorId,
          nombre: inv.proveedorNombre || 'Sin marca',
        })
      }
    }
    return Array.from(mapa.values()).sort((a, b) =>
      String(a.nombre).localeCompare(String(b.nombre), 'es')
    )
  }, [stockBase, filtroTelaId, filtroColorId])

  useEffect(() => {
    if (filtroColorId && !opcionesColores.some((c) => String(c.id) === String(filtroColorId))) {
      setFiltroColorId('')
    }
  }, [opcionesColores, filtroColorId])

  useEffect(() => {
    if (
      filtroProveedorId &&
      !opcionesProveedores.some((p) => String(p.id) === String(filtroProveedorId))
    ) {
      setFiltroProveedorId('')
    }
  }, [opcionesProveedores, filtroProveedorId])

  useEffect(() => {
    if (filtroTelaId && !opcionesTelas.some((t) => String(t.id) === String(filtroTelaId))) {
      setFiltroTelaId('')
    }
  }, [opcionesTelas, filtroTelaId])

  const limpiarFiltros = () => {
    setSearch('')
    setCodigoNumero('')
    setFiltroTelaId('')
    setFiltroColorId('')
    setFiltroProveedorId('')
  }

  // Mapa telaId → prefijo de tienda (Tipos de Tela)
  const prefijosPorTela = useMemo(() => {
    const mapa = new Map()
    for (const t of tiposTelaPos || []) {
      const pref = String(t?.prefijo || '').trim().toUpperCase().replace(/[^A-Z]/g, '')
      if (t?.id && pref) mapa.set(String(t.id), pref.slice(0, 3))
    }
    return mapa
  }, [tiposTelaPos])

  // En modo "Buscar por código": si hay tela seleccionada y tiene prefijo,
  // el prefijo queda BLOQUEADO y el input solo acepta números después de él.
  const prefijoBloqueado =
    buscarPorCodigo && filtroTelaId ? prefijosPorTela.get(String(filtroTelaId)) || '' : ''

  // Texto completo buscado en modo código (prefijo + número)
  const textoCodigoBuscado = buscarPorCodigo
    ? (prefijoBloqueado ? `${prefijoBloqueado}${codigoNumero}` : search.trim())
    : ''

  const modoCodigoActivo = buscarPorCodigo

  const cambiarSearchModoCodigo = (valor) => {
    if (prefijoBloqueado) {
      // El prefijo no se puede borrar: se re-agrega y solo se aceptan dígitos
      let resto = String(valor || '')
      if (resto.toLowerCase().startsWith(prefijoBloqueado.toLowerCase())) {
        resto = resto.slice(prefijoBloqueado.length)
      }
      setCodigoNumero(resto.replace(/[^0-9]/g, '').slice(0, 6))
    } else {
      setSearch(valor)
    }
  }

  // RESULTADOS POR ROLLO (modo código): cada rollo cerrado se muestra por
  // separado. Coincidencia por prefijo: buscar "T1" muestra T1, T10, T100...
  const rollosPorCodigo = useMemo(() => {
    if (!inventario || !modoCodigoActivo) return []
    const q = textoCodigoBuscado.trim().toLowerCase()
    const resultados = []
    for (const inv of inventario) {
      if (filtroTelaId && String(inv.telaId) !== String(filtroTelaId)) continue
      if (filtroColorId && String(inv.colorId) !== String(filtroColorId)) continue
      if (filtroProveedorId && String(inv.proveedorId) !== String(filtroProveedorId)) continue
      const precio = precios?.get(`${inv.proveedorId}|${inv.telaId}`) || null
      const cerrados =
        inv.rollosCerradosDetalle?.length > 0
          ? inv.rollosCerradosDetalle
          : extraerRollosCerradosDeStock(stockDocs, inv, branchId, branch?.name || '')
      for (const rollo of cerrados) {
        const codigo = String(rollo?.codigoTienda || '')
        if (q && !codigo.toLowerCase().startsWith(q)) continue
        if (!q && !codigo) continue // con lista vacía solo se ven SIN código al limpiar búsqueda
        resultados.push({ inv, rollo, precio })
      }
    }
    resultados.sort((a, b) => {
      const na = Number(String(a.rollo?.codigoTienda || '').replace(/^[A-Z]+/i, '')) || 0
      const nb = Number(String(b.rollo?.codigoTienda || '').replace(/^[A-Z]+/i, '')) || 0
      return na - nb
    })
    return resultados
  }, [
    inventario,
    modoCodigoActivo,
    textoCodigoBuscado,
    filtroTelaId,
    filtroColorId,
    filtroProveedorId,
    precios,
    stockDocs,
    branchId,
    branch,
  ])

  const hayFiltrosActivos = Boolean(
    search.trim() || codigoNumero || filtroTelaId || filtroColorId || filtroProveedorId || buscarPorCodigo
  )

  const filtered = useMemo(() => {
    if (!inventario) return null
    const q = search.trim().toLowerCase()
    return inventario.filter((inv) => {
      if (filtroTelaId && String(inv.telaId) !== String(filtroTelaId)) return false
      if (filtroColorId && String(inv.colorId) !== String(filtroColorId)) return false
      if (filtroProveedorId && String(inv.proveedorId) !== String(filtroProveedorId)) return false
      if (!q) return true
      return [inv.proveedorNombre, inv.telaNombre, inv.colorNombre].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    })
  }, [inventario, search, filtroTelaId, filtroColorId, filtroProveedorId])

  const totalCarritoBs = totalCarritoPOS(cart)

  const solicitarAbrirRollo = (inv) => {
    const rollosCerrados =
      inv.rollosCerradosDetalle?.length > 0
        ? inv.rollosCerradosDetalle
        : extraerRollosCerradosDeStock(stockDocs, inv, branchId, branch?.name || '')

    setAbrirRollo({
      ...inv,
      companyId,
      branchId,
      branchNombre: branch?.name || '',
      inventarioDocId: inv.id,
      metraje: rollosCerrados[0]?.metraje || inv.metrajeEstandar,
      rollosCerradosCount: Math.max(Number(inv.rollosCerrados) || 0, rollosCerrados.length),
      rollosCerrados,
    })
  }

  const insertarRollosSeleccionadosAlCarrito = (inv, precio, rollosElegidos) => {
    const variablesItem = (variables || []).map((v) => ({
      variableId: v.id,
      etiqueta: v.nombre,
      valor: varsSeleccionadas[inv.id]?.[v.id] || '',
    }))

    const estandar = Number(precio?.metrajeEstandar) || Number(inv?.metrajeEstandar) || 50
    const tarifaMetroRollo =
      Number(precio?.precioMetroRollo) > 0
        ? Number(precio.precioMetroRollo)
        : (Number(precio?.precioRolloTotal) || 0) > 0 && estandar > 0
          ? (Number(precio.precioRolloTotal) || 0) / estandar
          : 0

    setCart((prev) => {
      const idx = prev.findIndex(
        (i) => i.tipo === 'ROLLO_CERRADO' && i.inventarioDocId === inv.id
      )
      if (idx >= 0) {
        const next = [...prev]
        const existentes = Array.isArray(next[idx].rollosSeleccionados)
          ? next[idx].rollosSeleccionados
          : []
        const mapaUnicos = new Map()
        for (const r of existentes) mapaUnicos.set(String(r.id), r)
        for (const r of rollosElegidos) mapaUnicos.set(String(r.id), r)
        const combinados = Array.from(mapaUnicos.values())

        const precioUnitRollo =
          combinados.length === 1
            ? calcularPrecioUnitarioRollo(precio, combinados[0], estandar)
            : redondearArriba2(
                subtotalItemPOS({
                  ...next[idx],
                  cantidadRollos: combinados.length,
                  rollosSeleccionados: combinados,
                  tarifaMetroRollo,
                  precioEditadoManual: false,
                }) / combinados.length
              )

        next[idx] = {
          ...next[idx],
          cantidadRollos: combinados.length,
          rollosSeleccionados: combinados,
          tarifaMetroRollo,
          precioRolloTotal: precioUnitRollo,
          precioRolloInput: String(precioUnitRollo),
          precioEditadoManual: false,
        }
        return next
      }

      const precioPrimerRollo =
        rollosElegidos.length === 1
          ? calcularPrecioUnitarioRollo(precio, rollosElegidos[0], estandar)
          : redondearArriba2(
              subtotalItemPOS({
                tipo: 'ROLLO_CERRADO',
                cantidadRollos: rollosElegidos.length,
                rollosSeleccionados: rollosElegidos,
                precioRolloTotal: precio.precioRolloTotal,
                tarifaMetroRollo,
                precioEditadoManual: false,
              }) / rollosElegidos.length
            )

      return [
        ...prev,
        {
          tipo: 'ROLLO_CERRADO',
          inventarioDocId: inv.id,
          proveedorId: inv.proveedorId,
          proveedorNombre: inv.proveedorNombre,
          telaId: inv.telaId,
          telaNombre: inv.telaNombre,
          colorId: inv.colorId,
          colorNombre: inv.colorNombre,
          cantidadRollos: rollosElegidos.length,
          rollosSeleccionados: rollosElegidos,
          tarifaMetroRollo,
          precioRolloTotal: precioPrimerRollo,
          precioRolloInput: String(precioPrimerRollo),
          precioRolloBase: precioPrimerRollo,
          precioMetro: precio.precioMetroMinorista,
          metrajeEstandar: estandar,
          precioEditadoManual: false,
          variables: variablesItem,
        },
      ]
    })
  }

  const agregarRollos = (inv) => {
    const precio = precios.get(`${inv.proveedorId}|${inv.telaId}`)
    if (!precio) return
    const rollosDisp =
      inv.rollosCerradosDetalle?.length > 0
        ? inv.rollosCerradosDetalle
        : extraerRollosCerradosDeStock(stockDocs, inv, branchId, branch?.name || '')

    if (rollosDisp.length > 1) {
      setModalSeleccionRollos({ inv, precio, rollosDisp })
      setSelectedRolloIdsModal([String(rollosDisp[0].id)])
      return
    }

    const unico = rollosDisp[0] || {
      id: `${inv.id}__cerrado_1`,
      etiqueta: 'Rollo cerrado #1',
      numeroRollo: 'Rollo #1',
      origenCodigo: inv.proveedorNombre || 'Stock',
      metraje: inv.metrajeEstandar || 0,
    }
    insertarRollosSeleccionadosAlCarrito(inv, precio, [unico])
    toast.success('Rollo agregado al carrito.')
  }

  const toggleRolloEnModal = (rolloId) => {
    const idStr = String(rolloId)
    setSelectedRolloIdsModal((prev) => {
      if (prev.includes(idStr)) {
        return prev.filter((x) => x !== idStr)
      }
      return [...prev, idStr]
    })
  }

  const confirmarSeleccionRollosModal = (e) => {
    e.preventDefault()
    if (!modalSeleccionRollos) return
    const { inv, precio, rollosDisp } = modalSeleccionRollos
    const elegidos = rollosDisp.filter((r) => selectedRolloIdsModal.includes(String(r.id)))
    if (elegidos.length === 0) {
      toast.error('Seleccione al menos un rollo para vender.')
      return
    }
    insertarRollosSeleccionadosAlCarrito(inv, precio, elegidos)
    toast.success(
      `${elegidos.length} rollo(s) agregado(s) al carrito. Pulse (!) para ver su detalle.`
    )
    setModalSeleccionRollos(null)
    setSelectedRolloIdsModal([])
  }

  const agregarMetros = (inv) => {
    const precio = precios.get(`${inv.proveedorId}|${inv.telaId}`)
    if (!precio) return
    const abiertos = (inv.rollosAbiertos || []).filter(
      (r) => r.estado === 'ABIERTO' && metrosDisponiblesDe(r) > 0
    )
    const rollo = abiertos.find((r) => r.id === rolloPorProducto[inv.id]) || abiertos[0]
    const metros = redondearArriba2(Number(metrosPorProducto[inv.id]) || 0)
    if (!rollo) {
      toast.error('Seleccione el rollo abierto del cual se descontará el metraje.')
      return
    }
    if (metros <= 0) {
      toast.error('Ingrese los metros a vender (mayor a 0).')
      return
    }
    const disponibles = redondearArriba2(metrosDisponiblesDe(rollo))
    if (metros > disponibles) {
      toast.error(`Solo hay ${formatMetros(disponibles)} m disponibles en ese rollo.`)
      return
    }
    const precioAplicable = resolverPrecioMetroCorte(precio, metros)
    const esMayorista =
      Number(precio.metrosMinMayorista) >= 1 &&
      Number(precio.precioMetroMayoristaCorte) > 0 &&
      metros >= Number(precio.metrosMinMayorista)

    const variablesItem = (variables || []).map((v) => ({
      variableId: v.id,
      etiqueta: v.nombre,
      valor: varsSeleccionadas[inv.id]?.[v.id] || '',
    }))
    setCart((prev) => [
      ...prev,
      {
        tipo: 'METROS',
        inventarioDocId: inv.id,
        rolloId: rollo.id,
        stockDocId: rollo.id,
        origenNumeroRollo: rollo.origenNumeroRollo || '',
        proveedorId: inv.proveedorId,
        proveedorNombre: inv.proveedorNombre,
        telaId: inv.telaId,
        telaNombre: inv.telaNombre,
        colorId: inv.colorId,
        colorNombre: inv.colorNombre,
        metros,
        metrosInput: String(metros),
        precioMetro: precioAplicable,
        precioMetroInput: String(precioAplicable),
        precioEditadoManual: false,
        variables: variablesItem,
      },
    ])
    setMetrosPorProducto((prev) => ({ ...prev, [inv.id]: '' }))
    toast.success(
      `${formatMetros(metros)} m agregados${
        esMayorista ? ` (tarifa mayorista: ${formatBs(precioAplicable)} Bs/m)` : ''
      }.`
    )
  }

  const actualizarMetrosItemCarrito = (idx, rawValue) => {
    const limpio = rawValue.replace(/[^\d.]/g, '')
    setCart((prev) => {
      const copia = [...prev]
      const item = copia[idx]
      if (!item || item.tipo !== 'METROS') return prev

      const inv = inventario?.find((x) => x.id === item.inventarioDocId)
      const rollo = (inv?.rollosAbiertos || []).find((r) => r.id === item.rolloId)
      const maxDisp = rollo ? redondearArriba2(metrosDisponiblesDe(rollo)) : Infinity

      let num = redondearArriba2(Number(limpio) || 0)
      if (num > maxDisp) {
        num = maxDisp
      }

      const precioCfg = precios?.get(`${item.proveedorId}|${item.telaId}`)
      const nuevoPrecioMetro = item.precioEditadoManual
        ? redondearArriba2(item.precioMetro)
        : resolverPrecioMetroCorte(precioCfg, num)

      copia[idx] = {
        ...item,
        metrosInput: num === maxDisp && Number(limpio) > maxDisp ? String(maxDisp) : limpio,
        metros: num,
        precioMetro: nuevoPrecioMetro,
        precioMetroInput: item.precioEditadoManual ? item.precioMetroInput : String(nuevoPrecioMetro),
      }
      return copia
    })
  }

  const actualizarPrecioMetroItemCarrito = (idx, rawValue) => {
    const limpio = rawValue.replace(/[^\d.]/g, '')
    setCart((prev) => {
      const copia = [...prev]
      const item = copia[idx]
      if (!item || item.tipo !== 'METROS') return prev
      const num = redondearArriba2(Number(limpio) || 0)
      copia[idx] = {
        ...item,
        precioMetroInput: limpio,
        precioMetro: num,
        precioEditadoManual: true,
      }
      return copia
    })
  }

  const actualizarPrecioRolloCarrito = (idx, rawValue) => {
    const limpio = rawValue.replace(/[^\d.]/g, '')
    setCart((prev) => {
      const copia = [...prev]
      const item = copia[idx]
      if (!item || item.tipo !== 'ROLLO_CERRADO') return prev
      const num = redondearArriba2(Number(limpio) || 0)
      copia[idx] = {
        ...item,
        precioRolloInput: limpio,
        precioRolloTotal: num,
        precioEditadoManual: true,
      }
      return copia
    })
  }

  const editarCantidadRollos = (idx, delta) => {
    setCart((prev) => {
      const item = prev[idx]
      if (!item) return prev
      const inv = inventario?.find((x) => x.id === item.inventarioDocId)
      const precioCfg = precios?.get(`${item.proveedorId}|${item.telaId}`)
      const max = Math.max(
        Number(inv?.rollosCerrados) || 0,
        inv?.rollosCerradosDetalle?.length || 0,
        1
      )
      const next = Math.min(max, Math.max(1, item.cantidadRollos + delta))
      const copia = [...prev]
      let rollosSel = Array.isArray(item.rollosSeleccionados) ? [...item.rollosSeleccionados] : []
      if (delta > 0 && rollosSel.length < next && inv?.rollosCerradosDetalle?.length) {
        const usados = new Set(rollosSel.map((r) => String(r.id)))
        const extra = inv.rollosCerradosDetalle.find((r) => !usados.has(String(r.id)))
        if (extra) rollosSel.push(extra)
      } else if (delta < 0 && rollosSel.length > next) {
        rollosSel = rollosSel.slice(0, next)
      }
      const nuevoUnit =
        rollosSel.length === 1 && precioCfg
          ? calcularPrecioUnitarioRollo(precioCfg, rollosSel[0], item.metrajeEstandar)
          : item.precioRolloTotal
      copia[idx] = {
        ...item,
        cantidadRollos: next,
        rollosSeleccionados: rollosSel,
        precioRolloTotal: nuevoUnit,
        precioRolloInput: String(nuevoUnit),
      }
      return copia
    })
  }

  const quitarItem = (idx) => {
    if (editandoRolloIdx === idx) setEditandoRolloIdx(null)
    if (infoAbiertaIdx === idx) setInfoAbiertaIdx(null)
    setCart((prev) => prev.filter((_, i) => i !== idx))
  }

  const totalCobroEfectivo = cobro
    ? redondearArriba2(
        Number(cobro.totalObjetivoInput) > 0 ? Number(cobro.totalObjetivoInput) : totalCarritoBs
      )
    : totalCarritoBs

  const qrTotal = cobro
    ? cobro.cuentas.reduce((acc, c) => acc + (Number(c.monto) || 0), 0)
    : 0
  const efectivoRecibidoN = cobro ? Number(cobro.efectivoRecibido) || 0 : 0
  const restanteSinEfectivo = cobro
    ? Math.max(0, redondearArriba2(totalCobroEfectivo - qrTotal))
    : 0
  const cambio = cobro ? redondearArriba2(Math.max(0, efectivoRecibidoN - restanteSinEfectivo)) : 0
  const cobroValido = cobro
    ? totalCobroEfectivo > 0 &&
      redondearArriba2(efectivoRecibidoN + qrTotal) >= totalCobroEfectivo - 0.01
    : false

  const completarEfectivoConFaltante = () => {
    if (!cobro) return
    const sumaQR = cobro.cuentas.reduce((acc, c) => acc + (Number(c.monto) || 0), 0)
    const faltante = Math.max(0, redondearArriba2(totalCobroEfectivo - sumaQR))
    setCobro({
      ...cobro,
      efectivoRecibido: faltante > 0 ? String(faltante) : '',
    })
  }

  const limpiarEfectivo = () => {
    if (!cobro) return
    setCobro({
      ...cobro,
      efectivoRecibido: '',
    })
  }

  const completarQRConFaltante = (cuentaId) => {
    if (!cobro) return
    const efActual = Number(cobro.efectivoRecibido) || 0
    const otrosQR = cobro.cuentas.reduce(
      (acc, c) => (c.id !== cuentaId ? acc + (Number(c.monto) || 0) : acc),
      0
    )
    const faltante = Math.max(0, redondearArriba2(totalCobroEfectivo - efActual - otrosQR))
    setCobro({
      ...cobro,
      cuentas: cobro.cuentas.map((c) => (c.id === cuentaId ? { ...c, monto: faltante } : c)),
    })
  }

  const limpiarMontoQR = (cuentaId) => {
    if (!cobro) return
    setCobro({
      ...cobro,
      cuentas: cobro.cuentas.map((c) => (c.id === cuentaId ? { ...c, monto: '' } : c)),
    })
  }

  const abrirCobro = async () => {
    if (abrirCobroLockRef.current || abriendoCobro || saving || cobro) return
    if (cart.length === 0) {
      toast.warning('El carrito está vacío.')
      return
    }
    if (cart.some((i) => subtotalItemPOS(i) <= 0)) {
      toast.error('Todos los ítems del carrito deben tener cantidad y precio mayores a 0.')
      return
    }
    abrirCobroLockRef.current = true
    setAbriendoCobro(true)
    try {
      const check = await validarCarrito(envId, {
        companyId,
        branchId,
        branchNombre: branch?.name || '',
        items: cart,
      })
      if (typeof check === 'string' && check.trim()) {
        toast.error(check)
        return
      }
      if (check && check.ok === false) {
        const msg = Array.isArray(check.errores)
          ? check.errores.join(' · ')
          : check.mensaje || 'Revise las cantidades del carrito.'
        toast.error(msg)
        return
      }
      setCobro(cobroVacio(totalCarritoBs))
    } catch (err) {
      toast.error(err?.message || 'No se pudo validar el carrito.')
    } finally {
      abrirCobroLockRef.current = false
      setAbriendoCobro(false)
    }
  }

  const confirmarVenta = async (e) => {
    e.preventDefault()
    if (ventaLockRef.current || saving) return
    if (!cobroValido) {
      toast.error('El efectivo recibido más las cuentas QR debe cubrir el total.')
      return
    }
    ventaLockRef.current = true
    setSaving(true)
    try {
      const itemsNormalizados = cart.map((i) => {
        const sub = subtotalItemPOS(i)
        if (i.tipo === 'ROLLO_CERRADO') {
          const cant = Number(i.cantidadRollos) || 1
          return {
            ...i,
            cantidadRollos: cant,
            precioRolloTotal: redondearArriba2(sub / cant),
            subtotal: sub,
          }
        }
        const m = redondearArriba2(i.metros)
        return {
          ...i,
          metros: m,
          precioMetro: m > 0 ? redondearArriba2(sub / m) : redondearArriba2(i.precioMetro),
          subtotal: sub,
        }
      })

      const itemsFinales = prorratearItemsCarrito(itemsNormalizados, totalCobroEfectivo).map(
        (i) => ({
          ...i,
          subtotal: subtotalItemPOS(i),
        })
      )
      const totalFinalVenta = totalCarritoPOS(itemsFinales)

      const efectivoQueIngresa = redondearArriba2(Math.max(0, efectivoRecibidoN - cambio))
      const res = await registrarVentaResiliente(envId, {
        companyId,
        branchId,
        branchNombre: branch?.name || '',
        jornadaId: panel.jornadaHoy.id,
        cajaId: panel.cajaAbierta?.id || null,
        items: itemsFinales,
        total: totalFinalVenta,
        pagos: {
          efectivoBs: efectivoQueIngresa,
          recibidoBs: efectivoRecibidoN,
          cambioBs: cambio,
          cuentas: cobro.cuentas
            .filter((c) => String(c.nombre).trim() !== '')
            .map((c) => ({ ...c, monto: Number(c.monto) || 0 })),
        },
        actor,
      })
      if (res?.offline) {
        toast.warning(
          `SIN CONEXIÓN: venta ${res.codigo} guardada en el equipo (${formatBs(totalFinalVenta)} Bs). Se enviará automáticamente al reconectar.`
        )
      } else {
        toast.success(`Venta ${res.codigo} registrada: ${formatBs(totalFinalVenta)} Bs`)
      }
      setCobro(null)
      setCart([])
      setInfoAbiertaIdx(null)
      setEditandoRolloIdx(null)
      setVarsSeleccionadas({})
      await load()
    } catch (err) {
      toast.error(err?.message || 'No se pudo registrar la venta.')
    } finally {
      ventaLockRef.current = false
      setSaving(false)
    }
  }

  const confirmarAnulacion = async (e) => {
    e.preventDefault()
    if (ventaLockRef.current || saving) return
    if (!motivoAnulacion || motivoAnulacion.trim().length < 5) {
      setErrorAnulacion('El motivo es obligatorio (mínimo 5 caracteres).')
      return
    }
    ventaLockRef.current = true
    setSaving(true)
    try {
      await anularVenta(envId, {
        venta: anulando,
        motivo: motivoAnulacion.trim(),
        actor,
      })
      toast.warning(
        `Venta ${anulando.codigo} ANULADA: stock restaurado y arqueo teórico ajustado.`
      )
      setAnulando(null)
      setMotivoAnulacion('')
      setErrorAnulacion('')
      await load()
    } catch (err) {
      setErrorAnulacion(err?.message || 'No se pudo anular la venta.')
    } finally {
      ventaLockRef.current = false
      setSaving(false)
    }
  }

  const sinEmpresa = !companyId
  const sinSucursal = companyId && !branchId
  const jornadaBloqueada = panel && (!panel.jornadaHoy || panel.jornadaHoy.estado !== 'ABIERTA')
  const cajaBloqueada =
    panel && panel.jornadaHoy?.estado === 'ABIERTA' && !panel.cajaAbierta

  if (!can(MODULE_KEY, 'view')) {
    return (
      <div className="pos-screen">
        <PosStyles />
        <PageHeader
          icon="store"
          title="Punto de Venta"
          description="Venta de telas por rollo cerrado y por metros."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para operar el punto de venta. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  if (sinEmpresa || sinSucursal) {
    return (
      <div className="pos-screen">
        <PosStyles />
        <PageHeader
          icon="store"
          title="Punto de Venta"
          description="Venta de telas por rollo cerrado y por metros."
        />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => {
                setSelectedCompanyId(e.target.value)
                setSelectedBranchId('')
                setCart([])
              }}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {companyId ? (
              <select
                className="select"
                value={selectedBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value)
                  setCart([])
                }}
                aria-label="Seleccionar sucursal"
              >
                <option value="">Seleccione una sucursal…</option>
                {branchesList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}
        <EmptyState
          icon="store"
          title={sinEmpresa ? 'Seleccione una empresa' : 'Seleccione una sucursal'}
          description={
            sinEmpresa
              ? 'Elija la empresa cuyo punto de venta desea operar.'
              : 'El POS opera por sucursal: active una sucursal en la barra de contexto o selecciónela arriba.'
          }
        />
      </div>
    )
  }

  if (panel && (jornadaBloqueada || cajaBloqueada)) {
    return (
      <div className="pos-screen">
        <PosStyles />
        <PageHeader
          icon="store"
          title="Punto de Venta"
          description={`${company.name} · ${branch.name}`}
        />
        <div className="card pos-bloqueo-panel">
          <div className="alert alert-warning" style={{ margin: 0 }}>
            <Icon name="lock" size={20} />
            <div>
              <strong>Venta bloqueada</strong>
              {jornadaBloqueada ? (
                <p style={{ margin: '6px 0 0' }}>
                  {!panel.jornadaHoy
                    ? 'La jornada diaria de HOY no está abierta para esta sucursal. No se puede vender hasta que el encargado la abra con el arqueo de apertura.'
                    : panel.jornadaHoy.fecha !== panel.hoy
                      ? 'BLOQUEO POR CAMBIO DE DÍA: la jornada abierta NO es del día actual. Cierre la caja y la jornada vencida antes de continuar.'
                      : 'La jornada diaria está cerrada.'}
                </p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  La jornada está abierta pero <strong>NO tiene una caja individual abierta</strong>. Abra su caja en «Mi Caja» (con el arqueo de apertura) para habilitar el cobro.
                </p>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {cajaBloqueada ? (
              <a className="btn btn-primary" href="/ventas/mi-caja">
                <Icon name="coins" size={16} /> Ir a Mi Caja
              </a>
            ) : null}
            <a className="btn btn-outline" href="/ventas/jornada-diaria">
              <Icon name="clock" size={16} /> Ver Jornada Diaria
            </a>
          </div>
        </div>
      </div>
    )
  }

  if (!inventario || !precios || !ventas) {
    return (
      <div className="pos-screen">
        <PosStyles />
        <PageHeader
          icon="store"
          title="Punto de Venta"
          description={`${company.name} · ${branch.name}`}
        />
        <div className="card">
          <TableLoading />
        </div>
      </div>
    )
  }

  const caja = panel.cajaAbierta
  const teoricoCaja = redondearBs(
    (caja?.apertura?.totalBs || 0) +
      (ventas || [])
        .filter((v) => v.estado === ESTADO_VENTA.COMPLETADA)
        .reduce((a, v) => a + (Number(v.totalBs ?? v.total) || 0), 0)
  )

  return (
    <div className="pos-screen">
      <PosStyles />
      <PageHeader
        icon="store"
        title="Punto de Venta"
        description={`${company.name} · ${branch.name} · Caja #${caja?.numero} abierta · Teórico: ${formatBs(
          teoricoCaja
        )} Bs`}
      />

      {/* VENTAS SIN CONEXIÓN (clase nueva ventasOfflineService) */}
      {(pendientes > 0 || colaRegistros.some((r) => r.estado === "ERROR")) ? (
        <button
          type="button"
          className="chip-offline-pos"
          onClick={() => {
            refrescarCola()
            setColaVisible(true)
          }}
        >
          <Icon name="wifi-off" size={14} />
          {colaRegistros.some((r) => r.estado === "ERROR")
            ? `Ventas sin conexión: ${pendientes} pendiente(s) y ${colaRegistros.filter((r) => r.estado === "ERROR").length} con error — revisar`
            : `Ventas sin conexión pendientes de enviar: ${pendientes} — revisar`}
        </button>
      ) : null}

      {isSuperAdmin ? (
        <div className="toolbar">
          <select
            className="select"
            value={selectedCompanyId}
            onChange={(e) => {
              setSelectedCompanyId(e.target.value)
              setSelectedBranchId('')
              setCart([])
            }}
            aria-label="Seleccionar empresa"
          >
            <option value="">Seleccione una empresa…</option>
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {companyId ? (
            <select
              className="select"
              value={selectedBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value)
                setCart([])
              }}
              aria-label="Seleccionar sucursal"
            >
              <option value="">Seleccione una sucursal…</option>
              {branchesList.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}

      <div className="pos-shell">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <div className="toolbar">
            <div className="search grow">
              <span className="lead-icon">
                <Icon name={buscarPorCodigo ? 'barcode' : 'search'} size={16} />
              </span>
              {buscarPorCodigo && prefijoBloqueado ? (
                <input
                  className="input"
                  placeholder="Nº (el prefijo está bloqueado)"
                  value={`${prefijoBloqueado}${codigoNumero}`}
                  onChange={(e) => cambiarSearchModoCodigo(e.target.value)}
                  aria-label="Buscar rollo por código de tienda"
                  inputMode="numeric"
                  style={{ fontWeight: 700 }}
                />
              ) : (
                <input
                  className="input"
                  placeholder={
                    buscarPorCodigo
                      ? 'Código de tienda (ej. T1 — muestra T1, T10…)'
                      : 'Buscar por marca, tela o color…'
                  }
                  value={search}
                  onChange={(e) => cambiarSearchModoCodigo(e.target.value)}
                  aria-label="Buscar productos"
                />
              )}
            </div>
            <span className="list-count">
              {modoCodigoActivo
                ? `${rollosPorCodigo.length} rollo(s) por código`
                : `${filtered.length} producto(s) con stock`}
            </span>
          </div>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              userSelect: 'none',
              width: 'fit-content',
            }}
          >
            <input
              type="checkbox"
              checked={buscarPorCodigo}
              onChange={(e) => {
                setBuscarPorCodigo(e.target.checked)
                setCodigoNumero('')
              }}
              aria-label="Buscar por código"
            />
            <span>Buscar por código</span>
            {buscarPorCodigo && filtroTelaId && !prefijoBloqueado ? (
              <span className="cell-sub">(esta tela no tiene prefijo definido)</span>
            ) : null}
            {buscarPorCodigo && !filtroTelaId ? (
              <span className="cell-sub">(elija el Tipo de tela para bloquear el prefijo)</span>
            ) : null}
            {prefijoBloqueado ? (
              <span className="chip-codigo-tienda">Prefijo {prefijoBloqueado} bloqueado</span>
            ) : null}
          </label>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <select
              className="select"
              value={filtroTelaId}
              onChange={(e) => {
                setFiltroTelaId(e.target.value)
                setCodigoNumero('')
              }}
              aria-label="Filtrar por tipo de tela"
            >
              <option value="">Tipo de tela (todas)</option>
              {opcionesTelas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>

            {opcionesColores.length > 0 ? (
              <SelectorColorBuscable
                coloresDisponibles={opcionesColores}
                valorSeleccionado={filtroColorId}
                onChange={setFiltroColorId}
                placeholderTodos={filtroTelaId ? 'Color en esta tela (todos)' : 'Color (todos)'}
              />
            ) : null}

            <select
              className="select"
              value={filtroProveedorId}
              onChange={(e) => setFiltroProveedorId(e.target.value)}
              aria-label="Filtrar por marca o proveedor"
            >
              <option value="">Marca / Proveedor (todos)</option>
              {opcionesProveedores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-outline"
              onClick={limpiarFiltros}
              disabled={!hayFiltrosActivos}
            >
              <Icon name="refresh" size={15} /> Limpiar
            </button>
          </div>

          {modoCodigoActivo ? (
            <div className="pos-grid" style={{ maxHeight: '68vh', overflowY: 'auto', paddingRight: 4 }}>
              {rollosPorCodigo.map(({ inv, rollo, precio }) => {
                const precioRollo = precio
                  ? calcularPrecioUnitarioRollo(precio, rollo, inv.metrajeEstandar)
                  : null
                const tieneCodigo = Boolean(rollo.codigoTienda)
                return (
                  <div key={rollo.id} className={`pos-card ${tieneCodigo ? '' : 'rollo-sin-codigo'}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {tieneCodigo ? (
                        <span className="chip-codigo-tienda">
                          <Icon name="tag" size={11} /> {rollo.codigoTienda}
                        </span>
                      ) : (
                        <span className="chip" style={{ background: '#ffe4e6', color: '#b91c1c' }}>
                          Sin código
                        </span>
                      )}
                      <span className="cell-sub">{rollo.numeroRollo || rollo.etiqueta}</span>
                    </div>
                    <div className="pos-card-title">{inv.telaNombre}</div>
                    <div className="pos-card-sub">
                      {inv.proveedorNombre} · {inv.colorNombre}
                    </div>
                    <div className="pos-meta">
                      {formatMetros(Number(rollo.metraje) || 0)} m · origen: {rollo.origenCodigo || 'Stock'}
                    </div>
                    {precio ? (
                      <>
                        <div className="pos-precio">
                          {formatBs(precioRollo)} Bs <span className="pos-precio-sub">/ rollo</span>
                        </div>
                        {canVender ? (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => {
                              insertarRollosSeleccionadosAlCarrito(inv, precio, [rollo])
                              toast.success(
                                `Rollo ${tieneCodigo ? rollo.codigoTienda : rollo.etiqueta} agregado al carrito.`
                              )
                            }}
                          >
                            <Icon name="plus" size={15} /> Agregar al carrito
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <div className="pos-card-sinprecio">Sin precio asignado en esta sucursal</div>
                    )}
                  </div>
                )
              })}
              {rollosPorCodigo.length === 0 ? (
                <EmptyState
                  icon="boxes"
                  title={
                    textoCodigoBuscado
                      ? `Sin rollo con código ${textoCodigoBuscado}`
                      : 'Sin rollos cerrados para mostrar'
                  }
                  description={
                    textoCodigoBuscado
                      ? 'La coincidencia es por prefijo: buscar T1 muestra T1, T10… Revise el código o pulse Limpiar.'
                      : 'Escriba el código del rollo (ej. T1) o ajuste los filtros.'
                  }
                />
              ) : null}
            </div>
          ) : (
          <div className="pos-grid" style={{ maxHeight: '68vh', overflowY: 'auto', paddingRight: 4 }}>
            {filtered.map((inv) => {
              const precio = precios.get(`${inv.proveedorId}|${inv.telaId}`)
              const abiertos = (inv.rollosAbiertos || []).filter(
                (r) => r.estado === 'ABIERTO' && metrosDisponiblesDe(r) > 0
              )
              const metrosDisp = redondearArriba2(
                abiertos.reduce((a, r) => a + metrosDisponiblesDe(r), 0)
              )
              const cerradosDetalle = inv.rollosCerradosDetalle || []
              const cerradosCount = Math.max(
                Number(inv.rollosCerrados) || 0,
                cerradosDetalle.length
              )
              const primerRolloCerrado = cerradosDetalle[0] || null
              const precioRolloMostrado = primerRolloCerrado
                ? calcularPrecioUnitarioRollo(precio, primerRolloCerrado, inv.metrajeEstandar)
                : redondearArriba2(precio?.precioRolloTotal || 0)
              const metrajeRolloMostrado = primerRolloCerrado?.metraje || inv.metrajeEstandar
              const tieneMayorista =
                precio &&
                Number(precio.metrosMinMayorista) >= 1 &&
                Number(precio.precioMetroMayoristaCorte) > 0

              return (
                <div key={inv.id} className="pos-card">
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <span
                      className="color-dot"
                      style={{ background: colorHex(inv.colorId), marginTop: 4 }}
                      aria-hidden="true"
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="pos-card-title">{inv.telaNombre}</div>
                      <div className="pos-card-sub">
                        {inv.proveedorNombre} · {inv.colorNombre}
                      </div>
                    </div>
                  </div>

                  {precio ? (
                    <>
                      <div className="pos-precio">
                        {formatBs(precioRolloMostrado)} Bs{' '}
                        <span className="pos-precio-sub">/ rollo {metrajeRolloMostrado} m</span>
                      </div>
                      <div className="pos-meta">
                        Metro (corte): {formatBs(redondearArriba2(precio.precioMetroMinorista))} Bs/m
                        {tieneMayorista
                          ? ` · Mayorista (≥${formatMetros(
                              precio.metrosMinMayorista
                            )} m): ${formatBs(redondearArriba2(precio.precioMetroMayoristaCorte))} Bs/m`
                          : ''}
                      </div>
                    </>
                  ) : (
                    <div className="pos-card-sinprecio">Sin precio asignado en esta sucursal</div>
                  )}

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="chip pos-stock-chip">
                      {cerradosCount} rollo(s) cerrado(s)
                    </span>
                    {abiertos.length > 0 ? (
                      <span className="chip pos-stock-chip">
                        {formatMetros(metrosDisp)} m abiertos
                      </span>
                    ) : null}
                  </div>

                  {(variables || []).length > 0 ? (
                    <div className="pos-vars">
                      {variables.map((v) => (
                        <label key={v.id} style={{ display: 'grid', gap: 3 }}>
                          <span className="pos-card-sub" style={{ fontWeight: 600 }}>
                            {v.nombre}
                          </span>
                          <select
                            className="select"
                            value={varsSeleccionadas[inv.id]?.[v.id] || ''}
                            onChange={(e) =>
                              setVarsSeleccionadas((prev) => ({
                                ...prev,
                                [inv.id]: { ...prev[inv.id], [v.id]: e.target.value },
                              }))
                            }
                            aria-label={`Variable ${v.nombre}`}
                          >
                            <option value="">— Seleccione —</option>
                            {(v.valores || []).map((val) => (
                              <option key={val.id ?? val} value={val.valor ?? val}>
                                {val.valor ?? val}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  ) : null}

                  {precio ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {cerradosCount > 0 && canVender ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => agregarRollos(inv)}
                        >
                          <Icon name="plus" size={15} /> Agregar rollo(s) cerrado(s)
                        </button>
                      ) : null}

                      {cerradosCount > 0 ? (
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => solicitarAbrirRollo(inv)}
                        >
                          <Icon name="layers" size={15} /> Abrir Rollo para metrear
                        </button>
                      ) : null}

                      {abiertos.length > 0 && canVender ? (
                        <div className="pos-vars">
                          {abiertos.length > 1 ? (
                            <select
                              className="select pos-rollo-select"
                              value={rolloPorProducto[inv.id] || abiertos[0].id}
                              onChange={(e) =>
                                setRolloPorProducto((prev) => ({
                                  ...prev,
                                  [inv.id]: e.target.value,
                                }))
                              }
                              aria-label="Rollo abierto"
                            >
                              {abiertos.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.origenNumeroRollo || 'Rollo'} ·{' '}
                                  {formatMetros(metrosDisponiblesDe(r))} m disp.
                                </option>
                              ))}
                            </select>
                          ) : null}
                          <div className="pos-metros-input">
                            <input
                              className="input"
                              inputMode="decimal"
                              placeholder={`Metros (máx ${formatMetros(
                                metrosDisponiblesDe(
                                  abiertos.length === 1
                                    ? abiertos[0]
                                    : (inv.rollosAbiertos || []).find(
                                        (r) => r.id === (rolloPorProducto[inv.id] || abiertos[0].id)
                                      ) || abiertos[0]
                                )
                              )})`}
                              value={metrosPorProducto[inv.id] || ''}
                              onChange={(e) =>
                                setMetrosPorProducto((prev) => ({
                                  ...prev,
                                  [inv.id]: e.target.value.replace(/[^\d.]/g, ''),
                                }))
                              }
                              aria-label="Metros a vender"
                            />
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => agregarMetros(inv)}
                            >
                              <Icon name="plus" size={15} /> Metrear
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled
                      title="Configure el precio de este producto para esta sucursal"
                    >
                      <Icon name="ban" size={15} /> Agregar al carrito (bloqueado)
                    </button>
                  )}
                </div>
              )
            })}
            </div>
          )}

          {filtered.length === 0 && !modoCodigoActivo ? (
            <EmptyState
              icon="boxes"
              title={hayFiltrosActivos ? 'Sin resultados' : 'Sin stock visible en esta sucursal'}
              description={
                hayFiltrosActivos
                  ? 'Ajuste los filtros o pulse Limpiar.'
                  : 'Los productos aparecen aquí cuando tienen rollos cerrados o metros disponibles (Traspasos → recibir, o Gestión de Rollos → abrir rollo).'
              }
            />
          ) : null}
        </div>

        <div className="pos-carrito">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="list" size={18} /> Carrito ({cart.length} ítem
            {cart.length === 1 ? '' : 's'})
          </h3>

          {cart.length === 0 ? (
            <p className="pos-card-sub" style={{ margin: 0 }}>
              Carrito mixto acumulable: puede combinar rollos cerrados y metros de distintos productos antes de cobrar.
            </p>
          ) : (
            cart.map((item, idx) => {
              const precioCfg = precios.get(`${item.proveedorId}|${item.telaId}`)
              const esTarifaMayorista =
                item.tipo === 'METROS' &&
                !item.precioEditadoManual &&
                precioCfg &&
                Number(precioCfg.metrosMinMayorista) >= 1 &&
                Number(precioCfg.precioMetroMayoristaCorte) > 0 &&
                Number(item.metros) >= Number(precioCfg.metrosMinMayorista)

              const rollosSel = Array.isArray(item.rollosSeleccionados)
                ? item.rollosSeleccionados
                : []
              const mostrarInfoRollos = infoAbiertaIdx === idx
              const subActual = subtotalItemPOS(item)

              return (
                <div
                  key={`${item.inventarioDocId}-${item.tipo}-${item.rolloId || 'cerrado'}-${idx}`}
                  className="pos-carrito-item"
                >
                  <div className="pos-carrito-item-top">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.88rem' }}>
                          {item.tipo === 'ROLLO_CERRADO'
                            ? `${item.cantidadRollos} rollo(s)`
                            : `${formatMetros(redondearArriba2(item.metros))} m`}{' '}
                          · {item.telaNombre}
                        </strong>
                        {item.tipo === 'ROLLO_CERRADO' ? (
                          <button
                            type="button"
                            className="pos-info-btn"
                            onClick={() =>
                              setInfoAbiertaIdx((prev) => (prev === idx ? null : idx))
                            }
                            aria-label="Ver información de los rollos a vender"
                            title="Ver información de los rollos seleccionados"
                          >
                            !
                          </button>
                        ) : null}
                      </div>
                      <div className="pos-card-sub">
                        {item.proveedorNombre} · {item.colorNombre}
                        {item.origenNumeroRollo ? ` · ${item.origenNumeroRollo}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => quitarItem(idx)}
                      aria-label="Quitar del carrito"
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>

                  {item.tipo === 'ROLLO_CERRADO' && mostrarInfoRollos ? (
                    <div className="pos-rollos-popover">
                      <div style={{ fontWeight: 700 }}>
                        Rollos a vender ({rollosSel.length || item.cantidadRollos}):
                      </div>
                      {rollosSel.length > 0 ? (
                        rollosSel.map((r, rIdx) => {
                          const metR = Number(r?.metraje) || 0
                          const precR =
                            metR > 0 && (Number(item.tarifaMetroRollo) || 0) > 0
                              ? redondearArriba2(metR * Number(item.tarifaMetroRollo))
                              : redondearArriba2(item.precioRolloTotal)
                          return (
                            <div key={r.id || rIdx} className="pos-rollos-popover-row">
                              <div>
                                <strong>{r.etiqueta || r.numeroRollo || `Rollo #${rIdx + 1}`}</strong>
                                {r.origenCodigo ? (
                                  <span className="pos-card-sub"> · {r.origenCodigo}</span>
                                ) : null}
                              </div>
                              <strong>
                                {metR > 0 ? `${formatMetros(metR)} m · ` : ''}
                                {formatBs(precR)} Bs
                              </strong>
                            </div>
                          )
                        })
                      ) : (
                        <div className="pos-card-sub">
                          {item.cantidadRollos} rollo(s) seleccionado(s) de {item.telaNombre}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {item.tipo === 'METROS' ? (
                    <div className="pos-edit-grid">
                      <div className="pos-edit-cell">
                        <label htmlFor={`cart-metros-${idx}`}>Metros (m)</label>
                        <input
                          id={`cart-metros-${idx}`}
                          className="input"
                          inputMode="decimal"
                          value={item.metrosInput ?? String(item.metros ?? '')}
                          onChange={(e) => actualizarMetrosItemCarrito(idx, e.target.value)}
                          aria-label={`Metros de ${item.telaNombre}`}
                        />
                      </div>
                      <div className="pos-edit-cell">
                        <label htmlFor={`cart-precio-m-${idx}`}>
                          Precio venta (Bs/m){esTarifaMayorista ? ' · Mayor' : ''}
                        </label>
                        <input
                          id={`cart-precio-m-${idx}`}
                          className="input"
                          inputMode="decimal"
                          value={item.precioMetroInput ?? String(item.precioMetro ?? '')}
                          onChange={(e) => actualizarPrecioMetroItemCarrito(idx, e.target.value)}
                          aria-label={`Precio por metro de ${item.telaNombre}`}
                        />
                      </div>
                    </div>
                  ) : null}

                  {item.tipo === 'ROLLO_CERRADO' ? (
                    <div className="pos-metros-input" style={{ flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => editarCantidadRollos(idx, -1)}
                        aria-label="Quitar un rollo"
                      >
                        −
                      </button>
                      <span style={{ fontWeight: 700, minWidth: 30, textAlign: 'center' }}>
                        {item.cantidadRollos}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => editarCantidadRollos(idx, 1)}
                        aria-label="Agregar un rollo"
                      >
                        +
                      </button>
                      <span className="pos-card-sub">
                        {(Number(item.tarifaMetroRollo) || 0) > 0 && rollosSel.length > 0
                          ? `(${rollosSel.map((r) => `${formatMetros(r.metraje)}m`).join(' + ')} × ${redondearArriba2(item.tarifaMetroRollo)} Bs/m)`
                          : `× ${formatBs(item.precioRolloTotal)} Bs/rollo`}
                      </span>
                    </div>
                  ) : null}

                  {item.variables?.some((v) => v.valor) ? (
                    <div className="pos-card-sub">
                      {item.variables
                        .filter((v) => v.valor)
                        .map((v) => `${v.etiqueta}: ${v.valor}`)
                        .join(' · ')}
                    </div>
                  ) : null}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span className="pos-card-sub">Subtotal</span>
                    {item.tipo === 'ROLLO_CERRADO' ? (
                      <div className="pos-inline-edit">
                        {editandoRolloIdx === idx ? (
                          <>
                            <input
                              className="input"
                              inputMode="decimal"
                              value={item.precioRolloInput ?? String(item.precioRolloTotal ?? '')}
                              onChange={(e) => actualizarPrecioRolloCarrito(idx, e.target.value)}
                              aria-label={`Precio por rollo de ${item.telaNombre}`}
                              autoFocus
                            />
                            <span className="pos-card-sub">Bs/rollo</span>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => setEditandoRolloIdx(null)}
                              aria-label="Listo"
                              title="Confirmar precio del rollo"
                            >
                              <Icon name="check" size={14} />
                            </button>
                          </>
                        ) : (
                          <>
                            <strong>{formatBs(subActual)} Bs</strong>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => setEditandoRolloIdx(idx)}
                              aria-label="Editar precio del rollo"
                              title="Editar precio por rollo"
                            >
                              <Icon name="pencil" size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <strong>{formatBs(subActual)} Bs</strong>
                    )}
                  </div>
                </div>
              )
            })
          )}

          <div className="pos-total">
            <span>TOTAL</span>
            <span>{formatBs(totalCarritoBs)} Bs</span>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={cart.length === 0 || !canVender || saving || abriendoCobro || Boolean(cobro)}
            onClick={abrirCobro}
          >
            {abriendoCobro ? <Spinner size={16} /> : <Icon name="coins" size={16} />} Cobrar
          </button>
        </div>
      </div>

      {/* Modal para elegir cuál o cuáles rollos cerrados vender cuando hay más de 1 */}
      <Modal
        open={Boolean(modalSeleccionRollos)}
        onClose={() => {
          setModalSeleccionRollos(null)
          setSelectedRolloIdsModal([])
        }}
        title="Seleccionar rollo(s) cerrado(s) a vender"
        size="md"
      >
        {modalSeleccionRollos ? (
          <form onSubmit={confirmarSeleccionRollosModal} className="form-grid" noValidate>
            <div className="span-2" style={{ fontSize: '0.88rem' }}>
              Producto: <strong>{modalSeleccionRollos.inv.proveedorNombre}</strong> ·{' '}
              <strong>{modalSeleccionRollos.inv.telaNombre}</strong> ·{' '}
              <strong>{modalSeleccionRollos.inv.colorNombre}</strong>
            </div>

            <div className="span-2 pos-meta">
              Marque uno o más rollos. El precio de cada rollo se ajusta a su metraje real.
            </div>

            <div
              className="span-2"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: 280,
                overflowY: 'auto',
              }}
            >
              {modalSeleccionRollos.rollosDisp.map((r) => {
                const checked = selectedRolloIdsModal.includes(String(r.id))
                const precioR = calcularPrecioUnitarioRollo(
                  modalSeleccionRollos.precio,
                  r,
                  modalSeleccionRollos.inv.metrajeEstandar
                )
                const tieneCodigo = Boolean(r.codigoTienda)
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleRolloEnModal(r.id)}
                    className={`pos-modal-rollo-item${checked ? ' is-selected' : ''} ${
                      tieneCodigo ? '' : 'rollo-sin-codigo'
                    }`}
                    aria-pressed={checked}
                  >
                    <div>
                      <div
                        style={{
                          fontWeight: checked ? 700 : 500,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        {checked ? '☑ ' : '☐ '}
                        {tieneCodigo ? (
                          <span className="chip-codigo-tienda">
                            <Icon name="tag" size={11} /> {r.codigoTienda}
                          </span>
                        ) : (
                          <span className="chip" style={{ background: '#ffe4e6', color: '#b91c1c' }}>
                            Sin código
                          </span>
                        )}
                        <span>{r.etiqueta}</span>
                      </div>
                      {r.referencia ? <div className="pos-meta">{r.referencia}</div> : null}
                    </div>
                    <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {formatBs(precioR)} Bs
                      </div>
                      <div className="pos-meta">
                        {Number(r.metraje) > 0 ? `${formatMetros(r.metraje)} m` : '—'}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="span-2 pos-cambio">
              <span>Rollos seleccionados: {selectedRolloIdsModal.length}</span>
              <strong>
                {formatBs(
                  redondearArriba2(
                    modalSeleccionRollos.rollosDisp
                      .filter((r) => selectedRolloIdsModal.includes(String(r.id)))
                      .reduce(
                        (acc, r) =>
                          acc +
                          calcularPrecioUnitarioRollo(
                            modalSeleccionRollos.precio,
                            r,
                            modalSeleccionRollos.inv.metrajeEstandar
                          ),
                        0
                      )
                  )
                )}{' '}
                Bs
              </strong>
            </div>

            <div className="modal-footer span-2">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setModalSeleccionRollos(null)
                  setSelectedRolloIdsModal([])
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={selectedRolloIdsModal.length === 0}
              >
                <Icon name="plus" size={16} /> Agregar {selectedRolloIdsModal.length} rollo(s) al
                carrito
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <div className="mt-4">
        <h3 style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="clock" size={18} /> Ventas de la jornada ({ventas.length})
        </h3>
        <div className="table-wrap pos-desktop-only">
          <table className="table" aria-label="Ventas de la jornada">
            <thead>
              <tr>
                <th>Código / Hora</th>
                <th>Ítems</th>
                <th>Total</th>
                <th>Pago</th>
                <th>Vendedor</th>
                <th>Estado</th>
                <th className="cell-actions">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {ventas.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon="inbox"
                      title="Aún no hay ventas en esta jornada"
                      description="Las ventas aparecerán aquí al cobrar en el POS."
                    />
                  </td>
                </tr>
              ) : (
                ventas.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <span className="cell-main">{v.codigo}</span>
                      <span className="cell-sub">{v.hora}</span>
                    </td>
                    <td>
                      {(v.items || []).map((i, k) => (
                        <div key={k} className="cell-sub">
                          {i.tipo === 'ROLLO_CERRADO'
                            ? `${i.cantidadRollos} rollo(s)`
                            : `${formatMetros(i.metros)} m`}{' '}
                          · {i.telaNombre}
                        </div>
                      ))}
                    </td>
                    <td>
                      <strong>{formatBs(v.totalBs ?? v.total)} Bs</strong>
                    </td>
                    <td>
                      <span className="cell-main">
                        {v.pagos?.modo === 'mixto'
                          ? 'Efectivo + QR'
                          : v.pagos?.modo === 'efectivo'
                            ? 'Efectivo'
                            : 'QR'}
                      </span>
                      <span className="cell-sub">
                        {(v.pagos?.cuentas || []).map((c) => c.nombre).join(', ') || ''}
                        {v.pagos?.cambioBs > 0
                          ? ` · cambio ${formatBs(v.pagos.cambioBs)}`
                          : ''}
                      </span>
                    </td>
                    <td>{v.vendedor?.usuarioNombre || '—'}</td>
                    <td>
                      {v.estado === ESTADO_VENTA.ANULADA ? (
                        <span className="pos-hist-badge-anulada">
                          <Icon name="ban" size={12} /> ANULADA
                        </span>
                      ) : (
                        <span className="badge badge-success">
                          <span className="dot" /> Completada
                        </span>
                      )}
                      {v.estado === ESTADO_VENTA.ANULADA ? (
                        <div className="cell-sub">{v.motivoAnulacion}</div>
                      ) : null}
                    </td>
                    <td className="cell-actions">
                      {v.estado === ESTADO_VENTA.COMPLETADA &&
                      canAnular &&
                      puedeAnularVenta(v, user.uid, isSuperAdmin, activeRoleRef?.roleId) ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => {
                            setAnulando(v)
                            setMotivoAnulacion('')
                            setErrorAnulacion('')
                          }}
                        >
                          <Icon name="ban" size={14} /> Anular
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="pos-mobile-only">
          {ventas.length === 0 ? (
            <EmptyState
              icon="inbox"
              title="Aún no hay ventas en esta jornada"
              description="Las ventas aparecerán aquí al cobrar en el POS."
            />
          ) : (
            ventas.map((v) => (
              <div key={v.id} className="pos-carrito-item">
                <div className="pos-carrito-item-top">
                  <strong>{v.codigo}</strong>
                  {v.estado === ESTADO_VENTA.ANULADA ? (
                    <span className="pos-hist-badge-anulada">
                      <Icon name="ban" size={12} /> ANULADA
                    </span>
                  ) : (
                    <span className="badge badge-success">
                      <span className="dot" /> Completada
                    </span>
                  )}
                </div>
                <div className="pos-card-sub">
                  {v.hora} · {v.vendedor?.usuarioNombre || '—'}
                </div>
                <strong>{formatBs(v.totalBs ?? v.total)} Bs</strong>
                {v.estado === ESTADO_VENTA.ANULADA ? (
                  <div className="pos-card-sub">Motivo: {v.motivoAnulacion}</div>
                ) : null}
                {v.estado === ESTADO_VENTA.COMPLETADA &&
                canAnular &&
                puedeAnularVenta(v, user.uid, isSuperAdmin, activeRoleRef?.roleId) ? (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft"
                      onClick={() => {
                        setAnulando(v)
                        setMotivoAnulacion('')
                        setErrorAnulacion('')
                      }}
                    >
                      <Icon name="ban" size={14} /> Anular
                    </button>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>

      <Modal
        open={Boolean(cobro)}
        onClose={() => {
          if (!saving) setCobro(null)
        }}
        title="Cobrar venta"
        size="md"
      >
        {cobro ? (
          <form onSubmit={confirmarVenta} className="form-grid" noValidate>
            <div className="pos-cambio span-2" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div>
                <span>TOTAL A COBRAR</span>
                {Math.abs(totalCobroEfectivo - totalCarritoBs) >= 0.01 ? (
                  <div className="pos-card-sub" style={{ fontWeight: 400 }}>
                    Original: {formatBs(totalCarritoBs)} Bs (se prorrateará en los ítems)
                  </div>
                ) : null}
              </div>

              <div className="pos-inline-edit">
                {cobro.editandoTotal ? (
                  <>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={cobro.totalObjetivoInput}
                      onChange={(e) =>
                        setCobro({
                          ...cobro,
                          totalObjetivoInput: e.target.value.replace(/[^\d.]/g, ''),
                        })
                      }
                      aria-label="Total a cobrar ajustado"
                    />
                    <span>Bs</span>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setCobro({ ...cobro, editandoTotal: false })}
                      title="Listo"
                      aria-label="Listo"
                    >
                      <Icon name="check" size={14} />
                    </button>
                  </>
                ) : (
                  <>
                    <strong style={{ color: 'var(--primary)' }}>
                      {formatBs(totalCobroEfectivo)} Bs
                    </strong>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setCobro({ ...cobro, editandoTotal: true })}
                      title="Editar total a cobrar (prorratear)"
                      aria-label="Editar total a cobrar"
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>

            <Field
              label="Efectivo recibido (Bs)"
              hint="Puede superar el total: el cambio se calcula automáticamente."
              className="span-2"
            >
              <div className="pos-efectivo-row">
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={cobro.efectivoRecibido}
                  onChange={(e) =>
                    setCobro({ ...cobro, efectivoRecibido: e.target.value.replace(/[^\d.]/g, '') })
                  }
                  aria-label="Efectivo recibido"
                  autoFocus
                />
                <div className="pos-monto-acciones">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={completarEfectivoConFaltante}
                    title="Completar efectivo con el faltante del total"
                    aria-label="Completar efectivo con el faltante"
                  >
                    <Icon name="check" size={14} />
                    <span className="pos-btn-label">Todo</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={limpiarEfectivo}
                    disabled={!cobro.efectivoRecibido}
                    title="Limpiar monto de efectivo"
                    aria-label="Limpiar monto de efectivo"
                  >
                    <Icon name="refresh" size={14} />
                    <span className="pos-btn-label">Limpiar</span>
                  </button>
                </div>
              </div>
            </Field>

            <div className="arqueo-grupo-titulo span-2">
              Cuentas QR / Banco
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() =>
                  setCobro({
                    ...cobro,
                    cuentas: [...cobro.cuentas, { id: `qr_${Date.now()}`, nombre: '', monto: 0 }],
                  })
                }
              >
                <Icon name="plus" size={14} /> Agregar QR
              </button>
            </div>
            {cobro.cuentas.map((c) => (
              <div key={c.id} className="pos-cobro-linea span-2">
                <input
                  className="input"
                  placeholder="Ej: Zaz, Yape, BNB…"
                  value={c.nombre}
                  onChange={(e) =>
                    setCobro({
                      ...cobro,
                      cuentas: cobro.cuentas.map((x) =>
                        x.id === c.id ? { ...x, nombre: e.target.value } : x
                      ),
                    })
                  }
                  aria-label="Nombre de la cuenta QR"
                />
                <div className="pos-cobro-qr-monto-wrap">
                  <input
                    className="input"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={c.monto || ''}
                    onChange={(e) =>
                      setCobro({
                        ...cobro,
                        cuentas: cobro.cuentas.map((x) =>
                          x.id === c.id
                            ? { ...x, monto: e.target.value.replace(/[^\d.]/g, '') }
                            : x
                        ),
                      })
                    }
                    aria-label="Monto QR"
                  />
                  <div className="pos-monto-acciones">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => completarQRConFaltante(c.id)}
                      title="Completar QR con el faltante del total"
                      aria-label="Completar QR con el faltante"
                    >
                      <Icon name="check" size={14} />
                      <span className="pos-btn-label">Todo</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => limpiarMontoQR(c.id)}
                      disabled={!(Number(c.monto) > 0 || String(c.monto || '').length > 0)}
                      title="Limpiar monto QR"
                      aria-label="Limpiar monto QR"
                    >
                      <Icon name="refresh" size={14} />
                      <span className="pos-btn-label">Limpiar</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() =>
                    setCobro({ ...cobro, cuentas: cobro.cuentas.filter((x) => x.id !== c.id) })
                  }
                  aria-label="Quitar cuenta QR"
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            ))}

            <div className="pos-cambio span-2">
              <span>Cambio a devolver</span>
              <strong>{formatBs(cambio)} Bs</strong>
            </div>
            {!cobroValido ? (
              <div className="alert alert-warning span-2">
                <Icon name="alert" size={15} /> El efectivo más los QR debe cubrir el total (
                {formatBs(totalCobroEfectivo)} Bs).
              </div>
            ) : null}

            <div className="modal-footer span-2">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setCobro(null)}
                disabled={saving}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || !cobroValido}
                aria-busy={saving}
              >
                {saving ? <Spinner size={16} /> : <Icon name="check" size={16} />} Confirmar venta
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {abrirRollo ? (
        <AbrirRolloModal
          open
          envId={envId}
          modo="abrir"
          producto={abrirRollo}
          actor={actor}
          onClose={() => setAbrirRollo(null)}
          onDone={() => {
            setAbrirRollo(null)
            load()
          }}
        />
      ) : null}

      <Modal
        open={Boolean(anulando)}
        onClose={() => {
          if (!saving) setAnulando(null)
        }}
        title={`Anular venta ${anulando?.codigo || ''}`}
        size="md"
      >
        <form onSubmit={confirmarAnulacion} className="form-grid" noValidate>
          <div className="alert alert-warning span-2">
            <Icon name="alert" size={15} />
            <span>
              La venta <strong>NUNCA se elimina</strong>: cambia a estado <strong>ANULADA</strong>{' '}
              (con su usuario, fecha/hora y motivo), devuelve automáticamente el stock (rollos
              cerrados o metros al rollo abierto) y resta el monto del arqueo teórico de la caja.
            </span>
          </div>
          <Field
            label="Motivo de la anulación"
            required
            hint="Mínimo 5 caracteres."
            className="span-2"
          >
            <textarea
              className="textarea"
              rows={3}
              value={motivoAnulacion}
              onChange={(e) => setMotivoAnulacion(e.target.value)}
              placeholder="Ej: cliente se arrepintió, error de precio…"
              autoFocus
            />
          </Field>
          {errorAnulacion ? (
            <div className="alert alert-error span-2">
              <Icon name="alert" size={15} /> {errorAnulacion}
            </div>
          ) : null}
          <div className="modal-footer span-2">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setAnulando(null)}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              disabled={saving}
              aria-busy={saving}
            >
              {saving ? <Spinner size={16} /> : <Icon name="ban" size={16} />} Anular venta
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: ventas guardadas SIN CONEXIÓN (clase nueva ventasOfflineService) */}
      <Modal open={colaVisible} onClose={() => setColaVisible(false)} title="Ventas sin conexión (cola local del equipo)" size="lg">
        <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={async () => {
              await sincronizarAhora()
              refrescarCola()
            }}
            disabled={sincronizando || pendientes === 0}
          >
            <Icon name="refresh" size={14} /> {sincronizando ? "Sincronizando…" : `Enviar ${pendientes} pendiente(s) ahora`}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={refrescarCola}>
            <Icon name="history" size={14} /> Refrescar lista
          </button>
        </div>

        {colaRegistros.length === 0 ? (
          <EmptyState
            icon="check-circle"
            title="Nada pendiente"
            description="No hay ventas guardadas sin conexión en este equipo."
          />
        ) : (
          <div className="table-wrap table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Código provisional</th>
                  <th>Guardada</th>
                  <th>Estado</th>
                  <th className="num">Ítems</th>
                  <th>Detalle</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {colaRegistros.map((registro) => (
                  <tr key={registro.idLocal}>
                    <td>
                      <strong>{registro.codigoProvisional}</strong>
                      <div className="cell-sub">Fecha operativa: {registro.fechaOperativa}</div>
                    </td>
                    <td>{new Date(registro.creadoEn).toLocaleString("es-BO")}</td>
                    <td>
                      <span className={`badge ${registro.estado === "PENDIENTE" ? "badge-warning" : "badge-danger"}`}>
                        {registro.estado === "PENDIENTE" ? "Por enviar" : "Con error"}
                      </span>
                    </td>
                    <td className="num">{registro.payload?.items?.length || 0}</td>
                    <td className="cell-sub">
                      {registro.error
                        ? registro.error
                        : `Total aprox: ${formatBs(registro.payload?.total || 0)} Bs`}
                    </td>
                    <td className="cell-actions">
                      {registro.estado === "ERROR" ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            reintentarRegistro(envId, registro.idLocal)
                            refrescarCola()
                          }}
                        >
                          Reintentar
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-danger-soft btn-sm"
                        onClick={() => {
                          if (
                            window.confirm(
                              "¿Quitar esta venta de la cola local? La venta NO fue registrada en el sistema."
                            )
                          ) {
                            eliminarRegistroCola(envId, registro.idLocal)
                            refrescarCola()
                          }
                        }}
                      >
                        Quitar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="alert alert-info" style={{ marginTop: 12 }}>
          <Icon name="info" size={15} />
          <span>
            Estas ventas se guardaron cuando no había internet. Al reconectar se envían
            automáticamente EN ORDEN con el registro normal (stock, caja e inventario).
            Use «Quitar» solo si la venta se tomó sin conexión por error y no corresponde registrarla.
          </span>
        </div>
      </Modal>
    </div>
  )
}