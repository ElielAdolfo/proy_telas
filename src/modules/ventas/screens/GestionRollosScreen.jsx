// ============================================================================
// GESTIÓN DE ROLLOS — Módulo Ventas (ventas_rollos)
// ============================================================================
// Rollos CERRADOS (sellados) vs rollos ABIERTOS (metraje) por sucursal:
//   · "Abrir Rollo": pasa 1 rollo cerrado a abierto con metraje confirmado
//     (AbrirRolloModal modo 'abrir' — confirmación obligatoria).
//   · "Cerrar Rollo": revierte la apertura SOLO si metrosVendidos === 0
//     (AbrirRolloModal modo 'cerrar' — exige motivo, queda auditado).
//   · Con ventas registradas la reversión NO se ofrece (regla permanente).
//   · EN_TRASPASO / TRASPASADO / REVERTIDO se muestran informativos (no
//     vendibles) con badge muted.
// Sección de auditoría de rollos (aperturas, reversiones, ventas y
// anulaciones) colapsable bajo demanda.
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState } from '../../../shared/components/Common'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listWhere } from '../../../shared/services/firestoreService'
import { TEXTIL_COLS, listarTextil, actorFromSession } from '../../../shared/services/textilService'
import {
  listarInventarioSucursal,
  metrosDisponiblesDe,
  listarAuditoriaRollos,
} from '../../../shared/services/ventas/inventarioService'
import { AbrirRolloModal } from '../../../shared/components/ventas/AbrirRolloModal'
import { formatMetros } from '../../../shared/services/ventas/arqueo'

const MODULE_KEY = 'ventas_rollos'

/** Sucursales activas de una empresa (selector de superadmin) */
const cargarSucursales = async (envId, companyId) => {
  const docs = await listWhere(envId, 'branches', [['companyId', '=', companyId]])
  return docs
    .filter((b) => !b.deleted && b.enabled !== false)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'))
}

/** Etiquetas y badges de la auditoría de rollos */
const ETIQUETA_OPERACION = {
  ABRIR_ROLLO: 'Abrir rollo',
  CERRAR_ROLLO: 'Cerrar rollo',
  VENTA_METROS: 'Venta metros',
  ANULACION_VENTA: 'Anulación venta',
  TRASPASO_SALIDA: 'Traspaso salida',
  TRASPASO_ENTRADA: 'Traspaso entrada',
}
const BADGE_OPERACION = {
  ABRIR_ROLLO: 'badge-soft',
  CERRAR_ROLLO: 'badge-warning',
  VENTA_METROS: 'badge-muted',
  ANULACION_VENTA: 'badge-danger',
  TRASPASO_SALIDA: 'badge-muted',
  TRASPASO_ENTRADA: 'badge-muted',
}

const idCorto = (id) => `#${String(id || '').slice(0, 6)}`

function RollosResponsivoStyles() {
  return (
    <style>{`
      .gr-desktop-only { display: block; }
      .gr-mobile-only { display: none; }

      @media (max-width: 720px) {
        .gr-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .gr-screen .toolbar .search,
        .gr-screen .toolbar .select,
        .gr-screen .toolbar .btn {
          width: 100%;
        }
        .gr-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .gr-desktop-only { display: none; }
        .gr-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .gr-grid { grid-template-columns: 1fr !important; }
      }

      .gr-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
        gap: 12px;
        align-items: start;
      }
      .gr-card { gap: 10px; }
      .gr-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .gr-stock-line { display: flex; gap: 6px; flex-wrap: wrap; }
      .gr-rollo-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 8px 0;
        border-top: 1px dashed var(--border-color, #e2e8f0);
        font-size: 0.85rem;
      }
      .gr-rollo-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .gr-otros { font-size: 0.8rem; color: var(--text-muted, #64748b); display: flex; flex-direction: column; gap: 4px; }
      .gr-aud-mini {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 0.82rem;
      }
      .gr-aud-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .gr-aud-sub { font-size: 0.78rem; color: var(--text-muted, #64748b); }
    `}</style>
  )
}

export default function GestionRollosScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, activeBranch, can } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [sucursales, setSucursales] = useState([]) // superadmin
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [search, setSearch] = useState('')
  const [filtro, setFiltro] = useState('all') // all | cerrados | abiertos
  const [data, setData] = useState(null) // { inventario, colores }
  const [rolloModal, setRolloModal] = useState(null) // { modo, producto }
  const [auditoria, setAuditoria] = useState({ visible: false, items: null })

  const canEdit = can(MODULE_KEY, 'edit')
  const canView = can(MODULE_KEY, 'view')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null
  const branch = isSuperAdmin
    ? sucursales.find((b) => b.id === selectedBranchId) || null
    : activeBranch
  const branchId = branch?.id || null
  const actor = actorFromSession(user, company)

  useEffect(() => {
    setSelectedCompanyId('')
    setSelectedBranchId('')
    setSucursales([])
    setAuditoria({ visible: false, items: null })
  }, [envId])

  // Al cambiar de empresa (superadmin) se resetea la sucursal y se cargan las activas
  useEffect(() => {
    setSelectedBranchId('')
    setAuditoria({ visible: false, items: null })
    if (isSuperAdmin && companyId) {
      cargarSucursales(envId, companyId)
        .then(setSucursales)
        .catch(() => setSucursales([]))
    } else if (!companyId) {
      setSucursales([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, isSuperAdmin])

  const load = async () => {
    if (!companyId || !branchId) {
      setData(null)
      return
    }
    try {
      const [inventario, colores] = await Promise.all([
        listarInventarioSucursal(envId, companyId, branchId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
      ])
      setData({ inventario, colores })
    } catch (e) {
      setData({ inventario: [], colores: [] })
      toast.error(e.message || 'No se pudo cargar el inventario de rollos de la sucursal.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId])

  // Mapa colorId → hex para el punto de color
  const colorMap = useMemo(() => {
    const map = new Map()
    for (const c of data?.colores || []) map.set(String(c.id), c.hex || 'transparent')
    return map
  }, [data])

  const filtered = useMemo(() => {
    if (!data) return null
    let list = [...data.inventario]
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((inv) =>
        [inv.proveedorNombre, inv.telaNombre, inv.colorNombre].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      )
    }
    if (filtro === 'cerrados') {
      list = list.filter((inv) => (Number(inv.rollosCerrados) || 0) > 0)
    } else if (filtro === 'abiertos') {
      list = list.filter((inv) => (inv.rollosAbiertos || []).length > 0)
    }
    list.sort(
      (a, b) =>
        String(a.proveedorNombre || '').localeCompare(String(b.proveedorNombre || ''), 'es') ||
        String(a.telaNombre || '').localeCompare(String(b.telaNombre || ''), 'es') ||
        String(a.colorNombre || '').localeCompare(String(b.colorNombre || ''), 'es')
    )
    return list
  }, [data, search, filtro])

  const filtersActive = Boolean(search.trim()) || filtro !== 'all'

  /** Apertura de rollo: confirmación con metraje editable (modal obligatorio) */
  const abrirRollo = (inv) => {
    setRolloModal({
      modo: 'abrir',
      producto: {
        companyId: inv.companyId,
        branchId: inv.branchId,
        branchNombre: inv.branchNombre,
        proveedorId: inv.proveedorId,
        proveedorNombre: inv.proveedorNombre,
        telaId: inv.telaId,
        telaNombre: inv.telaNombre,
        colorId: inv.colorId,
        colorNombre: inv.colorNombre,
        inventarioDocId: inv.id,
        metraje: inv.metrajeEstandar,
      },
    })
  }

  /** Reversión de apertura (solo rollos sin ventas — regla permanente) */
  const cerrarRollo = (inv, r) => {
    setRolloModal({
      modo: 'cerrar',
      producto: {
        companyId: inv.companyId,
        branchId: inv.branchId,
        branchNombre: inv.branchNombre,
        proveedorId: inv.proveedorId,
        proveedorNombre: inv.proveedorNombre,
        telaId: inv.telaId,
        telaNombre: inv.telaNombre,
        colorId: inv.colorId,
        colorNombre: inv.colorNombre,
        inventarioDocId: inv.id,
        rolloId: r.id,
        metrajeInicial: r.metrajeInicial,
        metrosVendidos: r.metrosVendidos,
        origenNumeroRollo: r.origenNumeroRollo,
        abiertoPor: r.abiertoPor,
        abiertoFecha: r.abiertoFecha,
      },
    })
  }

  /** Auditoría de rollos (se carga al abrir la sección) */
  const toggleAuditoria = () => {
    if (auditoria.visible) {
      setAuditoria({ visible: false, items: null })
      return
    }
    setAuditoria({ visible: true, items: null })
    listarAuditoriaRollos(envId, companyId, null, 100)
      .then((items) => setAuditoria({ visible: true, items }))
      .catch((e) => {
        setAuditoria({ visible: true, items: [] })
        toast.error(e.message || 'No se pudo cargar la auditoría de rollos.')
      })
  }

  const refrescarTrasOperacion = () => {
    load()
    if (auditoria.visible) {
      listarAuditoriaRollos(envId, companyId, null, 100)
        .then((items) => setAuditoria({ visible: true, items }))
        .catch(() => setAuditoria({ visible: true, items: [] }))
    }
  }

  const renderProductoCard = (inv) => {
    const abiertosVendibles = (inv.rollosAbiertos || []).filter((r) => r.estado === 'ABIERTO')
    const otros = (inv.rollosAbiertos || []).filter((r) => r.estado !== 'ABIERTO')
    const hex = colorMap.get(String(inv.colorId)) || 'transparent'
    return (
      <div className="pos-card gr-card" key={inv.id}>
        <div className="gr-card-top">
          <span className="pos-card-title">
            <span
              className="color-dot"
              style={{ background: hex, marginRight: 6 }}
              aria-hidden="true"
            />
            {inv.proveedorNombre || '—'} · {inv.telaNombre || '—'} · {inv.colorNombre || '—'}
          </span>
          {canEdit && (Number(inv.rollosCerrados) || 0) > 0 ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => abrirRollo(inv)}>
              <Icon name="plus" size={14} /> Abrir Rollo
            </button>
          ) : null}
        </div>

        <div className="gr-stock-line">
          <span className="chip">{Number(inv.rollosCerrados) || 0} rollo(s) cerrado(s)</span>
          <span className="chip">
            {formatMetros(inv.metrosAbiertos)} m abiertos ({(inv.rollosAbiertos || []).length})
          </span>
        </div>

        {abiertosVendibles.map((r) => (
          <div className="gr-rollo-row" key={r.id}>
            <div className="gr-rollo-info">
              <span className="cell-main">{r.origenNumeroRollo || idCorto(r.id)}</span>
              <span className="cell-sub">
                inicial {formatMetros(r.metrajeInicial)} m · vendido {formatMetros(r.metrosVendidos)} m · disponible{' '}
                {formatMetros(metrosDisponiblesDe(r))} m
              </span>
              <span className="cell-sub">
                Abierto por {r.abiertoPor?.usuarioNombre || '—'}
                {r.abiertoFecha ? ` el ${r.abiertoFecha}` : ''}
                {r.abiertoHora ? ` ${r.abiertoHora}` : ''}
              </span>
            </div>
            {Number(r.metrosVendidos || 0) > 0 ? (
              <span className="badge badge-soft">con ventas</span>
            ) : canEdit ? (
              <button
                type="button"
                className="btn btn-sm btn-warning-soft"
                onClick={() => cerrarRollo(inv, r)}
                title="Revertir la apertura (solo si no tiene ventas)"
              >
                <Icon name="refresh" size={14} /> Cerrar Rollo (Revertir apertura)
              </button>
            ) : null}
          </div>
        ))}

        {otros.length > 0 ? (
          <div className="gr-otros">
            {otros.map((r) => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="badge badge-muted">
                  {r.estado === 'EN_TRASPASO'
                    ? 'En traspaso'
                    : r.estado === 'TRASPASADO'
                      ? 'Traspasado'
                      : r.estado === 'REVERTIDO'
                        ? 'Revertido'
                        : r.estado}
                </span>
                <span>
                  {r.origenNumeroRollo || idCorto(r.id)} · {formatMetros(r.metrajeInicial)} m
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    )
  }

  const renderAuditoriaFila = (a) => (
    <div className="gr-aud-mini" key={a.id}>
      <div className="gr-aud-top">
        <span className={`badge ${BADGE_OPERACION[a.operacion] || 'badge-muted'}`}>
          {ETIQUETA_OPERACION[a.operacion] || a.operacion}
        </span>
        <span className="gr-aud-sub">
          {a.fecha} {a.hora}
        </span>
      </div>
      <div>
        <strong>
          {a.producto?.proveedorNombre || '—'} · {a.producto?.telaNombre || '—'} ·{' '}
          {a.producto?.colorNombre || '—'}
        </strong>
      </div>
      <div className="gr-aud-sub">
        Metraje: {formatMetros(a.metraje)} m · Ejecutor: {a.usuarioNombre || '—'}
        {a.branchNombre ? ` · ${a.branchNombre}` : ''}
      </div>
      {a.motivo ? <div className="gr-aud-sub">Motivo: {a.motivo}</div> : null}
      {a.abiertoPor?.usuarioNombre ? (
        <div className="gr-aud-sub">Apertura original: {a.abiertoPor.usuarioNombre}</div>
      ) : null}
    </div>
  )

  if (!companyId) {
    return (
      <div className="gr-screen">
        <RollosResponsivoStyles />
        <PageHeader
          icon="layers"
          title="Gestión de Rollos"
          description="Rollos cerrados (sellados) vs. rollos abiertos (metraje) por sucursal. La apertura de rollos requiere confirmación y la reversión queda auditada."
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
          icon="layers"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuya gestión de rollos desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar sus rollos.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="gr-screen">
        <RollosResponsivoStyles />
        <PageHeader
          icon="layers"
          title="Gestión de Rollos"
          description="Rollos cerrados (sellados) vs. rollos abiertos (metraje) por sucursal. La apertura de rollos requiere confirmación y la reversión queda auditada."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar la gestión de rollos del módulo ventas. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  if (!branchId) {
    return (
      <div className="gr-screen">
        <RollosResponsivoStyles />
        <PageHeader
          icon="layers"
          title="Gestión de Rollos"
          description="Rollos cerrados (sellados) vs. rollos abiertos (metraje) por sucursal. La apertura de rollos requiere confirmación y la reversión queda auditada."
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
              ? 'Seleccione la sucursal cuya gestión de rollos desea administrar.'
              : 'Active una sucursal en la barra de contexto para administrar sus rollos.'
          }
        />
      </div>
    )
  }

  return (
    <div className="gr-screen">
      <RollosResponsivoStyles />
      <PageHeader
        icon="layers"
        title="Gestión de Rollos"
        description="Rollos cerrados (sellados) vs. rollos abiertos (metraje) por sucursal. La apertura de rollos requiere confirmación y la reversión queda auditada."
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

        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar por marca, tela o color…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar productos en inventario"
          />
        </div>

        <select
          className="select"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          aria-label="Filtrar productos por tipo de stock"
        >
          <option value="all">Todos los productos</option>
          <option value="cerrados">Solo con rollos cerrados</option>
          <option value="abiertos">Solo con rollos abiertos</option>
        </select>

        <span className="list-count">{filtered ? `${filtered.length} producto(s)` : ''}</span>
      </div>

      {/* LISTA DE PRODUCTOS (rollos cerrados / abiertos) */}
      {!filtered ? (
        <TableLoading />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="boxes"
          title={filtersActive ? 'Sin resultados' : 'Aún no hay inventario en esta sucursal'}
          description={
            filtersActive
              ? 'Ajuste la búsqueda o el filtro para encontrar productos.'
              : 'El inventario de la sucursal se crea al recibir traspasos del Almacén Central (rollos cerrados y abiertos).'
          }
        />
      ) : (
        <div className="gr-grid" aria-label="Productos con rollos">
          {filtered.map((inv) => renderProductoCard(inv))}
        </div>
      )}

      {/* AUDITORÍA DE ROLLOS (colapsable) */}
      <div className="mt-2" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="flex-between">
          <button type="button" className="btn btn-outline" onClick={toggleAuditoria}>
            <Icon name="history" size={16} /> {auditoria.visible ? 'Ocultar auditoría de rollos' : 'Ver auditoría de rollos'}
          </button>
          {auditoria.visible && auditoria.items ? (
            <span className="list-count">{auditoria.items.length} movimiento(s)</span>
          ) : null}
        </div>

        {auditoria.visible ? (
          !auditoria.items ? (
            <TableLoading rows={4} />
          ) : auditoria.items.length === 0 ? (
            <div className="card">
              <EmptyState
                icon="history"
                title="Sin movimientos auditados"
                description="Las aperturas, reversiones, ventas de metros y anulaciones de rollos se registrarán aquí."
              />
            </div>
          ) : (
            <>
              {/* Auditoría WEB: TABLA */}
              <div className="table-wrap gr-desktop-only">
                <table className="table" aria-label="Auditoría de rollos">
                  <thead>
                    <tr>
                      <th>Fecha / Hora</th>
                      <th>Operación</th>
                      <th>Producto</th>
                      <th>Metraje</th>
                      <th>Ejecutor</th>
                      <th>Motivo</th>
                      <th>Apertura original</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditoria.items.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <span className="cell-main">{a.fecha || '—'}</span>
                          <span className="cell-sub">{a.hora || ''}</span>
                        </td>
                        <td>
                          <span className={`badge ${BADGE_OPERACION[a.operacion] || 'badge-muted'}`}>
                            {ETIQUETA_OPERACION[a.operacion] || a.operacion}
                          </span>
                        </td>
                        <td>
                          <span className="cell-main">
                            {a.producto?.proveedorNombre || '—'} · {a.producto?.telaNombre || '—'}
                          </span>
                          <span className="cell-sub">
                            {a.producto?.colorNombre || '—'}
                            {a.branchNombre ? ` · ${a.branchNombre}` : ''}
                          </span>
                        </td>
                        <td>{formatMetros(a.metraje)} m</td>
                        <td>{a.usuarioNombre || '—'}</td>
                        <td>{a.motivo || <span className="cell-sub">—</span>}</td>
                        <td>{a.abiertoPor?.usuarioNombre || <span className="cell-sub">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Auditoría CELULAR: CARDS */}
              <div className="gr-mobile-only" aria-label="Auditoría de rollos">
                {auditoria.items.map(renderAuditoriaFila)}
              </div>
            </>
          )
        ) : null}
      </div>

      {rolloModal ? (
        <AbrirRolloModal
          open
          onClose={() => setRolloModal(null)}
          envId={envId}
          modo={rolloModal.modo}
          producto={rolloModal.producto}
          actor={actor}
          onDone={refrescarTrasOperacion}
        />
      ) : null}
    </div>
  )
}
