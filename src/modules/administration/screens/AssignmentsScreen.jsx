import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Checkbox } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll as fsListAll } from '../../../shared/services/firestoreService'
import {
  listUserAssignmentsTree,
  setUserCompany,
  removeUserCompany,
  setUserCompanyEnabled,
  setUserBranch,
  removeUserBranch,
  setUserBranchEnabled,
  setUserRole,
  removeUserRole,
  setUserRoleEnabled,
  reorderUserCompanies,
  reorderUserBranches,
  reorderUserRoles,
  setDefaultUserCompany,
  setDefaultUserBranch,
  setDefaultUserRole,
} from '../../../shared/services/organizationService'
import { byOrder, initials } from '../../../shared/utils/format'

const MODULE_KEY = 'user_assignments'

/**
 * Administración → Asignaciones de usuarios (modelo jerárquico v1.2.0, §17).
 *
 * - Selector de usuario con búsqueda (nombre, usuario o correo); al elegir
 *   se carga su árbol completo Empresa → Sucursal → Rol.
 * - Tres columnas conectadas (responsive a 1 columna):
 *     1) Empresas del usuario (orden, predeterminada, estado, quitar).
 *     2) Sucursales de la empresa seleccionada.
 *     3) Roles en la sucursal seleccionada.
 * - Cada cambio se aplica de inmediato (recarga del árbol + toast); las
 *   eliminaciones piden confirmación (danger).
 * - Si una sucursal queda sin roles, el servicio crea automáticamente la
 *   asignación Consulta (§10, asignación real registrada).
 * - Los botones respetan los permisos efectivos
 *   can('user_assignments', create|edit|toggle_status|delete).
 */
export default function AssignmentsScreen() {
  const { envId } = useEnvironment()
  const { can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  // Catálogos del entorno + usuarios seleccionables
  const [users, setUsers] = useState(null) // null = cargando
  const [catalogCompanies, setCatalogCompanies] = useState([])
  const [catalogBranches, setCatalogBranches] = useState([])
  const [catalogRoles, setCatalogRoles] = useState([])

  // Usuario elegido y su árbol jerárquico
  const [userQuery, setUserQuery] = useState('')
  const [selectedUserId, setSelectedUserId] = useState(null)
  const [tree, setTree] = useState(null) // null = sin cargar
  const [treeLoading, setTreeLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Selección dentro del árbol (columna 2 y 3)
  const [selCompanyId, setSelCompanyId] = useState(null)
  const [selBranchId, setSelBranchId] = useState(null)

  // Modales de agregado (por nivel)
  const [addCompanyOpen, setAddCompanyOpen] = useState(false)
  const [addBranchOpen, setAddBranchOpen] = useState(false)
  const [addRoleOpen, setAddRoleOpen] = useState(false)

  // ------------------------------------------------------------------
  // Carga inicial: usuarios + catálogos (empresas, sucursales, roles)
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setSelectedUserId(null)
      setTree(null)
      try {
        const [us, cs, bs, rs] = await Promise.all([
          fsListAll(envId, 'users'),
          fsListAll(envId, 'companies'),
          fsListAll(envId, 'branches'),
          fsListAll(envId, 'roles'),
        ])
        if (cancelled) return
        setUsers(
          us
            .filter((u) => !u.deleted)
            .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'es'))
        )
        setCatalogCompanies(cs.filter((c) => !c.deleted).sort(byOrder))
        setCatalogBranches(bs.filter((b) => !b.deleted))
        setCatalogRoles(rs.filter((r) => !r.deleted).sort(byOrder))
      } catch {
        if (!cancelled) {
          setUsers([])
          toast.error('No se pudo cargar los usuarios del entorno.')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [envId])

  // ------------------------------------------------------------------
  // Árbol del usuario seleccionado (recarga tras cada operación)
  // ------------------------------------------------------------------
  const loadTree = async (userId, { keep = false } = {}) => {
    if (!userId) {
      setTree(null)
      return
    }
    setTreeLoading(true)
    try {
      const t = await listUserAssignmentsTree(envId, userId)
      // Selección: conserva empresa/sucursal si siguen vigentes; si no,
      // la predeterminada (§16) o la primera según el orden.
      const prevCompany = keep ? selCompanyId : null
      const prevBranch = keep ? selBranchId : null
      const target =
        t.companies.find((c) => c.companyId === prevCompany) ||
        t.companies.find((c) => c.isDefault) ||
        t.companies[0] ||
        null
      const branches = target?.branches || []
      const bTarget =
        branches.find((b) => b.branchId === prevBranch) ||
        branches.find((b) => b.isDefault) ||
        branches[0] ||
        null
      setSelCompanyId(target?.companyId ?? null)
      setSelBranchId(bTarget?.branchId ?? null)
      setTree(t)
    } catch {
      setTree({ user: null, companies: [] })
      toast.error('No se pudo cargar las asignaciones del usuario.')
    } finally {
      setTreeLoading(false)
    }
  }

  useEffect(() => {
    if (selectedUserId) loadTree(selectedUserId)
  }, [envId, selectedUserId])

  /** Ejecuta una operación, recarga el árbol y notifica (éxito/error) */
  const run = async (fn, successMsg) => {
    setBusy(true)
    try {
      await fn()
      await loadTree(selectedUserId, { keep: true })
      if (successMsg) toast.success(successMsg)
    } catch (e) {
      toast.error(e?.message || 'No se pudo aplicar el cambio.')
    } finally {
      setBusy(false)
    }
  }

  // ------------------------------------------------------------------
  // Derivados del árbol
  // ------------------------------------------------------------------
  const user = tree?.user || null
  const selectedCompany = tree?.companies.find((c) => c.companyId === selCompanyId) || null
  const selectedBranch = selectedCompany?.branches.find((b) => b.branchId === selBranchId) || null

  const filteredUsers = useMemo(() => {
    if (!users) return []
    const q = userQuery.trim().toLowerCase()
    if (!q) return users
    return users.filter((u) =>
      [u.fullName, u.username, u.email].some((v) => String(v || '').toLowerCase().includes(q))
    )
  }, [users, userQuery])

  /** Empresas del entorno aún no asignadas (activas) al usuario */
  const availableCompanies = useMemo(
    () =>
      catalogCompanies.filter(
        (c) => !(tree?.companies || []).some((e) => e.companyId === c.id)
      ),
    [catalogCompanies, tree]
  )

  /** Sucursales de la empresa seleccionada aún no asignadas al usuario */
  const availableBranches = useMemo(() => {
    if (!selCompanyId) return []
    return catalogBranches
      .filter((b) => b.companyId === selCompanyId)
      .filter((b) => !(selectedCompany?.branches || []).some((e) => e.branchId === b.id))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'))
  }, [catalogBranches, selCompanyId, selectedCompany])

  /** Roles del catálogo aún no asignados (activos) en la sucursal */
  const availableRoles = useMemo(
    () =>
      catalogRoles.filter(
        (r) => !(selectedBranch?.roles || []).some((e) => e.roleId === r.id)
      ),
    [catalogRoles, selectedBranch]
  )

  // ------------------------------------------------------------------
  // Selección de usuario y de niveles
  // ------------------------------------------------------------------
  const selectUser = (id) => {
    setSelectedUserId(id)
    setSelCompanyId(null)
    setSelBranchId(null)
    setTree(null)
  }

  const selectCompany = (entry) => {
    setSelCompanyId(entry.companyId)
    const b = entry.branches.find((x) => x.isDefault) || entry.branches[0] || null
    setSelBranchId(b?.branchId ?? null)
  }

  const selectBranch = (entry) => setSelBranchId(entry.branchId)

  // ------------------------------------------------------------------
  // Acciones — EMPRESAS (columna 1)
  // ------------------------------------------------------------------
  const handleCompanyMove = (entry, dir) => {
    const list = tree?.companies || []
    const ids = list.map((x) => x.id)
    const i = ids.indexOf(entry.id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    run(() => reorderUserCompanies(envId, selectedUserId, ids), 'Orden de empresas actualizado.')
  }

  const handleCompanyDefault = (entry) => {
    run(
      () => setDefaultUserCompany(envId, selectedUserId, entry.companyId),
      'Empresa marcada como predeterminada.'
    )
  }

  const handleCompanyToggle = (entry) => {
    const enabling = entry.enabled === false
    run(
      () => setUserCompanyEnabled(envId, entry.id, enabling),
      enabling
        ? 'Empresa habilitada para el usuario.'
        : 'Empresa deshabilitada para el usuario.'
    )
  }

  const handleCompanyRemove = async (entry) => {
    const name = entry.company?.name || 'la empresa'
    const ok = await confirm({
      title: 'Quitar empresa',
      message: `¿Está seguro de que desea quitar la empresa ${name}? Se quitarán también sus sucursales y roles asignados (eliminación lógica).`,
      type: 'danger',
      confirmText: 'Quitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    await run(() => removeUserCompany(envId, entry.id), 'Empresa quitada con sus sucursales y roles.')
  }

  // ------------------------------------------------------------------
  // Acciones — SUCURSALES (columna 2)
  // ------------------------------------------------------------------
  const handleBranchMove = (entry, dir) => {
    const list = selectedCompany?.branches || []
    const ids = list.map((x) => x.id)
    const i = ids.indexOf(entry.id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    run(
      () => reorderUserBranches(envId, selectedUserId, selCompanyId, ids),
      'Orden de sucursales actualizado.'
    )
  }

  const handleBranchDefault = (entry) => {
    run(
      () => setDefaultUserBranch(envId, selectedUserId, selCompanyId, entry.branchId),
      'Sucursal marcada como predeterminada.'
    )
  }

  const handleBranchToggle = (entry) => {
    const enabling = entry.enabled === false
    run(
      () => setUserBranchEnabled(envId, entry.id, enabling),
      enabling ? 'Sucursal habilitada para el usuario.' : 'Sucursal deshabilitada para el usuario.'
    )
  }

  const handleBranchRemove = async (entry) => {
    const name = entry.branch?.name || 'la sucursal'
    const ok = await confirm({
      title: 'Quitar sucursal',
      message: `¿Está seguro de que desea quitar la sucursal ${name} y sus roles asignados? Se realizará una eliminación lógica.`,
      type: 'danger',
      confirmText: 'Quitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    await run(() => removeUserBranch(envId, entry.id), 'Sucursal quitada con sus roles.')
  }

  // ------------------------------------------------------------------
  // Acciones — ROLES (columna 3)
  // ------------------------------------------------------------------
  const handleRoleMove = (entry, dir) => {
    const list = selectedBranch?.roles || []
    const ids = list.map((x) => x.id)
    const i = ids.indexOf(entry.id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    run(
      () => reorderUserRoles(envId, selectedUserId, selCompanyId, selBranchId, ids),
      'Orden de roles actualizado.'
    )
  }

  const handleRoleDefault = (entry) => {
    run(
      () => setDefaultUserRole(envId, selectedUserId, selCompanyId, selBranchId, entry.roleId),
      'Rol marcado como predeterminado.'
    )
  }

  const handleRoleToggle = (entry) => {
    const enabling = entry.enabled === false
    run(
      () => setUserRoleEnabled(envId, entry.id, enabling),
      enabling ? 'Rol habilitado para el usuario.' : 'Rol deshabilitado para el usuario.'
    )
  }

  const handleRoleRemove = async (entry) => {
    const name = entry.role?.name || 'el rol'
    const ok = await confirm({
      title: 'Quitar rol',
      message: `¿Está seguro de que desea quitar el rol ${name} en esta sucursal? Si la sucursal queda sin roles, se asignará automáticamente el rol Consulta.`,
      type: 'danger',
      confirmText: 'Quitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    await run(() => removeUserRole(envId, entry.id), 'Rol quitado de la sucursal.')
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  if (!can(MODULE_KEY, 'view')) return null

  const branchTotal = (tree?.companies || []).reduce((n, c) => n + c.branches.length, 0)
  const roleTotal = (tree?.companies || []).reduce(
    (n, c) => n + c.branches.reduce((m, b) => m + b.roles.length, 0),
    0
  )

  return (
    <div>
      <PageHeader
        icon="user-check"
        title="Asignaciones de usuarios"
        description="Administra las empresas, sucursales, roles, órdenes y predeterminados de cada usuario."
      />

      {/* Selector de usuario (§17.1) */}
      <section className="asg-picker" aria-label="Selector de usuario">
        <div className="asg-picker-search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar usuario por nombre, usuario o correo…"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
            aria-label="Buscar usuario"
          />
        </div>
        {users === null ? (
          <TableLoading rows={3} />
        ) : (
          <ul className="asg-user-list" role="listbox" aria-label="Usuarios del entorno">
            {filteredUsers.map((u) => (
              <li key={u.id} role="option" aria-selected={selectedUserId === u.id}>
                <button
                  type="button"
                  className={`asg-user-item${selectedUserId === u.id ? ' active' : ''}`}
                  onClick={() => selectUser(u.id)}
                >
                  <span className="asg-avatar" aria-hidden="true">
                    {initials(u.fullName)}
                  </span>
                  <span className="asg-user-data">
                    <span className="asg-user-name">{u.fullName || '—'}</span>
                    <span className="asg-user-sub">
                      {u.username || '—'} · {u.email || '—'}
                    </span>
                  </span>
                  <span className="asg-user-state">
                    <StatusBadge enabled={u.enabled !== false} />
                  </span>
                </button>
              </li>
            ))}
            {filteredUsers.length === 0 ? (
              <li className="asg-user-none">No se encontraron usuarios con esa búsqueda.</li>
            ) : null}
          </ul>
        )}
      </section>

      {/* Sin usuario seleccionado: estado vacío */}
      {!selectedUserId ? (
        <EmptyState
          icon="user-check"
          title="Seleccione un usuario para administrar sus asignaciones."
          description="Al elegir un usuario se mostrará su árbol de empresas, sucursales y roles, con órdenes y predeterminados."
        />
      ) : null}

      {/* Usuario seleccionado: panel de información (§17.1) */}
      {selectedUserId && (treeLoading || tree) ? (
        treeLoading && !tree ? (
          <div className="asg-userinfo">
            <TableLoading rows={2} />
          </div>
        ) : (
          <section className="asg-userinfo" aria-label="Información del usuario">
            <span className="asg-avatar lg" aria-hidden="true">
              {initials(user?.fullName)}
            </span>
            <div className="asg-userinfo-main">
              <h3>{user?.fullName || 'Usuario'}</h3>
              <div className="asg-userinfo-meta">
                <span className="chip">
                  <Icon name="user" size={13} /> {user?.username || '—'}
                </span>
                <span className="chip">
                  <Icon name="mail" size={13} /> {user?.email || '—'}
                </span>
                <StatusBadge enabled={user?.enabled !== false} />
              </div>
            </div>
            <div className="asg-userinfo-stats">
              <span className="asg-stat">
                <span className="asg-stat-label">Empresas asignadas</span>
                <span className="asg-stat-value">{(tree?.companies || []).length}</span>
              </span>
              <span className="asg-stat">
                <span className="asg-stat-label">Sucursales asignadas</span>
                <span className="asg-stat-value">{branchTotal}</span>
              </span>
              <span className="asg-stat">
                <span className="asg-stat-label">Roles asignados</span>
                <span className="asg-stat-value">{roleTotal}</span>
              </span>
            </div>
          </section>
        )
      ) : null}

      {/* Árbol jerárquico (§17.2–17.4) */}
      {selectedUserId && tree ? (
        (tree.companies || []).length === 0 ? (
          <EmptyState
            icon="building"
            title="Este usuario no tiene empresas asignadas todavía"
            description="Agregue la primera empresa del usuario para comenzar a construir su árbol de sucursales y roles."
            action={
              can(MODULE_KEY, 'create') ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setAddCompanyOpen(true)}
                >
                  <Icon name="plus" size={16} /> Agregar empresa
                </button>
              ) : null
            }
          />
        ) : (
          <section className="asg-cols" aria-label="Árbol de asignaciones del usuario">
            {/* ---------- Columna 1: EMPRESAS ---------- */}
            <div className="asg-col">
              <header className="asg-col-head">
                <span className="asg-col-title">
                  <Icon name="building" size={15} /> Empresas
                </span>
                <span className="asg-col-count">{tree.companies.length}</span>
                {can(MODULE_KEY, 'create') ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setAddCompanyOpen(true)}
                  >
                    <Icon name="plus" size={14} /> Agregar empresa
                  </button>
                ) : null}
              </header>
              <div className="asg-col-body">
                {tree.companies.map((entry, idx) => (
                  <AssignmentRow
                    key={entry.id}
                    icon="building"
                    title={entry.company?.name || entry.companyId}
                    subtitle={entry.company?.code ? `${entry.company.code} · ` : null}
                    entry={entry}
                    selected={entry.companyId === selCompanyId}
                    isFirst={idx === 0}
                    isLast={idx === tree.companies.length - 1}
                    canEdit={can(MODULE_KEY, 'edit')}
                    canToggle={can(MODULE_KEY, 'toggle_status')}
                    canDelete={can(MODULE_KEY, 'delete')}
                    disabled={busy}
                    levelWord="empresa"
                    onSelect={() => selectCompany(entry)}
                    onMoveUp={() => handleCompanyMove(entry, -1)}
                    onMoveDown={() => handleCompanyMove(entry, 1)}
                    onDefault={() => handleCompanyDefault(entry)}
                    onToggle={() => handleCompanyToggle(entry)}
                    onRemove={() => handleCompanyRemove(entry)}
                  />
                ))}
              </div>
            </div>

            {/* ---------- Columna 2: SUCURSALES ---------- */}
            <div className="asg-col">
              <header className="asg-col-head">
                <span className="asg-col-title" title={selectedCompany?.company?.name || ''}>
                  <Icon name="store" size={15} /> Sucursales
                </span>
                <span className="asg-col-count">{selectedCompany?.branches.length || 0}</span>
                {can(MODULE_KEY, 'create') && selectedCompany ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setAddBranchOpen(true)}
                  >
                    <Icon name="plus" size={14} /> Agregar sucursal
                  </button>
                ) : null}
              </header>
              <div className="asg-col-body">
                {!selectedCompany ? (
                  <p className="asg-col-empty">Seleccione una empresa de la primera columna.</p>
                ) : selectedCompany.branches.length === 0 ? (
                  <p className="asg-col-empty">
                    Esta empresa no tiene sucursales asignadas al usuario todavía.
                  </p>
                ) : (
                  selectedCompany.branches.map((entry, idx) => (
                    <AssignmentRow
                      key={entry.id}
                      icon="store"
                      title={entry.branch?.name || entry.branchId}
                      subtitle={entry.branch?.code ? `${entry.branch.code} · ` : null}
                      entry={entry}
                      selected={entry.branchId === selBranchId}
                      isFirst={idx === 0}
                      isLast={idx === selectedCompany.branches.length - 1}
                      canEdit={can(MODULE_KEY, 'edit')}
                      canToggle={can(MODULE_KEY, 'toggle_status')}
                      canDelete={can(MODULE_KEY, 'delete')}
                      disabled={busy}
                      levelWord="sucursal"
                      onSelect={() => selectBranch(entry)}
                      onMoveUp={() => handleBranchMove(entry, -1)}
                      onMoveDown={() => handleBranchMove(entry, 1)}
                      onDefault={() => handleBranchDefault(entry)}
                      onToggle={() => handleBranchToggle(entry)}
                      onRemove={() => handleBranchRemove(entry)}
                    />
                  ))
                )}
              </div>
            </div>

            {/* ---------- Columna 3: ROLES ---------- */}
            <div className="asg-col">
              <header className="asg-col-head">
                <span className="asg-col-title" title={selectedBranch?.branch?.name || ''}>
                  <Icon name="shield" size={15} /> Roles
                </span>
                <span className="asg-col-count">{selectedBranch?.roles.length || 0}</span>
                {can(MODULE_KEY, 'create') && selectedBranch ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setAddRoleOpen(true)}
                  >
                    <Icon name="plus" size={14} /> Agregar rol
                  </button>
                ) : null}
              </header>
              <div className="asg-col-body">
                {!selectedBranch ? (
                  <p className="asg-col-empty">Seleccione una sucursal de la segunda columna.</p>
                ) : selectedBranch.roles.length === 0 ? (
                  <p className="asg-col-empty">
                    Esta sucursal no tiene roles asignados. Si la deja sin roles, el servicio
                    asigna automáticamente el rol Consulta (§10).
                  </p>
                ) : (
                  selectedBranch.roles.map((entry, idx) => (
                    <AssignmentRow
                      key={entry.id}
                      icon="key"
                      title={entry.role?.name || entry.roleId}
                      subtitle={null}
                      entry={entry}
                      selected={false}
                      isFirst={idx === 0}
                      isLast={idx === selectedBranch.roles.length - 1}
                      canEdit={can(MODULE_KEY, 'edit')}
                      canToggle={can(MODULE_KEY, 'toggle_status')}
                      canDelete={can(MODULE_KEY, 'delete')}
                      disabled={busy}
                      levelWord="rol"
                      onSelect={null}
                      onMoveUp={() => handleRoleMove(entry, -1)}
                      onMoveDown={() => handleRoleMove(entry, 1)}
                      onDefault={() => handleRoleDefault(entry)}
                      onToggle={() => handleRoleToggle(entry)}
                      onRemove={() => handleRoleRemove(entry)}
                    />
                  ))
                )}
                {selectedBranch ? (
                  <p className="asg-col-note">
                    <Icon name="info" size={13} /> Si la sucursal queda sin roles, se asigna
                    automáticamente el rol Consulta (§10).
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        )
      ) : null}

      {/* Modales de agregado por nivel */}
      {addCompanyOpen ? (
        <AddCompanyModal
          userId={selectedUserId}
          companies={availableCompanies}
          onClose={() => setAddCompanyOpen(false)}
          onSaved={() => {
            setAddCompanyOpen(false)
            loadTree(selectedUserId, { keep: true })
          }}
        />
      ) : null}

      {addBranchOpen && selectedCompany ? (
        <AddBranchModal
          userId={selectedUserId}
          company={selectedCompany}
          branches={availableBranches}
          roles={catalogRoles}
          onClose={() => setAddBranchOpen(false)}
          onSaved={() => {
            setAddBranchOpen(false)
            loadTree(selectedUserId, { keep: true })
          }}
        />
      ) : null}

      {addRoleOpen && selectedBranch ? (
        <AddRoleModal
          userId={selectedUserId}
          companyId={selCompanyId}
          branchId={selBranchId}
          branchName={selectedBranch.branch?.name || ''}
          roles={availableRoles}
          onClose={() => setAddRoleOpen(false)}
          onSaved={() => {
            setAddRoleOpen(false)
            loadTree(selectedUserId, { keep: true })
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fila de asignación (reutilizada por las tres columnas)
// ---------------------------------------------------------------------------

/**
 * Fila de un nivel del árbol: nombre + insignias (predeterminada/estado) y
 * acciones subir/bajar/predeterminar/habilitar/quitar. El clic en la fila
 * selecciona la entrada para cargar la columna siguiente.
 */
function AssignmentRow({
  icon,
  title,
  subtitle,
  entry,
  selected,
  isFirst,
  isLast,
  canEdit,
  canToggle,
  canDelete,
  disabled,
  levelWord,
  onSelect,
  onMoveUp,
  onMoveDown,
  onDefault,
  onToggle,
  onRemove,
}) {
  const enabled = entry.enabled !== false
  const body = (
    <>
      <span className="asg-icon" aria-hidden="true">
        <Icon name={icon} size={16} />
      </span>
      <span className="asg-info">
        <span className="asg-name">{title}</span>
        <span className="asg-sub">
          {subtitle}
          {entry.isDefault ? (
            <span className="badge badge-soft">
              <span className="dot" /> Predeterminada
            </span>
          ) : null}
          <StatusBadge enabled={enabled} />
        </span>
      </span>
      {onSelect && selected ? (
        <span className="asg-next" aria-hidden="true">
          <Icon name="chevron-right" size={14} />
        </span>
      ) : null}
    </>
  )
  return (
    <div className={`asg-row${selected ? ' selected' : ''}${enabled ? '' : ' off'}`}>
      {onSelect ? (
        <button type="button" className="asg-select" onClick={onSelect} aria-pressed={selected}>
          {body}
        </button>
      ) : (
        <div className="asg-select static">{body}</div>
      )}
      <span className="asg-actions">
        {canEdit ? (
          <>
            <button
              type="button"
              className="icon-btn"
              title="Subir en el orden"
              aria-label={`Subir ${levelWord}`}
              disabled={disabled || isFirst}
              onClick={onMoveUp}
            >
              <Icon name="arrow-up" size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Bajar en el orden"
              aria-label={`Bajar ${levelWord}`}
              disabled={disabled || isLast}
              onClick={onMoveDown}
            >
              <Icon name="arrow-down" size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Establecer como predeterminada"
              aria-label={`Predeterminar ${levelWord}`}
              disabled={disabled || entry.isDefault}
              onClick={onDefault}
            >
              <Icon name="check" size={15} />
            </button>
          </>
        ) : null}
        {canToggle ? (
          <button
            type="button"
            className={`icon-btn${enabled ? ' warning' : ''}`}
            title={enabled ? 'Deshabilitar' : 'Habilitar'}
            aria-label={enabled ? `Deshabilitar ${levelWord}` : `Habilitar ${levelWord}`}
            disabled={disabled}
            onClick={onToggle}
          >
            <Icon name={enabled ? 'ban' : 'power'} size={15} />
          </button>
        ) : null}
        {canDelete ? (
          <button
            type="button"
            className="icon-btn danger"
            title="Quitar"
            aria-label={`Quitar ${levelWord}`}
            disabled={disabled}
            onClick={onRemove}
          >
            <Icon name="trash" size={15} />
          </button>
        ) : null}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modal: agregar empresa (columna 1)
// ---------------------------------------------------------------------------

function AddCompanyModal({ userId, companies, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()

  const [companyId, setCompanyId] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!companyId) return
    const company = companies.find((c) => c.id === companyId)
    const ok = await confirm({
      title: 'Confirmar asignación',
      message: `¿Está seguro de que desea asignar la empresa ${company?.name} al usuario? La empresa se agregará al final del orden del usuario.`,
      type: 'info',
      confirmText: 'Asignar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setSaving(true)
    try {
      await setUserCompany(envId, { userId, companyId, isDefault })
      toast.success('Empresa asignada correctamente.')
      onSaved()
    } catch (err) {
      toast.error(err?.message || 'No se pudo asignar la empresa.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title="Agregar empresa" onClose={onClose}>
      {companies.length === 0 ? (
        <EmptyState
          icon="building"
          title="No hay empresas disponibles"
          description="El usuario ya tiene asignadas todas las empresas activas del entorno."
        />
      ) : (
        <form onSubmit={submit} className="form-grid">
          <Field label="Empresa" required htmlFor="asg-company" hint="Quedará al final del orden del usuario.">
            <select
              id="asg-company"
              className="select"
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
            >
              <option value="">Seleccione una empresa…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Predeterminada">
            <Checkbox
              checked={isDefault}
              onChange={setIsDefault}
              label="Establecer como empresa predeterminada del usuario"
            />
          </Field>
          <div className="modal-footer span-2">
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || !companyId}>
              {saving ? <Spinner size={16} /> : <Icon name="plus" size={16} />} Asignar empresa
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Modal: agregar sucursal(es) (columna 2) con selección rápida de roles
// ---------------------------------------------------------------------------

function AddBranchModal({ userId, company, branches, roles, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()

  const [selected, setSelected] = useState([]) // ids de sucursales
  const [isDefault, setIsDefault] = useState(false)
  const [roleIds, setRoleIds] = useState([]) // ids de roles (vacío = auto-Consulta)
  const [saving, setSaving] = useState(false)

  const toggleBranch = (id, checked) => {
    setSelected((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)))
    if (!checked) setIsDefault(false)
  }

  const toggleRole = (id, checked) => {
    setRoleIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)))
  }

  const submit = async (e) => {
    e.preventDefault()
    if (selected.length === 0) return
    const ok = await confirm({
      title: 'Confirmar asignación',
      message:
        selected.length === 1
          ? `¿Está seguro de que desea asignar la sucursal seleccionada al usuario en la empresa ${company.company?.name}?`
          : `¿Está seguro de que desea asignar ${selected.length} sucursales al usuario en la empresa ${company.company?.name}?`,
      type: 'info',
      confirmText: 'Asignar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setSaving(true)
    try {
      for (const branchId of selected) {
        await setUserBranch(envId, {
          userId,
          companyId: company.companyId,
          branchId,
          isDefault: selected.length === 1 && isDefault,
          roleIds,
        })
      }
      toast.success(
        selected.length === 1 ? 'Sucursal asignada correctamente.' : 'Sucursales asignadas correctamente.'
      )
      onSaved()
    } catch (err) {
      toast.error(err?.message || 'No se pudo asignar la sucursal.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Agregar sucursal · ${company.company?.name || ''}`} onClose={onClose} size="lg">
      {branches.length === 0 ? (
        <EmptyState
          icon="store"
          title="No hay sucursales disponibles"
          description="El usuario ya tiene asignadas todas las sucursales activas de esta empresa."
        />
      ) : (
        <form onSubmit={submit} className="form-grid">
          <Field label="Sucursales" required hint="Seleccione una o varias sucursales de la empresa.">
            <div className="asg-checklist" role="group" aria-label="Sucursales disponibles">
              {branches.map((b) => (
                <Checkbox
                  key={b.id}
                  checked={selected.includes(b.id)}
                  onChange={(checked) => toggleBranch(b.id, checked)}
                  label={`${b.name} (${b.code})`}
                />
              ))}
            </div>
          </Field>
          <Field label="Predeterminada">
            <Checkbox
              checked={isDefault}
              disabled={selected.length !== 1}
              onChange={setIsDefault}
              label="Sucursal predeterminada de la empresa (solo con una sucursal seleccionada)"
            />
          </Field>
          <Field
            label="Roles iniciales"
            hint="Los roles se asignan en el orden del catálogo; el primero será el predeterminado."
          >
            <div className="asg-checklist" role="group" aria-label="Roles disponibles">
              {roles.map((r) => (
                <Checkbox
                  key={r.id}
                  checked={roleIds.includes(r.id)}
                  onChange={(checked) => toggleRole(r.id, checked)}
                  label={`${r.name}${r.enabled === false ? ' (deshabilitado)' : ''}`}
                />
              ))}
            </div>
          </Field>
          <div className="span-2">
            <p className="asg-note">
              <Icon name="info" size={14} /> Si no selecciona roles, se asignará automáticamente
              el rol Consulta (§10).
            </p>
          </div>
          <div className="modal-footer span-2">
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || selected.length === 0}>
              {saving ? <Spinner size={16} /> : <Icon name="plus" size={16} />} Asignar sucursal(es)
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Modal: agregar rol (columna 3)
// ---------------------------------------------------------------------------

function AddRoleModal({ userId, companyId, branchId, branchName, roles, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()

  const [roleId, setRoleId] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!roleId) return
    const role = roles.find((r) => r.id === roleId)
    const ok = await confirm({
      title: 'Confirmar asignación',
      message: `¿Está seguro de que desea asignar el rol ${role?.name} al usuario en la sucursal ${branchName}?`,
      type: 'info',
      confirmText: 'Asignar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setSaving(true)
    try {
      await setUserRole(envId, { userId, companyId, branchId, roleId, isDefault })
      toast.success('Rol asignado correctamente.')
      onSaved()
    } catch (err) {
      toast.error(err?.message || 'No se pudo asignar el rol.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Agregar rol · ${branchName}`} onClose={onClose}>
      {roles.length === 0 ? (
        <EmptyState
          icon="key"
          title="No hay roles disponibles"
          description="El usuario ya tiene asignados todos los roles del catálogo en esta sucursal."
        />
      ) : (
        <form onSubmit={submit} className="form-grid">
          <Field label="Rol" required htmlFor="asg-role" hint="Quedará al final del orden de la sucursal.">
            <select
              id="asg-role"
              className="select"
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
            >
              <option value="">Seleccione un rol…</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.enabled === false ? ' (deshabilitado)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Predeterminado">
            <Checkbox
              checked={isDefault}
              onChange={setIsDefault}
              label="Establecer como rol predeterminado de la sucursal"
            />
          </Field>
          <div className="modal-footer span-2">
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || !roleId}>
              {saving ? <Spinner size={16} /> : <Icon name="plus" size={16} />} Asignar rol
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
