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
  listAll as fsListAll,
  getById,
  updateDocById,
  overwriteDoc,
  setEnabled,
  logicalDelete,
} from '../../../shared/services/firestoreService'
import { adminCreateUser, sendPasswordReset } from '../../../shared/services/authService'
import { byOrder, formatDate, formatDateTime, initials } from '../../../shared/utils/format'

const MODULE_KEY = 'users'

// ¿Es un Superadministrador? (rol global SUPERADMIN, req. 3.3)
const isSuperAdminUser = (u) => u?.roleCode === 'SUPERADMIN' || u?.roleId === 'role_superadmin'

// Fila tipo "org-card-mini" para las asignaciones del detalle de usuario
const ASSIGN_ROW_STYLE = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 8,
  padding: '10px 14px',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-lg)',
  background: 'var(--surface)',
}

/**
 * Administración global de usuarios del entorno (Superadministrador,
 * requerimiento sección 3).
 * - Listado con búsqueda (nombre, usuario o correo) y filtros por estado,
 *   empresa y rol (req. 3.1).
 * - Creación de cuentas globales (req. 3.1) mediante la instancia de Auth
 *   secundaria: la sesión del operador NO se cierra.
 * - Edición con validación de unicidad del nombre de usuario; el correo se
 *   gestiona desde la autenticación de Firebase.
 * - Detalle de usuario (req. 3.1): datos personales, empresas y roles
 *   (membresías y asignaciones por ubicación) e indicadores de resumen.
 * - Envío de restablecimiento, habilitar/deshabilitar y eliminación lógica,
 *   todo con confirmación y respetando permisos.
 * - Protege la propia cuenta del operador y al último Superadministrador
 *   activo del sistema (req. 3.3).
 */
export default function UsersScreen() {
  const { envId } = useEnvironment()
  const { can, user: currentUser, branches, warehouses } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [users, setUsers] = useState(null)
  const [memberships, setMemberships] = useState([])
  const [assignments, setAssignments] = useState([])
  const [companies, setCompanies] = useState([])
  const [roles, setRoles] = useState([])

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')

  const [createOpen, setCreateOpen] = useState(false)
  const [editUser, setEditUser] = useState(null) // { user }
  const [detailUser, setDetailUser] = useState(null) // { user }

  const load = async () => {
    try {
      // Usuarios + relaciones (membresías/asignaciones) + catálogos, para los
      // resúmenes y filtros de la pantalla (req. 3.1)
      const [u, m, a, c, r] = await Promise.all([
        fsListAll(envId, 'users'),
        fsListAll(envId, 'memberships'),
        fsListAll(envId, 'assignments'),
        fsListAll(envId, 'companies'),
        fsListAll(envId, 'roles'),
      ])
      setUsers(
        u.filter((x) => !x.deleted).sort((x, y) => String(x.username || '').localeCompare(String(y.username || ''), 'es'))
      )
      setMemberships(m.filter((x) => !x.deleted))
      setAssignments(a.filter((x) => !x.deleted))
      setCompanies(c.filter((x) => !x.deleted).sort(byOrder))
      setRoles(r.filter((x) => !x.deleted).sort(byOrder))
    } catch {
      setUsers([])
      toast.error('No se pudo cargar los usuarios.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId])

  // ---- Relaciones del usuario (req. 3.1) ----------------------------------

  // Membresías activas del usuario (usuario ↔ empresa con roles de empresa)
  const activeMembershipsOf = (u) => memberships.filter((m) => m.userId === u.id && m.enabled !== false)

  // Asignaciones activas del usuario (rol con alcance de sucursal/almacén)
  const activeAssignmentsOf = (u) => assignments.filter((a) => a.userId === u.id && a.enabled !== false)

  // Empresas a las que pertenece el usuario (vía membresías activas)
  const companiesOfUser = (u) => {
    const ids = new Set(activeMembershipsOf(u).map((m) => m.companyId))
    return companies.filter((c) => ids.has(c.id))
  }

  // Roles distintos asignados al usuario (membresías + ubicaciones)
  const rolesOfUser = (u) => {
    const ids = new Set()
    for (const m of activeMembershipsOf(u)) (m.roleIds || []).forEach((rid) => ids.add(rid))
    for (const a of activeAssignmentsOf(u)) if (a.roleId) ids.add(a.roleId)
    return [...ids]
  }

  // El filtro de rol considera el rol global y los roles asignados
  const userHasRole = (u, roleId) => u.roleId === roleId || rolesOfUser(u).includes(roleId)

  // ---- Protecciones (req. 3.3) ---------------------------------------------

  const isSelf = (u) => u.id === currentUser?.uid

  const guardSelf = (u, action) => {
    if (isSelf(u)) {
      toast.error(`No puedes ${action} tu propia cuenta desde esta pantalla.`)
      return false
    }
    return true
  }

  // ¿Es el ÚNICO Superadministrador activo del sistema? (req. 3.3: no puede
  // eliminarse ni deshabilitarse)
  const isLastActiveSuperAdmin = (target) => {
    if (!isSuperAdminUser(target) || target.enabled === false) return false
    return !users.some((x) => x.id !== target.id && !x.deleted && x.enabled !== false && isSuperAdminUser(x))
  }

  // ---- Filtros (req. 3.1) ---------------------------------------------------

  const visible = useMemo(() => {
    if (!users) return null
    const q = search.trim().toLowerCase()
    return users.filter((u) => {
      if (q && ![u.fullName, u.username, u.email].some((v) => String(v || '').toLowerCase().includes(q))) return false
      if (statusFilter === 'active' && u.enabled === false) return false
      if (statusFilter === 'inactive' && u.enabled !== false) return false
      if (companyFilter !== 'all' && !activeMembershipsOf(u).some((m) => m.companyId === companyFilter)) return false
      if (roleFilter !== 'all' && !userHasRole(u, roleFilter)) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, search, statusFilter, companyFilter, roleFilter, memberships, assignments, companies])

  const filtered = Boolean(search.trim()) || statusFilter !== 'all' || companyFilter !== 'all' || roleFilter !== 'all'

  // ---- Acciones (con confirmación y permisos) -------------------------------

  const handleToggle = async (u) => {
    if (!guardSelf(u, 'modificar')) return
    const enabling = u.enabled === false
    // Req. 3.3: no se puede deshabilitar al último Superadministrador activo
    if (!enabling && isLastActiveSuperAdmin(u)) {
      toast.error('No puede eliminarse o deshabilitarse al último Superadministrador activo del sistema.')
      return
    }
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar al usuario "${u.fullName}"?`
        : `¿Está seguro de que desea deshabilitar al usuario "${u.fullName}"? Ya no podrá iniciar sesión en este entorno.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setEnabled(envId, 'users', u.id, enabling)
      toast.success(enabling ? 'Usuario habilitado.' : 'Usuario deshabilitado.')
      load()
    } catch {
      toast.error('No se pudo cambiar el estado del usuario.')
    }
  }

  const handleDelete = async (u) => {
    if (!guardSelf(u, 'eliminar')) return
    // Req. 3.3: no se puede eliminar al último Superadministrador activo
    if (isLastActiveSuperAdmin(u)) {
      toast.error('No puede eliminarse o deshabilitarse al último Superadministrador activo del sistema.')
      return
    }
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar al usuario "${u.fullName}" (${u.username})? Esta operación realizará una eliminación lógica y el registro dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await logicalDelete(envId, 'users', u.id)
      toast.success('Usuario eliminado (eliminación lógica).')
      load()
    } catch {
      toast.error('No se pudo eliminar el usuario.')
    }
  }

  const handleReset = async (u) => {
    const ok = await confirm({
      title: 'Enviar restablecimiento',
      message: `¿Desea enviar un enlace de restablecimiento de contraseña al correo ${u.email}?`,
      type: 'info',
      confirmText: 'Enviar enlace',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await sendPasswordReset(envId, u.email)
      toast.success('Enlace de restablecimiento enviado.')
    } catch {
      toast.error('No se pudo enviar el enlace. Verifique el correo del usuario.')
    }
  }

  // Botones de acción por usuario (escritorio y móvil). Los botones no
  // autorizados NO se renderizan (convención del sistema).
  const renderActions = (u) => (
    <>
      <button
        type="button"
        className="icon-btn"
        title="Ver detalles"
        aria-label={`Ver detalles de ${u.fullName}`}
        onClick={() => setDetailUser(u)}
      >
        <Icon name="eye" size={16} />
      </button>
      {can(MODULE_KEY, 'edit') ? (
        <button
          type="button"
          className="icon-btn"
          title="Editar"
          aria-label={`Editar ${u.fullName}`}
          onClick={() => setEditUser(u)}
        >
          <Icon name="pencil" size={16} />
        </button>
      ) : null}
      {can(MODULE_KEY, 'edit') ? (
        <button
          type="button"
          className="icon-btn"
          title="Enviar restablecimiento de contraseña"
          aria-label={`Enviar restablecimiento a ${u.fullName}`}
          onClick={() => handleReset(u)}
        >
          <Icon name="send" size={16} />
        </button>
      ) : null}
      {can(MODULE_KEY, 'toggle_status') ? (
        <button
          type="button"
          className={`icon-btn ${u.enabled === false ? '' : 'warning'}`}
          title={u.enabled === false ? 'Habilitar' : 'Deshabilitar'}
          aria-label={u.enabled === false ? `Habilitar ${u.fullName}` : `Deshabilitar ${u.fullName}`}
          disabled={isSelf(u)}
          onClick={() => handleToggle(u)}
        >
          <Icon name={u.enabled === false ? 'power' : 'ban'} size={16} />
        </button>
      ) : null}
      {can(MODULE_KEY, 'delete') ? (
        <button
          type="button"
          className="icon-btn danger"
          title="Eliminar (eliminación lógica)"
          aria-label={`Eliminar ${u.fullName}`}
          disabled={isSelf(u)}
          onClick={() => handleDelete(u)}
        >
          <Icon name="trash" size={16} />
        </button>
      ) : null}
    </>
  )

  return (
    <div>
      <PageHeader
        icon="users"
        title="Usuarios"
        description="Cuentas registradas en el entorno (ámbito global). La relación con una empresa se gestiona mediante invitaciones y asignaciones de roles."
        actions={
          can(MODULE_KEY, 'create') ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
              <Icon name="plus" size={17} /> Nuevo usuario
            </button>
          ) : null
        }
      />

      <div className="toolbar">
        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar por nombre, usuario o correo…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar usuarios"
          />
        </div>
        <select
          className="select"
          aria-label="Filtrar por estado"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">Estado: Todos</option>
          <option value="active">Estado: Activos</option>
          <option value="inactive">Estado: Inactivos</option>
        </select>
        <select
          className="select"
          aria-label="Filtrar por empresa"
          value={companyFilter}
          onChange={(e) => setCompanyFilter(e.target.value)}
        >
          <option value="all">Empresa: Todas</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className="select" aria-label="Filtrar por rol" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="all">Rol: Todos</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <span className="list-count">{visible ? `${visible.length} usuario(s)` : ''}</span>
      </div>

      {visible === null ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <TableLoading />
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <EmptyState
              icon="users"
              title={filtered ? 'Sin resultados' : 'Aún no hay usuarios'}
              description={
                filtered
                  ? 'Ajuste la búsqueda o los filtros para encontrar al usuario.'
                  : 'Los usuarios se registran desde la pantalla de acceso o desde esta pantalla.'
              }
            />
          </div>
        </div>
      ) : (
        <>
          {/* Tabla de escritorio (se oculta por debajo de 860px) */}
          <div className="table-wrap org-table-desktop">
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Correo</th>
                    <th>Empresas</th>
                    <th>Roles</th>
                    <th>Registro</th>
                    <th>Último acceso</th>
                    <th>Estado</th>
                    <th style={{ textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((u) => {
                    const nCompanies = companiesOfUser(u).length
                    const nRoles = rolesOfUser(u).length
                    return (
                      <tr key={u.id}>
                        <td>
                          <span className="cell-main">
                            <span className="avatar sm">{initials(u.fullName)}</span>
                            <span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                {u.fullName}
                                {isSuperAdminUser(u) ? (
                                  <span className="chip" style={{ padding: '2px 8px', fontSize: 11 }}>
                                    Global
                                  </span>
                                ) : null}
                              </span>
                              <span className="cell-sub">@{u.username}</span>
                            </span>
                          </span>
                        </td>
                        <td className="text-muted">{u.email}</td>
                        <td>
                          {/* Req. 3.1: al hacer clic se visualiza el detalle */}
                          <button
                            type="button"
                            className="chip"
                            style={{ cursor: 'pointer' }}
                            title="Ver empresas del usuario"
                            aria-label={`Ver empresas de ${u.fullName}`}
                            onClick={() => setDetailUser(u)}
                          >
                            <Icon name="building" size={13} />
                            {nCompanies > 0 ? `${nCompanies} empresa(s)` : 'Sin empresa'}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="chip"
                            style={{ cursor: 'pointer' }}
                            title="Ver roles del usuario"
                            aria-label={`Ver roles de ${u.fullName}`}
                            onClick={() => setDetailUser(u)}
                          >
                            <Icon name="shield" size={13} />
                            {nRoles > 0 ? `${nRoles} rol(es)` : 'Sin asignación'}
                          </button>
                        </td>
                        <td className="text-muted">{formatDate(u.createdAt)}</td>
                        <td className="text-muted">{formatDateTime(u.lastLoginAt)}</td>
                        <td>
                          <StatusBadge enabled={u.enabled !== false} />
                          {isSelf(u) ? <span className="cell-sub">Tu cuenta</span> : null}
                        </td>
                        <td>
                          <span className="cell-actions">{renderActions(u)}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tarjetas de vista móvil (solo por debajo de 860px) */}
          <div className="org-cards-mobile">
            {visible.map((u) => {
              const nCompanies = companiesOfUser(u).length
              const nRoles = rolesOfUser(u).length
              return (
                <article className="org-card" key={u.id}>
                  <div className="org-card-head">
                    <span className="avatar sm">{initials(u.fullName)}</span>
                    <div className="org-card-title">
                      <span className="name">{u.fullName}</span>
                      <span className="sub">
                        @{u.username}
                        {isSuperAdminUser(u) ? ' · Global' : ''}
                        {isSelf(u) ? ' · Tu cuenta' : ''}
                      </span>
                    </div>
                    <StatusBadge enabled={u.enabled !== false} />
                  </div>
                  <div className="org-card-meta">
                    <span className="meta-item">
                      <Icon name="mail" size={13} /> {u.email}
                    </span>
                    <span className="meta-item">
                      <Icon name="building" size={13} /> {nCompanies > 0 ? `${nCompanies} empresa(s)` : 'Sin empresa'}
                    </span>
                    <span className="meta-item">
                      <Icon name="shield" size={13} /> {nRoles > 0 ? `${nRoles} rol(es)` : 'Sin asignación'}
                    </span>
                  </div>
                  <div className="org-card-actions">{renderActions(u)}</div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {createOpen ? (
        <UserCreateModal
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false)
            load()
          }}
        />
      ) : null}

      {editUser ? (
        <UserEditModal
          user={editUser}
          // Req. 3.3: no permitir deshabilitar al último Superadministrador activo
          lockEnabled={isLastActiveSuperAdmin(editUser)}
          onClose={() => setEditUser(null)}
          onSaved={() => {
            setEditUser(null)
            load()
          }}
        />
      ) : null}

      {detailUser ? (
        <UserDetailModal
          user={detailUser}
          memberships={memberships}
          assignments={assignments}
          companies={companies}
          roles={roles}
          branches={branches}
          warehouses={warehouses}
          onClose={() => setDetailUser(null)}
        />
      ) : null}
    </div>
  )
}

/**
 * Modal "Nuevo usuario" (req. 3.1). La cuenta se crea en la instancia de
 * Auth SECUNDARIA (adminCreateUser): la sesión del operador NO se cierra.
 * El usuario se crea como cuenta global sin empresa.
 */
function UserCreateModal({ onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [form, setForm] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
    confirm: '',
    enabled: true,
  })

  const submit = async (e) => {
    e.preventDefault()
    const fullName = form.fullName.trim()
    const uname = form.username.trim().toLowerCase()
    const mail = form.email.trim().toLowerCase()
    if (!fullName) return setError('El nombre completo es obligatorio.')
    if (!uname) return setError('El nombre de usuario es obligatorio.')
    if (!/^\S+@\S+\.\S+$/.test(mail)) return setError('El correo electrónico no es válido.')
    if (String(form.password).length < 6) return setError('La contraseña inicial debe tener al menos 6 caracteres.')
    if (form.password !== form.confirm) return setError('Las contraseñas no coinciden.')

    const ok = await confirm({
      title: 'Confirmar creación',
      message: `¿Desea crear la cuenta de "${fullName}" (@${uname})? Se creará como usuario global sin empresa.`,
      type: 'info',
      confirmText: 'Crear usuario',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      // adminCreateUser usa la instancia de Auth secundaria: la sesión actual
      // del operador NO se cierra (req. 3.1)
      await adminCreateUser(envId, { fullName, username: uname, email: mail, password: form.password, enabled: form.enabled })
      toast.success('Usuario creado.')
      onSaved()
    } catch (e) {
      // El servicio lanza errores con mensajes claros (usuario/correo
      // duplicados, contraseña corta…)
      toast.error(e?.message || 'No se pudo crear el usuario.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title="Nuevo usuario" onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre completo" required htmlFor="user-new-name">
          <input
            id="user-new-name"
            className="input"
            value={form.fullName}
            onChange={(e) => {
              setForm((f) => ({ ...f, fullName: e.target.value }))
              setError(null)
            }}
            autoFocus
          />
        </Field>

        <Field label="Nombre de usuario" required htmlFor="user-new-username" hint="Se guardará en minúsculas">
          <input
            id="user-new-username"
            className="input mono"
            value={form.username}
            onChange={(e) => {
              setForm((f) => ({ ...f, username: e.target.value }))
              setError(null)
            }}
          />
        </Field>

        <Field label="Correo electrónico" required htmlFor="user-new-email">
          <input
            id="user-new-email"
            type="email"
            className="input"
            value={form.email}
            onChange={(e) => {
              setForm((f) => ({ ...f, email: e.target.value }))
              setError(null)
            }}
          />
        </Field>

        <Field label="Contraseña inicial" required htmlFor="user-new-password" hint="Mínimo 6 caracteres">
          <input
            id="user-new-password"
            type="password"
            className="input"
            value={form.password}
            onChange={(e) => {
              setForm((f) => ({ ...f, password: e.target.value }))
              setError(null)
            }}
          />
        </Field>

        <Field label="Confirmar contraseña" required htmlFor="user-new-confirm">
          <input
            id="user-new-confirm"
            type="password"
            className="input"
            value={form.confirm}
            onChange={(e) => {
              setForm((f) => ({ ...f, confirm: e.target.value }))
              setError(null)
            }}
          />
        </Field>

        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <Switch checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} label="Habilitado" />
        </div>

        <p className="text-muted span-2" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.5 }}>
          El usuario se crea como cuenta global sin empresa. La relación con una empresa se realiza
          mediante invitación o asignación.
        </p>

        {error ? (
          <div className="span-2 alert alert-error">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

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

/**
 * Modal "Editar usuario": nombre completo, nombre de usuario (con validación
 * de disponibilidad) y estado. El correo es de solo lectura (se gestiona
 * desde la autenticación de Firebase).
 */
function UserEditModal({ user: initial, lockEnabled, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [usernameError, setUsernameError] = useState(null)
  const [form, setForm] = useState({
    fullName: initial.fullName || '',
    username: initial.username || '',
    enabled: initial.enabled !== false,
  })

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    setUsernameError(null)
    const fullName = form.fullName.trim()
    const uname = form.username.trim().toLowerCase()
    const original = String(initial.username || '').toLowerCase()
    if (!fullName) return setError('El nombre completo es obligatorio.')
    if (!uname) return setError('El nombre de usuario es obligatorio.')

    // Validar disponibilidad del nuevo nombre de usuario (req. 3.1):
    // si el mapping existe y pertenece a OTRO usuario, no está disponible
    if (uname !== original) {
      const mapping = await getById(envId, 'usernames', uname)
      if (mapping && mapping.uid !== initial.id) {
        return setUsernameError(`El nombre de usuario "${uname}" ya está en uso.`)
      }
    }

    const ok = await confirm({
      title: 'Confirmar modificación',
      message: `¿Está seguro de que desea guardar los cambios del usuario "${fullName}"?`,
      type: 'info',
      confirmText: 'Guardar cambios',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      await updateDocById(envId, 'users', initial.id, { fullName, username: uname, enabled: form.enabled })
      // Si cambió el nombre de usuario se escribe el NUEVO mapping en
      // usernames/{nuevo}. La limpieza del mapping ANTERIOR no se realiza
      // desde el cliente: requiere el Admin SDK (reglas de seguridad).
      if (uname !== original) {
        await overwriteDoc(envId, 'usernames', uname, { uid: initial.id, email: initial.email, username: uname })
      }
      toast.success('Usuario actualizado correctamente.')
      onSaved()
    } catch (e) {
      toast.error(e?.message || 'No se pudo actualizar el usuario.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Editar usuario · ${initial.fullName}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre completo" required htmlFor="user-edit-name">
          <input
            id="user-edit-name"
            className="input"
            value={form.fullName}
            onChange={(e) => {
              setForm((f) => ({ ...f, fullName: e.target.value }))
              setError(null)
            }}
            autoFocus
          />
        </Field>

        <Field
          label="Nombre de usuario"
          required
          htmlFor="user-edit-username"
          error={usernameError}
          hint="Se guardará en minúsculas"
        >
          <input
            id="user-edit-username"
            className="input mono"
            value={form.username}
            onChange={(e) => {
              setForm((f) => ({ ...f, username: e.target.value }))
              setUsernameError(null)
              setError(null)
            }}
          />
        </Field>

        <Field
          label="Correo electrónico"
          htmlFor="user-edit-email"
          hint="El correo se gestiona desde la autenticación de Firebase"
        >
          <input id="user-edit-email" className="input" value={initial.email || ''} readOnly />
        </Field>

        <div className="field" style={{ justifyContent: 'flex-end' }}>
          {/* Req. 3.3: el último Superadministrador activo no puede deshabilitarse */}
          <Switch
            checked={form.enabled}
            onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            label="Habilitado"
            disabled={lockEnabled}
          />
          {lockEnabled ? (
            <span className="field-hint">No puede deshabilitarse al último Superadministrador activo.</span>
          ) : null}
        </div>

        {error ? (
          <div className="span-2 alert alert-error">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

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

/**
 * Modal "Detalle de usuario" (req. 3.1): datos personales, empresas y roles
 * (membresías de empresa y asignaciones por ubicación) e indicadores.
 */
function UserDetailModal({ user: u, memberships, assignments, companies, roles, branches, warehouses, onClose }) {
  // Membresías y asignaciones activas del usuario
  const activeMs = memberships.filter((m) => m.userId === u.id && m.enabled !== false)
  const activeAs = assignments.filter((a) => a.userId === u.id && a.enabled !== false)

  const roleName = (rid) => roles.find((r) => r.id === rid)?.name || 'Rol'
  const companyName = (cid) => companies.find((c) => c.id === cid)?.name || 'Empresa'
  // Nombre de la ubicación (sucursal/almacén) resuelto con useAuth
  const locationLabel = (a) => {
    const loc =
      a.locationType === 'branch'
        ? branches.find((b) => b.id === a.locationId)
        : warehouses.find((w) => w.id === a.locationId)
    const kind = a.locationType === 'branch' ? 'Sucursal' : 'Almacén'
    return loc ? `${kind} ${loc.name}` : kind
  }

  // Indicadores de resumen (req. 3.1)
  const companyCount = new Set(activeMs.map((m) => m.companyId)).size
  const distinctRoles = new Set()
  activeMs.forEach((m) => (m.roleIds || []).forEach((rid) => distinctRoles.add(rid)))
  activeAs.forEach((a) => a.roleId && distinctRoles.add(a.roleId))

  return (
    <Modal open title="Detalles del usuario" onClose={onClose} size="lg">
      {/* Encabezado del usuario */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <span className="avatar">{initials(u.fullName)}</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15.5, letterSpacing: '-0.01em' }}>{u.fullName}</strong>
            {isSuperAdminUser(u) ? (
              <span className="chip">
                <Icon name="shield" size={12} /> Superadministrador global
              </span>
            ) : null}
            <StatusBadge enabled={u.enabled !== false} />
          </div>
          <span className="text-muted" style={{ fontSize: 12.5 }}>
            @{u.username}
          </span>
        </div>
      </div>

      {/* Datos personales */}
      <div className="detail-section">
        <div className="detail-section-title">Datos personales</div>
        <div className="detail-section-body">
          <div className="data-grid">
            <div className="data-item">
              <span className="di-label">Nombre completo</span>
              <span className="di-value">{u.fullName}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Usuario</span>
              <span className="di-value">@{u.username}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Correo</span>
              <span className="di-value">{u.email}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Estado</span>
              <span className="di-value">
                <StatusBadge enabled={u.enabled !== false} />
              </span>
            </div>
            <div className="data-item">
              <span className="di-label">Fecha de creación</span>
              <span className="di-value">{formatDate(u.createdAt)}</span>
            </div>
            <div className="data-item">
              <span className="di-label">Último acceso</span>
              <span className="di-value">{formatDateTime(u.lastLoginAt)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Empresas y roles (membresías + asignaciones por ubicación) */}
      <div className="detail-section">
        <div className="detail-section-title">Empresas y roles</div>
        <div className="detail-section-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {activeMs.length === 0 && activeAs.length === 0 ? (
            <EmptyState
              icon="building"
              title="Sin asignaciones de empresa"
              description="El usuario no pertenece a ninguna empresa ni ubicación del entorno."
            />
          ) : (
            <>
              {activeMs.map((m) => (
                <div key={m.id} style={ASSIGN_ROW_STYLE}>
                  <span className="chip">
                    <Icon name="building" size={13} /> {companyName(m.companyId)}
                  </span>
                  {(m.roleIds || []).map((rid) => (
                    <span key={rid} className="chip">
                      <Icon name="shield" size={13} /> {roleName(rid)}
                    </span>
                  ))}
                  <span className="text-muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>
                    Ámbito: Empresa
                  </span>
                </div>
              ))}
              {activeAs.map((a) => (
                <div key={a.id} style={ASSIGN_ROW_STYLE}>
                  <span className="chip">
                    <Icon name={a.locationType === 'branch' ? 'store' : 'warehouse'} size={13} /> {locationLabel(a)}
                  </span>
                  <span className="chip">
                    <Icon name="shield" size={13} /> {roleName(a.roleId)}
                  </span>
                  <span className="text-muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>
                    Vence: {a.expiryDate ? formatDate(a.expiryDate) : 'Indefinido'}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Indicadores de resumen (req. 3.1) */}
      <div className="summary-tiles" style={{ marginTop: 14 }}>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="building" size={13} /> Empresas
          </span>
          <span className="st-value">{companyCount}</span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="shield" size={13} /> Roles distintos
          </span>
          <span className="st-value">{distinctRoles.size}</span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="map-pin" size={13} /> Ubicaciones asignadas
          </span>
          <span className="st-value">{activeAs.length}</span>
        </div>
      </div>
    </Modal>
  )
}
