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
import { listAll as fsListAll, listWhere as fsListWhere } from '../../../shared/services/firestoreService'
import {
  nextCode,
  createBranch,
  updateBranch,
  deleteBranch,
  setBranchEnabled,
  isExpired,
  setUserBranch,
} from '../../../shared/services/organizationService'
import { byOrder } from '../../../shared/utils/format'
import LocationUsersScreen from './LocationUsersScreen'
import LocationPermissionsScreen from './LocationPermissionsScreen'

const MODULE_KEY = 'branches'

/**
 * Organización / Sucursales (requerimientos 5 y 9).
 * - El superadministrador elige la empresa a administrar con el selector de la
 *   barra; el administrador de empresa trabaja sobre su empresa activa del
 *   contexto de trabajo (barra superior).
 * - La empresa seleccionada queda vinculada a la sucursal y el código es
 *   único dentro de dicha empresa (req. 5).
 * - No se puede eliminar una sucursal con almacenes activos (regla de
 *   dependencias del servicio de organización).
 * - Sub-vistas por sucursal: usuarios asignados y roles/permisos con alcance
 *   exclusivo a la sucursal (req. 9).
 */
export default function BranchesScreen() {
  const { envId } = useEnvironment()
  const { isSuperAdmin, visibleCompanies, activeCompany, activeLocation, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  // Ámbito de empresa: el superadmin elige (estado local); el admin usa la activa
  const [companyId, setCompanyId] = useState('')
  const [view, setView] = useState({ mode: 'list' }) // list | detail | users | permissions
  const [branches, setBranches] = useState(null) // null = cargando
  const [warehouses, setWarehouses] = useState([])
  const [assignments, setAssignments] = useState([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [formModal, setFormModal] = useState(null) // null | { branch } (branch = null → crear)

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === companyId) || null
    : activeCompany
  const scopeId = company?.id || null

  /** Carga sucursales de la empresa + almacenes y asignaciones para los conteos */
  const load = async () => {
    if (!scopeId) {
      setBranches([])
      setWarehouses([])
      setAssignments([])
      return
    }
    try {
      const [bs, ws, as] = await Promise.all([
        fsListAll(envId, 'branches'),
        fsListAll(envId, 'warehouses'),
        fsListAll(envId, 'assignments'),
      ])
      setBranches(bs.filter((b) => b.companyId === scopeId && !b.deleted).sort(byOrder))
      setWarehouses(ws.filter((w) => w.companyId === scopeId && !w.deleted))
      setAssignments(as)
    } catch {
      setBranches([])
      toast.error('No se pudo cargar las sucursales.')
    }
  }

  useEffect(() => {
    setView({ mode: 'list' })
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, scopeId])

  /** Almacenes activos relacionados a una sucursal */
  const warehousesOf = (branchId) => warehouses.filter((w) => w.branchId === branchId && !w.deleted)

  /** Asignaciones activas y no vencidas de la sucursal (conteo de usuarios) */
  const usersOf = (branchId) =>
    assignments.filter(
      (a) =>
        a.locationType === 'branch' &&
        a.locationId === branchId &&
        !a.deleted &&
        a.enabled !== false &&
        !isExpired(a.expiryDate)
    )

  const visible = useMemo(() => {
    if (!branches) return null
    const q = search.trim().toLowerCase()
    return branches.filter((b) => {
      // Filtro de estado (Habilitados / Deshabilitados)
      if (statusFilter === 'enabled' && b.enabled === false) return false
      if (statusFilter === 'disabled' && b.enabled !== false) return false
      // Búsqueda por nombre, código o dirección
      if (!q) return true
      return [b.name, b.code, b.address].some((v) => String(v || '').toLowerCase().includes(q))
    })
  }, [branches, search, statusFilter])

  const goList = () => setView({ mode: 'list' })

  /** Marca si la sucursal es la ubicación activa del contexto de trabajo */
  const isActiveLocation = (b) => activeLocation?.type === 'branch' && activeLocation?.id === b.id

  const handleToggle = async (b) => {
    const enabling = b.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar la sucursal "${b.name}"?`
        : `¿Está seguro de que desea deshabilitar la sucursal "${b.name}"? Dejará de estar disponible para la operación de la empresa.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setBranchEnabled(envId, b.id, enabling)
      toast.success(enabling ? 'Sucursal habilitada.' : 'Sucursal deshabilitada.')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo cambiar el estado de la sucursal.')
    }
  }

  const handleDelete = async (b) => {
    // Regla de dependencias: no es posible si tiene almacenes activos
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar la sucursal "${b.name}" (${b.code})? Se realizará una eliminación lógica; no es posible si tiene almacenes activos.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await deleteBranch(envId, b.id)
      toast.success('Sucursal eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo eliminar la sucursal.')
    }
  }

  if (!can(MODULE_KEY, 'view')) return null

  // ------------------------------------------------------------------
  // Sub-vista: usuarios asignados a la sucursal (req. 9)
  // ------------------------------------------------------------------
  if (view.mode === 'users') {
    return (
      <div>
        <div className="subview-breadcrumb">
          <button type="button" className="crumb-link" onClick={goList}>
            <Icon name="arrow-left" size={14} /> Sucursales
          </button>
          <span className="crumb-sep">
            <Icon name="chevron-right" size={14} />
          </span>
          <span className="crumb-current">Usuarios · {view.branch.name}</span>
        </div>
        <LocationUsersScreen locationType="branch" location={view.branch} onBack={goList} />
      </div>
    )
  }

  // ------------------------------------------------------------------
  // Sub-vista: roles y permisos con alcance a la sucursal (req. 9.5)
  // ------------------------------------------------------------------
  if (view.mode === 'permissions') {
    return (
      <div>
        <div className="subview-breadcrumb">
          <button type="button" className="crumb-link" onClick={goList}>
            <Icon name="arrow-left" size={14} /> Sucursales
          </button>
          <span className="crumb-sep">
            <Icon name="chevron-right" size={14} />
          </span>
          <span className="crumb-current">Roles y permisos · {view.branch.name}</span>
        </div>
        <LocationPermissionsScreen locationType="branch" location={view.branch} onBack={goList} />
      </div>
    )
  }

  // ------------------------------------------------------------------
  // Vista de listado (con modal "Ver sucursal" en modo detail)
  // ------------------------------------------------------------------
  const noCompanyEmpty = isSuperAdmin ? (
    <EmptyState
      icon="store"
      title="Seleccione una empresa"
      description="Utilice el selector para ver las sucursales de una empresa del entorno."
    />
  ) : (
    <EmptyState
      icon="building"
      title="Sin empresa activa"
      description="No tiene una empresa activa en su contexto de trabajo. Seleccione una empresa en la barra superior."
    />
  )

  return (
    <div>
      <PageHeader
        icon="store"
        title="Sucursales"
        description={company ? `Sucursales de ${company.name}` : 'Seleccione una empresa para ver sus sucursales.'}
      />

      <div className="toolbar">
        {isSuperAdmin ? (
          <select
            className="select"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            aria-label="Seleccionar empresa"
            style={{ minWidth: 240 }}
          >
            <option value="">Seleccione una empresa…</option>
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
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
            placeholder="Buscar por nombre, código o dirección…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar sucursales"
            disabled={!company}
          />
        </div>
        <select
          className="select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filtrar por estado"
          disabled={!company}
        >
          <option value="all">Todos los estados</option>
          <option value="enabled">Habilitados</option>
          <option value="disabled">Deshabilitados</option>
        </select>
        <span className="list-count">{visible ? `${visible.length} sucursal(es)` : ''}</span>
        {can(MODULE_KEY, 'create') ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!company}
            onClick={() => setFormModal({ branch: null })}
            style={{ marginLeft: 'auto' }}
          >
            <Icon name="plus" size={16} /> Nueva sucursal
          </button>
        ) : null}
      </div>

      {!company ? (
        <div className="table-wrap">
          <div className="table-scroll">{noCompanyEmpty}</div>
        </div>
      ) : visible === null ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <TableLoading />
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <EmptyState
              icon="store"
              title={search || statusFilter !== 'all' ? 'Sin resultados' : 'Aún no hay sucursales'}
              description={
                search || statusFilter !== 'all'
                  ? 'Ajusta la búsqueda o el filtro de estado para encontrar sucursales.'
                  : 'Cree la primera sucursal de la empresa con el botón «+ Nueva sucursal».'
              }
            />
          </div>
        </div>
      ) : (
        <>
          {/* Tabla de escritorio (se oculta en pantallas pequeñas) */}
          <div className="org-table-desktop">
            <div className="table-wrap">
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Nombre</th>
                      {isSuperAdmin ? <th>Empresa</th> : null}
                      <th>Dirección</th>
                      <th>Usuarios</th>
                      <th>Almacenes</th>
                      <th>Estado</th>
                      <th style={{ textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <span className="chip">{b.code}</span>
                        </td>
                        <td>
                          <span className="cell-main">{b.name}</span>
                        </td>
                        {isSuperAdmin ? <td className="text-muted">{company.name}</td> : null}
                        <td className="text-muted">{b.address || '—'}</td>
                        <td className="text-muted">{usersOf(b.id).length}</td>
                        <td className="text-muted">{warehousesOf(b.id).length}</td>
                        <td>
                          <StatusBadge enabled={b.enabled !== false} />
                        </td>
                        <td>
                          <span className="cell-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Ver sucursal"
                              aria-label={`Ver ${b.name}`}
                              onClick={() => setView({ mode: 'detail', branch: b })}
                            >
                              <Icon name="eye" size={16} />
                            </button>
                            {can(MODULE_KEY, 'edit') ? (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Editar sucursal"
                                aria-label={`Editar ${b.name}`}
                                onClick={() => setFormModal({ branch: b })}
                              >
                                <Icon name="pencil" size={16} />
                              </button>
                            ) : null}
                            {can(MODULE_KEY, 'assign_users') ? (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Usuarios asignados"
                                aria-label={`Usuarios de ${b.name}`}
                                onClick={() => setView({ mode: 'users', branch: b })}
                              >
                                <Icon name="user-check" size={16} />
                              </button>
                            ) : null}
                            {can(MODULE_KEY, 'assign_roles') ? (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Roles y permisos de la sucursal"
                                aria-label={`Roles y permisos de ${b.name}`}
                                onClick={() => setView({ mode: 'permissions', branch: b })}
                              >
                                <Icon name="key" size={16} />
                              </button>
                            ) : null}
                            {can(MODULE_KEY, 'toggle_status') ? (
                              <button
                                type="button"
                                className={`icon-btn ${b.enabled === false ? '' : 'warning'}`}
                                title={b.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                                aria-label={b.enabled === false ? `Habilitar ${b.name}` : `Deshabilitar ${b.name}`}
                                onClick={() => handleToggle(b)}
                              >
                                <Icon name={b.enabled === false ? 'power' : 'ban'} size={16} />
                              </button>
                            ) : null}
                            {can(MODULE_KEY, 'delete') ? (
                              <button
                                type="button"
                                className="icon-btn danger"
                                title="Eliminar sucursal"
                                aria-label={`Eliminar ${b.name}`}
                                onClick={() => handleDelete(b)}
                              >
                                <Icon name="trash" size={16} />
                              </button>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Tarjetas de vista móvil */}
          <div className="org-cards-mobile">
            {visible.map((b) => (
              <div className="org-card" key={b.id}>
                <div className="org-card-head">
                  <span className="org-logo tone-store">
                    <Icon name="store" size={20} />
                  </span>
                  <div className="org-card-title">
                    <span className="name">{b.name}</span>
                    <span className="sub">
                      <span className="chip">{b.code}</span>
                      <StatusBadge enabled={b.enabled !== false} />
                      {isActiveLocation(b) ? (
                        <span className="badge badge-success">
                          <span className="dot" /> Ubicación activa
                        </span>
                      ) : null}
                    </span>
                  </div>
                </div>
                <div className="org-card-meta">
                  {b.address ? (
                    <span className="meta-item">
                      <Icon name="map-pin" size={13} /> {b.address}
                    </span>
                  ) : null}
                  <span className="meta-item">
                    <Icon name="user-check" size={13} /> {usersOf(b.id).length} usuario(s)
                  </span>
                  <span className="meta-item">
                    <Icon name="warehouse" size={13} /> {warehousesOf(b.id).length} almacén(es)
                  </span>
                </div>
                <div className="org-card-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setView({ mode: 'detail', branch: b })}
                  >
                    <Icon name="eye" size={15} /> Ver
                  </button>
                  {can(MODULE_KEY, 'assign_users') ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setView({ mode: 'users', branch: b })}
                    >
                      <Icon name="user-check" size={15} /> Usuarios
                    </button>
                  ) : null}
                  {can(MODULE_KEY, 'assign_roles') ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setView({ mode: 'permissions', branch: b })}
                    >
                      <Icon name="key" size={15} /> Roles
                    </button>
                  ) : null}
                  {can(MODULE_KEY, 'edit') ? (
                    <button
                      type="button"
                      className="icon-btn"
                      title="Editar sucursal"
                      aria-label={`Editar ${b.name}`}
                      onClick={() => setFormModal({ branch: b })}
                    >
                      <Icon name="pencil" size={16} />
                    </button>
                  ) : null}
                  {can(MODULE_KEY, 'delete') ? (
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="Eliminar sucursal"
                      aria-label={`Eliminar ${b.name}`}
                      onClick={() => handleDelete(b)}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal de detalle (Ver sucursal) */}
      {view.mode === 'detail' ? (
        <BranchViewModal
          branch={view.branch}
          company={company}
          warehouses={warehousesOf(view.branch.id)}
          userCount={usersOf(view.branch.id).length}
          onClose={goList}
        />
      ) : null}

      {/* Modal Crear/Editar sucursal */}
      {formModal ? (
        <BranchFormModal
          company={company}
          branch={formModal.branch}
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

/**
 * Modal Crear/Editar sucursal (req. 5: la empresa seleccionada queda vinculada
 * a la sucursal y el código es único dentro de dicha empresa).
 */
function BranchFormModal({ company, branch, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const { user } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()
  const isEdit = Boolean(branch)

  const [code, setCode] = useState(branch?.code || '')
  const [name, setName] = useState(branch?.name || '')
  const [address, setAddress] = useState(branch?.address || '')
  const [phone, setPhone] = useState(branch?.phone || '')
  const [phone2, setPhone2] = useState(branch?.phone2 || '')
  const [email, setEmail] = useState(branch?.email || '')
  const [email2, setEmail2] = useState(branch?.email2 || '')
  const [description, setDescription] = useState(branch?.description || '')
  const [enabled, setEnabled] = useState(branch ? branch.enabled !== false : true)
  const [nameError, setNameError] = useState('')
  const [saving, setSaving] = useState(false)

  // Código secuencial automático (SUC-001, SUC-002…) único dentro de la empresa
  useEffect(() => {
    if (isEdit || !company?.id) return undefined
    let cancelled = false
    nextCode(envId, 'branches', 'SUC', company.id)
      .then((c) => {
        if (!cancelled) setCode(c)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, isEdit, company?.id])

  const submit = async (e) => {
    e.preventDefault()
    if (!name.trim()) {
      setNameError('El nombre de la sucursal es obligatorio.')
      return
    }
    setNameError('')

    const ok = await confirm({
      title: isEdit ? 'Confirmar modificación' : 'Confirmar creación',
      message: isEdit
        ? `¿Está seguro de que desea guardar los cambios de la sucursal "${branch.name}"?`
        : `¿Está seguro de que desea crear la sucursal "${name.trim()}" en la empresa "${company?.name}"? La sucursal quedará vinculada a dicha empresa.`,
      type: 'info',
      confirmText: 'Guardar',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      const data = {
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        phone2: phone2.trim(),
        email: email.trim(),
        email2: email2.trim(),
        description: description.trim(),
        enabled,
      }
      if (isEdit) {
        await updateBranch(envId, branch.id, data)
        toast.success('Sucursal actualizada correctamente.')
      } else {
        const branchId = await createBranch(envId, { data: { ...data, companyId: company.id, code } })
        // Modelo jerárquico v1.2.0: si el creador tiene la empresa asignada
        // (userCompanies activa) y aún no tiene esta sucursal, se le asigna
        // (sin roles → rol Consulta automático §10). Si es su primera
        // sucursal de la empresa, queda como predeterminada (§13).
        try {
          if (user?.uid) {
            const entries = await fsListWhere(envId, 'userCompanies', [
              ['userId', '=', user.uid],
              ['companyId', '=', company.id],
            ])
            if (entries.some((e) => !e.deleted)) {
              await setUserBranch(envId, {
                userId: user.uid,
                companyId: company.id,
                branchId,
                roleIds: [],
              })
            }
          }
        } catch {
          // La asignación del creador es complementaria: la sucursal ya quedó
          // creada y puede asignarse desde Asignaciones de usuarios.
        }
        toast.success('Sucursal creada correctamente.')
      }
      onSaved()
    } catch (err) {
      // Errores del servicio (código duplicado, dependencias…)
      toast.error(err?.message || 'No se pudo guardar la sucursal.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={isEdit ? `Editar sucursal · ${branch.name}` : 'Nueva sucursal'}
      onClose={onClose}
    >
      <form onSubmit={submit} className="form-grid">
        <Field label="Empresa">
          <span className="chip">
            <Icon name="building" size={13} /> {company?.name || '—'}
          </span>
        </Field>
        <Field label="Código" htmlFor="branch-code" hint="Automático. Único dentro de la empresa.">
          <input id="branch-code" className="input" value={code} readOnly disabled />
        </Field>
        <Field label="Nombre" required htmlFor="branch-name" error={nameError}>
          <input
            id="branch-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre de la sucursal"
          />
        </Field>
        <Field label="Dirección" htmlFor="branch-address">
          <input
            id="branch-address"
            className="input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Dirección de la sucursal"
          />
        </Field>
        <Field label="Teléfono" htmlFor="branch-phone">
          <input
            id="branch-phone"
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Ej. +591 2 1234567"
          />
        </Field>
        <Field label="Teléfono 2" htmlFor="branch-phone2">
          <input
            id="branch-phone2"
            className="input"
            value={phone2}
            onChange={(e) => setPhone2(e.target.value)}
            placeholder="Teléfono alternativo"
          />
        </Field>
        <Field label="Correo" htmlFor="branch-email">
          <input
            id="branch-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="correo@empresa.com"
          />
        </Field>
        <Field label="Correo 2" htmlFor="branch-email2">
          <input
            id="branch-email2"
            type="email"
            className="input"
            value={email2}
            onChange={(e) => setEmail2(e.target.value)}
            placeholder="Correo alternativo"
          />
        </Field>
        {/* Descripción a dos columnas */}
        <div className="span-2">
          <Field label="Descripción" htmlFor="branch-description">
            <textarea
              id="branch-description"
              className="textarea"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notas internas sobre la sucursal (opcional)"
            />
          </Field>
        </div>
        <Field label="Estado">
          <Switch
            checked={enabled}
            onChange={setEnabled}
            label={enabled ? 'Sucursal habilitada' : 'Sucursal deshabilitada'}
          />
        </Field>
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

/** Modal de detalle "Ver sucursal" (resumen, información y almacenes) */
function BranchViewModal({ branch, company, warehouses, userCount, onClose }) {
  return (
    <Modal
      open
      title="Ver sucursal"
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" className="btn btn-outline" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      {/* Encabezado: logo, nombre, código y estado */}
      <div className="flex" style={{ gap: 12, alignItems: 'flex-start', marginBottom: 16 }}>
        <span className="org-logo tone-store">
          <Icon name="store" size={22} />
        </span>
        <div style={{ minWidth: 0 }}>
          <h4 style={{ margin: 0, fontSize: 16 }}>{branch.name}</h4>
          <div className="flex" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <span className="chip">{branch.code}</span>
            <StatusBadge enabled={branch.enabled !== false} />
          </div>
        </div>
      </div>

      {/* Indicadores de resumen */}
      <div className="summary-tiles" style={{ marginBottom: 16 }}>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="user-check" size={14} /> Usuarios asignados
          </span>
          <span className="st-value">{userCount}</span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="warehouse" size={14} /> Almacenes relacionados
          </span>
          <span className="st-value">{warehouses.length}</span>
        </div>
      </div>

      {/* Información general */}
      <div className="detail-section">
        <div className="detail-section-title">Información general</div>
        <div className="detail-section-body">
          <div className="data-grid">
            <div className="data-item">
              <span className="di-label">Empresa</span>
              <span className="di-value">{company?.name || '—'}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Dirección</span>
              <span className="di-value">{branch.address || '—'}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Teléfono</span>
              <span className="di-value">
                <Icon name="phone" size={13} /> {branch.phone || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Teléfono 2</span>
              <span className="di-value">{branch.phone2 || '—'}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Correo</span>
              <span className="di-value">
                <Icon name="mail" size={13} /> {branch.email || '—'}
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Correo 2</span>
              <span className="di-value">{branch.email2 || '—'}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Descripción</span>
              <span className="di-value">{branch.description || '—'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Almacenes relacionados */}
      <div className="detail-section">
        <div className="detail-section-title">Almacenes relacionados</div>
        <div className="detail-section-body">
          {warehouses.length === 0 ? (
            <p className="text-muted" style={{ margin: 0 }}>
              Esta sucursal no tiene almacenes relacionados.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {warehouses.map((w) => (
                <span key={w.id} className="flex" style={{ gap: 10 }}>
                  <span
                    className="org-logo tone-warehouse"
                    style={{ width: 30, height: 30, borderRadius: 8 }}
                  >
                    <Icon name="warehouse" size={15} />
                  </span>
                  <span style={{ fontWeight: 600 }}>{w.name}</span>
                  <span className="chip">{w.code}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
