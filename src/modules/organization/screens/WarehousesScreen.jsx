import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Switch } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  nextCode,
  createWarehouse,
  updateWarehouse,
  deleteWarehouse,
  setWarehouseEnabled,
  isExpired,
} from '../../../shared/services/organizationService'
import { listAll as fsListAll } from '../../../shared/services/firestoreService'
import { byOrder, formatDate, initials } from '../../../shared/utils/format'
// Sub-vistas de ubicación (contrato: { locationType, location, onBack })
import LocationUsersScreen from './LocationUsersScreen'
import LocationPermissionsScreen from './LocationPermissionsScreen'

const MODULE_KEY = 'warehouses'

// ============================================================================
// PANTALLA: ORGANIZACIÓN → ALMACENES (requerimientos secciones 6 y 10)
// ============================================================================
// - Lista los almacenes de la empresa seleccionada: el superadministrador
//   elige la empresa con un selector; el resto opera sobre su empresa activa
//   de la barra de contexto (req. 8.1).
// - Cada almacén pertenece a una empresa y, opcionalmente, a una sucursal de
//   la MISMA empresa (req. 10.4). El código (ALM-xxx) es único dentro de la
//   empresa y se genera automáticamente (req. 6).
// - Búsqueda por nombre/código, filtro por estado y filtro adicional por
//   sucursal (req. 10.2).
// - Sub-vistas por almacén: usuarios asignados y roles/permisos con alcance
//   de almacén.
// - Toda operación usa confirmación previa, respeta los permisos efectivos
//   (los botones no autorizados no se renderizan) y reporta el resultado
//   mediante toasts (los errores de servicio muestran e.message).
// ============================================================================
export default function WarehousesScreen() {
  const { envId } = useEnvironment()
  const { isSuperAdmin, visibleCompanies, activeCompany, activeLocation, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  // Vista activa: list | detail (modal "Ver") | users | permissions (sub-vistas)
  const [view, setView] = useState({ mode: 'list' })
  const [selectedCompanyId, setSelectedCompanyId] = useState('') // solo superadmin
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [branchFilter, setBranchFilter] = useState('')
  const [data, setData] = useState(null) // { warehouses, branches, userCounts }
  const [formModal, setFormModal] = useState(null) // null | { initial }

  // Permisos efectivos (req. 9.5): los botones no autorizados no se renderizan
  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canToggleStatus = can(MODULE_KEY, 'toggle_status')
  const canDelete = can(MODULE_KEY, 'delete')
  const canAssignUsers = can(MODULE_KEY, 'assign_users')
  const canAssignRoles = can(MODULE_KEY, 'assign_roles')

  // Ámbito de empresa: el superadmin elige; el resto usa su empresa activa
  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }
    try {
      // Se cargan almacenes, sucursales y — en una sola lectura — todas las
      // asignaciones, para resolver el nombre de sucursal y el conteo de
      // usuarios por almacén (agrupando por locationId).
      const [allWarehouses, allBranches, allAssignments] = await Promise.all([
        fsListAll(envId, 'warehouses'),
        fsListAll(envId, 'branches'),
        fsListAll(envId, 'assignments'),
      ])
      // Conteo de usuarios por almacén (req. 6): asignaciones activas de tipo
      // almacén; se excluyen eliminadas, deshabilitadas y vencidas (sección 11).
      const userCounts = {}
      for (const a of allAssignments) {
        if (a.deleted || a.enabled === false || a.locationType !== 'warehouse') continue
        if (isExpired(a.expiryDate)) continue
        userCounts[a.locationId] = (userCounts[a.locationId] || 0) + 1
      }
      setData({
        warehouses: allWarehouses.filter((w) => !w.deleted && w.companyId === companyId).sort(byOrder),
        branches: allBranches.filter((b) => !b.deleted && b.companyId === companyId).sort(byOrder),
        userCounts,
      })
    } catch {
      setData({ warehouses: [], branches: [], userCounts: {} })
      toast.error('No se pudo cargar los almacenes.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  // Al cambiar de entorno se reinicia la selección de empresa del superadmin
  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  const filtered = useMemo(() => {
    if (!data) return null
    let list = data.warehouses
    const q = search.trim().toLowerCase()
    if (q) {
      // Búsqueda por nombre o código
      list = list.filter((w) => [w.name, w.code].some((v) => String(v || '').toLowerCase().includes(q)))
    }
    if (statusFilter !== 'all') {
      list = list.filter((w) => (w.enabled !== false) === (statusFilter === 'enabled'))
    }
    // Filtro adicional por sucursal (req. 10.2)
    if (branchFilter) {
      list = list.filter((w) => w.branchId === branchFilter)
    }
    return list
  }, [data, search, statusFilter, branchFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all' || Boolean(branchFilter)

  const branchNameOf = (id) => data?.branches?.find((b) => b.id === id)?.name || '—'
  const branchLabelOf = (w) => (w.branchId ? branchNameOf(w.branchId) : 'Independiente')
  const userCountOf = (id) => data?.userCounts?.[id] || 0
  // Marca si el almacén es la ubicación activa de la barra de contexto (req. 8.1)
  const isActiveWarehouse = (w) => activeLocation?.type === 'warehouse' && activeLocation?.id === w.id

  const openDetail = (w) => setView({ mode: 'detail', wh: w })
  const openUsers = (w) => setView({ mode: 'users', wh: w })
  const openPermissions = (w) => setView({ mode: 'permissions', wh: w })

  /** Vuelve a la lista y refresca (las sub-vistas pueden cambiar asignaciones) */
  const backToList = () => {
    setView({ mode: 'list' })
    load()
  }

  const handleCompanyChange = (e) => {
    setSelectedCompanyId(e.target.value)
    setBranchFilter('') // las sucursales dependen de la empresa seleccionada
  }

  /** Habilitar / deshabilitar almacén (confirmación previa) */
  const handleToggle = async (w) => {
    const enabling = w.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar el almacén "${w.name}"?`
        : `¿Está seguro de que desea deshabilitar el almacén "${w.name}"? Dejará de estar disponible para operaciones y asignaciones.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setWarehouseEnabled(envId, w.id, enabling)
      toast.success(enabling ? 'Almacén habilitado.' : 'Almacén deshabilitado.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  /** Eliminación lógica del almacén (confirmación de riesgo) */
  const handleDelete = async (w) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar el almacén "${w.name}" (${w.code})? Esta operación realizará una eliminación lógica y el registro dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await deleteWarehouse(envId, w.id)
      toast.success('Almacén eliminado (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  // -------------------------------------------------------------------------
  // SUB-VISTAS: usuarios asignados / roles y permisos del almacén
  // -------------------------------------------------------------------------
  if (view.mode === 'users' || view.mode === 'permissions') {
    return (
      <div>
        <nav className="subview-breadcrumb" aria-label="Ubicación actual">
          <button type="button" className="crumb-link" onClick={backToList}>
            <Icon name="warehouse" size={14} /> Almacenes
          </button>
          <span className="crumb-sep">
            <Icon name="chevron-right" size={14} />
          </span>
          <span className="crumb-current">{view.wh.name}</span>
        </nav>
        {view.mode === 'users' ? (
          <LocationUsersScreen locationType="warehouse" location={view.wh} onBack={backToList} />
        ) : (
          <LocationPermissionsScreen locationType="warehouse" location={view.wh} onBack={backToList} />
        )}
      </div>
    )
  }

  // Detalle fresco: tras editar/recargar se recupera el documento actualizado
  const detailWh =
    view.mode === 'detail' ? data?.warehouses.find((w) => w.id === view.wh.id) || view.wh : null

  return (
    <div>
      <PageHeader icon="warehouse" title="Almacenes" description="Almacenes de la empresa seleccionada." />

      {/* Barra de herramientas: selector de empresa (superadmin), búsqueda y filtros */}
      <div className="toolbar">
        {isSuperAdmin ? (
          <select
            className="select"
            value={selectedCompanyId}
            onChange={handleCompanyChange}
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

        {company ? (
          <>
            <div className="search">
              <span className="lead-icon">
                <Icon name="search" size={16} />
              </span>
              <input
                className="input"
                placeholder="Buscar por nombre o código…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Buscar almacenes"
              />
            </div>

            {/* Filtro por estado */}
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar por estado"
            >
              <option value="all">Todos los estados</option>
              <option value="enabled">Habilitados</option>
              <option value="disabled">Deshabilitados</option>
            </select>

            {/* Filtro adicional por sucursal (req. 10.2) */}
            <select
              className="select"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Filtrar por sucursal"
            >
              <option value="">Todas las sucursales</option>
              {(data?.branches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </>
        ) : null}

        <span className="list-count">{filtered ? `${filtered.length} almacén(es)` : ''}</span>

        {company && canCreate ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setFormModal({ initial: null })}
          >
            <Icon name="plus" size={16} /> Nuevo almacén
          </button>
        ) : null}
      </div>

      {!company ? (
        <EmptyState
          icon="warehouse"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Utilice el selector de empresa para ver y administrar los almacenes de una empresa.'
              : 'No tiene una empresa activa en la barra de contexto de trabajo.'
          }
        />
      ) : (
        <div className="table-wrap">
          <div className="table-scroll">
            {filtered === null ? (
              <TableLoading />
            ) : filtered.length === 0 ? (
              <EmptyState
                icon="warehouse"
                title={filtersActive ? 'Sin resultados' : 'Aún no hay almacenes'}
                description={
                  filtersActive
                    ? 'Ajuste la búsqueda o los filtros para encontrar almacenes.'
                    : 'Cree el primer almacén de la empresa con el botón «Nuevo almacén».'
                }
                action={
                  !filtersActive && canCreate ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setFormModal({ initial: null })}
                    >
                      <Icon name="plus" size={16} /> Nuevo almacén
                    </button>
                  ) : null
                }
              />
            ) : (
              <>
                {/* Tabla de escritorio (oculta < 860px) */}
                <div className="org-table-desktop">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Nombre</th>
                        {isSuperAdmin ? <th>Empresa</th> : null}
                        <th>Sucursal</th>
                        <th>Dirección</th>
                        <th>Usuarios</th>
                        <th>Estado</th>
                        <th style={{ textAlign: 'right' }}>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((w) => {
                        const enabled = w.enabled !== false
                        return (
                          <tr key={w.id}>
                            <td>
                              <span className="chip">{w.code}</span>
                            </td>
                            <td>
                              <span className="cell-main">
                                <span className="avatar sm">{initials(w.name)}</span>
                                <span>{w.name}</span>
                              </span>
                            </td>
                            {isSuperAdmin ? <td className="text-muted">{company.name}</td> : null}
                            <td className="text-muted">{w.branchId ? branchNameOf(w.branchId) : '—'}</td>
                            <td className="text-muted">{w.address || '—'}</td>
                            <td>
                              <span className="chip">
                                <Icon name="users" size={13} /> {userCountOf(w.id)}
                              </span>
                            </td>
                            <td>
                              <StatusBadge enabled={enabled} />
                            </td>
                            <td>
                              <span className="cell-actions">
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Ver almacén"
                                  aria-label={`Ver ${w.name}`}
                                  onClick={() => openDetail(w)}
                                >
                                  <Icon name="eye" size={16} />
                                </button>
                                {canEdit ? (
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Editar almacén"
                                    aria-label={`Editar ${w.name}`}
                                    onClick={() => setFormModal({ initial: w })}
                                  >
                                    <Icon name="pencil" size={16} />
                                  </button>
                                ) : null}
                                {canAssignUsers ? (
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Usuarios asignados"
                                    aria-label={`Usuarios de ${w.name}`}
                                    onClick={() => openUsers(w)}
                                  >
                                    <Icon name="user-check" size={16} />
                                  </button>
                                ) : null}
                                {canAssignRoles ? (
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Roles y permisos"
                                    aria-label={`Roles y permisos de ${w.name}`}
                                    onClick={() => openPermissions(w)}
                                  >
                                    <Icon name="key" size={16} />
                                  </button>
                                ) : null}
                                {canToggleStatus ? (
                                  <button
                                    type="button"
                                    className={`icon-btn ${enabled ? 'warning' : ''}`}
                                    title={enabled ? 'Deshabilitar' : 'Habilitar'}
                                    aria-label={enabled ? `Deshabilitar ${w.name}` : `Habilitar ${w.name}`}
                                    onClick={() => handleToggle(w)}
                                  >
                                    <Icon name={enabled ? 'ban' : 'power'} size={16} />
                                  </button>
                                ) : null}
                                {canDelete ? (
                                  <button
                                    type="button"
                                    className="icon-btn danger"
                                    title="Eliminar (eliminación lógica)"
                                    aria-label={`Eliminar ${w.name}`}
                                    onClick={() => handleDelete(w)}
                                  >
                                    <Icon name="trash" size={16} />
                                  </button>
                                ) : null}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas móviles (solo < 860px) */}
                <div className="org-cards-mobile">
                  {filtered.map((w) => {
                    const enabled = w.enabled !== false
                    return (
                      <article className="org-card" key={w.id}>
                        <div className="org-card-head">
                          <span className="org-logo tone-warehouse">{initials(w.name)}</span>
                          <div className="org-card-title">
                            <span className="name">{w.name}</span>
                            <span className="sub">
                              <span className="chip">{w.code}</span>
                              <StatusBadge enabled={enabled} />
                              {isActiveWarehouse(w) ? (
                                <span className="badge badge-success">Ubicación activa</span>
                              ) : null}
                            </span>
                          </div>
                        </div>
                        <div className="org-card-meta">
                          <span className="meta-item">
                            <Icon name="git-branch" size={13} /> Sucursal:{' '}
                            {w.branchId ? branchNameOf(w.branchId) : '—'}
                          </span>
                          {w.address ? (
                            <span className="meta-item">
                              <Icon name="map-pin" size={13} /> {w.address}
                            </span>
                          ) : null}
                        </div>
                        <div className="org-card-actions">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => openDetail(w)}
                          >
                            <Icon name="eye" size={14} /> Ver
                          </button>
                          {canAssignUsers ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openUsers(w)}
                            >
                              <Icon name="user-check" size={14} /> Usuarios
                            </button>
                          ) : null}
                          {canAssignRoles ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openPermissions(w)}
                            >
                              <Icon name="key" size={14} /> Roles
                            </button>
                          ) : null}
                          {canEdit ? (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Editar almacén"
                              aria-label={`Editar ${w.name}`}
                              onClick={() => setFormModal({ initial: w })}
                            >
                              <Icon name="pencil" size={16} />
                            </button>
                          ) : null}
                          {canToggleStatus ? (
                            <button
                              type="button"
                              className={`icon-btn ${enabled ? 'warning' : ''}`}
                              title={enabled ? 'Deshabilitar' : 'Habilitar'}
                              aria-label={enabled ? `Deshabilitar ${w.name}` : `Habilitar ${w.name}`}
                              onClick={() => handleToggle(w)}
                            >
                              <Icon name={enabled ? 'ban' : 'power'} size={16} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              className="icon-btn danger"
                              title="Eliminar (eliminación lógica)"
                              aria-label={`Eliminar ${w.name}`}
                              onClick={() => handleDelete(w)}
                            >
                              <Icon name="trash" size={16} />
                            </button>
                          ) : null}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal "Ver almacén" (detalle) */}
      {view.mode === 'detail' && detailWh ? (
        <WarehouseDetailModal
          warehouse={detailWh}
          company={company}
          branchLabel={branchLabelOf(detailWh)}
          userCount={userCountOf(detailWh.id)}
          onClose={() => setView({ mode: 'list' })}
        />
      ) : null}

      {/* Modal Crear / Editar almacén */}
      {formModal && company ? (
        <WarehouseFormModal
          company={company}
          branches={data?.branches || []}
          initial={formModal.initial}
          onClose={() => setFormModal(null)}
          onSaved={() => {
            setFormModal(null)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

// ============================================================================
// MODAL: VER ALMACÉN (detalle, tamaño lg)
// ============================================================================
function WarehouseDetailModal({ warehouse, company, branchLabel, userCount, onClose }) {
  const enabled = warehouse.enabled !== false
  return (
    <Modal open title="Ver almacén" onClose={onClose} size="lg">
      {/* Encabezado del almacén */}
      <div className="org-card-head" style={{ marginBottom: 14 }}>
        <span className="org-logo tone-warehouse">{initials(warehouse.name)}</span>
        <div className="org-card-title">
          <span className="name">{warehouse.name}</span>
          <span className="sub">
            <span className="chip">{warehouse.code}</span>
            <StatusBadge enabled={enabled} />
          </span>
        </div>
      </div>

      {/* Indicadores de resumen */}
      <div className="summary-tiles" style={{ marginBottom: 14 }}>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="users" size={13} /> Usuarios asignados
          </span>
          <span className="st-value">{userCount}</span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="git-branch" size={13} /> Sucursal
          </span>
          <span className="st-value" style={{ fontSize: 15 }}>
            {branchLabel}
          </span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="power" size={13} /> Estado
          </span>
          <span className="st-value" style={{ fontSize: 15 }}>
            {enabled ? 'Habilitado' : 'Deshabilitado'}
          </span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="calendar" size={13} /> Registrado
          </span>
          <span className="st-value" style={{ fontSize: 15 }}>
            {formatDate(warehouse.createdAt)}
          </span>
        </div>
      </div>

      {/* Información general */}
      <div className="detail-section">
        <div className="detail-section-title">Información general</div>
        <div className="detail-section-body">
          <div className="data-grid">
            <div className="data-item">
              <span className="di-label">Empresa</span>
              <span className="di-value">
                <Icon name="building" size={13} /> {company.name}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Sucursal</span>
              <span className="di-value">
                <Icon name="git-branch" size={13} /> {branchLabel}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Dirección</span>
              <span className="di-value">
                <Icon name="map-pin" size={13} /> {warehouse.address || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Teléfono</span>
              <span className="di-value">
                <Icon name="phone" size={13} /> {warehouse.phone || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Teléfono 2</span>
              <span className="di-value">
                <Icon name="phone" size={13} /> {warehouse.phone2 || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Correo</span>
              <span className="di-value">
                <Icon name="mail" size={13} /> {warehouse.email || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Correo 2</span>
              <span className="di-value">
                <Icon name="mail" size={13} /> {warehouse.email2 || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Descripción</span>
              <span className="di-value">{warehouse.description || '—'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Nota de roadmap (req. 6): el almacén se integrará con inventario */}
      <p className="text-muted mb-4" style={{ marginTop: 14, fontSize: 12.5 }}>
        Esta pantalla servirá posteriormente para integrar inventario, recepción, traslados y movimientos.
      </p>
    </Modal>
  )
}

// ============================================================================
// MODAL: CREAR / EDITAR ALMACÉN
// ============================================================================
function WarehouseFormModal({ company, branches, initial, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()

  const isEdit = Boolean(initial)

  const [form, setForm] = useState(() => ({
    code: initial?.code || '',
    name: initial?.name || '',
    branchId: initial?.branchId || '',
    address: initial?.address || '',
    phone: initial?.phone || '',
    phone2: initial?.phone2 || '',
    email: initial?.email || '',
    email2: initial?.email2 || '',
    description: initial?.description || '',
    enabled: initial?.enabled !== false,
  }))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  // Código automático ALM-xxx, único dentro de la empresa (req. 6).
  // En edición el código no cambia (solo lectura).
  useEffect(() => {
    if (isEdit) return undefined
    let cancelled = false
    nextCode(envId, 'warehouses', 'ALM', company.id)
      .then((code) => {
        if (!cancelled) setForm((f) => ({ ...f, code }))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [envId, company.id, isEdit])

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setError(null)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) {
      setError('El nombre del almacén es obligatorio.')
      return
    }
    const ok = await confirm({
      title: isEdit ? 'Confirmar modificación' : 'Confirmar creación',
      message: isEdit
        ? `¿Está seguro de que desea guardar los cambios del almacén "${form.name.trim()}"?`
        : `¿Está seguro de que desea crear el almacén "${form.name.trim()}" en la empresa ${company.name}?`,
      type: 'info',
      confirmText: isEdit ? 'Guardar cambios' : 'Crear almacén',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    // Payload común; la sucursal se guarda como null si es independiente.
    // El servicio valida que la sucursal pertenezca a la misma empresa (req. 10.4)
    // y que el código sea único dentro de la empresa (req. 6).
    const data = {
      companyId: company.id,
      branchId: form.branchId || null,
      name: form.name.trim(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      phone2: form.phone2.trim(),
      email: form.email.trim(),
      email2: form.email2.trim(),
      description: form.description.trim(),
      enabled: form.enabled,
    }

    setSaving(true)
    try {
      if (isEdit) {
        await updateWarehouse(envId, initial.id, data)
        toast.success('Almacén actualizado correctamente.')
      } else {
        await createWarehouse(envId, { data: { ...data, code: form.code } })
        toast.success('Almacén creado correctamente.')
      }
      onSaved()
    } catch (err) {
      // Errores de servicio (código duplicado, sucursal de otra empresa, etc.)
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar almacén' : 'Nuevo almacén'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        {/* Empresa propietaria (solo lectura) */}
        <Field label="Empresa">
          <span className="chip">
            <Icon name="building" size={13} /> {company.name}
          </span>
        </Field>

        {/* Código automático (solo lectura) */}
        <Field label="Código" htmlFor="wh-code" hint="Único dentro de la empresa">
          <input id="wh-code" className="input" value={form.code} placeholder="ALM-…" readOnly />
        </Field>

        <Field label="Nombre" required error={error} htmlFor="wh-name">
          <input id="wh-name" className="input" value={form.name} onChange={set('name')} autoFocus />
        </Field>

        {/* Sucursal relacionada: solo sucursales de la empresa (req. 10.4) */}
        <Field
          label="Sucursal relacionada"
          htmlFor="wh-branch"
          hint="La sucursal debe pertenecer a la empresa seleccionada"
        >
          <select id="wh-branch" className="select" value={form.branchId} onChange={set('branchId')}>
            <option value="">Sin sucursal (independiente)</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>
        </Field>

        <Field label="Dirección" htmlFor="wh-address">
          <input id="wh-address" className="input" value={form.address} onChange={set('address')} />
        </Field>

        <Field label="Teléfono" htmlFor="wh-phone">
          <input id="wh-phone" className="input" type="tel" value={form.phone} onChange={set('phone')} />
        </Field>

        <Field label="Teléfono 2" htmlFor="wh-phone2">
          <input id="wh-phone2" className="input" type="tel" value={form.phone2} onChange={set('phone2')} />
        </Field>

        <Field label="Correo" htmlFor="wh-email">
          <input id="wh-email" className="input" type="email" value={form.email} onChange={set('email')} />
        </Field>

        <Field label="Correo 2" htmlFor="wh-email2">
          <input id="wh-email2" className="input" type="email" value={form.email2} onChange={set('email2')} />
        </Field>

        <div className="span-2">
          <Field label="Descripción" htmlFor="wh-description">
            <textarea
              id="wh-description"
              className="textarea"
              rows={3}
              value={form.description}
              onChange={set('description')}
            />
          </Field>
        </div>

        <div className="span-2">
          <Switch
            checked={form.enabled}
            onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            label="Almacén habilitado"
          />
        </div>

        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar
          </button>
        </div>
      </form>
    </Modal>
  )
}
