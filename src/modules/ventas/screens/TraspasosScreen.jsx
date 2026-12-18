// ============================================================================
// TRASPASOS DE INVENTARIO — Módulo Ventas (ventas_traspasos)
// ============================================================================

import { Fragment, useEffect, useMemo, useState } from 'react'
// CLASE NUEVA (notificacionesNavegacionService): la campana llega aquí con ?traspaso=<id>
import { useSearchParams } from 'react-router-dom'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listWhere } from '../../../shared/services/firestoreService'
import {
  TEXTIL_COLS,
  actorFromSession,
  listarTextil,
  listarUsuariosDeEmpresa,
  normalizeResponsable,
  responsableNombre,
  hoyISO,
  horaActual,
} from '../../../shared/services/textilService'
import {
  ESTADO_TRASPASO,
  ETIQUETA_ESTADO_TRASPASO,
  listarTraspasos,
  listarStockCentral,
  calcularComprometidosPendientes,
  crearTraspaso,
  actualizarTraspaso,
  eliminarTraspaso,
  enviarTraspaso,
  recibirTraspaso,
  crearAjusteTraspaso,
  devolverTraspasoEnTransito,
} from '../../../shared/services/ventas/traspasosService'
import { formatMetros, redondearMetros } from '../../../shared/services/ventas/arqueo'

const MODULE_KEY = 'ventas_traspasos'
const ETIQUETA_ORIGEN_CENTRAL = 'Almacén Central'

const normalizarTexto = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

const cargarSucursales = async (envId, companyId) => {
  const docs = await listWhere(envId, 'branches', [['companyId', '=', companyId]])
  return docs
    .filter((b) => !b.deleted && b.enabled !== false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'))
}

const idCorto = (id) => `#${String(id || '').slice(0, 6)}`

const fmtMonto = (n) =>
  (Number(n) || 0).toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const resolverCodigoColorProveedor = (relaciones = [], proveedorId, telaId, colorId) => {
  const pId = String(proveedorId ?? '').trim()
  const tId = String(telaId ?? '').trim()
  const cId = String(colorId ?? '').trim()
  if (!pId || !tId || !cId || !Array.isArray(relaciones)) return ''
  const match = relaciones.find(
    (rel) =>
      rel &&
      !rel.deleted &&
      rel.enabled !== false &&
      String(rel.proveedorId ?? '').trim() === pId &&
      String(rel.telaId ?? '').trim() === tId &&
      String(rel.colorId ?? '').trim() === cId
  )
  return String(match?.codigoProveedor ?? '').trim()
}

function limpiarNumeroRollo(valor = '') {
  return String(valor || '')
    .trim()
    .replace(/^r[-_\s#]*/i, '')
    .trim()
}

function separarPrefijoYNumeroRollo(codigoTienda = '', numeroRollo = '', prefijoGuardado = '') {
  const cod = String(codigoTienda || '').trim()
  const prefDirecto = String(prefijoGuardado || '').trim()
  const numLimpio = limpiarNumeroRollo(numeroRollo)

  // Prioridad #1: usar codigoTienda exacto (ej. "T3" -> prefijo "T", numero "3")
  if (cod) {
    const match = cod.match(/^([A-Za-zÁÉÍÓÚÑáéíóúñ]+)[-_\s#]*(?:r[-_\s#]*)?(\d+.*)$/i)
    if (match) {
      return {
        prefijo: match[1],
        numero: limpiarNumeroRollo(match[2]),
      }
    }
    return {
      prefijo: cod,
      numero: numLimpio,
    }
  }

  // Fallback si no hay codigoTienda
  if (prefDirecto && numLimpio) {
    return { prefijo: prefDirecto, numero: numLimpio }
  }

  if (numLimpio) {
    const matchNum = numLimpio.match(/^([A-Za-z]+)[-_\s#]*(\d+.*)$/)
    if (matchNum) {
      return {
        prefijo: prefDirecto || matchNum[1],
        numero: limpiarNumeroRollo(matchNum[2]),
      }
    }
  }

  return { prefijo: prefDirecto, numero: numLimpio }
}

function EtiquetaCodigoRollo({
  codigoColor = '',
  prefijo = '',
  numeroRollo = '',
  agrupado = false,
}) {
  const codColorTxt = String(codigoColor || '').trim() || 'SIN-COD'
  const prefTxt = String(prefijo || '').trim() || 'SIN-PRE'
  const numTxt = limpiarNumeroRollo(numeroRollo)
  const codigoRollo = agrupado || !numTxt ? prefTxt : `${prefTxt}${numTxt}`

  return (
    <span
      className="trs-cod-pair"
      title={
        agrupado
          ? 'Agrupado: (código de color)(prefijo)'
          : 'Individual: (código de color)(código de tienda)'
      }
    >
      <span className="trs-cod-grupo">
        (<span className="trs-cod-color">{codColorTxt}</span>)
      </span>
      <span className="trs-cod-grupo">
        (<span className="trs-cod-rollo">{codigoRollo}</span>)
      </span>
    </span>
  )
}

const esEditableAntesDeEnvio = (t) => {
  const est = String(t?.estado || '').toUpperCase()
  return (
    Boolean(t) &&
    (est === String(ESTADO_TRASPASO.PENDIENTE_ENVIO || 'PENDIENTE_ENVIO').toUpperCase() ||
      est === 'BORRADOR')
  )
}

const esEstadoCerrado = (t) => {
  const est = String(t?.estado || '').toUpperCase()
  return ['RECIBIDO', 'FINALIZADO', 'CERRADO', 'DEVUELTO', 'ANULADO'].includes(est)
}

const esTraspasoAutomatico = (t) => {
  if (!t) return false
  if (t.esTraspasoAutomatico === true || t.automatico === true) return true
  if (String(t.origenOperacion || '').toUpperCase() === 'ENTRADA_DIRECTA') return true
  const obsInicial = String(t.historial?.[0]?.observacion || '').toLowerCase()
  return obsInicial.includes('traspaso automático desde entrada directa')
}

const esIngresoDirectoStock = (s) =>
  String(s?.codigoEnvio || '').toUpperCase() === 'DIRECTO-BOLIVIA' ||
  String(s?.presupuestoCodigo || '').toLowerCase().includes('entrada directa')

function extraerAlturaDeTexto(texto = '') {
  const m = String(texto || '').match(/altura\s*:\s*([^·()]+)/i)
  return m ? `Altura: ${m[1].trim()}` : ''
}

function quitarAlturaDeTexto(texto = '') {
  return String(texto || '')
    .replace(/(?:^|\s*·\s*)altura\s*:\s*[^·()]+/gi, '')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim()
}

function formatearDetalleRolloEnumerado(p, indexOrden) {
  const metrosRollo = formatMetros(p.metrajePorRollo)
  const partes = [`METROS : ${metrosRollo} m`]
  if (p.codigoTienda) partes.push(`Tienda: ${p.codigoTienda}`)
  if (p.numeroRollo) partes.push(`Rollo ${p.numeroRollo}`)
  const cfgSinAltura = quitarAlturaDeTexto(p.extra || p.configuracion || '')
    .replace(/\bROLLO\s+(CERRADO|ABIERTO)\b\s*·?\s*/gi, '')
    .trim()
  if (cfgSinAltura) partes.push(cfgSinAltura)
  if (p.esIngresoDirecto && !cfgSinAltura.toLowerCase().includes('ingreso directo')) {
    partes.push('Ingreso directo')
  }
  return `${indexOrden}. ${partes.join(' · ')}`
}

function filtrarRolesDeSucursal(roleOptions = [], branchId, branchName) {
  if (!branchId) return roleOptions
  const bIdNorm = String(branchId)
  const bNameNorm = normalizarTexto(branchName)

  return (roleOptions || []).filter((opt) => {
    if (!opt) return false
    const rolBranchId =
      opt.branchId ?? opt.sucursalId ?? opt.branch?.id ?? opt.sucursal?.id ?? null
    const rolBranches = Array.isArray(opt.branchIds)
      ? opt.branchIds.map(String)
      : Array.isArray(opt.branches)
      ? opt.branches.map((b) => String(b?.id ?? b))
      : null

    if (rolBranchId !== null && rolBranchId !== undefined && String(rolBranchId) !== '') {
      if (String(rolBranchId) !== bIdNorm) return false
    }

    if (Array.isArray(rolBranches) && rolBranches.length > 0) {
      if (!rolBranches.includes(bIdNorm)) return false
    }

    const etiqueta = normalizarTexto(opt.label || opt.name || '')
    if (etiqueta.includes('sucursal ') && bNameNorm && !etiqueta.includes(bNameNorm)) {
      return false
    }

    return true
  })
}

function esCreadorDelRegistro(t, user, actor) {
  if (!t) return false
  const creador = t.creadoPor || t.createdBy || null
  const posiblesIds = new Set(
    [user?.uid, user?.id, actor?.usuarioId, creador?.usuarioId, creador?.uid, creador?.id]
      .filter(Boolean)
      .map(String)
  )
  const creadorId = creador?.usuarioId ?? creador?.uid ?? creador?.id ?? t.creadoPorId ?? null
  if (creadorId && posiblesIds.has(String(creadorId))) return true

  const emailsSesion = new Set(
    [user?.email, actor?.email, actor?.usuarioEmail].filter(Boolean).map(normalizarTexto)
  )
  const emailCreador = normalizarTexto(creador?.email || t.creadoPorEmail || '')
  if (emailCreador && emailsSesion.has(emailCreador)) return true

  const nombresSesion = new Set(
    [
      user?.fullName,
      user?.displayName,
      user?.username,
      actor?.usuarioNombre,
      actor?.usuarioUsername,
    ]
      .filter(Boolean)
      .map(normalizarTexto)
  )
  const nombreCreador = normalizarTexto(
    creador?.nombre || creador?.usuarioNombre || t.creadoPorNombre || ''
  )
  if (nombreCreador && nombresSesion.has(nombreCreador)) return true

  return false
}

function obtenerInfoCreador(t, actor) {
  const c = t?.creadoPor
  if (c && typeof c === 'object') {
    return {
      nombre: c.nombre || c.usuarioNombre || c.email || 'Usuario autenticado',
      rol: c.rol || c.roleName || '',
      fecha: c.fecha || t?.createdAtFecha || '',
      hora: c.hora || '',
    }
  }
  const histInicial = Array.isArray(t?.historial) && t.historial.length > 0 ? t.historial[0] : null
  return {
    nombre:
      t?.creadoPorNombre ||
      histInicial?.usuarioNombre ||
      actor?.usuarioNombre ||
      'Usuario autenticado',
    rol: t?.creadoPorRol || '',
    fecha: histInicial?.fecha || '',
    hora: histInicial?.hora || '',
  }
}

function obtenerInfoResponsable(t, actor) {
  const norm = normalizeResponsable(t?.responsable ?? t?.encargado)
  if (norm.nombre) {
    return {
      ...norm,
      nombre: norm.nombre,
    }
  }
  const creador = obtenerInfoCreador(t, actor)
  return {
    tipo: actor?.usuarioId ? 'usuario' : 'manual',
    usuarioId: actor?.usuarioId || null,
    nombre: creador.nombre,
  }
}

function formatearConfiguracionStockCentral(s, relaciones = [], unidades = []) {
  const cfgDirecta = String(s?.configuracion || '').trim()
  const partesVars = []

  const rel =
    s?.proveedorId && s?.telaId
      ? (relaciones || []).find(
          (item) =>
            !item?.deleted &&
            item?.enabled !== false &&
            String(item?.proveedorId ?? '') === String(s.proveedorId) &&
            String(item?.telaId ?? '') === String(s.telaId)
        )
      : null

  const instancias = Array.isArray(rel?.instanciasVariables) ? rel.instanciasVariables : []

  const agregarDesdeMapa = (mapa) => {
    if (!mapa || typeof mapa !== 'object') return
    for (const [instId, valRaw] of Object.entries(mapa)) {
      const valStr = String(valRaw ?? '').trim()
      if (!valStr) continue
      const inst = instancias.find((i) => String(i.instanciaId ?? i.id ?? '') === String(instId))
      const etiqueta = inst?.etiquetaInstancia || inst?.nombreBase || String(instId)
      const matchVal = (inst?.valores || []).find(
        (v) => String(v?.valor ?? '').trim() === valStr
      )
      const unidad = matchVal?.unidadId
        ? (unidades || []).find((u) => String(u?.id ?? '') === String(matchVal.unidadId))
        : null
      const textoVal = `${valStr}${unidad?.abreviatura ? ` ${unidad.abreviatura}` : ''}`.trim()
      const entrada = `${etiqueta}: ${textoVal}`
      if (!partesVars.includes(entrada)) {
        partesVars.push(entrada)
      }
    }
  }

  agregarDesdeMapa(s?.variablesGenerales)
  agregarDesdeMapa(s?.variablesOrdenables)

  if (cfgDirecta) {
    if (partesVars.length > 0) {
      const todasIncluidas = partesVars.every((p) =>
        cfgDirecta.toLowerCase().includes(p.toLowerCase())
      )
      if (!todasIncluidas) {
        return `${cfgDirecta} (${partesVars.join(' · ')})`
      }
    }
    return cfgDirecta
  }

  return partesVars.length > 0 ? partesVars.join(' · ') : ''
}

function BadgeTraspasoAutomatico({ traspaso }) {
  if (!esTraspasoAutomatico(traspaso)) return null
  const entradaCod = String(traspaso?.entradaDirectaCodigo || '').trim()
  return (
    <span className="badge badge-info">
      <Icon name="repeat" size={12} /> Traspaso automático
      {entradaCod ? ` · ${entradaCod}` : ''}
    </span>
  )
}

function EsferaColor({ nombre, hex }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <span
        className="color-dot"
        style={{ backgroundColor: hex || '#cbd5e1', flexShrink: 0 }}
        aria-hidden="true"
      />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {nombre || '—'}
      </span>
    </span>
  )
}

function TraspasosResponsivoStyles() {
  return (
    <style>{`
      .trs-screen,
      .trs-screen * {
        box-sizing: border-box;
      }

      .trs-screen {
        max-width: 100%;
        overflow-x: clip;
        padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
      }

      /* Códigos siempre visibles y con colores distinguibles */
      .trs-cod-pair {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        flex-wrap: wrap;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.78rem;
        font-weight: 800;
        line-height: 1.2;
      }
      .trs-cod-grupo {
        display: inline-flex;
        align-items: center;
        color: #334155;
      }
      .trs-cod-color {
        padding: 1px 6px;
        border-radius: 5px;
        background: #e0e7ff;
        color: #3730a3;
        border: 1px solid #a5b4fc;
      }
      .trs-cod-prefijo {
        padding: 1px 5px;
        border-radius: 5px 0 0 5px;
        background: #ffedd5;
        color: #9a3412;
        border: 1px solid #fdba74;
      }
      .trs-cod-rollo {
        padding: 1px 6px;
        border-radius: 5px;
        background: #ffedd5;
        color: #9a3412;
        border: 1px solid #fdba74;
      }
      .trs-cod-numero {
        padding: 1px 6px;
        border-radius: 0 5px 5px 0;
        background: #ccfbf1;
        color: #115e59;
        border: 1px solid #5eead4;
        border-left: none;
      }

      .trs-screen .input,
      .trs-screen .select,
      .trs-screen .textarea,
      .trs-screen .btn {
        touch-action: manipulation;
        scroll-margin-top: 84px;
      }

      .trs-desktop-only { display: block; }
      .trs-mobile-only { display: none; }

      .trs-top-navbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 8px 12px;
        margin-bottom: 12px;
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 12px;
        background: var(--surface-card, #ffffff);
      }

      .trs-nav-tabs {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .trs-nav-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 36px;
        padding: 7px 14px;
        border-radius: 9px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-muted, #475569);
        font-weight: 600;
        font-size: 0.88rem;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .trs-nav-btn:hover {
        background: var(--surface-2, #f1f5f9);
        color: var(--text-main, #0f172a);
      }

      .trs-nav-btn.is-active {
        background: var(--primary-soft, #eff6ff);
        border-color: var(--primary-color, #2563eb);
        color: var(--primary-color, #1d4ed8);
      }

      .trs-filter-bar {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        margin-bottom: 12px;
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 12px;
        background: var(--surface-card, #ffffff);
      }

      .trs-filter-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
        gap: 10px;
        align-items: center;
      }

      .trs-filter-bottom {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding-top: 8px;
        border-top: 1px dashed var(--border-color, #e2e8f0);
      }

      .trs-checkbox-label {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 0.86rem;
        font-weight: 600;
        color: var(--text-main, #0f172a);
        cursor: pointer;
        user-select: none;
        min-height: 32px;
      }

      .trs-checkbox-label input[type="checkbox"] {
        width: 17px;
        height: 17px;
        flex-shrink: 0;
        accent-color: var(--primary-color, #2563eb);
        cursor: pointer;
      }

      .trs-habilitar-abiertos-box {
        border: 1px solid #fde68a;
        background: #fffbeb;
        border-radius: 10px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .trs-responsable-box {
        border: 1px solid var(--border-color, #e2e8f0);
        background: var(--surface-2, #f8fafc);
        border-radius: 10px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .trs-responsable-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }

      .trs-responsable-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 10px;
        align-items: end;
      }

      .trs-meta-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
        gap: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--surface-card, #ffffff);
        border: 1px solid var(--border-color, #e2e8f0);
      }

      .trs-ajuste-corr {
        color: #dc2626;
        font-weight: 700;
      }

      .trs-tachado {
        text-decoration: line-through;
        color: var(--text-muted, #64748b);
      }

      .trs-ajuste-box {
        border: 1px solid #fecaca;
        background: #fef2f2;
        border-radius: 8px;
        padding: 8px 10px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .trs-estado-badge {
        display: inline-flex;
        align-items: center;
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 0.76rem;
        font-weight: 600;
        white-space: nowrap;
      }

      .trs-espera-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-height: 30px;
        padding: 4px 10px;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #f1f5f9;
        color: #64748b;
        font-size: 0.78rem;
        font-weight: 600;
        cursor: not-allowed;
        user-select: none;
        white-space: nowrap;
      }

      .trs-screen .table td.cell-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 6px;
        white-space: nowrap;
      }

      .trs-filtros-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        align-items: center;
      }

      .trs-vista-panel {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 12px;
        background: var(--surface-card, #ffffff);
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .trs-vista-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--border-color, #e2e8f0);
      }

      .trs-vista-form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
      }

      .trs-full {
        grid-column: 1 / -1;
      }

      .trs-ruta-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 10px 12px;
        border-radius: 8px;
        background: var(--surface-card, #ffffff);
        border: 1px solid var(--border-color, #cbd5e1);
      }

      .trs-ruta-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .trs-ruta-label {
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-muted, #64748b);
      }

      .trs-ruta-valor {
        font-weight: 700;
        font-size: 0.92rem;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .trs-conteo-box {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }

      .trs-conteo-box .input {
        width: 64px;
        min-width: 56px;
        height: 34px;
        padding: 4px 6px;
        text-align: center;
        font-weight: 700;
        font-size: 0.86rem;
      }

      .trs-color-grupos {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .trs-color-grupo {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        background: var(--surface-card, #ffffff);
        overflow: hidden;
      }

      .trs-color-header {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 12px;
        border: none;
        background: var(--surface-2, #f8fafc);
        cursor: pointer;
        text-align: left;
        touch-action: manipulation;
        transition: background 0.15s ease;
      }

      .trs-color-header:hover {
        background: #eef2f6;
      }

      .trs-color-header-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .trs-color-titulo {
        font-weight: 700;
        font-size: 0.92rem;
        color: var(--text-main, #0f172a);
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .trs-color-subtitulo {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
        margin-top: 2px;
      }

      .trs-color-header-right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }

      .trs-color-body {
        padding: 8px 10px;
        border-top: 1px solid var(--border-color, #e2e8f0);
        background: #ffffff;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .trs-subacordeon {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 8px;
        overflow: hidden;
        background: #ffffff;
      }

      .trs-subacordeon.is-abierto {
        border-color: #e8dcb5;
        background: #fffff0;
      }

      .trs-subacordeon-btn {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px;
        border: none;
        background: #f8fafc;
        color: var(--text-main, #0f172a);
        font-size: 0.82rem;
        font-weight: 700;
        cursor: pointer;
        text-align: left;
      }

      .trs-subacordeon.is-abierto .trs-subacordeon-btn {
        background: #faf6e4;
      }

      .trs-subacordeon-lista {
        display: flex;
        flex-direction: column;
      }

      .trs-rollo-orden {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 22px;
        height: 22px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--surface-2, #f1f5f9);
        color: var(--text-main, #0f172a);
        font-weight: 700;
        font-size: 0.75rem;
        flex-shrink: 0;
      }

      .trs-rollo-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1;
        overflow-wrap: anywhere;
      }

      .trs-stock-fila {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 8px 10px;
        border-top: 1px dashed var(--border-color, #e2e8f0);
        font-size: 0.85rem;
        background: #ffffff;
      }
      .trs-stock-fila:first-of-type { border-top: none; }

      .trs-stock-fila.is-rollo-abierto {
        background: #fffff0;
        border-top-color: #ece2c0;
      }

      .trs-cant {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
        flex-shrink: 0;
      }
      .trs-cant .input {
        width: 58px;
        min-width: 50px;
        height: 32px;
        padding: 3px 6px;
        text-align: center;
        font-weight: 700;
        font-size: 0.84rem;
      }

      .trs-totales-pie {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid var(--border-color, #cbd5e1);
        background: var(--surface-2, #f8fafc);
        font-size: 0.9rem;
      }

      .trs-total-bloque {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .trs-total-valor {
        font-weight: 800;
        color: var(--text-main, #0f172a);
        padding: 2px 8px;
        border-radius: 6px;
        background: #ffffff;
        border: 1px solid var(--border-color, #e2e8f0);
      }

      @media (max-width: 820px) {
        .trs-filtros-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 720px) {
        .trs-vista-panel {
          padding: 12px 10px;
          border-radius: 10px;
        }
        .trs-color-header {
          padding: 8px 10px;
          gap: 8px;
        }
        .trs-color-titulo {
          font-size: 0.88rem;
        }
        .trs-color-body {
          padding: 6px;
        }
        .trs-stock-fila {
          flex-direction: column;
          align-items: stretch;
          gap: 6px;
          padding: 8px;
        }
        .trs-rollo-info {
          width: 100%;
          font-size: 0.85rem;
          line-height: 1.35;
        }
        .trs-cant,
        .trs-conteo-box {
          justify-content: flex-end;
          gap: 4px;
          width: 100%;
        }
        .trs-cant .btn-sm,
        .trs-conteo-box .btn-sm {
          min-height: 32px;
          padding: 4px 8px;
          font-size: 0.78rem;
        }
        .trs-cant .input,
        .trs-conteo-box .input {
          width: 52px;
          min-width: 46px;
          height: 32px;
          font-size: 0.84rem;
        }
        .trs-top-navbar {
          flex-direction: column;
          align-items: stretch;
        }
        .trs-nav-tabs {
          display: grid;
          grid-template-columns: 1fr 1fr;
          width: 100%;
        }
        .trs-nav-btn {
          justify-content: center;
        }
        .trs-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .trs-screen .toolbar .search,
        .trs-screen .toolbar .select,
        .trs-screen .toolbar .btn {
          width: 100%;
        }
        .trs-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .trs-filtros-grid {
          grid-template-columns: 1fr;
        }
        .trs-vista-form-grid {
          grid-template-columns: 1fr;
        }
        .trs-desktop-only { display: none; }
        .trs-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      .trs-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 0.85rem;
      }
      .trs-mini-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .trs-mini-title { font-weight: 700; font-size: 0.92rem; }
      .trs-mini-sub { font-size: 0.8rem; color: var(--text-muted, #64748b); }

      .trs-detalle {
        background: var(--surface-2, #f8fafc);
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-size: 0.85rem;
        margin: 4px 0;
        overflow-wrap: anywhere;
      }
      .trs-detalle-title { font-weight: 700; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted, #64748b); }
      .trs-item-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 6px 0;
        border-top: 1px dashed var(--border-color, #e2e8f0);
      }
      .trs-item-row:first-of-type { border-top: none; }
      .trs-hist-row { display: flex; flex-direction: column; gap: 2px; padding: 4px 0; }
    `}</style>
  )
}

export default function TraspasosScreen() {
  const { envId } = useEnvironment()
  const {
    user,
    role,
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    activeBranch,
    branchOptions = [],
    roleOptions = [],
    activeRoleRef,
    setActiveRole,
    can,
  } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  const [activeTab, setActiveTab] = useState('traspasos')
  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [sucursales, setSucursales] = useState([])
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [data, setData] = useState(null)

  const [editorState, setEditorState] = useState(null)
  const [recepcionTraspaso, setRecepcionTraspaso] = useState(null)
  const [returnModal, setReturnModal] = useState(null)
  const [expandedId, setExpandedId] = useState(null)
  const [busy, setBusy] = useState(false)

  const [mostrarAutomaticas, setMostrarAutomaticas] = useState(false)
  const [filtroDireccion, setFiltroDireccion] = useState('todos_x')
  const [filtroDestinoYId, setFiltroDestinoYId] = useState('')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null

  const branch = isSuperAdmin
    ? sucursales.find((b) => b.id === selectedBranchId) || null
    : activeBranch
  const branchId = branch?.id || null
  const branchName = branch?.name || ''

  const actor = useMemo(() => actorFromSession(user, company), [user, company])

  const rolesDeSucursal = useMemo(
    () => filtrarRolesDeSucursal(roleOptions, branchId, branchName),
    [roleOptions, branchId, branchName]
  )

  const rolTextoNormalizado = useMemo(() => {
    return normalizarTexto(
      activeRoleRef?.label || activeRoleRef?.name || activeRoleRef?.key || role?.name || role?.id || ''
    )
  }, [activeRoleRef, role])

  const esRolConsulta = useMemo(() => {
    if (isSuperAdmin) return false
    return (
      rolTextoNormalizado.includes('consulta') ||
      rolTextoNormalizado.includes('lectura') ||
      rolTextoNormalizado.includes('viewer') ||
      rolTextoNormalizado.includes('solo lectura')
    )
  }, [isSuperAdmin, rolTextoNormalizado])

  const esAdminOSuperadmin = useMemo(() => {
    if (isSuperAdmin) return true
    return (
      rolTextoNormalizado.includes('superadmin') ||
      rolTextoNormalizado.includes('administrador') ||
      rolTextoNormalizado === 'admin'
    )
  }, [isSuperAdmin, rolTextoNormalizado])

  const esResponsableSucursal = useMemo(() => {
    if (esRolConsulta) return false
    return (
      rolTextoNormalizado.includes('responsable') ||
      rolTextoNormalizado.includes('encargado') ||
      rolTextoNormalizado.includes('jefe de sucursal') ||
      rolTextoNormalizado.includes('gerente de sucursal') ||
      rolTextoNormalizado.includes('sucursal')
    )
  }, [esRolConsulta, rolTextoNormalizado])

  const puedeRecibirPorRol = useMemo(() => {
    if (esRolConsulta) return false
    return esAdminOSuperadmin || esResponsableSucursal || Boolean(can(MODULE_KEY, 'edit'))
  }, [esRolConsulta, esAdminOSuperadmin, esResponsableSucursal, can])

  useEffect(() => {
    if (!branchId || rolesDeSucursal.length === 0 || !activeRoleRef?.key) return
    const pertenece = rolesDeSucursal.some((r) => String(r.key) === String(activeRoleRef.key))
    if (!pertenece && typeof setActiveRole === 'function') {
      setActiveRole(rolesDeSucursal[0].key)
    }
  }, [branchId, rolesDeSucursal, activeRoleRef, setActiveRole])

  const canView = Boolean(isSuperAdmin || can(MODULE_KEY, 'view') || esRolConsulta)
  const canCreate = Boolean(!esRolConsulta && (isSuperAdmin || can(MODULE_KEY, 'create')))
  const canEdit = Boolean(!esRolConsulta && (isSuperAdmin || can(MODULE_KEY, 'edit')))
  const canDeletePerm = Boolean(!esRolConsulta && (isSuperAdmin || can(MODULE_KEY, 'delete') || canEdit))

  const puedeEliminarTraspaso = (t) => {
    if (esRolConsulta || !esEditableAntesDeEnvio(t)) return false
    if (esAdminOSuperadmin) return true
    return canDeletePerm && esCreadorDelRegistro(t, user, actor)
  }

  const esSucursalDestino = (t) =>
    Boolean(branchId) && String(t?.destinoId ?? '') === String(branchId)

  const puedeRecibirTraspaso = (t) =>
    Boolean(t) &&
    t.estado === ESTADO_TRASPASO.EN_TRANSITO &&
    esSucursalDestino(t) &&
    puedeRecibirPorRol

  useEffect(() => {
    setSelectedCompanyId('')
    setSelectedBranchId('')
    setSucursales([])
    setExpandedId(null)
    setEditorState(null)
    setRecepcionTraspaso(null)
    setReturnModal(null)
    setMostrarAutomaticas(false)
    setFiltroDireccion('todos_x')
    setFiltroDestinoYId('')
    setActiveTab('traspasos')
  }, [envId])

  useEffect(() => {
    setSelectedBranchId('')
    setExpandedId(null)
    setEditorState(null)
    setRecepcionTraspaso(null)
    setReturnModal(null)
    setFiltroDireccion('todos_x')
    setFiltroDestinoYId('')
    if (isSuperAdmin && companyId) {
      cargarSucursales(envId, companyId)
        .then(setSucursales)
        .catch(() => setSucursales([]))
    } else if (!companyId) {
      setSucursales([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, isSuperAdmin])

  useEffect(() => {
    setExpandedId(null)
    setEditorState(null)
    setRecepcionTraspaso(null)
    setReturnModal(null)
    setFiltroDireccion('todos_x')
    setFiltroDestinoYId('')
  }, [branchId])

  const load = async () => {
    if (!companyId || !branchId) {
      setData(null)
      return
    }
    try {
      const [traspasos, colores, relaciones, unidades, provTelaColor, sucursalesLista] =
        await Promise.all([
          listarTraspasos(envId, companyId),
          listarTextil(envId, TEXTIL_COLS.colores, companyId).catch(() => []),
          listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId).catch(() => []),
          listarTextil(envId, TEXTIL_COLS.unidades, companyId).catch(() => []),
          listarTextil(envId, TEXTIL_COLS.provTelaColor, companyId).catch(() => []),
          isSuperAdmin
            ? Promise.resolve(sucursales)
            : cargarSucursales(envId, companyId).catch(() => branchOptions),
        ])
      const colorHexMap = {}
      for (const c of colores || []) {
        if (c?.id != null) {
          colorHexMap[String(c.id)] = c.hex || '#cbd5e1'
        }
      }
      setData({
        traspasos,
        colorHexMap,
        relaciones,
        unidades,
        provTelaColor,
        sucursalesCatalogo: sucursalesLista?.length ? sucursalesLista : sucursales,
      })
    } catch (e) {
      setData({
        traspasos: [],
        colorHexMap: {},
        relaciones: [],
        unidades: [],
        provTelaColor: [],
        sucursalesCatalogo: [],
      })
      toast.error(e.message || 'No se pudo cargar los traspasos.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId])

  const traspasoDesdeUrl = searchParams.get('traspaso')

  useEffect(() => {
    if (!traspasoDesdeUrl || !data || !branchId) return

    const encontrado = (data.traspasos || []).find(
      (t) => String(t.id) === String(traspasoDesdeUrl)
    )

    setSearchParams({}, { replace: true })

    if (!encontrado) {
      toast.warning('Esa solicitud de traspaso no está disponible en esta sucursal.')
      return
    }

    setActiveTab('traspasos')
    setFiltroDireccion('todos_x')
    setFiltroDestinoYId('')
    if (esTraspasoAutomatico(encontrado)) setMostrarAutomaticas(true)
    setExpandedId(String(encontrado.id))

    const timer = window.setTimeout(() => {
      try {
        document
          .getElementById(`trs-fila-${encontrado.id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } catch {
        /* scroll no disponible */
      }
    }, 250)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traspasoDesdeUrl, data, branchId])

  const opcionesDestinoY = useMemo(() => {
    const base = data?.sucursalesCatalogo?.length ? data.sucursalesCatalogo : sucursales
    return (base || []).filter((s) => String(s.id) !== String(branchId))
  }, [data?.sucursalesCatalogo, sucursales, branchId])

  useEffect(() => {
    if (filtroDestinoYId && !opcionesDestinoY.some((s) => String(s.id) === String(filtroDestinoYId))) {
      setFiltroDestinoYId('')
    }
  }, [filtroDestinoYId, opcionesDestinoY])

  const traspasosFiltrados = useMemo(() => {
    const lista = data?.traspasos || []
    if (!branchId) return []

    const bId = String(branchId)
    const abiertoExternoId =
      editorState?.traspaso?.id || recepcionTraspaso?.id || returnModal?.traspaso?.id || null

    return lista.filter((t) => {
      if (abiertoExternoId && String(t.id) === String(abiertoExternoId)) {
        return true
      }
      if (!mostrarAutomaticas && esTraspasoAutomatico(t)) {
        return false
      }
      const esOrigenX = String(t.origenId ?? '') === bId
      const esDestinoX = String(t.destinoId ?? '') === bId
      if (!esOrigenX && !esDestinoX) {
        return false
      }
      if (filtroDireccion === 'enviados_x') {
        return esOrigenX
      }
      if (filtroDireccion === 'x_a_y') {
        if (!esOrigenX) return false
        if (filtroDestinoYId) {
          return String(t.destinoId ?? '') === String(filtroDestinoYId)
        }
        return true
      }
      return true
    })
  }, [
    data?.traspasos,
    branchId,
    mostrarAutomaticas,
    filtroDireccion,
    filtroDestinoYId,
    editorState,
    recepcionTraspaso,
    returnModal,
  ])

  const handleAbrirRecepcion = (t) => {
    if (!esSucursalDestino(t)) {
      toast.warning(
        `Solo se puede recibir este traspaso desde la sucursal de destino (${t.destinoNombre || 'destino'}). Actualmente está en ${branchName}.`
      )
      return
    }
    if (!puedeRecibirPorRol) {
      toast.warning(
        'Solo un Administrador o Responsable de sucursal puede recibir traspasos.'
      )
      return
    }
    setRecepcionTraspaso(t)
  }

  const handleEnviar = async (t) => {
    if (esRolConsulta || !canEdit) {
      toast.warning('Su rol actual no permite enviar traspasos.')
      return
    }
    if (!esEditableAntesDeEnvio(t)) {
      toast.warning('Solo se pueden enviar traspasos en estado Pendiente de envío.')
      return
    }
    const ok = await confirm({
      title: 'Confirmar envío definitivo',
      message: `¿Enviar el traspaso ${t.codigo} desde ${t.origenNombre} hacia ${t.destinoNombre}? Se descontará stock de Stock actual en el origen (${t.origenNombre}), se bloqueará mientras esté En tránsito y se validará que ningún otro traspaso haya tomado esos rollos.`,
      type: 'warning',
      confirmText: 'Confirmar y enviar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setBusy(true)
    try {
      await enviarTraspaso(envId, t, actor)
      toast.success(`Traspaso ${t.codigo} enviado: rollos bloqueados y descontados de ${t.origenNombre}.`)
      await load()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  const handleEliminar = async (t) => {
    if (!puedeEliminarTraspaso(t)) {
      toast.warning('Solo puede eliminar traspasos pendientes el creador del registro o un Administrador/Superadmin.')
      return
    }
    if (!esEditableAntesDeEnvio(t)) {
      toast.warning('Solo se puede eliminar un traspaso que esté en Pendiente de envío.')
      return
    }
    const ok = await confirm({
      title: 'Eliminar traspaso pendiente',
      message: `¿Eliminar el traspaso ${t.codigo || idCorto(t.id)} (${t.origenNombre} → ${t.destinoNombre})? Esta acción eliminará el traspaso pendiente antes de enviarse.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setBusy(true)
    try {
      await eliminarTraspaso(envId, t.id, actor)
      if (expandedId === t.id) setExpandedId(null)
      toast.success(`Traspaso ${t.codigo || ''} eliminado.`)
      await load()
    } catch (e) {
      toast.error(e.message || 'No se pudo eliminar el traspaso.')
    } finally {
      setBusy(false)
    }
  }

  const resumenItems = (t) => {
    const items = t.items || []
    const cerrados = items
      .filter((i) => i.tipo === 'ROLLO_CERRADO')
      .reduce((a, i) => a + (Number(i.cantidadRollos) || 0), 0)
    const abiertos = items
      .filter((i) => i.tipo === 'ROLLO_ABIERTO')
      .reduce((a, i) => a + (Number(i.cantidadRollos) || 1), 0)
    const totalRollos = cerrados + abiertos
    const partes = [`${cerrados} rollo(s) cerrado(s)`]
    if (abiertos > 0) {
      partes.push(`${abiertos} abierto(s)`)
    }
    return `(${partes.join(' y ')}). total ${totalRollos} rollos`
  }

  const colorHexDe = (item) =>
    item?.colorHex ||
    item?.hex ||
    data?.colorHexMap?.[String(item?.colorId || '')] ||
    '#cbd5e1'

  const codigoColorDe = (item) =>
    String(item?.codigoColorProveedor || item?.codigoColor || '').trim() ||
    resolverCodigoColorProveedor(
      data?.provTelaColor || [],
      item?.proveedorId,
      item?.telaId,
      item?.colorId
    )

  const renderAccionesEnTransito = (t) => {
    const esDestino = esSucursalDestino(t)
    const puedeRecibir = puedeRecibirTraspaso(t)

    if (esDestino && puedeRecibir) {
      return (
        <>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => handleAbrirRecepcion(t)}
            disabled={busy}
          >
            <Icon name="inbox" size={14} /> Recibir
          </button>
          <button
            type="button"
            className="btn btn-sm btn-warning-soft"
            onClick={() => setReturnModal({ traspaso: t })}
            disabled={busy}
            title="Devolver mercadería en tránsito a origen (registra responsable y motivo)"
          >
            <Icon name="rotate-ccw" size={14} /> Devolver
          </button>
        </>
      )
    }

    const tooltipEspera = !esDestino
      ? `En espera de recepción en ${t.destinoNombre || 'sucursal destino'}`
      : 'Solo Administrador o Responsable de sucursal puede recibir este traspaso'

    return (
      <span
        className="trs-espera-badge"
        aria-disabled="true"
        title={tooltipEspera}
      >
        <Icon name="clock" size={13} /> En espera
      </span>
    )
  }

  const renderDetalleTraspaso = (t) => {
    const ajustesDeTraspaso = Array.isArray(t.ajustes) ? t.ajustes : []
    const creadorInfo = obtenerInfoCreador(t, actor)
    const responsableInfo = obtenerInfoResponsable(t, actor)
    const difiereResponsable =
      responsableInfo.nombre &&
      creadorInfo.nombre &&
      normalizarTexto(responsableInfo.nombre) !== normalizarTexto(creadorInfo.nombre)

    return (
      <div className="trs-detalle">
        {esEstadoCerrado(t) ? (
          <div className="alert alert-info" style={{ margin: 0 }}>
            <Icon name="lock" size={15} />
            <span>
              Registro en estado <strong>{ETIQUETA_ESTADO_TRASPASO[t.estado] || t.estado}</strong>
              {t.codigoTrans ? (
                <>
                  {' '}
                  · Código en Stock actual: <strong>{t.codigoTrans}</strong>
                </>
              ) : null}
              .
            </span>
          </div>
        ) : null}

        {t.estado === ESTADO_TRASPASO.EN_TRANSITO && !esSucursalDestino(t) ? (
          <div className="alert alert-warning" style={{ margin: 0 }}>
            <Icon name="clock" size={15} />
            <span>
              Traspaso <strong>En espera</strong> en <strong>{branchName}</strong>: la recepción solo puede
              realizarse desde la sucursal de destino (<strong>{t.destinoNombre}</strong>) por un{' '}
              <strong>Administrador</strong> o <strong>Responsable de sucursal</strong>.
            </span>
          </div>
        ) : null}

        {esTraspasoAutomatico(t) ? (
          <div className="alert alert-info" style={{ margin: 0 }}>
            <Icon name="repeat" size={15} />
            <span>
              Este traspaso fue generado de forma <strong>automática</strong> desde{' '}
              <strong>Entrada directa</strong>
              {t.entradaDirectaCodigo ? ` (${t.entradaDirectaCodigo})` : ''}.
            </span>
          </div>
        ) : null}

        <div className="trs-meta-grid">
          <div className="trs-ruta-item">
            <span className="trs-ruta-label">Creador (creadoPor)</span>
            <span className="cell-main">
              {creadorInfo.nombre}
              {creadorInfo.fecha ? ` · ${creadorInfo.fecha} ${creadorInfo.hora || ''}` : ''}
            </span>
          </div>
          <div className="trs-ruta-item">
            <span className="trs-ruta-label">Encargado / Responsable</span>
            <span className="cell-main">
              {responsableInfo.nombre} ({responsableInfo.tipo === 'usuario' ? 'Usuario' : 'Excepción manual'})
            </span>
          </div>
        </div>

        {difiereResponsable ? (
          <div className="alert alert-warning" style={{ margin: 0 }}>
            <Icon name="info" size={15} />
            <span>
              Usuario que registró: <strong>{creadorInfo.nombre}</strong> · Encargado por excepción:{' '}
              <strong>{responsableInfo.nombre}</strong>.
            </span>
          </div>
        ) : null}

        <div className="trs-ruta-box" aria-label="Ruta del traspaso">
          <div className="trs-ruta-item">
            <span className="trs-ruta-label">Origen (sale de)</span>
            <span className="trs-ruta-valor">
              <Icon name={t.origenTipo === 'central' ? 'warehouse' : 'store'} size={15} />
              {t.origenNombre || '—'}
            </span>
          </div>

          <span style={{ fontWeight: 700, color: 'var(--text-muted, #64748b)', fontSize: '1.1rem' }}>
            →
          </span>

          <div className="trs-ruta-item">
            <span className="trs-ruta-label">Destino (va hacia)</span>
            <span className="trs-ruta-valor">
              <Icon name="store" size={15} />
              {t.destinoNombre || '—'}
            </span>
          </div>
        </div>

        <div>
          <div className="trs-detalle-title">Ítems del traspaso ({(t.items || []).length})</div>
          {(t.items || []).map((item, idx) => {
            const recCerrado = (t.recepcion?.cerrados || []).find((c) => c.index === idx)
            const cantMostrar = recCerrado
              ? recCerrado.cantidadRecibida
              : Number(item.cantidadRollos) || 0
            const esAgrupado = item.tipo !== 'ROLLO_ABIERTO' && cantMostrar > 1
            const codColor = codigoColorDe(item)
            const { prefijo, numero } = separarPrefijoYNumeroRollo(
              item.codigoTienda,
              item.origenNumeroRollo || item.numeroRollo,
              item.prefijoRollo
            )

            const metrosBase = redondearMetros(
              item.tipo === 'ROLLO_ABIERTO'
                ? Number(item.metraje) || 0
                : cantMostrar * (Number(item.metrajePorRollo) || 0)
            )
            const ajustesItem = ajustesDeTraspaso.filter((a) => Number(a.itemIndex) === idx)
            const ultimoAjuste = ajustesItem.length ? ajustesItem[ajustesItem.length - 1] : null

            return (
              <div className="trs-item-row" key={idx}>
                <div className="trs-rollo-info">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`badge ${item.tipo === 'ROLLO_ABIERTO' ? 'badge-warning' : 'badge-soft'}`}>
                      {item.tipo === 'ROLLO_ABIERTO' ? 'Rollo abierto (habilitado)' : 'Rollo cerrado'}
                    </span>
                    {item.esIngresoDirecto ? (
                      <span className="badge badge-info">Ingreso directo</span>
                    ) : null}
                    <strong>{item.proveedorNombre || '—'}</strong>
                    <span>·</span>
                    <strong>{item.telaNombre || '—'}</strong>
                    <span>·</span>
                    <EsferaColor nombre={item.colorNombre} hex={colorHexDe(item)} />
                    <EtiquetaCodigoRollo
                      codigoColor={codColor}
                      prefijo={prefijo}
                      numeroRollo={numero}
                      agrupado={esAgrupado}
                    />
                  </span>

                  {item.tipo === 'ROLLO_ABIERTO' ? (
                    <span className="cell-sub">
                      Rollo {item.origenNumeroRollo || idCorto(item.rolloAbiertoId)} · declarado{' '}
                      {formatMetros(item.metraje)} m
                      {item.motivoExcepcion ? ` · Motivo: ${item.motivoExcepcion}` : ''}
                    </span>
                  ) : (
                    <span className="cell-sub">
                      Declarado: {item.cantidadRollos} rollo(s) × {formatMetros(item.metrajePorRollo)} m
                      {recCerrado ? ` · Recibido: ${recCerrado.cantidadRecibida} rollo(s)` : ''}
                      {recCerrado && recCerrado.diferenciaRollos !== 0
                        ? ` (${recCerrado.diferenciaRollos > 0 ? '+' : ''}${recCerrado.diferenciaRollos})`
                        : ''}
                      {recCerrado && recCerrado.transporteItem > 0
                        ? ` · Transporte: Bs ${fmtMonto(recCerrado.transporteItem)} (Bs ${fmtMonto(
                            recCerrado.costoTransportePorRollo
                          )}/rollo)`
                        : ''}
                      {item.configuracion ? ` · ${item.configuracion}` : ''}
                    </span>
                  )}

                  {ultimoAjuste ? (
                    <div className="trs-ajuste-box">
                      <span className="trs-ajuste-corr">
                        Ajuste {ultimoAjuste.correlativo}:{' '}
                        <span className="trs-tachado">
                          {ultimoAjuste.cantidadAnterior} rollo(s) ({formatMetros(ultimoAjuste.metrosAnteriores)} m)
                        </span>{' '}
                        →{' '}
                        <strong>
                          {ultimoAjuste.cantidadNueva} rollo(s) ({formatMetros(ultimoAjuste.metrosNuevos)} m)
                        </strong>
                      </span>
                      <span className="cell-sub" style={{ color: '#991b1b' }}>
                        Motivo: {ultimoAjuste.motivo} · {ultimoAjuste.fecha} {ultimoAjuste.hora} (
                        {ultimoAjuste.usuarioNombre})
                      </span>
                    </div>
                  ) : null}
                </div>

                <div style={{ textAlign: 'right' }}>
                  {ultimoAjuste ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                      <span className="trs-tachado">{formatMetros(ultimoAjuste.metrosAnteriores)} m</span>
                      <strong className="trs-ajuste-corr">
                        {formatMetros(ultimoAjuste.metrosNuevos)} m ({ultimoAjuste.correlativo})
                      </strong>
                    </div>
                  ) : (
                    <strong>{formatMetros(metrosBase)} m</strong>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {ajustesDeTraspaso.length > 0 ? (
          <div>
            <div className="trs-detalle-title">
              Ajustes enlazados a {t.codigo} ({ajustesDeTraspaso.length})
            </div>
            {ajustesDeTraspaso.map((aj, idx) => (
              <div className="trs-hist-row" key={idx}>
                <span className="trs-ajuste-corr">
                  [{aj.correlativo}] {aj.telaNombre || 'Ítem'} ·{' '}
                  <span className="trs-tachado">
                    {aj.cantidadAnterior} rollo(s) ({formatMetros(aj.metrosAnteriores)} m)
                  </span>{' '}
                  →{' '}
                  <strong>
                    {aj.cantidadNueva} rollo(s) ({formatMetros(aj.metrosNuevos)} m)
                  </strong>
                </span>
                <span className="cell-sub">
                  {aj.fecha} {aj.hora} · {aj.usuarioNombre} · Motivo: {aj.motivo}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {t.recepcion?.transporte && Number(t.recepcion.transporte.montoTotal) > 0 ? (
          <div>
            <div className="trs-detalle-title">Gasto de transporte / pasaje en recepción</div>
            <div className="trs-hist-row">
              <span className="cell-main">
                Total transporte: Bs {fmtMonto(t.recepcion.transporte.montoTotal)} · Prorrateo:{' '}
                <strong>Bs {fmtMonto(t.recepcion.transporte.prorrateoPorRollo)}</strong> / rollo (
                {t.recepcion.totalRollosRecibidos || 0} rollo(s)) · Bs{' '}
                {fmtMonto(t.recepcion.transporte.prorrateoPorMetro)} / m
              </span>
            </div>
          </div>
        ) : null}

        <div>
          <div className="trs-detalle-title">Historial de estados y trazabilidad</div>
          {(t.historial || []).map((h, idx) => {
            const transicion = h.de
              ? `${ETIQUETA_ESTADO_TRASPASO[h.de] || h.de} → ${ETIQUETA_ESTADO_TRASPASO[h.a] || h.a}`
              : ETIQUETA_ESTADO_TRASPASO[h.a] || h.a
            return (
              <div className="trs-hist-row" key={idx}>
                <span className="cell-main">
                  {transicion} · {h.fecha || '—'} {h.hora || ''}
                </span>
                <span className="cell-sub">
                  Actor: <strong>{h.usuarioNombre || creadorInfo.nombre || '—'}</strong>
                  {h.responsable ? ` · Responsable: ${responsableNombre(h.responsable)}` : ''} · ({t.origenNombre || '—'} →{' '}
                  {t.destinoNombre || '—'})
                  {h.observacion ? ` — ${h.observacion}` : ''}
                </span>
              </div>
            )
          })}
        </div>

        {t.devolucion || t.rechazo ? (
          <div className="alert alert-warning" style={{ margin: 0 }}>
            <Icon name="alert" size={15} />
            <span>
              Devuelto a <strong>{t.origenNombre}</strong> por{' '}
              <strong>{(t.devolucion || t.rechazo)?.usuarioNombre || '—'}</strong> el{' '}
              {(t.devolucion || t.rechazo)?.fecha} {(t.devolucion || t.rechazo)?.hora} · Motivo:{' '}
              <strong>{(t.devolucion || t.rechazo)?.motivo}</strong>
            </span>
          </div>
        ) : null}
      </div>
    )
  }

  if (!companyId) {
    return (
      <div className="trs-screen">
        <TraspasosResponsivoStyles />
        <PageHeader
          icon="send"
          title="Traspasos de Inventario"
          description="Mueve rollos desde Stock actual entre Almacén Central y sucursales (o entre sucursales)."
        />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <EmptyState
          icon="send"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyos traspasos de inventario desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar sus traspasos.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="trs-screen">
        <TraspasosResponsivoStyles />
        <PageHeader
          icon="send"
          title="Traspasos de Inventario"
          description="Mueve rollos desde Stock actual entre Almacén Central y sucursales (o entre sucursales)."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar los traspasos del módulo ventas. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  if (!branchId) {
    return (
      <div className="trs-screen">
        <TraspasosResponsivoStyles />
        <PageHeader
          icon="send"
          title="Traspasos de Inventario"
          description="Mueve rollos desde Stock actual entre Almacén Central y sucursales (o entre sucursales)."
        />
        <div className="toolbar">
          {isSuperAdmin ? (
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : null}
          {isSuperAdmin ? (
            <select
              className="select"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              aria-label="Seleccionar sucursal"
            >
              <option value="">Seleccione una sucursal…</option>
              {sucursales.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <EmptyState
          icon="store"
          title={isSuperAdmin ? 'Seleccione una sucursal' : 'Sin sucursal activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la sucursal de trabajo para administrar los traspasos de la empresa.'
              : 'Active una sucursal en la barra de contexto para administrar los traspasos.'
          }
        />
      </div>
    )
  }

  const todosTraspasos = data?.traspasos || []
  const traspasosDeSucursal = todosTraspasos.filter(
    (t) => String(t.origenId ?? '') === String(branchId) || String(t.destinoId ?? '') === String(branchId)
  )
  const totalAjustes = traspasosFiltrados.reduce(
    (acc, t) => acc + (Array.isArray(t.ajustes) ? t.ajustes.length : 0),
    0
  )

  return (
    <div className="trs-screen">
      <TraspasosResponsivoStyles />
      <PageHeader
        icon="send"
        title="Traspasos de Inventario"
        description="Mueve rollos desde Stock actual entre Almacén Central y sucursales (o entre sucursales). Bloquea rollos en tránsito y registra en Stock actual con código TRANS_00..."
      />

      <nav className="trs-top-navbar" aria-label="Navegación de traspasos y ajustes">
        <div className="trs-nav-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'traspasos'}
            className={`trs-nav-btn ${activeTab === 'traspasos' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('traspasos')
              setRecepcionTraspaso(null)
              setEditorState(null)
            }}
          >
            <Icon name="send" size={15} /> Traspasos ({traspasosFiltrados.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ajustes'}
            className={`trs-nav-btn ${activeTab === 'ajustes' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('ajustes')
              setRecepcionTraspaso(null)
              setEditorState(null)
            }}
          >
            <Icon name="sliders" size={15} /> Ajustes ({totalAjustes})
          </button>
        </div>

        <span className="cell-sub">
          {company?.name || ''} · <strong>{branchName}</strong>
          {esRolConsulta ? ' · Modo Consulta (Solo lectura)' : ''}
        </span>
      </nav>

      {esRolConsulta ? (
        <div className="alert alert-info" style={{ marginBottom: 12 }}>
          <Icon name="eye" size={15} />
          <span>
            Rol de <strong>Consulta (Solo lectura)</strong> activo: no puede crear, editar, enviar, recibir,
            devolver ni eliminar registros.
          </span>
        </div>
      ) : null}

      {activeTab === 'traspasos' && !recepcionTraspaso && !editorState ? (
        <section className="trs-filter-bar" aria-label="Filtros de traspasos por sucursal">
          <div className="trs-filter-row">
            <div className="field" style={{ gap: 4 }}>
              <label className="field-label" htmlFor="trs-filtro-direccion">
                Alcance de envíos ({branchName})
              </label>
              <select
                id="trs-filtro-direccion"
                className="select"
                value={filtroDireccion}
                onChange={(e) => {
                  const val = e.target.value
                  setFiltroDireccion(val)
                  if (val !== 'x_a_y') setFiltroDestinoYId('')
                }}
              >
                <option value="todos_x">Todos los movimientos de {branchName}</option>
                <option value="enviados_x">Solo envíos realizados desde {branchName}</option>
                <option value="x_a_y">Enviados de {branchName} hacia sucursal destino…</option>
              </select>
            </div>

            {filtroDireccion === 'x_a_y' ? (
              <div className="field" style={{ gap: 4 }}>
                <label className="field-label" htmlFor="trs-filtro-destino-y">
                  Sucursal destino (hacia)
                </label>
                <select
                  id="trs-filtro-destino-y"
                  className="select"
                  value={filtroDestinoYId}
                  onChange={(e) => setFiltroDestinoYId(e.target.value)}
                >
                  <option value="">Todas las sucursales destino desde {branchName}</option>
                  {opcionesDestinoY.map((s) => (
                    <option key={s.id} value={s.id}>
                      {branchName} → {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <div className="trs-filter-bottom">
            <label className="trs-checkbox-label" htmlFor="trs-chk-automaticas">
              <input
                id="trs-chk-automaticas"
                type="checkbox"
                checked={mostrarAutomaticas}
                onChange={(e) => setMostrarAutomaticas(e.target.checked)}
              />
              <span>Mostrar transferencias automáticas (deshabilitado por defecto)</span>
            </label>

            <span className="list-count">
              Mostrando {traspasosFiltrados.length} de {traspasosDeSucursal.length} en {branchName}
            </span>
          </div>
        </section>
      ) : null}

      {activeTab === 'ajustes' ? (
        <AjustesTraspasosVista
          envId={envId}
          companyId={companyId}
          traspasos={traspasosFiltrados}
          actor={actor}
          canEdit={canEdit && !esRolConsulta}
          onUpdated={load}
          onVerTraspaso={(t) => {
            setActiveTab('traspasos')
            setExpandedId(t.id)
          }}
        />
      ) : recepcionTraspaso ? (
        <RecepcionTraspasoVista
          traspaso={recepcionTraspaso}
          envId={envId}
          actor={actor}
          colorHexMap={data?.colorHexMap || {}}
          provTelaColor={data?.provTelaColor || []}
          readOnly={!esSucursalDestino(recepcionTraspaso) || !puedeRecibirPorRol}
          onVolver={() => setRecepcionTraspaso(null)}
          onDevolver={() => {
            const actual = recepcionTraspaso
            setRecepcionTraspaso(null)
            setReturnModal({ traspaso: actual })
          }}
          onDone={() => {
            setRecepcionTraspaso(null)
            load()
          }}
        />
      ) : editorState ? (
        <FormularioTraspasoVista
          envId={envId}
          companyId={companyId}
          branchId={branchId}
          branchName={branchName}
          isSuperAdmin={Boolean(isSuperAdmin)}
          user={user}
          actor={actor}
          traspasosExistentes={todosTraspasos}
          traspasoInicial={editorState.traspaso || null}
          soloLectura={esRolConsulta || editorState.mode === 'view'}
          colorHexMap={data?.colorHexMap || {}}
          relaciones={data?.relaciones || []}
          unidades={data?.unidades || []}
          provTelaColor={data?.provTelaColor || []}
          onVolver={() => setEditorState(null)}
          onSaved={() => {
            setEditorState(null)
            load()
          }}
        />
      ) : (
        <>
          <div className="toolbar">
            {isSuperAdmin ? (
              <select
                className="select"
                value={selectedCompanyId}
                onChange={(e) => setSelectedCompanyId(e.target.value)}
                aria-label="Seleccionar empresa"
              >
                <option value="">Seleccione una empresa…</option>
                {visibleCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : null}

            {isSuperAdmin ? (
              <select
                className="select"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                aria-label="Seleccionar sucursal"
              >
                <option value="">Seleccione una sucursal…</option>
                {sucursales.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : null}

            <span className="list-count">
              {data ? `${traspasosFiltrados.length} traspaso(s)` : ''}
            </span>

            {canCreate ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setEditorState({ mode: 'create', traspaso: null })}
              >
                <Icon name="plus" size={16} /> Nuevo traspaso
              </button>
            ) : null}
          </div>

          <div className="table-wrap trs-desktop-only">
            <table className="table" aria-label="Traspasos de inventario">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Origen → Destino</th>
                  <th>Ítems</th>
                  <th>Estado</th>
                  <th>Envío</th>
                  <th>Recepción</th>
                  <th className="cell-actions">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr>
                    <td colSpan={7}>
                      <TableLoading />
                    </td>
                  </tr>
                ) : traspasosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState
                        icon="send"
                        title="Sin traspasos para el filtro actual"
                        description={
                          !mostrarAutomaticas
                            ? `No hay traspasos manuales para ${branchName} con este filtro. Active «Mostrar transferencias automáticas» si desea revisar las automáticas.`
                            : `No hay traspasos registrados para ${branchName} con el criterio seleccionado.`
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  traspasosFiltrados.map((t) => {
                    const esPendiente = esEditableAntesDeEnvio(t)
                    const puedeEditar = !esRolConsulta && canEdit && esPendiente
                    const puedeEliminar = puedeEliminarTraspaso(t)
                    const tieneAjustes = Array.isArray(t.ajustes) && t.ajustes.length > 0
                    const creadorInfo = obtenerInfoCreador(t, actor)
                    const responsableInfo = obtenerInfoResponsable(t, actor)

                    return (
                      <Fragment key={t.id}>
                        <tr id={`trs-fila-${t.id}`}>
                          <td className="cell-main">
                            <span>{t.codigo || '—'}</span>
                            {t.codigoTrans ? (
                              <div style={{ marginTop: 4 }}>
                                <span className="badge badge-soft">{t.codigoTrans}</span>
                              </div>
                            ) : null}
                            {tieneAjustes ? (
                              <div style={{ marginTop: 4 }}>
                                <span className="badge badge-danger">
                                  {t.ajustes.length} ajuste(s)
                                </span>
                              </div>
                            ) : null}
                            {esTraspasoAutomatico(t) ? (
                              <div style={{ marginTop: 4 }}>
                                <BadgeTraspasoAutomatico traspaso={t} />
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span className="cell-main">
                              <Icon
                                name={t.origenTipo === 'central' ? 'warehouse' : 'store'}
                                size={13}
                                style={{ marginRight: 4, verticalAlign: '-2px' }}
                              />
                              {t.origenNombre || '—'} → {t.destinoNombre || '—'}
                            </span>
                            <span className="cell-sub">
                              {esTraspasoAutomatico(t)
                                ? `Automático desde Entrada directa${
                                    t.entradaDirectaCodigo ? ` ${t.entradaDirectaCodigo}` : ''
                                  }`
                                : `Creador: ${creadorInfo.nombre} · Encargado: ${responsableInfo.nombre}`}
                            </span>
                          </td>
                          <td>
                            {(t.items || []).length} ítem(s)
                            <span className="cell-sub"> {resumenItems(t)}</span>
                          </td>
                          <td>
                            <span className={`trs-estado-badge trs-estado-${t.estado}`}>
                              {ETIQUETA_ESTADO_TRASPASO[t.estado] || t.estado}
                            </span>
                          </td>
                          <td>
                            <span className="cell-main">{t.envio?.fecha || '—'}</span>
                            <span className="cell-sub">{t.envio?.hora || ''}</span>
                          </td>
                          <td>
                            <span className="cell-main">{t.recepcion?.fecha || '—'}</span>
                            <span className="cell-sub">{t.recepcion?.hora || ''}</span>
                          </td>
                          <td className="cell-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}
                              aria-label={
                                expandedId === t.id
                                  ? 'Ocultar detalle del traspaso'
                                  : 'Ver detalle del traspaso'
                              }
                              title="Detalle"
                            >
                              <Icon name={expandedId === t.id ? 'chevron-down' : 'eye'} size={14} />
                            </button>

                            {puedeEditar ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={() => setEditorState({ mode: 'edit', traspaso: t })}
                                disabled={busy}
                                title="Editar traspaso pendiente de envío"
                              >
                                <Icon name="edit" size={14} /> Editar
                              </button>
                            ) : null}

                            {puedeEliminar ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-danger-soft"
                                onClick={() => handleEliminar(t)}
                                disabled={busy}
                                title="Eliminar traspaso pendiente de envío"
                              >
                                <Icon name="trash" size={14} /> Eliminar
                              </button>
                            ) : null}

                            {!esRolConsulta && canEdit && esPendiente ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => handleEnviar(t)}
                                disabled={busy}
                              >
                                <Icon name="send" size={14} /> Enviar
                              </button>
                            ) : null}

                            {t.estado === ESTADO_TRASPASO.EN_TRANSITO
                              ? renderAccionesEnTransito(t)
                              : null}
                          </td>
                        </tr>
                        {expandedId === t.id ? (
                          <tr>
                            <td colSpan={7}>{renderDetalleTraspaso(t)}</td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="trs-mobile-only" aria-label="Lista de traspasos">
            {!data ? (
              <TableLoading />
            ) : traspasosFiltrados.length === 0 ? (
              <EmptyState
                icon="send"
                title="Sin traspasos para el filtro actual"
                description={
                  !mostrarAutomaticas
                    ? `No hay traspasos manuales para ${branchName} con este filtro. Active «Mostrar transferencias automáticas» si desea revisar las automáticas.`
                    : `No hay traspasos registrados para ${branchName} con el criterio seleccionado.`
                }
              />
            ) : (
              traspasosFiltrados.map((t) => {
                const esPendiente = esEditableAntesDeEnvio(t)
                const puedeEditar = !esRolConsulta && canEdit && esPendiente
                const puedeEliminar = puedeEliminarTraspaso(t)
                const tieneAjustes = Array.isArray(t.ajustes) && t.ajustes.length > 0
                return (
                  <div key={t.id} id={`trs-fila-${t.id}`} className="trs-mini-card">
                    <div className="trs-mini-top">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="chip">{t.codigo || '—'}</span>
                        {t.codigoTrans ? <span className="badge badge-soft">{t.codigoTrans}</span> : null}
                        {tieneAjustes ? (
                          <span className="badge badge-danger">{t.ajustes.length} ajuste(s)</span>
                        ) : null}
                        <BadgeTraspasoAutomatico traspaso={t} />
                      </span>
                      <span className={`trs-estado-badge trs-estado-${t.estado}`}>
                        {ETIQUETA_ESTADO_TRASPASO[t.estado] || t.estado}
                      </span>
                    </div>

                    <div className="trs-mini-title">
                      {t.origenNombre || '—'} → {t.destinoNombre || '—'}
                    </div>

                    <div className="trs-mini-sub">
                      {(t.items || []).length} ítem(s) · {resumenItems(t)}
                    </div>

                    <div className="trs-mini-sub">
                      Envío: {t.envio?.fecha || '—'} {t.envio?.hora || ''} · Recepción: {t.recepcion?.fecha || '—'}{' '}
                      {t.recepcion?.hora || ''}
                    </div>

                    <div className="trs-mini-top">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}
                      >
                        <Icon name={expandedId === t.id ? 'chevron-down' : 'eye'} size={14} />
                        {expandedId === t.id ? 'Ocultar detalle' : 'Ver detalle'}
                      </button>

                      <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                        {puedeEditar ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => setEditorState({ mode: 'edit', traspaso: t })}
                            disabled={busy}
                          >
                            <Icon name="edit" size={14} /> Editar
                          </button>
                        ) : null}

                        {puedeEliminar ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-soft"
                            onClick={() => handleEliminar(t)}
                            disabled={busy}
                          >
                            <Icon name="trash" size={14} /> Eliminar
                          </button>
                        ) : null}

                        {!esRolConsulta && canEdit && esPendiente ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => handleEnviar(t)}
                            disabled={busy}
                          >
                            <Icon name="send" size={14} /> Enviar
                          </button>
                        ) : null}

                        {t.estado === ESTADO_TRASPASO.EN_TRANSITO
                          ? renderAccionesEnTransito(t)
                          : null}
                      </span>
                    </div>

                    {expandedId === t.id ? renderDetalleTraspaso(t) : null}
                  </div>
                )
              })
            )}
          </div>
        </>
      )}

      {returnModal && !esRolConsulta ? (
        <DevolverTraspasoModal
          traspaso={returnModal.traspaso}
          envId={envId}
          actor={actor}
          onClose={() => setReturnModal(null)}
          onDone={() => {
            setReturnModal(null)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

function AjustesTraspasosVista({
  envId,
  companyId,
  traspasos = [],
  actor,
  canEdit,
  onUpdated,
  onVerTraspaso,
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const [traspasoId, setTraspasoId] = useState(traspasos[0]?.id || '')
  const [itemIndex, setItemIndex] = useState(0)
  const [nuevaCantidadRollos, setNuevaCantidadRollos] = useState('')
  const [nuevoMetraje, setNuevoMetraje] = useState('')
  const [aplicarStock, setAplicarStock] = useState(true)
  const [deltaOrigenRollos, setDeltaOrigenRollos] = useState('0')
  const [deltaDestinoRollos, setDeltaDestinoRollos] = useState('0')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const traspasoSel = useMemo(
    () => traspasos.find((t) => String(t.id) === String(traspasoId)) || null,
    [traspasos, traspasoId]
  )

  const itemsTraspaso = traspasoSel?.items || []
  const itemSel = itemsTraspaso[Number(itemIndex) || 0] || itemsTraspaso[0] || null

  useEffect(() => {
    if (!traspasoSel && traspasos.length > 0) {
      setTraspasoId(traspasos[0].id)
      setItemIndex(0)
    } else if (traspasos.length === 0) {
      setTraspasoId('')
      setItemIndex(0)
    }
  }, [traspasos, traspasoSel])

  useEffect(() => {
    if (!itemSel) return
    const cantActual = Number(itemSel.cantidadRollos) || 0
    const metActual =
      itemSel.tipo === 'ROLLO_ABIERTO'
        ? Number(itemSel.metraje) || 0
        : redondearMetros(cantActual * (Number(itemSel.metrajePorRollo) || 0))
    setNuevaCantidadRollos(String(cantActual))
    setNuevoMetraje(String(metActual))
  }, [itemSel])

  const todosLosAjustes = useMemo(() => {
    const rows = []
    for (const t of traspasos) {
      for (const aj of t.ajustes || []) {
        rows.push({
          ...aj,
          traspaso: t,
          traspasoCodigo: aj.traspasoCodigo || t.codigo || idCorto(t.id),
          ruta: `${t.origenNombre || '—'} → ${t.destinoNombre || '—'}`,
        })
      }
    }
    return rows.sort((a, b) =>
      String(b.correlativo || '').localeCompare(String(a.correlativo || ''), 'es', { numeric: true })
    )
  }, [traspasos])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (!canEdit) {
      setError('Su rol actual no permite registrar ajustes.')
      return
    }
    if (!traspasoSel) {
      setError('Seleccione un traspaso al cual enlazar el ajuste.')
      return
    }
    if (String(motivo || '').trim().length < 4) {
      setError('Ingrese el motivo del ajuste (mínimo 4 caracteres).')
      return
    }

    const ok = await confirm({
      title: 'Confirmar ajuste enlazado a traspaso',
      message: `¿Registrar ajuste sobre ${traspasoSel.codigo} (${traspasoSel.origenNombre} → ${traspasoSel.destinoNombre}) por ${
        actor?.usuarioNombre || 'usuario actual'
      }?${aplicarStock ? ' Impactará Stock actual.' : ' No alterará Stock actual.'}`,
      type: 'warning',
      confirmText: 'Registrar ajuste',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      const correlativo = await crearAjusteTraspaso(
        envId,
        traspasoSel,
        {
          companyId,
          itemIndex: Number(itemIndex) || 0,
          nuevaCantidadRollos,
          nuevoMetraje,
          motivo: motivo.trim(),
          aplicarStock,
          deltaOrigenRollos: Number(deltaOrigenRollos) || 0,
          deltaDestinoRollos: Number(deltaDestinoRollos) || 0,
        },
        actor
      )
      toast.success(`Ajuste ${correlativo} registrado y enlazado a ${traspasoSel.codigo}.`)
      setMotivo('')
      setDeltaOrigenRollos('0')
      setDeltaDestinoRollos('0')
      await onUpdated()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el ajuste.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="trs-vista-panel" aria-label="Ajustes de traspasos">
      <div className="trs-vista-top">
        <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
          Ajustes enlazados a traspasos
        </h2>
        <span className="list-count">{todosLosAjustes.length} ajuste(s) registrado(s)</span>
      </div>

      {canEdit ? (
        <form className="trs-vista-form-grid" onSubmit={handleSubmit} noValidate>
          <Field label="Traspaso enlazado" required htmlFor="trs-aj-traspaso">
            <select
              id="trs-aj-traspaso"
              className="select"
              value={traspasoId}
              onChange={(e) => {
                setTraspasoId(e.target.value)
                setItemIndex(0)
              }}
            >
              <option value="">Seleccione un traspaso…</option>
              {traspasos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.codigo || idCorto(t.id)} · {t.origenNombre || '—'} → {t.destinoNombre || '—'} (
                  {ETIQUETA_ESTADO_TRASPASO[t.estado] || t.estado})
                </option>
              ))}
            </select>
          </Field>

          <Field label="Ítem del traspaso" required htmlFor="trs-aj-item">
            <select
              id="trs-aj-item"
              className="select"
              value={itemIndex}
              onChange={(e) => setItemIndex(Number(e.target.value))}
              disabled={!itemsTraspaso.length}
            >
              {itemsTraspaso.length === 0 ? (
                <option value={0}>Sin ítems en el traspaso</option>
              ) : (
                itemsTraspaso.map((it, idx) => (
                  <option key={idx} value={idx}>
                    {it.telaNombre || 'Ítem'} · {it.colorNombre || '—'} ({Number(it.cantidadRollos) || 0} rollo(s))
                  </option>
                ))
              )}
            </select>
          </Field>

          <Field label="Nueva cantidad de rollos (corrección)" htmlFor="trs-aj-cant">
            <input
              id="trs-aj-cant"
              className="input"
              inputMode="numeric"
              value={nuevaCantidadRollos}
              onChange={(e) => setNuevaCantidadRollos(e.target.value.replace(/[^\d]/g, ''))}
            />
          </Field>

          <Field label="Nuevo metraje total (m)" htmlFor="trs-aj-metros">
            <input
              id="trs-aj-metros"
              className="input"
              inputMode="decimal"
              value={nuevoMetraje}
              onChange={(e) => setNuevoMetraje(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </Field>

          <Field
            label="Delta stock Origen (ej. -1 o +1)"
            htmlFor="trs-aj-delta-orig"
            hint="Positivo suma al origen, negativo descuenta."
          >
            <input
              id="trs-aj-delta-orig"
              className="input"
              inputMode="numeric"
              value={deltaOrigenRollos}
              onChange={(e) => setDeltaOrigenRollos(e.target.value.replace(/[^\d-]/g, ''))}
              disabled={!aplicarStock}
            />
          </Field>

          <Field
            label="Delta stock Destino (ej. +1 o -1)"
            htmlFor="trs-aj-delta-dest"
            hint="Positivo suma al destino, negativo descuenta."
          >
            <input
              id="trs-aj-delta-dest"
              className="input"
              inputMode="numeric"
              value={deltaDestinoRollos}
              onChange={(e) => setDeltaDestinoRollos(e.target.value.replace(/[^\d-]/g, ''))}
              disabled={!aplicarStock}
            />
          </Field>

          <div className="field trs-full">
            <label className="switch">
              <input
                type="checkbox"
                checked={aplicarStock}
                onChange={(e) => setAplicarStock(e.target.checked)}
              />
              <span className="track" aria-hidden="true" />
              <span className="switch-label">Impactar Stock actual en origen / destino</span>
            </label>
          </div>

          <Field label="Motivo del ajuste" required htmlFor="trs-aj-motivo" className="trs-full">
            <input
              id="trs-aj-motivo"
              className="input"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: se verificó que en realidad enviaron 3 rollos y no 2…"
            />
          </Field>

          {error ? (
            <div className="alert alert-error trs-full">
              <Icon name="alert" size={15} /> {error}
            </div>
          ) : null}

          <div className="modal-footer trs-full">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner size={16} /> : <Icon name="plus" size={16} />} Registrar ajuste con correlativo
            </button>
          </div>
        </form>
      ) : null}

      <div className="table-wrap trs-desktop-only">
        <table className="table" aria-label="Ajustes de traspasos">
          <thead>
            <tr>
              <th>Correlativo</th>
              <th>Traspaso</th>
              <th>Ítem</th>
              <th>Antes → Corrección</th>
              <th>Motivo / Fecha</th>
              <th className="cell-actions">Ver</th>
            </tr>
          </thead>
          <tbody>
            {todosLosAjustes.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    icon="sliders"
                    title="Sin ajustes registrados"
                    description="Cuando se registre un ajuste enlazado a un traspaso aparecerá aquí con su correlativo."
                  />
                </td>
              </tr>
            ) : (
              todosLosAjustes.map((aj, i) => (
                <tr key={`${aj.correlativo}-${i}`}>
                  <td className="cell-main">
                    <span className="trs-ajuste-corr">{aj.correlativo}</span>
                  </td>
                  <td>
                    <span className="cell-main">{aj.traspasoCodigo}</span>
                    <span className="cell-sub">{aj.ruta}</span>
                  </td>
                  <td>
                    <span className="cell-main">{aj.telaNombre || '—'}</span>
                    <span className="cell-sub">{aj.colorNombre || ''}</span>
                  </td>
                  <td>
                    <div className="trs-tachado">
                      {aj.cantidadAnterior} rollo(s) ({formatMetros(aj.metrosAnteriores)} m)
                    </div>
                    <div className="trs-ajuste-corr">
                      {aj.cantidadNueva} rollo(s) ({formatMetros(aj.metrosNuevos)} m)
                    </div>
                  </td>
                  <td>
                    <span className="cell-main">{aj.motivo}</span>
                    <span className="cell-sub">
                      {aj.fecha} {aj.hora} · {aj.usuarioNombre}
                    </span>
                  </td>
                  <td className="cell-actions">
                    {aj.traspaso ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => onVerTraspaso(aj.traspaso)}
                      >
                        <Icon name="eye" size={14} /> Traspaso
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="trs-mobile-only">
        {todosLosAjustes.length === 0 ? (
          <EmptyState
            icon="sliders"
            title="Sin ajustes registrados"
            description="Cuando se registre un ajuste enlazado a un traspaso aparecerá aquí con su correlativo."
          />
        ) : (
          todosLosAjustes.map((aj, i) => (
            <div key={`${aj.correlativo}-${i}`} className="trs-mini-card">
              <div className="trs-mini-top">
                <span className="trs-ajuste-corr">{aj.correlativo}</span>
                <span className="chip">{aj.traspasoCodigo}</span>
              </div>
              <div className="trs-mini-title">
                {aj.telaNombre || '—'} · {aj.colorNombre || ''}
              </div>
              <div className="trs-ajuste-box">
                <span className="trs-tachado">
                  Anterior: {aj.cantidadAnterior} rollo(s) ({formatMetros(aj.metrosAnteriores)} m)
                </span>
                <span className="trs-ajuste-corr">
                  Corregido: {aj.cantidadNueva} rollo(s) ({formatMetros(aj.metrosNuevos)} m)
                </span>
              </div>
              <div className="trs-mini-sub">
                {aj.motivo} · {aj.fecha} {aj.hora} ({aj.usuarioNombre})
              </div>
              {aj.traspaso ? (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => onVerTraspaso(aj.traspaso)}
                >
                  <Icon name="eye" size={14} /> Ver traspaso {aj.traspasoCodigo}
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>
    </section>
  )
}

function RecepcionTraspasoVista({
  traspaso,
  envId,
  actor,
  colorHexMap = {},
  provTelaColor = [],
  readOnly = false,
  onVolver,
  onDevolver,
  onDone,
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const listaItems = traspaso.items || []

  const [busqueda, setBusqueda] = useState('')
  const [filtroTelaId, setFiltroTelaId] = useState('')
  const [filtroColorId, setFiltroColorId] = useState('')
  const [filtroProveedorId, setFiltroProveedorId] = useState('')

  const [cantidadesRecibidas, setCantidadesRecibidas] = useState(() => {
    const init = {}
    listaItems.forEach((item, idx) => {
      if (item.tipo === 'ROLLO_CERRADO') {
        init[idx] = '0'
      }
    })
    return init
  })

  const [validacionesAbiertos, setValidacionesAbiertos] = useState(() => {
    const init = {}
    listaItems.forEach((i, idx) => {
      if (i.tipo === 'ROLLO_ABIERTO') {
        const clave = i.rolloAbiertoId || `idx_${idx}`
        init[clave] = String(i.metraje ?? '')
      }
    })
    return init
  })

  const [gastoTransporte, setGastoTransporte] = useState('')
  const [observacion, setObservacion] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const hexDe = (item) =>
    item?.colorHex || item?.hex || colorHexMap[String(item?.colorId || '')] || '#cbd5e1'

  const codColorDe = (item) =>
    String(item?.codigoColorProveedor || item?.codigoColor || '').trim() ||
    resolverCodigoColorProveedor(
      provTelaColor,
      item?.proveedorId,
      item?.telaId,
      item?.colorId
    )

  const opcionesTelas = useMemo(() => {
    const mapa = new Map()
    for (const it of listaItems) {
      if (!it.telaId || !it.telaNombre) continue
      if (filtroColorId && String(it.colorId) !== String(filtroColorId)) continue
      if (filtroProveedorId && String(it.proveedorId) !== String(filtroProveedorId)) continue
      if (!mapa.has(String(it.telaId))) {
        mapa.set(String(it.telaId), { id: String(it.telaId), nombre: it.telaNombre })
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [listaItems, filtroColorId, filtroProveedorId])

  const opcionesColores = useMemo(() => {
    const mapa = new Map()
    for (const it of listaItems) {
      if (!it.colorId || !it.colorNombre) continue
      if (filtroTelaId && String(it.telaId) !== String(filtroTelaId)) continue
      if (filtroProveedorId && String(it.proveedorId) !== String(filtroProveedorId)) continue
      if (!mapa.has(String(it.colorId))) {
        mapa.set(String(it.colorId), {
          id: String(it.colorId),
          nombre: it.colorNombre,
          hex: hexDe(it),
        })
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [listaItems, filtroTelaId, filtroProveedorId, colorHexMap])

  const opcionesProveedores = useMemo(() => {
    const mapa = new Map()
    for (const it of listaItems) {
      if (!it.proveedorId || !it.proveedorNombre) continue
      if (filtroTelaId && String(it.telaId) !== String(filtroTelaId)) continue
      if (filtroColorId && String(it.colorId) !== String(filtroColorId)) continue
      if (!mapa.has(String(it.proveedorId))) {
        mapa.set(String(it.proveedorId), { id: String(it.proveedorId), nombre: it.proveedorNombre })
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [listaItems, filtroTelaId, filtroColorId])

  const itemsFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return listaItems
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (filtroTelaId && String(item.telaId) !== String(filtroTelaId)) return false
        if (filtroColorId && String(item.colorId) !== String(filtroColorId)) return false
        if (filtroProveedorId && String(item.proveedorId) !== String(filtroProveedorId)) return false
        if (q) {
          const texto = [
            item.proveedorNombre,
            item.telaNombre,
            item.colorNombre,
            item.codigoColorProveedor,
            item.codigoTienda,
            item.configuracion,
            item.origenNumeroRollo,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
          if (!texto.includes(q)) return false
        }
        return true
      })
  }, [listaItems, busqueda, filtroTelaId, filtroColorId, filtroProveedorId])

  const setCantidadIdx = (idx, valNum) => {
    if (readOnly) return
    setError('')
    const limpio = Math.max(0, Math.floor(Number(valNum) || 0))
    setCantidadesRecibidas((prev) => ({ ...prev, [idx]: String(limpio) }))
  }

  const ajustarDeltaIdx = (idx, delta) => {
    if (readOnly) return
    const actual = Math.max(0, Math.floor(Number(cantidadesRecibidas[idx]) || 0))
    setCantidadIdx(idx, actual + delta)
  }

  const marcarCompletoIdx = (idx, cantidadDeclarada) => {
    if (readOnly) return
    setCantidadIdx(idx, Number(cantidadDeclarada) || 0)
  }

  const marcarTodosCompletos = () => {
    if (readOnly) return
    setError('')
    const next = { ...cantidadesRecibidas }
    listaItems.forEach((item, idx) => {
      if (item.tipo === 'ROLLO_CERRADO') {
        next[idx] = String(Number(item.cantidadRollos) || 0)
      }
    })
    setCantidadesRecibidas(next)
  }

  const resumenConteo = useMemo(() => {
    let rollosDeclarados = 0
    let rollosRecibidos = 0
    let metrosDeclarados = 0
    let metrosRecibidos = 0
    let itemsConDiferencia = 0

    listaItems.forEach((item, idx) => {
      if (item.tipo === 'ROLLO_CERRADO') {
        const dec = Number(item.cantidadRollos) || 0
        const rec = Math.max(0, Math.floor(Number(cantidadesRecibidas[idx]) || 0))
        const met = Number(item.metrajePorRollo) || 0
        rollosDeclarados += dec
        rollosRecibidos += rec
        metrosDeclarados = redondearMetros(metrosDeclarados + dec * met)
        metrosRecibidos = redondearMetros(metrosRecibidos + rec * met)
        if (rec !== dec) itemsConDiferencia += 1
      } else {
        const claveAbierto = item.rolloAbiertoId || `idx_${idx}`
        const decMet = redondearMetros(Number(item.metraje) || 0)
        const recMet = redondearMetros(Number(validacionesAbiertos[claveAbierto]) || 0)
        rollosDeclarados += 1
        rollosRecibidos += 1
        metrosDeclarados = redondearMetros(metrosDeclarados + decMet)
        metrosRecibidos = redondearMetros(metrosRecibidos + recMet)
        if (Math.abs(recMet - decMet) > 0.01) itemsConDiferencia += 1
      }
    })

    const montoTransporte = Math.max(0, Number(gastoTransporte) || 0)
    const prorrateoPorRollo = rollosRecibidos > 0 ? montoTransporte / rollosRecibidos : 0
    const prorrateoPorMetro = metrosRecibidos > 0 ? montoTransporte / metrosRecibidos : 0

    return {
      rollosDeclarados,
      rollosRecibidos,
      diferenciaRollos: rollosRecibidos - rollosDeclarados,
      metrosDeclarados,
      metrosRecibidos,
      diferenciaMetros: redondearMetros(metrosRecibidos - metrosDeclarados),
      itemsConDiferencia,
      montoTransporte,
      prorrateoPorRollo,
      prorrateoPorMetro,
    }
  }, [listaItems, cantidadesRecibidas, validacionesAbiertos, gastoTransporte])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (readOnly) {
      setError('No tiene permiso o sucursal habilitada para confirmar esta recepción.')
      return
    }

    for (let idx = 0; idx < listaItems.length; idx += 1) {
      const item = listaItems[idx]
      if (item.tipo === 'ROLLO_ABIERTO') {
        const claveAbierto = item.rolloAbiertoId || `idx_${idx}`
        const raw = validacionesAbiertos[claveAbierto]
        const v = Number(raw)
        if (raw === '' || raw === undefined || Number.isNaN(v) || v < 0) {
          setError(
            `Ingrese el metraje físico recibido del rollo abierto ${
              item.origenNumeroRollo || item.telaNombre || claveAbierto
            }.`
          )
          return
        }
      }
    }

    if (resumenConteo.rollosRecibidos <= 0) {
      setError('Ingrese o marque al menos 1 rollo recibido para confirmar la recepción.')
      return
    }

    const ok = await confirm({
      title: 'Confirmar recepción en Stock actual',
      message: `¿Confirmar la recepción de ${resumenConteo.rollosRecibidos} rollo(s) (${formatMetros(
        resumenConteo.metrosRecibidos
      )} m) para ${traspaso.destinoNombre}? Se creará el registro TRANS_00... en Stock actual y quedará disponible para vender o traspasar.`,
      type: resumenConteo.itemsConDiferencia > 0 ? 'warning' : 'info',
      confirmText: 'Confirmar recepción',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    const cantMap = {}
    listaItems.forEach((item, idx) => {
      if (item.tipo === 'ROLLO_CERRADO') {
        cantMap[idx] = Math.max(0, Math.floor(Number(cantidadesRecibidas[idx]) || 0))
      }
    })

    setSaving(true)
    try {
      await recibirTraspaso(
        envId,
        traspaso,
        {
          cantidadesCerradas: cantMap,
          validacionesAbiertos,
          gastoTransporte: resumenConteo.montoTransporte,
          observacionRecepcion: observacion.trim(),
        },
        actor
      )

      if (resumenConteo.itemsConDiferencia > 0) {
        toast.warning(
          `Traspaso ${traspaso.codigo} recibido con diferencia (${
            resumenConteo.diferenciaRollos > 0 ? '+' : ''
          }${resumenConteo.diferenciaRollos} rollo(s) vs. enviado). Registrado en Stock actual.`
        )
      } else {
        toast.success(
          `Traspaso ${traspaso.codigo} recibido: ${resumenConteo.rollosRecibidos} rollo(s) registrados en Stock actual de ${traspaso.destinoNombre}.`
        )
      }
      onDone()
    } catch (err) {
      setError(err.message || 'No se pudo confirmar la recepción.')
    } finally {
      setSaving(false)
    }
  }

  const hayFiltros = Boolean(busqueda.trim() || filtroTelaId || filtroColorId || filtroProveedorId)

  return (
    <section className="trs-vista-panel" aria-label={`Recepción de traspaso ${traspaso.codigo || ''}`}>
      <div className="trs-vista-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onVolver} disabled={saving}>
            <Icon name="arrow-left" size={14} /> Volver a traspasos
          </button>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
            {readOnly ? `Detalle de recepción ${traspaso.codigo || ''}` : `Recibir traspaso ${traspaso.codigo || ''}`}
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="list-count">
            Recibidos: <strong>{resumenConteo.rollosRecibidos}</strong> / {resumenConteo.rollosDeclarados} rollo(s) ·{' '}
            {formatMetros(resumenConteo.metrosRecibidos)} m
          </span>
          {!readOnly ? (
            <>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={marcarTodosCompletos}
                disabled={saving}
              >
                <Icon name="check-all" size={14} /> Todos completos
              </button>
              <button
                type="button"
                className="btn btn-sm btn-warning-soft"
                onClick={onDevolver}
                disabled={saving}
                title="Devolver mercadería en tránsito a origen con motivo"
              >
                <Icon name="rotate-ccw" size={14} /> Devolver a origen
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="trs-ruta-box">
        <div className="trs-ruta-item">
          <span className="trs-ruta-label">Origen (sale de)</span>
          <span className="trs-ruta-valor">
            <Icon name={traspaso.origenTipo === 'central' ? 'warehouse' : 'store'} size={15} />
            {traspaso.origenNombre || '—'}
          </span>
        </div>
        <span style={{ fontWeight: 700, color: 'var(--text-muted, #64748b)', fontSize: '1.1rem' }}>→</span>
        <div className="trs-ruta-item">
          <span className="trs-ruta-label">Destino (ingresa a Stock actual)</span>
          <span className="trs-ruta-valor">
            <Icon name="store" size={15} />
            {traspaso.destinoNombre || '—'}
          </span>
        </div>
      </div>

      <form className="trs-vista-form-grid" onSubmit={submit} noValidate>
        <div className="field trs-full" style={{ gap: 10 }}>
          <span className="field-label">
            Chequeo físico de rollos (puede venir más o menos de lo enviado; use -, +, input o «Todo»)
          </span>

          <div className="search" style={{ width: '100%' }}>
            <span className="lead-icon">
              <Icon name="search" size={16} />
            </span>
            <input
              className="input"
              placeholder="Buscar rollo al ir sacando del fardo (tela, color, marca, configuración)…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              aria-label="Buscar ítem en recepción"
            />
          </div>

          <div className="trs-filtros-grid">
            <select
              className="select"
              value={filtroTelaId}
              onChange={(e) => setFiltroTelaId(e.target.value)}
              aria-label="Filtrar recepción por tipo de tela"
            >
              <option value="">Tipo de tela (todos)</option>
              {opcionesTelas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filtroColorId}
              onChange={(e) => setFiltroColorId(e.target.value)}
              aria-label="Filtrar recepción por color"
            >
              <option value="">Color (todos)</option>
              {opcionesColores.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filtroProveedorId}
              onChange={(e) => setFiltroProveedorId(e.target.value)}
              aria-label="Filtrar recepción por marca o proveedor"
            >
              <option value="">Marca / Proveedor (todos)</option>
              {opcionesProveedores.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.nombre}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-outline"
              disabled={!hayFiltros}
              onClick={() => {
                setBusqueda('')
                setFiltroTelaId('')
                setFiltroColorId('')
                setFiltroProveedorId('')
              }}
            >
              <Icon name="refresh" size={14} /> Limpiar
            </button>
          </div>

          <div className="card" style={{ padding: 10 }}>
            {itemsFiltrados.length === 0 ? (
              <p className="field-hint" style={{ margin: 0 }}>
                No hay ítems que coincidan con el filtro actual.
              </p>
            ) : (
              itemsFiltrados.map(({ item, idx }) => {
                const codColor = codColorDe(item)
                const { prefijo, numero } = separarPrefijoYNumeroRollo(
                  item.codigoTienda,
                  item.origenNumeroRollo || item.numeroRollo,
                  item.prefijoRollo
                )

                if (item.tipo === 'ROLLO_ABIERTO') {
                  const claveAbierto = item.rolloAbiertoId || `idx_${idx}`
                  const valMet = validacionesAbiertos[claveAbierto] ?? ''
                  const difMet = redondearMetros((Number(valMet) || 0) - (Number(item.metraje) || 0))
                  return (
                    <div className="trs-stock-fila is-rollo-abierto" key={idx}>
                      <div className="trs-rollo-info">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="badge badge-warning">Rollo abierto</span>
                          <strong>{item.proveedorNombre || '—'}</strong>
                          <span>·</span>
                          <strong>{item.telaNombre || '—'}</strong>
                          <span>·</span>
                          <EsferaColor nombre={item.colorNombre} hex={hexDe(item)} />
                          <EtiquetaCodigoRollo
                            codigoColor={codColor}
                            prefijo={prefijo}
                            numeroRollo={numero}
                            agrupado={false}
                          />
                        </span>
                        <span className="cell-sub">
                          Rollo {item.origenNumeroRollo || idCorto(claveAbierto)} · Declarado:{' '}
                          {formatMetros(item.metraje)} m
                          {Math.abs(difMet) > 0.01
                            ? ` · Dif: ${difMet > 0 ? '+' : ''}${formatMetros(difMet)} m`
                            : ''}
                        </span>
                      </div>
                      <div className="trs-conteo-box">
                        <input
                          className="input"
                          style={{ width: 82 }}
                          inputMode="decimal"
                          disabled={readOnly}
                          value={valMet}
                          onChange={(e) =>
                            setValidacionesAbiertos((prev) => ({
                              ...prev,
                              [claveAbierto]: e.target.value.replace(/[^\d.]/g, ''),
                            }))
                          }
                          placeholder="0.00"
                          aria-label={`Metraje físico recibido del rollo ${item.telaNombre || ''}`}
                        />
                        {!readOnly ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() =>
                              setValidacionesAbiertos((prev) => ({
                                ...prev,
                                [claveAbierto]: String(item.metraje ?? ''),
                              }))
                            }
                          >
                            Igualar ({formatMetros(item.metraje)} m)
                          </button>
                        ) : null}
                      </div>
                    </div>
                  )
                }

                const dec = Number(item.cantidadRollos) || 0
                const rec = Math.max(0, Math.floor(Number(cantidadesRecibidas[idx]) || 0))
                const dif = rec - dec
                const esAgrupado = dec > 1

                return (
                  <div className="trs-stock-fila" key={idx}>
                    <div className="trs-rollo-info">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{item.proveedorNombre || '—'}</strong>
                        <span>·</span>
                        <strong>{item.telaNombre || '—'}</strong>
                        <span>·</span>
                        <EsferaColor nombre={item.colorNombre} hex={hexDe(item)} />
                        <EtiquetaCodigoRollo
                          codigoColor={codColor}
                          prefijo={prefijo}
                          numeroRollo={numero}
                          agrupado={esAgrupado}
                        />
                      </span>
                      <span className="cell-sub">
                        Enviado: <strong>{dec}</strong> rollo(s) × {formatMetros(item.metrajePorRollo)} m
                        {item.configuracion ? ` · ${item.configuracion}` : ''}
                        {dif !== 0 ? (
                          <strong style={{ color: dif > 0 ? '#15803d' : '#b91c1c' }}>
                            {' '}
                            · Diferencia: {dif > 0 ? `+${dif}` : dif} rollo(s)
                          </strong>
                        ) : null}
                      </span>
                    </div>

                    <div className="trs-conteo-box">
                      {!readOnly ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => ajustarDeltaIdx(idx, -1)}
                          disabled={rec <= 0}
                          aria-label="Restar 1 rollo"
                          title="Restar 1 rollo"
                        >
                          −
                        </button>
                      ) : null}

                      <input
                        className="input"
                        inputMode="numeric"
                        disabled={readOnly}
                        value={cantidadesRecibidas[idx] ?? '0'}
                        onChange={(e) => setCantidadIdx(idx, e.target.value.replace(/[^\d]/g, ''))}
                        aria-label={`Rollos recibidos de ${item.telaNombre || ''}`}
                      />

                      {!readOnly ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => ajustarDeltaIdx(idx, 1)}
                            aria-label="Sumar 1 rollo"
                            title="Sumar 1 rollo contado"
                          >
                            +
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => marcarCompletoIdx(idx, dec)}
                            title={`Marcar todo (${dec})`}
                          >
                            Todo ({dec})
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        <Field
          label="Gasto de transporte / pasaje (Bs)"
          htmlFor="trs-rec-transporte"
          hint="Se prorratea automáticamente entre los rollos recibidos."
        >
          <input
            id="trs-rec-transporte"
            className="input"
            inputMode="decimal"
            disabled={readOnly}
            value={gastoTransporte}
            onChange={(e) => setGastoTransporte(e.target.value.replace(/[^\d.]/g, ''))}
            placeholder="0.00"
          />
        </Field>

        <Field label="Observación de recepción (opcional)" htmlFor="trs-rec-obs">
          <input
            id="trs-rec-obs"
            className="input"
            disabled={readOnly}
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            placeholder="Ej: fardo completo o detalle de conteo…"
          />
        </Field>

        <div className="trs-full card" style={{ padding: 12, background: 'var(--surface-2, #f8fafc)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, fontSize: '0.88rem' }}>
            <div>
              <strong>Rollos recibidos:</strong> {resumenConteo.rollosRecibidos} / {resumenConteo.rollosDeclarados} (
              {formatMetros(resumenConteo.metrosRecibidos)} m)
            </div>
            <div>
              <strong>Prorrateo transporte:</strong> Bs {fmtMonto(resumenConteo.prorrateoPorRollo)} / rollo · Bs{' '}
              {fmtMonto(resumenConteo.prorrateoPorMetro)} / m
            </div>
          </div>
        </div>

        {error ? (
          <div className="alert alert-error trs-full">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

        <div className="modal-footer trs-full">
          <button type="button" className="btn btn-outline" onClick={onVolver} disabled={saving}>
            Cancelar
          </button>
          {!readOnly ? (
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner size={16} /> : <Icon name="check" size={16} />} Confirmar recepción
            </button>
          ) : null}
        </div>
      </form>
    </section>
  )
}

function FormularioTraspasoVista({
  envId,
  companyId,
  branchId,
  branchName,
  isSuperAdmin = false,
  user = null,
  actor,
  traspasosExistentes = [],
  traspasoInicial = null,
  soloLectura = false,
  colorHexMap = {},
  relaciones = [],
  unidades = [],
  provTelaColor = [],
  onVolver,
  onSaved,
}) {
  const toast = useToast()
  const esEdicion = Boolean(traspasoInicial?.id)

  const usuarioLogueadoNombre =
    actor?.usuarioNombre ||
    user?.fullName ||
    user?.displayName ||
    user?.username ||
    user?.email ||
    'Usuario autenticado'
  const usuarioLogueadoId = actor?.usuarioId || user?.uid || user?.id || null

  const [origenTipo, setOrigenTipo] = useState(
    traspasoInicial?.origenTipo === 'central' ? 'central' : 'branch'
  )
  const [origenId, setOrigenId] = useState(
    traspasoInicial?.origenId ? String(traspasoInicial.origenId) : branchId || ''
  )
  const [destinoTipo] = useState('branch')
  const [destinoId, setDestinoId] = useState(traspasoInicial?.destinoId ? String(traspasoInicial.destinoId) : '')

  const [permitirRollosAbiertos, setPermitirRollosAbiertos] = useState(
    Boolean(
      traspasoInicial?.permitirRollosAbiertos ||
        (traspasoInicial?.items || []).some((i) => i.tipo === 'ROLLO_ABIERTO')
    )
  )

  const [usuariosEmpresa, setUsuariosEmpresa] = useState([])

  const [excepcionEncargado, setExcepcionEncargado] = useState(() => {
    if (!traspasoInicial?.responsable) return false
    const norm = normalizeResponsable(traspasoInicial.responsable)
    if (!norm.nombre) return false
    const coincideUsuario =
      usuarioLogueadoId && norm.usuarioId && String(norm.usuarioId) === String(usuarioLogueadoId)
    const coincideNombre =
      normalizarTexto(norm.nombre) === normalizarTexto(usuarioLogueadoNombre)
    return !(coincideUsuario || coincideNombre)
  })

  const [responsableMode, setResponsableMode] = useState(() => {
    const norm = normalizeResponsable(traspasoInicial?.responsable)
    return norm.tipo === 'manual' ? 'manual' : 'usuario'
  })

  const [responsableUsuarioId, setResponsableUsuarioId] = useState(() => {
    const norm = normalizeResponsable(traspasoInicial?.responsable)
    return norm.usuarioId || usuarioLogueadoId || ''
  })

  const [responsableManual, setResponsableManual] = useState(() => {
    const norm = normalizeResponsable(traspasoInicial?.responsable)
    return norm.tipo === 'manual' ? norm.nombre || '' : ''
  })

  useEffect(() => {
    if (esEdicion || excepcionEncargado) return
    setResponsableMode('usuario')
    if (usuarioLogueadoId) {
      setResponsableUsuarioId(String(usuarioLogueadoId))
    }
  }, [esEdicion, excepcionEncargado, usuarioLogueadoId])

  const [stockCentral, setStockCentral] = useState([])
  const [sucursales, setSucursales] = useState([])
  const [loadingStock, setLoadingStock] = useState(true)

  const [seleccionCerrados, setSeleccionCerrados] = useState(() => {
    const map = {}
    for (const it of traspasoInicial?.items || []) {
      if (it.tipo === 'ROLLO_CERRADO' && it.origenStockId) {
        map[it.origenStockId] = Number(it.cantidadRollos) || 1
      }
    }
    return map
  })

  const [seleccionAbiertos, setSeleccionAbiertos] = useState(() => {
    const setIds = new Set()
    for (const it of traspasoInicial?.items || []) {
      if (it.tipo === 'ROLLO_ABIERTO') {
        const key = it.rolloAbiertoId || it.origenStockId
        if (key) setIds.add(String(key))
      }
    }
    return setIds
  })

  const [motivosAbiertos, setMotivosAbiertos] = useState(() => {
    const map = {}
    for (const it of traspasoInicial?.items || []) {
      if (it.tipo === 'ROLLO_ABIERTO') {
        const key = it.rolloAbiertoId || it.origenStockId
        if (key) map[String(key)] = it.motivoExcepcion || ''
      }
    }
    return map
  })

  const [busqueda, setBusqueda] = useState('')
  const [filtroProveedorId, setFiltroProveedorId] = useState('')
  const [filtroTelaId, setFiltroTelaId] = useState('')
  const [filtroColorId, setFiltroColorId] = useState('')
  const [coloresAbiertos, setColoresAbiertos] = useState({})
  const [subAcordeonAbierto, setSubAcordeonAbierto] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    ;(async () => {
      setLoadingStock(true)
      try {
        const [st, brs, usrs] = await Promise.all([
          listarStockCentral(envId, companyId),
          cargarSucursales(envId, companyId),
          listarUsuariosDeEmpresa(envId, companyId).catch(() => []),
        ])
        if (!active) return
        setStockCentral(st)
        setSucursales(brs)
        setUsuariosEmpresa(usrs)
      } catch (e) {
        if (active) toast.error(e.message || 'No se pudo cargar el stock actual.')
      } finally {
        if (active) setLoadingStock(false)
      }
    })()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  const origenIdEfectivo = origenTipo === 'central' ? 'central' : origenId || branchId

  const comprometidos = useMemo(
    () =>
      calcularComprometidosPendientes(
        traspasosExistentes,
        companyId,
        origenTipo,
        origenIdEfectivo,
        traspasoInicial?.id || null
      ),
    [traspasosExistentes, companyId, origenTipo, origenIdEfectivo, traspasoInicial?.id]
  )

  const stockEnOrigen = useMemo(() => {
    return (stockCentral || []).filter((s) => {
      if (origenTipo === 'central') {
        return s.ubicacionTipo === 'central'
      }
      return String(s.ubicacionId) === String(origenIdEfectivo)
    })
  }, [stockCentral, origenTipo, origenIdEfectivo])

  const rollosCerradosDisponibles = useMemo(() => {
    return stockEnOrigen
      .filter((s) => !s.esRolloAbierto)
      .map((s) => {
        const clave = `stock:${String(s.id)}`
        const comp = Number(comprometidos.cerradosPorClave[clave]) || 0
        const disp = Math.max(0, (Number(s.rollosDisponibles) || 0) - comp)
        const codColor =
          String(s?.codigoColorProveedor || s?.codigoColor || '').trim() ||
          resolverCodigoColorProveedor(provTelaColor, s.proveedorId, s.telaId, s.colorId)
        return {
          ...s,
          tipoItem: 'ROLLO_CERRADO',
          claveItem: String(s.id),
          comprometidoPendiente: comp,
          disponibleReal: disp,
          codigoColorProveedor: codColor,
          cfgTexto: formatearConfiguracionStockCentral(s, relaciones, unidades),
          esIngresoDirecto: esIngresoDirectoStock(s),
        }
      })
      .filter((s) => s.disponibleReal > 0 || (seleccionCerrados[s.id] || 0) > 0)
  }, [stockEnOrigen, comprometidos, seleccionCerrados, relaciones, unidades, provTelaColor])

  const rollosAbiertosDisponibles = useMemo(() => {
    return stockEnOrigen
      .filter((s) => Boolean(s.esRolloAbierto))
      .map((s) => {
        const yaComprometido = comprometidos.abiertosIds.has(String(s.id))
        const codColor =
          String(s?.codigoColorProveedor || s?.codigoColor || '').trim() ||
          resolverCodigoColorProveedor(provTelaColor, s.proveedorId, s.telaId, s.colorId)
        return {
          ...s,
          tipoItem: 'ROLLO_ABIERTO',
          claveItem: String(s.id),
          yaComprometido,
          codigoColorProveedor: codColor,
          metrajeRollo: Number(s.metrajeDisponible) || Number(s.metrajePorRollo) || 0,
          cfgTexto: formatearConfiguracionStockCentral(s, relaciones, unidades),
          esIngresoDirecto: esIngresoDirectoStock(s),
        }
      })
      .filter((s) => !s.yaComprometido || seleccionAbiertos.has(String(s.id)))
  }, [stockEnOrigen, comprometidos, seleccionAbiertos, relaciones, unidades, provTelaColor])

  const catalogosBase = useMemo(() => {
    const listaBase = permitirRollosAbiertos
      ? [...rollosCerradosDisponibles, ...rollosAbiertosDisponibles]
      : rollosCerradosDisponibles

    const proveedoresMap = new Map()
    const telasMap = new Map()
    const coloresMap = new Map()

    for (const r of listaBase) {
      if (r.proveedorId && r.proveedorNombre) {
        proveedoresMap.set(String(r.proveedorId), r.proveedorNombre)
      }
      if (r.telaId && r.telaNombre) {
        telasMap.set(String(r.telaId), r.telaNombre)
      }
      if (r.colorId && r.colorNombre) {
        coloresMap.set(String(r.colorId), {
          id: String(r.colorId),
          nombre: r.colorNombre,
          hex: r.colorHex || colorHexMap[String(r.colorId)] || '#cbd5e1',
        })
      }
    }

    return {
      proveedores: Array.from(proveedoresMap.entries())
        .map(([id, nombre]) => ({ id, nombre }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      telas: Array.from(telasMap.entries())
        .map(([id, nombre]) => ({ id, nombre }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      colores: Array.from(coloresMap.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    }
  }, [rollosCerradosDisponibles, rollosAbiertosDisponibles, permitirRollosAbiertos, colorHexMap])

  const rollosFiltrados = useMemo(() => {
    const listaBase = permitirRollosAbiertos
      ? [...rollosCerradosDisponibles, ...rollosAbiertosDisponibles]
      : rollosCerradosDisponibles

    const q = busqueda.trim().toLowerCase()
    return listaBase.filter((r) => {
      if (filtroProveedorId && String(r.proveedorId) !== String(filtroProveedorId)) return false
      if (filtroTelaId && String(r.telaId) !== String(filtroTelaId)) return false
      if (filtroColorId && String(r.colorId) !== String(filtroColorId)) return false
      if (q) {
        const texto = [
          r.proveedorNombre,
          r.telaNombre,
          r.colorNombre,
          r.codigoColorProveedor,
          r.numeroRollo,
          r.codigoTienda,
          r.cfgTexto,
          r.presupuestoCodigo,
          r.pedidoCodigo,
          r.esRolloAbierto ? 'abierto' : 'cerrado',
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!texto.includes(q)) return false
      }
      return true
    })
  }, [
    rollosCerradosDisponibles,
    rollosAbiertosDisponibles,
    permitirRollosAbiertos,
    busqueda,
    filtroProveedorId,
    filtroTelaId,
    filtroColorId,
  ])

  const gruposPorColor = useMemo(() => {
    const mapa = new Map()
    for (const r of rollosFiltrados) {
      const claveColor = String(r.colorId || r.colorNombre || 'sin_color')
      if (!mapa.has(claveColor)) {
        mapa.set(claveColor, {
          clave: claveColor,
          colorId: r.colorId || '',
          colorNombre: r.colorNombre || 'Sin color',
          colorHex: r.colorHex || colorHexMap[String(r.colorId || '')] || '#cbd5e1',
          codigoColorProveedor: r.codigoColorProveedor || '',
          cerrados: [],
          abiertos: [],
        })
      }
      const grupo = mapa.get(claveColor)
      if (!grupo.codigoColorProveedor && r.codigoColorProveedor) {
        grupo.codigoColorProveedor = r.codigoColorProveedor
      }
      if (r.esRolloAbierto) {
        grupo.abiertos.push(r)
      } else {
        grupo.cerrados.push(r)
      }
    }

    return Array.from(mapa.values())
      .map((g) => {
        const expandirUnidades = (listaRollos) => {
          const arr = []
          let metros = 0
          listaRollos.forEach((rl) => {
            if (rl.esRolloAbierto) {
              metros += Number(rl.metrajeRollo) || 0
              arr.push({ ...rl, unidadIndex: 1 })
            } else {
              const cantU = Math.max(1, Number(rl.disponibleReal) || 1)
              metros += cantU * (Number(rl.metrajePorRollo) || 0)
              for (let u = 0; u < cantU; u += 1) {
                arr.push({ ...rl, unidadIndex: u + 1 })
              }
            }
          })
          return { unidades: arr, metros: redondearMetros(metros) }
        }

        const expCerrados = expandirUnidades(g.cerrados)
        const expAbiertos = expandirUnidades(g.abiertos)
        const todasUnidades = [...expCerrados.unidades, ...expAbiertos.unidades]
        const metrosTotal = redondearMetros(expCerrados.metros + expAbiertos.metros)
        const alturaDetectada =
          [...g.cerrados, ...g.abiertos]
            .map((rl) => extraerAlturaDeTexto(rl.cfgTexto || ''))
            .find(Boolean) || ''

        const primerSeparado =
          [...g.cerrados, ...g.abiertos]
            .map((rl) =>
              separarPrefijoYNumeroRollo(rl.codigoTienda, rl.numeroRollo, rl.prefijoRollo)
            )
            .find((x) => x.prefijo) || { prefijo: '', numero: '' }

        return {
          ...g,
          primerPrefijo: primerSeparado.prefijo,
          primerNumero: primerSeparado.numero,
          unidadesCerrados: expCerrados.unidades,
          metrosCerrados: expCerrados.metros,
          unidadesAbiertos: expAbiertos.unidades,
          metrosAbiertos: expAbiertos.metros,
          totalUnidades: todasUnidades.length,
          metrosTotal,
          alturaDetectada,
        }
      })
      .sort((a, b) => a.colorNombre.localeCompare(b.colorNombre, 'es'))
  }, [rollosFiltrados, colorHexMap])

  const setCantCerrado = (stockId, maxDisp, val) => {
    if (soloLectura) return
    const n = Math.max(0, Math.min(maxDisp, Math.floor(Number(val) || 0)))
    setSeleccionCerrados((prev) => {
      const next = { ...prev }
      if (n <= 0) delete next[stockId]
      else next[stockId] = n
      return next
    })
  }

  const ajustarCantCerrado = (stockId, maxDisp, delta) => {
    if (soloLectura) return
    const actual = Number(seleccionCerrados[stockId]) || 0
    setCantCerrado(stockId, maxDisp, actual + delta)
  }

  const toggleAbierto = (rolloId) => {
    if (soloLectura || !permitirRollosAbiertos) return
    const k = String(rolloId)
    setSeleccionAbiertos((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  }

  const handleTogglePermitirAbiertos = (checked) => {
    if (soloLectura) return
    setPermitirRollosAbiertos(checked)
    if (!checked) {
      setSeleccionAbiertos(new Set())
      setMotivosAbiertos({})
    }
  }

  const handleToggleExcepcionEncargado = (checked) => {
    if (soloLectura) return
    setExcepcionEncargado(checked)
    if (!checked) {
      setResponsableMode('usuario')
      setResponsableUsuarioId(usuarioLogueadoId ? String(usuarioLogueadoId) : '')
      setResponsableManual('')
    } else if (!responsableUsuarioId && usuariosEmpresa.length > 0) {
      setResponsableUsuarioId(String(usuariosEmpresa[0].id))
    }
  }

  const destinosDisponibles = useMemo(() => {
    return (sucursales || []).filter((b) => {
      if (origenTipo === 'branch' && String(b.id) === String(origenIdEfectivo)) {
        return false
      }
      return true
    })
  }, [sucursales, origenTipo, origenIdEfectivo])

  const origenNombreResuelto =
    origenTipo === 'central'
      ? ETIQUETA_ORIGEN_CENTRAL
      : sucursales.find((b) => String(b.id) === String(origenIdEfectivo))?.name ||
        branchName ||
        'Sucursal origen'

  const destinoNombreResuelto =
    sucursales.find((b) => String(b.id) === String(destinoId))?.name || ''

  const itemsArmados = useMemo(() => {
    const items = []

    for (const r of rollosCerradosDisponibles) {
      const cant = Number(seleccionCerrados[r.id]) || 0
      if (cant <= 0) continue
      const { prefijo, numero } = separarPrefijoYNumeroRollo(
        r.codigoTienda,
        r.numeroRollo,
        r.prefijoRollo
      )
      items.push({
        tipo: 'ROLLO_CERRADO',
        origenStockId: r.id,
        proveedorId: r.proveedorId || '',
        proveedorNombre: r.proveedorNombre || '',
        telaId: r.telaId || '',
        telaNombre: r.telaNombre || '',
        colorId: r.colorId || '',
        colorNombre: r.colorNombre || '',
        colorHex: r.colorHex || colorHexMap[String(r.colorId || '')] || '#cbd5e1',
        codigoColorProveedor: r.codigoColorProveedor || '',
        codigoTienda: r.codigoTienda || '',
        prefijoRollo: prefijo,
        numeroRollo: numero,
        cantidadRollos: cant,
        metrajePorRollo: Number(r.metrajePorRollo) || 0,
        configuracion: r.cfgTexto || '',
        monedaId: r.monedaId || null,
        esIngresoDirecto: Boolean(r.esIngresoDirecto),
      })
    }

    if (permitirRollosAbiertos) {
      for (const r of rollosAbiertosDisponibles) {
        const k = String(r.id)
        if (!seleccionAbiertos.has(k)) continue
        const { prefijo, numero } = separarPrefijoYNumeroRollo(
          r.codigoTienda,
          r.numeroRollo,
          r.prefijoRollo
        )
        items.push({
          tipo: 'ROLLO_ABIERTO',
          origenStockId: r.id,
          rolloAbiertoId: k,
          origenNumeroRollo: r.numeroRollo || idCorto(k),
          codigoTienda: r.codigoTienda || '',
          prefijoRollo: prefijo,
          numeroRollo: numero,
          proveedorId: r.proveedorId || '',
          proveedorNombre: r.proveedorNombre || '',
          telaId: r.telaId || '',
          telaNombre: r.telaNombre || '',
          colorId: r.colorId || '',
          colorNombre: r.colorNombre || '',
          colorHex: r.colorHex || colorHexMap[String(r.colorId || '')] || '#cbd5e1',
          codigoColorProveedor: r.codigoColorProveedor || '',
          cantidadRollos: 1,
          metraje: redondearMetros(r.metrajeRollo || 0),
          metrajePorRollo: redondearMetros(r.metrajeRollo || 0),
          configuracion: r.cfgTexto || '',
          monedaId: r.monedaId || null,
          motivoExcepcion: (motivosAbiertos[k] || '').trim(),
          esIngresoDirecto: Boolean(r.esIngresoDirecto),
        })
      }
    }

    return items
  }, [
    rollosCerradosDisponibles,
    seleccionCerrados,
    permitirRollosAbiertos,
    rollosAbiertosDisponibles,
    seleccionAbiertos,
    motivosAbiertos,
    colorHexMap,
  ])

  const totalesRollos = useMemo(() => {
    const enviados = itemsArmados.reduce(
      (acc, it) => acc + (Number(it.cantidadRollos) || (it.tipo === 'ROLLO_ABIERTO' ? 1 : 0)),
      0
    )

    let recibido = 0
    if (traspasoInicial?.recepcion && typeof traspasoInicial.recepcion.totalRollosRecibidos === 'number') {
      recibido = Number(traspasoInicial.recepcion.totalRollosRecibidos) || 0
    } else if (Array.isArray(traspasoInicial?.recepcion?.cerrados) && traspasoInicial.recepcion.cerrados.length > 0) {
      const recCerr = traspasoInicial.recepcion.cerrados.reduce(
        (a, c) => a + (Number(c.cantidadRecibida) || 0),
        0
      )
      const recAb = (traspasoInicial.items || []).filter((i) => i.tipo === 'ROLLO_ABIERTO').length
      recibido = recCerr + recAb
    } else {
      recibido = enviados
    }

    return { enviados, recibido }
  }, [itemsArmados, traspasoInicial])

  const resolverResponsableParaGuardar = () => {
    if (!excepcionEncargado) {
      return {
        tipo: 'usuario',
        usuarioId: usuarioLogueadoId,
        nombre: usuarioLogueadoNombre,
      }
    }
    if (responsableMode === 'manual') {
      return {
        tipo: 'manual',
        usuarioId: null,
        nombre: String(responsableManual || '').trim(),
      }
    }
    const u = usuariosEmpresa.find((x) => String(x.id) === String(responsableUsuarioId))
    return {
      tipo: 'usuario',
      usuarioId: u?.id || responsableUsuarioId || null,
      nombre: u?.nombre || '',
    }
  }

  const handleGuardar = async (e) => {
    e.preventDefault()
    setError('')
    if (soloLectura) {
      setError('Su rol actual es de solo lectura.')
      return
    }
    if (!origenIdEfectivo) {
      setError('Seleccione la ubicación de origen.')
      return
    }
    if (!destinoId) {
      setError('Seleccione la sucursal de destino.')
      return
    }
    if (origenTipo === destinoTipo && String(origenIdEfectivo) === String(destinoId)) {
      setError('El origen y el destino no pueden ser la misma ubicación.')
      return
    }
    if (itemsArmados.length === 0) {
      setError('Seleccione al menos un rollo del Stock actual para el traspaso.')
      return
    }

    const respObj = resolverResponsableParaGuardar()
    if (!respObj.nombre) {
      setError('Seleccione o escriba el encargado por excepción antes de guardar.')
      return
    }

    const abiertoSinMotivo = itemsArmados.find(
      (i) => i.tipo === 'ROLLO_ABIERTO' && String(i.motivoExcepcion || '').trim().length < 5
    )
    if (abiertoSinMotivo) {
      setError('Ingrese un motivo de excepción (mínimo 5 caracteres) para cada rollo abierto seleccionado.')
      return
    }

    setSaving(true)
    try {
      const creadorObj =
        esEdicion && traspasoInicial?.creadoPor
          ? traspasoInicial.creadoPor
          : {
              usuarioId: usuarioLogueadoId,
              nombre: usuarioLogueadoNombre,
              email: user?.email || actor?.email || '',
              fecha: hoyISO(),
              hora: horaActual(),
            }

      const payload = {
        companyId,
        origenTipo,
        origenId: origenIdEfectivo,
        origenNombre: origenNombreResuelto,
        destinoTipo,
        destinoId,
        destinoNombre: destinoNombreResuelto,
        permitirRollosAbiertos,
        creadoPor: creadorObj,
        responsable: respObj,
        items: itemsArmados,
        actor,
      }

      if (esEdicion) {
        await actualizarTraspaso(envId, traspasoInicial.id, payload)
        toast.success(`Traspaso ${traspasoInicial.codigo || ''} actualizado.`)
      } else {
        const idCreado = await crearTraspaso(envId, payload)
        toast.success(`Traspaso creado (${idCorto(idCreado)}) en estado Pendiente de envío.`)
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el traspaso.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className="trs-vista-panel"
      aria-label={esEdicion ? `Editar traspaso ${traspasoInicial?.codigo || ''}` : 'Nuevo traspaso'}
    >
      <div className="trs-vista-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onVolver} disabled={saving}>
            <Icon name="arrow-left" size={14} /> Volver a traspasos
          </button>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
            {soloLectura
              ? `Detalle de traspaso ${traspasoInicial?.codigo || ''}`
              : esEdicion
              ? `Editar traspaso ${traspasoInicial?.codigo || ''}`
              : 'Nuevo traspaso desde Stock actual'}
          </h2>
        </div>

        <span className="list-count">
          {itemsArmados.length} ítem(s) seleccionado(s) ·{' '}
          {permitirRollosAbiertos ? 'Cerrados + Abiertos habilitados' : 'Solo rollos cerrados'}
        </span>
      </div>

      <form className="trs-vista-form-grid" onSubmit={handleGuardar} noValidate>
        <Field label="Tipo de origen" required htmlFor="trs-orig-tipo">
          <select
            id="trs-orig-tipo"
            className="select"
            disabled={soloLectura}
            value={origenTipo}
            onChange={(e) => {
              const nextTipo = e.target.value
              setOrigenTipo(nextTipo)
              if (nextTipo === 'central') {
                setOrigenId('central')
              } else {
                setOrigenId(branchId || '')
              }
              setSeleccionCerrados({})
              setSeleccionAbiertos(new Set())
            }}
          >
            <option value="branch">Sucursal</option>
            <option value="central">{ETIQUETA_ORIGEN_CENTRAL}</option>
          </select>
        </Field>

        {origenTipo === 'branch' ? (
          <Field label="Sucursal origen" required htmlFor="trs-orig-branch">
            <select
              id="trs-orig-branch"
              className="select"
              disabled={soloLectura || !isSuperAdmin}
              value={origenIdEfectivo}
              onChange={(e) => {
                setOrigenId(e.target.value)
                setSeleccionCerrados({})
                setSeleccionAbiertos(new Set())
              }}
            >
              {(sucursales || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Almacén origen" htmlFor="trs-orig-central">
            <input id="trs-orig-central" className="input" disabled value={ETIQUETA_ORIGEN_CENTRAL} />
          </Field>
        )}

        <Field label="Sucursal destino" required htmlFor="trs-dest-branch" className="trs-full">
          <select
            id="trs-dest-branch"
            className="select"
            disabled={soloLectura}
            value={destinoId}
            onChange={(e) => setDestinoId(e.target.value)}
          >
            <option value="">Seleccione sucursal destino…</option>
            {destinosDisponibles.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>

        <div className="trs-full trs-responsable-box">
          <div className="trs-responsable-top">
            <div>
              <span className="field-label">Encargado / Responsable del traspaso</span>
              <div className="cell-sub">
                Automático por sesión: <strong>{usuarioLogueadoNombre}</strong>
              </div>
            </div>

            <label className="trs-checkbox-label" htmlFor="trs-chk-excepcion-encargado">
              <input
                id="trs-chk-excepcion-encargado"
                type="checkbox"
                disabled={soloLectura}
                checked={excepcionEncargado}
                onChange={(e) => handleToggleExcepcionEncargado(e.target.checked)}
              />
              <span>Cambiar encargado por excepción</span>
            </label>
          </div>

          {!excepcionEncargado ? (
            <input
              className="input"
              disabled
              value={`${usuarioLogueadoNombre} (Usuario logueado)`}
              aria-label="Usuario logueado asignado automáticamente"
            />
          ) : (
            <div className="trs-responsable-grid">
              <Field label="Tipo de excepción" htmlFor="trs-resp-mode">
                <select
                  id="trs-resp-mode"
                  className="select"
                  disabled={soloLectura}
                  value={responsableMode}
                  onChange={(e) => setResponsableMode(e.target.value)}
                >
                  <option value="usuario">Otro usuario de la empresa</option>
                  <option value="manual">Nombre manual / externo</option>
                </select>
              </Field>

              {responsableMode === 'usuario' ? (
                <Field label="Usuario encargado" required htmlFor="trs-resp-user">
                  <select
                    id="trs-resp-user"
                    className="select"
                    disabled={soloLectura}
                    value={responsableUsuarioId}
                    onChange={(e) => setResponsableUsuarioId(e.target.value)}
                  >
                    <option value="">Seleccione usuario…</option>
                    {usuariosEmpresa.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nombre}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field label="Nombre del encargado" required htmlFor="trs-resp-manual">
                  <input
                    id="trs-resp-manual"
                    className="input"
                    disabled={soloLectura}
                    value={responsableManual}
                    onChange={(e) => setResponsableManual(e.target.value)}
                    placeholder="Ingrese nombre del encargado…"
                  />
                </Field>
              )}
            </div>
          )}
        </div>

        <div className="trs-full trs-habilitar-abiertos-box">
          <label className="trs-checkbox-label" htmlFor="trs-chk-habilitar-abiertos">
            <input
              id="trs-chk-habilitar-abiertos"
              type="checkbox"
              disabled={soloLectura}
              checked={permitirRollosAbiertos}
              onChange={(e) => handleTogglePermitirAbiertos(e.target.checked)}
            />
            <span>
              Habilitar traspaso de rollos abiertos (por defecto solo se traspasan rollos cerrados)
            </span>
          </label>
          <span className="cell-sub">
            {permitirRollosAbiertos
              ? 'Rollos abiertos habilitados: seleccione el rollo abierto e indique el motivo de excepción (mínimo 5 caracteres).'
              : 'Solo se listan rollos cerrados. Marque esta casilla si necesita traspasar también rollos abiertos.'}
          </span>
        </div>

        <div className="field trs-full" style={{ gap: 10 }}>
          <span className="field-label">
            Rollos disponibles en Stock actual ({origenNombreResuelto}) —{' '}
            {permitirRollosAbiertos ? 'Rollos cerrados y abiertos' : 'Solo rollos cerrados'}
          </span>

          <div className="search" style={{ width: '100%' }}>
            <span className="lead-icon">
              <Icon name="search" size={16} />
            </span>
            <input
              className="input"
              placeholder="Buscar por tela, color, proveedor, código o rollo…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              aria-label="Buscar rollos en stock actual"
            />
          </div>

          <div className="trs-filtros-grid">
            <select
              className="select"
              value={filtroProveedorId}
              onChange={(e) => setFiltroProveedorId(e.target.value)}
              aria-label="Filtrar por proveedor"
            >
              <option value="">Proveedor (todos)</option>
              {catalogosBase.proveedores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filtroTelaId}
              onChange={(e) => setFiltroTelaId(e.target.value)}
              aria-label="Filtrar por tipo de tela"
            >
              <option value="">Tipo de tela (todos)</option>
              {catalogosBase.telas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filtroColorId}
              onChange={(e) => setFiltroColorId(e.target.value)}
              aria-label="Filtrar por color"
            >
              <option value="">Color (todos)</option>
              {catalogosBase.colores.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setBusqueda('')
                setFiltroProveedorId('')
                setFiltroTelaId('')
                setFiltroColorId('')
              }}
            >
              <Icon name="refresh" size={14} /> Limpiar filtros
            </button>
          </div>

          <div className="card" style={{ padding: 10 }}>
            {loadingStock ? (
              <TableLoading />
            ) : gruposPorColor.length === 0 ? (
              <p className="field-hint" style={{ margin: 0 }}>
                No hay rollos disponibles en Stock actual para este origen y filtro.
              </p>
            ) : (
              <div className="trs-color-grupos">
                {gruposPorColor.map((grp) => {
                  const estaAbierto = coloresAbiertos[grp.clave] ?? true
                  const cantSelGrupo =
                    grp.cerrados.reduce((acc, rl) => acc + (Number(seleccionCerrados[rl.id]) || 0), 0) +
                    grp.abiertos.reduce(
                      (acc, rl) => acc + (seleccionAbiertos.has(String(rl.id)) ? 1 : 0),
                      0
                    )

                  const tieneAmbosTipos =
                    grp.unidadesCerrados.length > 0 && grp.unidadesAbiertos.length > 0
                  const claveSubCerrados = `${grp.clave}::cerrados`
                  const claveSubAbiertos = `${grp.clave}::abiertos`
                  const subCerradosAbierto = subAcordeonAbierto[claveSubCerrados] ?? true
                  const subAbiertosAbierto = subAcordeonAbierto[claveSubAbiertos] ?? true

                  const renderFilaCerrado = (u, ordenNum) => {
                    const cantActual = Number(seleccionCerrados[u.id]) || 0
                    const cantDeEstaUnidad = u.unidadIndex <= cantActual ? 1 : 0
                    const mostrarControlesEnFila =
                      (Number(u.disponibleReal) || 1) === 1 || u.unidadIndex === 1
                    const { prefijo, numero } = separarPrefijoYNumeroRollo(
                      u.codigoTienda,
                      u.numeroRollo,
                      u.prefijoRollo
                    )
                    const esAgrupadoFila = (Number(u.disponibleReal) || 1) > 1

                    return (
                      <div
                        key={`${u.id}-${u.unidadIndex}`}
                        className={`trs-stock-fila ${u.esRolloAbierto ? '' : u.codigoTienda ? '' : 'rollo-sin-codigo'}`}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: 1, minWidth: 0 }}>
                          <span className="trs-rollo-orden">{ordenNum}</span>
                          <div className="trs-rollo-info">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <EtiquetaCodigoRollo
                                codigoColor={u.codigoColorProveedor || grp.codigoColorProveedor}
                                prefijo={prefijo}
                                numeroRollo={numero}
                                agrupado={esAgrupadoFila}
                              />
                              <strong>{u.telaNombre || '—'}</strong>
                              <span>·</span>
                              <span>{u.proveedorNombre || '—'}</span>
                            </span>
                            <span className="cell-sub">
                              {formatearDetalleRolloEnumerado(u, ordenNum).replace(/^\d+\.\s*/, '')}
                              {' · '}
                              Disponible: <strong>{u.disponibleReal}</strong> rollo(s)
                              {u.comprometidoPendiente > 0
                                ? ` (${u.comprometidoPendiente} en otros pendientes)`
                                : ''}
                            </span>
                          </div>
                        </div>

                        {mostrarControlesEnFila ? (
                          <div className="trs-cant">
                            {!soloLectura && u.disponibleReal > 0 ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={() => ajustarCantCerrado(u.id, u.disponibleReal, -1)}
                                disabled={cantActual <= 0}
                                aria-label="Restar 1 rollo"
                                title="Restar 1"
                              >
                                −
                              </button>
                            ) : null}

                            <input
                              className="input"
                              inputMode="numeric"
                              disabled={soloLectura}
                              value={cantActual}
                              onChange={(e) =>
                                setCantCerrado(
                                  u.id,
                                  u.disponibleReal,
                                  e.target.value.replace(/[^\d]/g, '')
                                )
                              }
                              aria-label={`Cantidad a traspasar de ${u.telaNombre || ''}`}
                            />

                            {!soloLectura && u.disponibleReal > 0 ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  onClick={() => ajustarCantCerrado(u.id, u.disponibleReal, 1)}
                                  disabled={cantActual >= u.disponibleReal}
                                  aria-label="Sumar 1 rollo"
                                  title="Sumar 1"
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  onClick={() => setCantCerrado(u.id, u.disponibleReal, u.disponibleReal)}
                                >
                                  Todo ({u.disponibleReal})
                                </button>
                              </>
                            ) : null}
                          </div>
                        ) : (
                          <span className="badge badge-soft" style={{ alignSelf: 'flex-end' }}>
                            {cantDeEstaUnidad ? 'Seleccionado' : 'Disponible'}
                          </span>
                        )}
                      </div>
                    )
                  }

                  const renderFilaAbierto = (u, ordenNum) => {
                    const k = String(u.id)
                    const marcado = seleccionAbiertos.has(k)
                    const { prefijo, numero } = separarPrefijoYNumeroRollo(
                      u.codigoTienda,
                      u.numeroRollo,
                      u.prefijoRollo
                    )
                    return (
                      <div key={`${u.id}-${ordenNum}`} className="trs-stock-fila is-rollo-abierto">
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: 1 }}>
                          <span className="trs-rollo-orden">{ordenNum}</span>
                          <div className="trs-rollo-info">
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <EtiquetaCodigoRollo
                                codigoColor={u.codigoColorProveedor || grp.codigoColorProveedor}
                                prefijo={prefijo}
                                numeroRollo={numero}
                                agrupado={false}
                              />
                              <strong>{u.telaNombre || '—'}</strong>
                              <span>·</span>
                              <span>{u.proveedorNombre || '—'}</span>
                            </span>
                            <span className="cell-sub">
                              Metraje disponible: <strong>{formatMetros(u.metrajeRollo)} m</strong>
                              {u.cfgTexto ? ` · ${u.cfgTexto}` : ''}
                            </span>
                            {marcado ? (
                              <input
                                className="input"
                                style={{ marginTop: 4 }}
                                disabled={soloLectura}
                                value={motivosAbiertos[k] || ''}
                                onChange={(e) =>
                                  setMotivosAbiertos((prev) => ({
                                    ...prev,
                                    [k]: e.target.value,
                                  }))
                                }
                                placeholder="Motivo de excepción para traspasar rollo abierto (mín. 5 caracteres)…"
                              />
                            ) : null}
                          </div>
                        </div>

                        <label className="trs-checkbox-label" style={{ justifyContent: 'flex-end' }}>
                          <input
                            type="checkbox"
                            disabled={soloLectura || !permitirRollosAbiertos}
                            checked={marcado}
                            onChange={() => toggleAbierto(u.id)}
                          />
                          <span>Incluir</span>
                        </label>
                      </div>
                    )
                  }

                  return (
                    <div key={grp.clave} className="trs-color-grupo">
                      <button
                        type="button"
                        className="trs-color-header"
                        onClick={() =>
                          setColoresAbiertos((prev) => ({
                            ...prev,
                            [grp.clave]: !estaAbierto,
                          }))
                        }
                        aria-expanded={estaAbierto}
                      >
                        <div className="trs-color-header-left">
                          <EsferaColor nombre={grp.colorNombre} hex={grp.colorHex} />
                          <div style={{ minWidth: 0 }}>
                            <div className="trs-color-titulo">
                              <span>{grp.colorNombre}</span>
                              <EtiquetaCodigoRollo
                                codigoColor={grp.codigoColorProveedor}
                                prefijo={grp.primerPrefijo}
                                numeroRollo={grp.primerNumero}
                                agrupado={grp.totalUnidades > 1}
                              />
                            </div>
                            <div className="trs-color-subtitulo">
                              {grp.alturaDetectada ? `${grp.alturaDetectada} · ` : ''}
                              {grp.totalUnidades} rollo(s) · {formatMetros(grp.metrosTotal)} m
                            </div>
                          </div>
                        </div>

                        <div className="trs-color-header-right">
                          {cantSelGrupo > 0 ? (
                            <span className="badge badge-primary">{cantSelGrupo} sel.</span>
                          ) : null}
                          <Icon name={estaAbierto ? 'chevron-down' : 'chevron-right'} size={15} />
                        </div>
                      </button>

                      {estaAbierto ? (
                        <div className="trs-color-body">
                          {tieneAmbosTipos ? (
                            <>
                              <div className="trs-subacordeon">
                                <button
                                  type="button"
                                  className="trs-subacordeon-btn"
                                  aria-expanded={subCerradosAbierto}
                                  onClick={() =>
                                    setSubAcordeonAbierto((prev) => ({
                                      ...prev,
                                      [claveSubCerrados]: !subCerradosAbierto,
                                    }))
                                  }
                                >
                                  <span>
                                    Rollos cerrados ({grp.unidadesCerrados.length} ·{' '}
                                    {formatMetros(grp.metrosCerrados)} m)
                                  </span>
                                  <Icon
                                    name={subCerradosAbierto ? 'chevron-down' : 'chevron-right'}
                                    size={14}
                                  />
                                </button>
                                {subCerradosAbierto ? (
                                  <div className="trs-subacordeon-lista">
                                    {grp.unidadesCerrados.map((u, idx) => renderFilaCerrado(u, idx + 1))}
                                  </div>
                                ) : null}
                              </div>

                              <div className="trs-subacordeon is-abierto">
                                <button
                                  type="button"
                                  className="trs-subacordeon-btn"
                                  aria-expanded={subAbiertosAbierto}
                                  onClick={() =>
                                    setSubAcordeonAbierto((prev) => ({
                                      ...prev,
                                      [claveSubAbiertos]: !subAbiertosAbierto,
                                    }))
                                  }
                                >
                                  <span>
                                    Rollos abiertos ({grp.unidadesAbiertos.length} ·{' '}
                                    {formatMetros(grp.metrosAbiertos)} m)
                                  </span>
                                  <Icon
                                    name={subAbiertosAbierto ? 'chevron-down' : 'chevron-right'}
                                    size={14}
                                  />
                                </button>
                                {subAbiertosAbierto ? (
                                  <div className="trs-subacordeon-lista">
                                    {grp.unidadesAbiertos.map((u, idx) => renderFilaAbierto(u, idx + 1))}
                                  </div>
                                ) : null}
                              </div>
                            </>
                          ) : (
                            <div
                              className={`trs-subacordeon ${
                                grp.unidadesAbiertos.length > 0 ? 'is-abierto' : ''
                              }`}
                            >
                              <div className="trs-subacordeon-lista">
                                {grp.unidadesCerrados.map((u, idx) => renderFilaCerrado(u, idx + 1))}
                                {grp.unidadesAbiertos.map((u, idx) => renderFilaAbierto(u, idx + 1))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {error ? (
          <div className="alert alert-error trs-full">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

        <div className="trs-totales-pie trs-full" aria-label="Totales de rollos">
          <div className="trs-total-bloque">
            <span>total rollos enviados:</span>
            <span className="trs-total-valor">{totalesRollos.enviados}</span>
          </div>
          <div className="trs-total-bloque">
            <span>total recibido:</span>
            <span className="trs-total-valor">{totalesRollos.recibido}</span>
          </div>
        </div>

        <div className="modal-footer trs-full">
          <button type="button" className="btn btn-outline" onClick={onVolver} disabled={saving}>
            {soloLectura ? 'Cerrar' : 'Cancelar'}
          </button>
          {!soloLectura ? (
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />}
              {esEdicion ? 'Guardar cambios' : 'Guardar traspaso'}
            </button>
          ) : null}
        </div>
      </form>
    </section>
  )
}

function DevolverTraspasoModal({ traspaso, envId, actor, onClose, onDone }) {
  const toast = useToast()
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (motivo.trim().length < 5) {
      setError('Debe indicar el motivo de la devolución (mínimo 5 caracteres).')
      return
    }
    setSaving(true)
    try {
      await devolverTraspasoEnTransito(envId, traspaso, motivo.trim(), actor)
      toast.success(
        `Traspaso ${traspaso.codigo || ''} devuelto a ${
          traspaso.origenNombre || 'origen'
        } por ${actor?.usuarioNombre || 'usuario actual'}: stock restaurado.`
      )
      onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`Devolver traspaso ${traspaso.codigo || ''} a origen`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="trs-devolver-form" className="btn btn-warning" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="rotate-ccw" size={16} />} Confirmar devolución
          </button>
        </>
      }
    >
      <form id="trs-devolver-form" className="form-grid" onSubmit={submit} noValidate>
        <div className="alert alert-warning full">
          <Icon name="alert" size={15} />
          <span>
            La mercadería de <strong>{traspaso.codigo || ''}</strong> regresará de{' '}
            <strong>{traspaso.destinoNombre}</strong> hacia <strong>{traspaso.origenNombre}</strong>,
            se desbloqueará el tránsito y se restaurará el stock en{' '}
            <strong>{traspaso.origenNombre}</strong>.
          </span>
        </div>

        <Field label="Responsable de la devolución" className="full">
          <input className="input" disabled value={actor?.usuarioNombre || 'Usuario actual'} />
        </Field>

        <Field label="Motivo de la devolución" required htmlFor="trs-ret-motivo" className="full">
          <textarea
            id="trs-ret-motivo"
            className="textarea"
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Explique por qué se devuelve la mercadería a su origen…"
          />
        </Field>

        {error ? (
          <div className="alert alert-error full">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}
      </form>
    </Modal>
  )
}