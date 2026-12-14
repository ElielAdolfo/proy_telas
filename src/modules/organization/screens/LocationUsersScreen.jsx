import { useEffect, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Checkbox, Switch } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  listCompanyMembers,
  listLocationAssignments,
  createAssignment,
  revokeAssignment,
  setAssignmentEnabled,
  toTimestampOrNull,
} from '../../../shared/services/organizationService'
import { byOrder, formatDate, initials } from '../../../shared/utils/format'

/**
 * Usuarios asignados a una ubicación (sucursal o almacén) — requerimiento 9.
 *
 * CONTRATO (la invocan BranchesScreen y WarehousesScreen):
 *   { locationType: 'branch' | 'warehouse',
 *     location: { id, name, code, companyId, ... },
 *     onBack: () => void }
 *
 * Reglas implementadas (req. 9):
 * - Solo se pueden asignar usuarios que pertenezcan a la empresa.
 * - El rol asignado aquí solo tiene alcance a esta ubicación.
 * - La asignación puede tener fecha de vencimiento (inicio y límite).
 * - Quitar la asignación NO elimina al usuario de la empresa.
 */
export default function LocationUsersScreen({ locationType, location, onBack }) {
  const { envId } = useEnvironment()
  const { can, roles } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const MODULE_KEY = locationType === 'branch' ? 'branches' : 'warehouses'
  const locationLabel = locationType === 'branch' ? 'sucursal' : 'almacén'

  const [assignments, setAssignments] = useState(null) // null = cargando
  const [assignModal, setAssignModal] = useState(false)

  /** Carga las asignaciones activas y no vencidas de la ubicación */
  const load = async () => {
    try {
      const list = await listLocationAssignments(envId, { locationType, locationId: location.id })
      setAssignments(list)
    } catch {
      setAssignments([])
      toast.error('No se pudo cargar los usuarios asignados a la ubicación.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, locationType, location?.id])

  const roleOf = (a) => roles.find((r) => r.id === a.roleId)

  /** Quita la asignación (el usuario sigue siendo miembro de la empresa) */
  const handleRevoke = async (a) => {
    const ok = await confirm({
      title: 'Quitar asignación',
      message: `¿Está seguro de que desea quitar a ${a.user?.fullName || 'el usuario'} de esta ${locationLabel}? El usuario seguirá siendo miembro de la empresa.`,
      type: 'warning',
      confirmText: 'Quitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await revokeAssignment(envId, a.id)
      toast.success('Asignación quitada. El usuario sigue siendo miembro de la empresa.')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo quitar la asignación.')
    }
  }

  /** Habilita/Deshabilita la asignación (el rol deja/presta permisos en la ubicación) */
  const handleToggle = async (a) => {
    const enabling = a.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar la asignación de ${a.user?.fullName || 'el usuario'} en esta ${locationLabel}?`
        : `¿Está seguro de que desea deshabilitar la asignación de ${a.user?.fullName || 'el usuario'}? El rol dejará de otorgar permisos en esta ${locationLabel}.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setAssignmentEnabled(envId, a.id, enabling)
      toast.success(enabling ? 'Asignación habilitada.' : 'Asignación deshabilitada.')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo cambiar el estado de la asignación.')
    }
  }

  return (
    <div>
      <PageHeader
        icon="user-check"
        title={`Usuarios · ${location.name}`}
        description="Usuarios asignados a esta ubicación y sus roles con alcance local."
        actions={
          <>
            {onBack ? (
              <button type="button" className="btn btn-outline" onClick={onBack}>
                <Icon name="arrow-left" size={16} /> Volver
              </button>
            ) : null}
            {can(MODULE_KEY, 'assign_users') ? (
              <button type="button" className="btn btn-primary" onClick={() => setAssignModal(true)}>
                <Icon name="user-plus" size={16} /> Asignar usuario
              </button>
            ) : null}
          </>
        }
      />

      {/* Nota de reglas de negocio de las asignaciones por ubicación (req. 9) */}
      <div className="perm-note">
        <Icon name="info" size={16} />
        <span>
          Solo se pueden asignar usuarios que pertenezcan a la empresa. Los roles asignados aquí
          solo tienen alcance a esta ubicación. La asignación puede tener fecha de vencimiento;
          quitarla no elimina al usuario de la empresa.
        </span>
      </div>

      <div className="toolbar">
        <span className="list-count">
          {assignments ? `${assignments.length} asignación(es)` : ''}
        </span>
      </div>

      {assignments === null ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <TableLoading />
          </div>
        </div>
      ) : assignments.length === 0 ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <EmptyState
              icon="user-check"
              title="Sin usuarios asignados"
              description={`Asigne usuarios de la empresa a esta ${locationLabel} con el botón «+ Asignar usuario».`}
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
                      <th>Usuario</th>
                      <th>Correo</th>
                      <th>Rol</th>
                      <th>Asignado</th>
                      <th>Vence</th>
                      <th>Estado</th>
                      <th style={{ textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignments.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <span className="cell-main">
                            <span className="avatar sm">{initials(a.user?.fullName)}</span>
                            <span>
                              {a.user?.fullName || 'Usuario no encontrado'}
                              <span className="cell-sub">@{a.user?.username || '—'}</span>
                            </span>
                          </span>
                        </td>
                        <td className="text-muted">{a.user?.email || '—'}</td>
                        <td>
                          <span className="chip">
                            <Icon name="shield" size={13} /> {roleOf(a)?.name || '—'}
                          </span>
                        </td>
                        <td className="text-muted">{formatDate(a.startDate || a.createdAt)}</td>
                        <td className="text-muted">
                          {a.expiryDate ? formatDate(a.expiryDate) : 'Indefinido'}
                        </td>
                        <td>
                          <StatusBadge enabled={a.enabled !== false} />
                        </td>
                        <td>
                          {can(MODULE_KEY, 'assign_users') ? (
                            <span className="cell-actions">
                              <button
                                type="button"
                                className="icon-btn danger"
                                title="Quitar asignación"
                                aria-label={`Quitar asignación de ${a.user?.fullName || 'el usuario'}`}
                                onClick={() => handleRevoke(a)}
                              >
                                <Icon name="trash" size={16} />
                              </button>
                              <button
                                type="button"
                                className={`icon-btn ${a.enabled === false ? '' : 'warning'}`}
                                title={a.enabled === false ? 'Habilitar asignación' : 'Deshabilitar asignación'}
                                aria-label={
                                  a.enabled === false
                                    ? `Habilitar asignación de ${a.user?.fullName || 'el usuario'}`
                                    : `Deshabilitar asignación de ${a.user?.fullName || 'el usuario'}`
                                }
                                onClick={() => handleToggle(a)}
                              >
                                <Icon name={a.enabled === false ? 'power' : 'ban'} size={16} />
                              </button>
                            </span>
                          ) : null}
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
            {assignments.map((a) => (
              <div className="org-card" key={a.id}>
                <div className="org-card-head">
                  <span className="avatar sm">{initials(a.user?.fullName)}</span>
                  <div className="org-card-title">
                    <span className="name">{a.user?.fullName || 'Usuario no encontrado'}</span>
                    <span className="sub">@{a.user?.username || '—'}</span>
                  </div>
                  <StatusBadge enabled={a.enabled !== false} />
                </div>
                <div className="org-card-meta">
                  <span className="meta-item">
                    <Icon name="mail" size={13} /> {a.user?.email || '—'}
                  </span>
                  <span className="meta-item">
                    <Icon name="shield" size={13} /> {roleOf(a)?.name || '—'}
                  </span>
                  <span className="meta-item">
                    <Icon name="calendar" size={13} /> Asignado: {formatDate(a.startDate || a.createdAt)}
                  </span>
                  <span className="meta-item">
                    <Icon name="clock" size={13} /> Vence:{' '}
                    {a.expiryDate ? formatDate(a.expiryDate) : 'Indefinido'}
                  </span>
                </div>
                {can(MODULE_KEY, 'assign_users') ? (
                  <div className="org-card-actions">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleRevoke(a)}
                    >
                      <Icon name="trash" size={14} /> Quitar
                    </button>
                    <button
                      type="button"
                      className={`icon-btn ${a.enabled === false ? '' : 'warning'}`}
                      title={a.enabled === false ? 'Habilitar asignación' : 'Deshabilitar asignación'}
                      aria-label={
                        a.enabled === false ? 'Habilitar asignación' : 'Deshabilitar asignación'
                      }
                      onClick={() => handleToggle(a)}
                    >
                      <Icon name={a.enabled === false ? 'power' : 'ban'} size={16} />
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal de asignación de usuario a la ubicación */}
      {assignModal ? (
        <AssignUserModal
          locationType={locationType}
          location={location}
          roles={roles.filter((r) => r.enabled !== false && !r.deleted).sort(byOrder)}
          onClose={() => setAssignModal(false)}
          onSaved={() => {
            setAssignModal(false)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * Modal «+ Asignar usuario»: crea una asignación de rol con alcance de
 * ubicación (req. 9). Valida usuario miembro de la empresa, rol y fechas.
 */
function AssignUserModal({ locationType, location, roles, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()

  const [members, setMembers] = useState(null) // null = cargando
  const [userId, setUserId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [startDate, setStartDate] = useState('')
  const [indefinite, setIndefinite] = useState(true)
  const [expiryDate, setExpiryDate] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  // Solo usuarios que pertenezcan a la empresa (regla del req. 9)
  useEffect(() => {
    let cancelled = false
    listCompanyMembers(envId, location.companyId)
      .then((list) => {
        if (!cancelled) setMembers(list.filter((m) => m.user))
      })
      .catch(() => {
        if (!cancelled) {
          setMembers([])
          toast.error('No se pudo cargar los miembros de la empresa.')
        }
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, location?.companyId])

  const submit = async (e) => {
    e.preventDefault()
    // Validación del formulario
    const next = {}
    if (!userId) next.userId = 'Selecciona un usuario de la empresa.'
    if (!roleId) next.roleId = 'Selecciona un rol.'
    if (!indefinite && !expiryDate) next.expiryDate = 'Indica la fecha límite o marca «Indefinido».'
    setErrors(next)
    if (Object.keys(next).length > 0) return

    const member = (members || []).find((m) => m.userId === userId)
    const role = roles.find((r) => r.id === roleId)

    const ok = await confirm({
      title: 'Confirmar asignación',
      message: `¿Está seguro de que desea asignar a ${member?.user?.fullName || 'el usuario'} con el rol "${role?.name}" en "${location.name}"? El rol solo tendrá alcance dentro de esta ubicación.`,
      type: 'info',
      confirmText: 'Asignar',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      const id = await createAssignment(envId, {
        userId,
        companyId: location.companyId,
        roleId,
        locationType,
        locationId: location.id,
        startDate: toTimestampOrNull(startDate),
        expiryDate: indefinite ? null : toTimestampOrNull(expiryDate),
      })
      // El servicio crea la asignación habilitada; se deshabilita si se pidió
      if (!enabled) await setAssignmentEnabled(envId, id, false)
      toast.success('Usuario asignado a la ubicación.')
      onSaved()
    } catch (err) {
      // Errores del servicio (usuario no miembro, duplicados, ubicación…)
      toast.error(err?.message || 'No se pudo asignar el usuario.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Asignar usuario · ${location.name}`} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        <Field label="Usuario" required htmlFor="assign-user" error={errors.userId}>
          {members === null ? (
            <p className="text-muted" style={{ margin: 0, fontSize: 13 }}>
              Cargando miembros de la empresa…
            </p>
          ) : (
            <select
              id="assign-user"
              className="select"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
            >
              <option value="">Selecciona un usuario…</option>
              {members.map((m) => (
                <option key={m.id} value={m.userId}>
                  {m.user.fullName} · @{m.user.username}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="Rol"
          required
          htmlFor="assign-role"
          error={errors.roleId}
          hint="El rol solo tendrá alcance dentro de esta ubicación."
        >
          <select
            id="assign-role"
            className="select"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
          >
            <option value="">Selecciona un rol…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.code})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fecha de inicio" htmlFor="assign-start" hint="Opcional.">
          <input
            id="assign-start"
            type="date"
            className="input"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </Field>
        <Field label="Fecha límite" htmlFor="assign-expiry" error={errors.expiryDate}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Checkbox
              label="Indefinido (sin fecha de vencimiento)"
              checked={indefinite}
              onChange={setIndefinite}
            />
            <input
              id="assign-expiry"
              type="date"
              className="input"
              value={expiryDate}
              disabled={indefinite}
              onChange={(e) => setExpiryDate(e.target.value)}
            />
          </div>
        </Field>
        <Field label="Estado">
          <Switch
            checked={enabled}
            onChange={setEnabled}
            label={enabled ? 'Asignación habilitada' : 'Asignación deshabilitada'}
          />
        </Field>
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || members === null}>
            {saving ? <Spinner size={16} /> : <Icon name="user-plus" size={16} />} Asignar
          </button>
        </div>
      </form>
    </Modal>
  )
}
