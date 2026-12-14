import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listWhere } from '../../../shared/services/firestoreService'
import {
  TEXTIL_COLS,
  actorFromSession,
  listarTextil,
  formatear5Decimales,
  redondearMax5,
  registrarAuditoria,
} from '../../../shared/services/textilService'
import {
  MODO_PRECIO,
  listarPreciosSucursal,
  guardarPrecioSucursal,
} from '../../../shared/services/ventas/preciosService'

const MODULE_KEY = 'ventas_precios_sucursal'

const buscarPorId = (lista, id) => {
  const target = String(id ?? '').trim()
  if (!target || !Array.isArray(lista)) return null
  return lista.find((item) => String(item.id ?? '') === target) || null
}

const normalizarTexto = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase()

const soloNumero = (v) => String(v ?? '').replace(/[^\d.]/g, '')

function formatearNumeroLimpio(num) {
  const n = Number(num)
  if (!Number.isFinite(n) || n <= 0) return ''
  return String(redondearMax5(n))
}

/** Redondeo hacia arriba a 2 decimales (ej: 1.3333 -> 1.34, 4.2111 -> 4.22) */
export function redondearArriba2Decimales(valor) {
  const n = Number(valor)
  if (!Number.isFinite(n) || n <= 0) return 0
  const escalado = Number((n * 100).toFixed(7))
  return Math.ceil(escalado) / 100
}

function resolverUbicacionSucursal(docStock = {}, sucursales = []) {
  const destinoObj =
    docStock?.destinoUbicacion && typeof docStock.destinoUbicacion === 'object'
      ? docStock.destinoUbicacion
      : null

  const rawId = String(
    destinoObj?.rawId ??
      destinoObj?.id ??
      docStock?.ubicacionDestinoId ??
      docStock?.sucursalId ??
      docStock?.branchId ??
      docStock?.ubicacionId ??
      ''
  ).trim()

  const nombreRaw = String(
    destinoObj?.nombre ??
      destinoObj?.etiqueta ??
      docStock?.sucursalDestino ??
      docStock?.branchNombre ??
      docStock?.sucursalNombre ??
      ''
  ).trim()

  if (rawId && rawId !== 'central' && rawId !== 'almacen_central') {
    const branch = buscarPorId(sucursales, rawId)
    return {
      id: branch ? String(branch.id) : rawId,
      nombre: branch?.name || nombreRaw || 'Sucursal',
      tipo: 'sucursal',
    }
  }

  if (nombreRaw && !nombreRaw.toLowerCase().includes('central')) {
    const branchPorNombre = (sucursales || []).find(
      (b) => normalizarTexto(b.name) === normalizarTexto(nombreRaw)
    )
    return {
      id: branchPorNombre ? String(branchPorNombre.id) : `nombre:${normalizarTexto(nombreRaw)}`,
      nombre: branchPorNombre?.name || nombreRaw,
      tipo: 'sucursal',
    }
  }

  return { id: 'central', nombre: 'Almacén Central', tipo: 'almacen' }
}

const cargarSucursalesActivas = async (envId, companyId) => {
  try {
    const docs = await listWhere(envId, 'branches', [['companyId', '=', companyId]])
    return (docs || [])
      .filter((b) => !b.deleted && b.enabled !== false)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'))
  } catch {
    return []
  }
}

export default function PreciosSucursalScreen() {
  const { envId } = useEnvironment()
  const {
    user,
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    activeBranch,
    branchOptions = [],
    can,
  } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [sucursales, setSucursales] = useState([])
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [modalFila, setModalFila] = useState(null)

  const canView = can(MODULE_KEY, 'view') || can('ventas_pos', 'view') || can('textil_stock', 'view')
  const canEdit = can(MODULE_KEY, 'edit') || can(MODULE_KEY, 'create') || can('ventas_pos', 'edit')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null

  const branch = isSuperAdmin
    ? sucursales.find((b) => String(b.id) === String(selectedBranchId)) || null
    : activeBranch || (branchOptions.length === 1 ? branchOptions[0] : null)
  const branchId = branch?.id ? String(branch.id) : ''
  const branchName = branch?.name || ''

  const actor = useMemo(() => actorFromSession(user, company), [user, company])

  useEffect(() => {
    setSelectedBranchId('')
    if (!companyId) {
      setSucursales([])
      return
    }
    cargarSucursalesActivas(envId, companyId)
      .then(setSucursales)
      .catch(() => setSucursales([]))
  }, [envId, companyId])

  const load = async () => {
    if (!companyId || !branchId) {
      setData(null)
      return
    }
    try {
      const [
        stockDocs,
        preciosDocs,
        relacionesPTV,
        proveedores,
        telas,
        colores,
        monedas,
        sucursalesLista,
      ] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.stock, companyId),
        listarPreciosSucursal(envId, companyId, branchId).catch(() => []),
        listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId).catch(() => []),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
        cargarSucursalesActivas(envId, companyId),
      ])

      const preciosDeSucursal = (preciosDocs || []).filter(
        (p) =>
          !p.deleted &&
          p.enabled !== false &&
          (String(p.branchId ?? '') === String(branchId) ||
            String(p.sucursalId ?? '') === String(branchId))
      )

      const mapaStockSucursal = new Map()
      for (const s of stockDocs || []) {
        if (!s || s.deleted || s.enabled === false) continue
        if ((Number(s.cantidadRollos) || 0) <= 0) continue

        const ub = resolverUbicacionSucursal(s, sucursalesLista)
        if (ub.tipo !== 'sucursal') continue
        const coincideId = String(ub.id) === String(branchId)
        const coincideNombre = branchName && normalizarTexto(ub.nombre) === normalizarTexto(branchName)
        if (!coincideId && !coincideNombre) continue

        const provObj = buscarPorId(proveedores, s.proveedorId)
        const telaObj = buscarPorId(telas, s.telaId)
        const provId = provObj?.id ?? s.proveedorId ?? null
        const telaId = telaObj?.id ?? s.telaId ?? null
        const provNombre = s.proveedorNombre || provObj?.nombre || 'Sin empresa'
        const telaNombre = s.telaNombre || telaObj?.nombre || 'Sin tipo de tela'

        const provKey = String(provId ?? '').trim() || normalizarTexto(provNombre)
        const telaKey = String(telaId ?? '').trim() || normalizarTexto(telaNombre)
        const clave = `${provKey}::${telaKey}`

        const cant = Number(s.cantidadRollos) || 0
        const met = Number(s.metrajeActual ?? s.metrajePorRollo ?? s.metraje ?? 0) || 0

        if (!mapaStockSucursal.has(clave)) {
          mapaStockSucursal.set(clave, {
            id: clave,
            branchId,
            branchName: ub.nombre || branchName,
            proveedorId: provId,
            proveedorNombre: provNombre,
            telaId: telaId,
            telaNombre: telaNombre,
            totalRollos: 0,
            metrosTotales: 0,
            metrajeStock: met > 0 ? met : 0,
            colores: new Map(),
          })
        }

        const entry = mapaStockSucursal.get(clave)
        entry.totalRollos += cant
        entry.metrosTotales = redondearMax5(entry.metrosTotales + cant * met)
        if (met > 0 && !(entry.metrajeStock > 0)) {
          entry.metrajeStock = met
        }

        const cNombre = s.colorNombre || buscarPorId(colores, s.colorId)?.nombre || 'Color'
        const cHex = s.colorHex || buscarPorId(colores, s.colorId)?.hex || '#cbd5e1'
        entry.colores.set(cNombre, { nombre: cNombre, hex: cHex })
      }

      const filasEnStock = Array.from(mapaStockSucursal.values())
        .map((item) => {
          const precioGuardado =
            preciosDeSucursal.find(
              (p) =>
                (item.proveedorId &&
                  p.proveedorId &&
                  String(p.proveedorId) === String(item.proveedorId) &&
                  item.telaId &&
                  p.telaId &&
                  String(p.telaId) === String(item.telaId)) ||
                (normalizarTexto(p.proveedorNombre) === normalizarTexto(item.proveedorNombre) &&
                  normalizarTexto(p.telaNombre) === normalizarTexto(item.telaNombre))
            ) || null

          const relPTV =
            (relacionesPTV || []).find(
              (r) =>
                !r.deleted &&
                r.enabled !== false &&
                item.proveedorId &&
                item.telaId &&
                String(r.proveedorId) === String(item.proveedorId) &&
                String(r.telaId) === String(item.telaId)
            ) || null

          const refPTV = Number(relPTV?.metrajeReferencia) || 0
          const tieneValorReferenciaPTV = refPTV > 0

          const pMetro = precioGuardado
            ? Number(precioGuardado.precioMetroMinorista ?? precioGuardado.precioMetro) || 0
            : null
          const pRollo = precioGuardado
            ? Number(precioGuardado.precioRolloTotal ?? precioGuardado.precioRollo) || 0
            : null
          const pMetroRolloGuardado = precioGuardado
            ? Number(precioGuardado.precioMetroRollo) || 0
            : 0

          const minMayorista =
            precioGuardado?.metrosMinMayorista != null && Number(precioGuardado.metrosMinMayorista) > 0
              ? Number(precioGuardado.metrosMinMayorista)
              : null
          const pMetroMayorista =
            precioGuardado?.precioMetroMayoristaCorte != null &&
            Number(precioGuardado.precioMetroMayoristaCorte) > 0
              ? Number(precioGuardado.precioMetroMayoristaCorte)
              : precioGuardado?.precioMetroMayorista != null &&
                  Number(precioGuardado.precioMetroMayorista) > 0
                ? Number(precioGuardado.precioMetroMayorista)
                : null

          const valorReferencia = tieneValorReferenciaPTV
            ? refPTV
            : Number(precioGuardado?.metrajeEstandar) > 0
              ? Number(precioGuardado.metrajeEstandar)
              : item.metrajeStock || 50

          const metroRolloDerivado =
            (Number(pRollo) || 0) > 0 && valorReferencia > 0
              ? redondearMax5((Number(pRollo) || 0) / valorReferencia)
              : pMetroRolloGuardado > 0
                ? pMetroRolloGuardado
                : 0

          return {
            ...item,
            metrajeEstandar: valorReferencia,
            valorReferencia,
            tieneValorReferenciaPTV,
            coloresLista: Array.from(item.colores.values()),
            precioDoc: precioGuardado,
            precioMetro: pMetro,
            precioRollo: pRollo,
            precioMetroRollo: metroRolloDerivado,
            metrosMinMayorista: minMayorista,
            precioMetroMayorista: pMetroMayorista,
            unidadVenta: precioGuardado?.unidadVenta || 'metro',
            monedaId: precioGuardado?.monedaId || monedas?.[0]?.id || null,
          }
        })
        .sort(
          (a, b) =>
            String(a.telaNombre).localeCompare(String(b.telaNombre), 'es') ||
            String(a.proveedorNombre).localeCompare(String(b.proveedorNombre), 'es')
        )

      setData({
        filasEnStock,
        preciosDeSucursal,
        proveedores,
        telas,
        monedas,
      })
    } catch (e) {
      setData({ filasEnStock: [], preciosDeSucursal: [], proveedores: [], telas: [], monedas: [] })
      toast.error(e.message || 'No se pudo cargar los precios por sucursal.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId, branchName])

  const filasFiltradas = useMemo(() => {
    const lista = data?.filasEnStock || []
    const q = search.trim().toLowerCase()
    if (!q) return lista
    return lista.filter((f) =>
      [f.proveedorNombre, f.telaNombre, ...f.coloresLista.map((c) => c.nombre)].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    )
  }, [data?.filasEnStock, search])

  const guardarPrecioFila = async (formValores) => {
    if (!companyId || !branchId || !modalFila) return

    if (!modalFila.proveedorId || !modalFila.telaId) {
      throw new Error(
        'Este registro de stock no tiene enlazado el ID de empresa/proveedor o tipo de tela.'
      )
    }

    const refMetros = Number(formValores.valorReferencia) || 0
    if (refMetros <= 0) {
      throw new Error(
        'Indique el metraje de referencia del rollo (mayor a 0 m) para calcular el precio por rollo.'
      )
    }

    const pMetro = redondearMax5(Number(formValores.precioMetro) || 0)
    const pRolloRef = redondearMax5(Number(formValores.precioRolloReferencia) || 0)
    const pMetroRollo = redondearMax5(Number(formValores.precioMetroRollo) || 0)

    if (pMetro <= 0 && pRolloRef <= 0 && pMetroRollo <= 0) {
      throw new Error(
        'Ingrese un precio por metro, un precio total de rollo de referencia o un precio por metro de rollo.'
      )
    }

    const minMayorista = redondearMax5(Number(formValores.metrosMinMayorista) || 0)
    const pMetroMayorista = redondearMax5(Number(formValores.precioMetroMayorista) || 0)
    const mayoristaActivo = minMayorista > 0 && pMetroMayorista > 0

    if ((minMayorista > 0 || pMetroMayorista > 0) && !mayoristaActivo) {
      throw new Error(
        'Indique a partir de cuántos metros y el precio por metro mayorista (o deje ambos vacíos).'
      )
    }

    const metroRolloFinal =
      pMetroRollo > 0
        ? pMetroRollo
        : pRolloRef > 0
          ? redondearMax5(pRolloRef / refMetros)
          : pMetro

    const rolloTotalReferencia =
      pRolloRef > 0
        ? pRolloRef
        : redondearMax5(metroRolloFinal * refMetros)

    const precioMetroMinoristaPos = pMetro > 0 ? pMetro : metroRolloFinal

    const monedaObj = buscarPorId(data?.monedas, formValores.monedaId)
    const monedaCodigo = monedaObj?.codigo || 'Bs'
    const esEdicion = Boolean(modalFila.precioDoc?.id)

    await guardarPrecioSucursal(envId, {
      companyId,
      branchId,
      branchNombre: branchName,
      proveedorId: modalFila.proveedorId,
      proveedorNombre: modalFila.proveedorNombre,
      telaId: modalFila.telaId,
      telaNombre: modalFila.telaNombre,
      metrajeEstandar: refMetros,
      modo: MODO_PRECIO.FIJO,
      precioMetroMinorista: precioMetroMinoristaPos,
      metrosMinMayorista: mayoristaActivo ? minMayorista : 0,
      precioMetroMayoristaCorte: mayoristaActivo ? pMetroMayorista : 0,
      precioMetroRollo: metroRolloFinal,
      precioRolloTotal: rolloTotalReferencia,
      monedaCodigo,
      actor,
    })

    await registrarAuditoria(envId, {
      companyId,
      operacion: esEdicion ? 'editar_precio_sucursal' : 'crear_precio_sucursal',
      coleccion: 'precios_sucursal',
      registroId: `${companyId}__${branchId}__${modalFila.proveedorId}__${modalFila.telaId}`,
      registroLabel: `${company?.name || companyId} · ${branchName} · ${modalFila.proveedorNombre} · ${modalFila.telaNombre}`,
      actor,
    })

    toast.success(
      `Precio guardado para ${modalFila.telaNombre} (${modalFila.proveedorNombre}) en ${branchName}.`
    )
    setModalFila(null)
    await load()
  }

  if (!companyId) {
    return (
      <div>
        <PageHeader
          icon="tag"
          title="Precios por sucursal"
          description="Asigne precios a los tipos de tela en stock de la sucursal."
        />
        <EmptyState
          icon="tag"
          title="Sin empresa activa"
          description="Seleccione una empresa para administrar precios por sucursal."
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div>
        <PageHeader icon="tag" title="Precios por sucursal" description="Precios de venta en sucursal." />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar los precios por sucursal."
        />
      </div>
    )
  }

  if (!branchId) {
    return (
      <div>
        <PageHeader icon="tag" title="Precios por sucursal" description="Precios de venta en sucursal." />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
            >
              <option value="">Seleccione una sucursal…</option>
              {sucursales.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <EmptyState
          icon="store"
          title="Sin sucursal activa"
          description="Seleccione o active una sucursal para asignar precios."
        />
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        icon="tag"
        title={`Precios por sucursal · ${branchName}`}
        description={`Precios de venta en ${branchName} (${company.name}).`}
      />

      <div className="toolbar">
        {isSuperAdmin ? (
          <select
            className="select"
            value={selectedCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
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
          >
            <option value="">Seleccione una sucursal…</option>
            {sucursales.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : null}

        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar tipo de tela, empresa o color…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <span className="list-count">
          {data ? `${filasFiltradas.length} tela(s)` : ''}
        </span>
      </div>

      <div className="table-wrap">
        <table className="table" aria-label="Precios por sucursal">
          <thead>
            <tr>
              <th>Tipo de tela</th>
              <th>Precio metro</th>
              <th>Precio por mayor</th>
              <th>Precio rollo (ref.)</th>
              <th className="cell-actions">Precio</th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr>
                <td colSpan={5}>
                  <TableLoading />
                </td>
              </tr>
            ) : filasFiltradas.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState
                    icon="tag"
                    title="Sin tipos de tela en stock"
                    description={`Cuando ingresen rollos a ${branchName}, aparecerán aquí para asignarles precio.`}
                  />
                </td>
              </tr>
            ) : (
              filasFiltradas.map((f) => {
                const tienePrecio =
                  (Number(f.precioMetro) || 0) > 0 || (Number(f.precioRollo) || 0) > 0
                const tieneMayorista =
                  (Number(f.metrosMinMayorista) || 0) > 0 &&
                  (Number(f.precioMetroMayorista) || 0) > 0
                const mon = f.precioDoc?.monedaCodigo || buscarPorId(data.monedas, f.monedaId)?.codigo || 'Bs'

                return (
                  <tr key={f.id}>
                    <td>
                      <div className="cell-main">{f.telaNombre}</div>
                      <div className="cell-sub" style={{ marginTop: 1 }}>
                        {f.proveedorNombre} · Ref: {formatear5Decimales(f.valorReferencia)} m
                      </div>
                      <div
                        className="cell-sub"
                        style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}
                      >
                        {f.coloresLista.map((c) => (
                          <span
                            key={c.nombre}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <span
                              className="color-dot"
                              style={{ width: 10, height: 10, backgroundColor: c.hex }}
                              aria-hidden="true"
                            />
                            {c.nombre}
                          </span>
                        ))}
                      </div>
                    </td>

                    <td>
                      {(Number(f.precioMetro) || 0) > 0
                        ? `${formatear5Decimales(f.precioMetro)} ${mon}`
                        : '—'}
                    </td>

                    <td>
                      {tieneMayorista ? (
                        <>
                          <div>
                            {formatear5Decimales(f.precioMetroMayorista)} {mon}
                          </div>
                          <div className="cell-sub">
                            Desde {formatear5Decimales(f.metrosMinMayorista)} m
                          </div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td>
                      {(Number(f.precioRollo) || 0) > 0 ? (
                        <>
                          <div>
                            {formatear5Decimales(f.precioRollo)} {mon}
                          </div>
                          {(Number(f.precioMetroRollo) || 0) > 0 ? (
                            <div className="cell-sub">
                              {formatear5Decimales(f.precioMetroRollo)} {mon}/m ({formatear5Decimales(f.valorReferencia)} m)
                            </div>
                          ) : null}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="cell-actions">
                      {canEdit ? (
                        <button
                          type="button"
                          className={`btn btn-sm ${tienePrecio ? 'btn-outline' : 'btn-primary'}`}
                          onClick={() => setModalFila(f)}
                        >
                          <Icon name={tienePrecio ? 'edit' : 'plus'} size={14} />
                          {tienePrecio ? 'Editar precio' : 'Poner precio'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {modalFila ? (
        <ModalEditarPrecioSucursal
          fila={modalFila}
          companyName={company.name}
          branchName={branchName}
          monedas={data?.monedas || []}
          onClose={() => setModalFila(null)}
          onSave={guardarPrecioFila}
        />
      ) : null}
    </div>
  )
}

function ModalEditarPrecioSucursal({ fila, companyName, branchName, monedas = [], onClose, onSave }) {
  const refInicial =
    Number(fila.valorReferencia) > 0
      ? Number(fila.valorReferencia)
      : Number(fila.metrajeEstandar) || 50

  const totalInicial =
    fila.precioRollo !== null && Number(fila.precioRollo) > 0 ? Number(fila.precioRollo) : 0

  const metroRolloInicial =
    totalInicial > 0 && refInicial > 0
      ? redondearMax5(totalInicial / refInicial)
      : fila.precioMetroRollo !== null && Number(fila.precioMetroRollo) > 0
        ? Number(fila.precioMetroRollo)
        : 0

  const [valorReferencia, setValorReferencia] = useState(String(refInicial))
  const [precioMetro, setPrecioMetro] = useState(
    fila.precioMetro !== null && fila.precioMetro > 0 ? String(fila.precioMetro) : ''
  )
  const [ultimoEditadoRollo, setUltimoEditadoRollo] = useState('total_ref')
  const [precioRolloReferencia, setPrecioRolloReferencia] = useState(
    totalInicial > 0 ? formatearNumeroLimpio(totalInicial) : ''
  )
  const [precioMetroRollo, setPrecioMetroRollo] = useState(
    metroRolloInicial > 0 ? formatearNumeroLimpio(metroRolloInicial) : ''
  )
  const [metrosMinMayorista, setMetrosMinMayorista] = useState(
    fila.metrosMinMayorista !== null && fila.metrosMinMayorista > 0
      ? String(fila.metrosMinMayorista)
      : ''
  )
  const [precioMetroMayorista, setPrecioMetroMayorista] = useState(
    fila.precioMetroMayorista !== null && fila.precioMetroMayorista > 0
      ? String(fila.precioMetroMayorista)
      : ''
  )
  const [unidadVenta, setUnidadVenta] = useState(fila.unidadVenta || 'metro')
  const [monedaId, setMonedaId] = useState(fila.monedaId || monedas?.[0]?.id || '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const refNum = Number(valorReferencia) || 0
  const totalRefNum = Number(precioRolloReferencia) || 0
  const metroRolloNum = Number(precioMetroRollo) || 0

  const manejarCambioReferencia = (valStr) => {
    const limpio = soloNumero(valStr)
    setValorReferencia(limpio)
    const nuevaRef = Number(limpio) || 0

    if (nuevaRef <= 0) return

    if (ultimoEditadoRollo === 'por_metro') {
      const pm = Number(precioMetroRollo) || 0
      setPrecioRolloReferencia(pm > 0 ? formatearNumeroLimpio(pm * nuevaRef) : '')
    } else {
      const tot = Number(precioRolloReferencia) || 0
      setPrecioMetroRollo(tot > 0 ? formatearNumeroLimpio(tot / nuevaRef) : '')
    }
  }

  const manejarCambioRolloTotalRef = (valStr) => {
    const limpio = soloNumero(valStr)
    setUltimoEditadoRollo('total_ref')
    setPrecioRolloReferencia(limpio)

    const tot = Number(limpio) || 0
    if (refNum > 0 && tot > 0) {
      setPrecioMetroRollo(formatearNumeroLimpio(tot / refNum))
    } else {
      setPrecioMetroRollo('')
    }
  }

  const manejarCambioMetroRollo = (valStr) => {
    const limpio = soloNumero(valStr)
    setUltimoEditadoRollo('por_metro')
    setPrecioMetroRollo(limpio)

    const pm = Number(limpio) || 0
    if (refNum > 0 && pm > 0) {
      setPrecioRolloReferencia(formatearNumeroLimpio(pm * refNum))
    } else {
      setPrecioRolloReferencia('')
    }
  }

  const minNum = Number(metrosMinMayorista) || 0
  const mayNum = Number(precioMetroMayorista) || 0
  const mayoristaListo = minNum > 0 && mayNum > 0

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      await onSave({
        valorReferencia,
        precioMetro,
        precioRolloReferencia: totalRefNum > 0 ? String(totalRefNum) : precioRolloReferencia,
        precioMetroRollo: metroRolloNum > 0 ? String(metroRolloNum) : precioMetroRollo,
        metrosMinMayorista,
        precioMetroMayorista,
        unidadVenta,
        monedaId,
      })
    } catch (err) {
      setError(err.message || 'No se pudo guardar el precio.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={`Precio en ${branchName} · ${fila.telaNombre}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="prc-sucursal-form" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar precio
          </button>
        </>
      }
    >
      <form id="prc-sucursal-form" className="form-grid" onSubmit={handleSubmit} noValidate>
        <div className="cell-sub full">
          Empresa: <strong>{companyName}</strong> · Proveedor / Marca: <strong>{fila.proveedorNombre}</strong>
        </div>

        <Field
          label="Metraje de referencia del rollo (m)"
          htmlFor="prc-ref-metros"
          hint={
            fila.tieneValorReferenciaPTV
              ? `Obtenido de Prov + Tela + Variable: ${refNum} m`
              : 'No tiene en Prov + Tela + Variable; puede ingresarlo aquí (ej: 100)'
          }
        >
          <input
            id="prc-ref-metros"
            className="input"
            inputMode="decimal"
            value={valorReferencia}
            onChange={(e) => manejarCambioReferencia(e.target.value)}
            placeholder="Ej: 100"
          />
        </Field>

        <Field label="Precio por metro (corte normal)" htmlFor="prc-metro">
          <input
            id="prc-metro"
            className="input"
            inputMode="decimal"
            value={precioMetro}
            onChange={(e) => setPrecioMetro(soloNumero(e.target.value))}
            placeholder="0.00"
          />
        </Field>

        <Field
          label={`Precio total rollo (para ${refNum || 0} m ref.)`}
          htmlFor="prc-rollo-ref"
          hint="Al escribir aquí se autocompleta el precio por metro de rollo"
        >
          <input
            id="prc-rollo-ref"
            className="input"
            inputMode="decimal"
            value={precioRolloReferencia}
            onChange={(e) => manejarCambioRolloTotalRef(e.target.value)}
            placeholder="Ej: 370"
          />
        </Field>

        <Field
          label="Precio por metro de rollo (regla de 3)"
          htmlFor="prc-metro-rollo"
          hint="Al escribir aquí se autocompleta el total del rollo de referencia"
        >
          <input
            id="prc-metro-rollo"
            className="input"
            inputMode="decimal"
            value={precioMetroRollo}
            onChange={(e) => manejarCambioMetroRollo(e.target.value)}
            placeholder="Ej: 3.70"
          />
        </Field>

        {refNum > 0 && (totalRefNum > 0 || metroRolloNum > 0) ? (
          <div className="cell-sub full">
            Referencia: <strong>{refNum} m</strong> · Total ref.:{' '}
            <strong>{redondearMax5(totalRefNum)}</strong> · Tarifa rollo:{' '}
            <strong>{redondearMax5(metroRolloNum)} / m</strong> (ej. un rollo de 80 m se
            ajusta a <strong>{redondearArriba2Decimales(80 * metroRolloNum)}</strong>).
          </div>
        ) : null}

        <Field
          label="Por mayor desde (metros)"
          htmlFor="prc-min-mayor"
          hint="Ej: 10 (se activa desde esa cantidad al vender por metro)"
        >
          <input
            id="prc-min-mayor"
            className="input"
            inputMode="decimal"
            value={metrosMinMayorista}
            onChange={(e) => setMetrosMinMayorista(soloNumero(e.target.value))}
            placeholder="Ej: 10"
          />
        </Field>

        <Field
          label="Precio metro por mayor"
          htmlFor="prc-precio-mayor"
          hint="Precio por metro desde los metros indicados"
        >
          <input
            id="prc-precio-mayor"
            className="input"
            inputMode="decimal"
            value={precioMetroMayorista}
            onChange={(e) => setPrecioMetroMayorista(soloNumero(e.target.value))}
            placeholder="0.00"
          />
        </Field>

        {mayoristaListo ? (
          <div className="cell-sub full">
            Se aplicará precio por mayor desde <strong>{minNum} m</strong> en adelante a{' '}
            <strong>{mayNum}</strong> por metro.
          </div>
        ) : null}

        <Field label="Unidad principal de venta" htmlFor="prc-unidad">
          <select
            id="prc-unidad"
            className="select"
            value={unidadVenta}
            onChange={(e) => setUnidadVenta(e.target.value)}
          >
            <option value="metro">Por metro</option>
            <option value="rollo">Por rollo</option>
          </select>
        </Field>

        {monedas.length > 0 ? (
          <Field label="Moneda" htmlFor="prc-moneda">
            <select
              id="prc-moneda"
              className="select"
              value={monedaId}
              onChange={(e) => setMonedaId(e.target.value)}
            >
              {monedas.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.codigo || m.nombre}
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {error ? (
          <div className="alert alert-error full">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}
      </form>
    </Modal>
  )
}