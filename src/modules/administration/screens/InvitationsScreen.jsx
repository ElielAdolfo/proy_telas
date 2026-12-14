import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field, Checkbox } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll as fsListAll } from '../../../shared/services/firestoreService'
import {
  createInvitation,
  resendInvitation,
  cancelInvitation,
  deleteInvitation,
  isExpired,
} from '../../../shared/services/organizationService'
import { formatDate, initials, toDateInputValue } from '../../../shared/utils/format'
import { INVITATION_STATUS } from '../../../seeding/initialData'

const MODULE_KEY = 'invitations'

// Punto del badge de estado: la clase .dot solo está estilizada dentro de
// .badge, por lo que dentro de .invite-status se dimensiona en línea.
const DOT_STYLE = { width: 6, height: 6, borderRadius: 999, background: 'currentColor', flex: 'none' }

// Convierte un valor de fecha (Timestamp/Date/ISO) a milisegundos (0 si falla)
const toMillis = (value) => {
  try {
    const d = typeof value?.toDate === 'function' ? value.toDate() : value ? new Date(value) : null
    return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0
  } catch {
    return 0
  }
}

/**
 * Administración → Usuarios invitados (requerimiento sección 7).
 * - Administra las invitaciones de UNA empresa: el superadministrador
 *   selecciona la empresa (puede administrar cualquiera); el resto trabaja
 *   sobre la empresa activa de su contexto de trabajo (req. 7.2).
 * - Una invitación "pendiente" con vencimiento pasado se MUESTRA como
 *   "Vencida" (solo visual, sin escribir en la base de datos).
 * - Reenvío (renueva 7 días), cancelación y eliminación lógica, con
 *   confirmación y respetando permisos.
 * - La invitación la ACEPTA el propio invitado desde su Panel de control,
 *   donde ingresa con el rol inicial Consulta (req. 7.5).
 */
export default function InvitationsScreen() {
  const { envId } = useEnvironment()
  const { can, isSuperAdmin, visibleCompanies, activeCompany } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  // Ámbito de empresa de la pantalla (req. 7.2)
  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany

  const [invitations, setInvitations] = useState([])
  const [users, setUsers] = useState([]) // para resolver el nombre del invitado registrado
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [detail, setDetail] = useState(null) // { invitation }

  const load = async () => {
    if (!company) return
    setLoading(true)
    try {
      // Invitaciones de la empresa del ámbito + usuarios (para mostrar el
      // nombre del invitado cuando ya tiene cuenta en el entorno)
      const [invs, us] = await Promise.all([fsListAll(envId, 'invitations'), fsListAll(envId, 'users')])
      setUsers(us.filter((x) => !x.deleted))
      setInvitations(
        invs
          .filter((i) => !i.deleted && i.companyId === company.id)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      )
    } catch {
      setInvitations([])
      toast.error('No se pudo cargar las invitaciones.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, company?.id])

  // Usuarios indexados por correo (resolución del nombre del invitado)
  const userByEmail = useMemo(() => {
    const map = new Map()
    for (const u of users) {
      if (u.email) map.set(String(u.email).toLowerCase(), u)
    }
    return map
  }, [users])

  // Nombre conocido del invitado: usuario registrado, @usuario o correo
  const invitedLabel = (inv) => {
    const known = inv.email ? userByEmail.get(String(inv.email).toLowerCase()) : null
    return known?.fullName || (inv.username ? `@${inv.username}` : inv.email || '—')
  }

  // Iniciales para el avatar (sin la @ del nombre de usuario)
  const invitedInitials = (inv) => initials(String(invitedLabel(inv)).replace(/^@/, ''))

  // Estado EFECTIVO en la vista: una invitación "pendiente" con vencimiento
  // pasado se muestra como "Vencida" (solo visual; no se escribe en la BD).
  const effectiveStatus = (inv) =>
    inv.status === 'pending' && isExpired(inv.expiresAt) ? 'expired' : inv.status || 'pending'

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return invitations.filter((inv) => {
      if (q) {
        const known = inv.email ? userByEmail.get(inv.email.toLowerCase()) : null
        const haystack = [known?.fullName, inv.username, inv.email]
        if (!haystack.some((v) => String(v || '').toLowerCase().includes(q))) return false
      }
      if (statusFilter !== 'all' && effectiveStatus(inv) !== statusFilter) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invitations, search, statusFilter, userByEmail])

  // ---- Acciones (con confirmación y permisos) -----------------------------

  // Reenviar: renueva el vencimiento (7 días) y vuelve al estado pendiente
  const handleResend = async (inv) => {
    const ok = await confirm({
      title: 'Reenviar invitación',
      message:
        'Se renovará el vencimiento de la invitación (7 días) y volverá a quedar en estado "Pendiente". ' +
        'El envío real de correos se realiza mediante Cloud Functions o un proveedor de correo en producción.',
      type: 'info',
      confirmText: 'Reenviar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await resendInvitation(envId, inv.id)
      toast.success('Invitación reenviada (vence en 7 días).')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo reenviar la invitación.')
    }
  }

  // Cancelar: solo invitaciones pendientes; el vínculo deja de ser válido
  const handleCancel = async (inv) => {
    const ok = await confirm({
      title: 'Cancelar invitación',
      message: `Una invitación cancelada deja de ser válida: ${inv.email} ya no podrá aceptarla. ¿Desea continuar?`,
      type: 'warning',
      confirmText: 'Cancelar invitación',
      cancelText: 'Volver',
    })
    if (!ok) return
    try {
      await cancelInvitation(envId, inv.id)
      toast.success('Invitación cancelada.')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo cancelar la invitación.')
    }
  }

  // Eliminar: eliminación lógica; no borra la cuenta ni las membresías
  const handleDelete = async (inv) => {
    const ok = await confirm({
      title: 'Eliminar invitación',
      message: `¿Eliminar la invitación dirigida a ${inv.email}? Eliminar la invitación no borra la cuenta del usuario ni sus otras membresías.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await deleteInvitation(envId, inv.id)
      toast.success('Invitación eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo eliminar la invitación.')
    }
  }

  // Botones de acción de cada invitación (escritorio y móvil). Los botones no
  // autorizados NO se renderizan (convención del sistema).
  const renderActions = (inv) => {
    // Reenviar solo si está pendiente Y no vencida (req. 7)
    const canResend = inv.status === 'pending' && !isExpired(inv.expiresAt)
    return (
      <>
        <button
          type="button"
          className="icon-btn"
          title="Ver detalles"
          aria-label={`Ver detalles de la invitación a ${inv.email}`}
          onClick={() => setDetail(inv)}
        >
          <Icon name="eye" size={16} />
        </button>
        {canResend && can(MODULE_KEY, 'edit') ? (
          <button
            type="button"
            className="icon-btn"
            title="Reenviar (renueva el vencimiento 7 días)"
            aria-label={`Reenviar invitación a ${inv.email}`}
            onClick={() => handleResend(inv)}
          >
            <Icon name="refresh" size={16} />
          </button>
        ) : null}
        {inv.status === 'pending' && can(MODULE_KEY, 'toggle_status') ? (
          <button
            type="button"
            className="icon-btn warning"
            title="Cancelar invitación"
            aria-label={`Cancelar invitación a ${inv.email}`}
            onClick={() => handleCancel(inv)}
          >
            <Icon name="ban" size={16} />
          </button>
        ) : null}
        {can(MODULE_KEY, 'delete') ? (
          <button
            type="button"
            className="icon-btn danger"
            title="Eliminar (eliminación lógica)"
            aria-label={`Eliminar invitación a ${inv.email}`}
            onClick={() => handleDelete(inv)}
          >
            <Icon name="trash" size={16} />
          </button>
        ) : null}
      </>
    )
  }

  const filtered = Boolean(search.trim()) || statusFilter !== 'all'

  return (
    <div>
      <PageHeader
        icon="user-plus"
        title="Usuarios invitados"
        description={
          company
            ? `Administra las invitaciones y el acceso de usuarios a ${company.name}` // req. 7.2
            : 'Administra las invitaciones y el acceso de usuarios a una empresa del entorno.'
        }
      />

      <div className="toolbar">
        {/* Superadministrador: selecciona la empresa a administrar (req. 7.2) */}
        {isSuperAdmin ? (
          <select
            id="inv-company"
            className="select"
            aria-label="Seleccionar empresa"
            style={{ minWidth: 250 }}
            value={selectedCompanyId}
            onChange={(e) => {
              setSelectedCompanyId(e.target.value)
              setSearch('')
              setStatusFilter('all')
              setDetail(null)
              setCreateOpen(false)
            }}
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
            {/* Empresa activa de la pantalla (req. 7.2) */}
            <span className="chip">
              <Icon name="building" size={13} /> {company.name}
            </span>

            <div className="search">
              <span className="lead-icon">
                <Icon name="search" size={16} />
              </span>
              <input
                className="input"
                placeholder="Buscar por nombre, usuario o correo…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Buscar invitaciones"
              />
            </div>

            <select
              className="select"
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Estado: Todos</option>
              <option value="pending">Estado: Pendientes</option>
              <option value="accepted">Estado: Aceptadas</option>
              <option value="rejected">Estado: Rechazadas</option>
              <option value="expired">Estado: Vencidas</option>
              <option value="cancelled">Estado: Canceladas</option>
            </select>

            <span className="list-count">{loading ? '' : `${visible.length} invitación(es)`}</span>

            {can(MODULE_KEY, 'create') ? (
              <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={16} /> Nueva invitación
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      {!company ? (
        isSuperAdmin ? (
          // Superadministrador sin empresa seleccionada
          <EmptyState
            icon="user-plus"
            title="Seleccione una empresa"
            description="Las invitaciones se administran dentro de una empresa del entorno."
          />
        ) : (
          // Usuario sin empresa activa en su contexto de trabajo
          <EmptyState
            icon="building"
            title="Sin empresa activa"
            description="Su cuenta no tiene una empresa activa en el contexto de trabajo. Las invitaciones se administran dentro de una empresa."
          />
        )
      ) : (
        <>
          {loading ? (
            <div className="table-wrap">
              <div className="table-scroll">
                <TableLoading />
              </div>
            </div>
          ) : visible.length === 0 ? (
            <div className="table-wrap">
              <div className="table-scroll">
                <EmptyState
                  icon="user-plus"
                  title={filtered ? 'Sin resultados' : 'Aún no hay invitaciones'}
                  description={
                    filtered
                      ? 'Ajuste la búsqueda o el filtro de estado para encontrar invitaciones.'
                      : `Invite usuarios para que se unan a ${company.name}.`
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
                        <th>Invitado</th>
                        <th>Invitado por</th>
                        <th>Fecha</th>
                        <th>Vence</th>
                        <th>Estado</th>
                        <th style={{ textAlign: 'right' }}>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((inv) => {
                        const st = effectiveStatus(inv)
                        return (
                          <tr key={inv.id}>
                            <td>
                              <span className="cell-main">
                                <span className="avatar sm">{invitedInitials(inv)}</span>
                                <span>
                                  {invitedLabel(inv)}
                                  <span className="cell-sub">{inv.email}</span>
                                </span>
                              </span>
                            </td>
                            <td className="text-muted">{inv.invitedByName || '—'}</td>
                            <td className="text-muted">{formatDate(inv.createdAt)}</td>
                            <td className="text-muted">
                              {inv.expiresAt ? formatDate(inv.expiresAt) : 'Indefinido'}
                            </td>
                            <td>
                              <span className={`invite-status ${st}`}>
                                <span className="dot" style={DOT_STYLE} />
                                {INVITATION_STATUS[st] || st}
                              </span>
                            </td>
                            <td>
                              <span className="cell-actions">{renderActions(inv)}</span>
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
                {visible.map((inv) => {
                  const st = effectiveStatus(inv)
                  return (
                    <article className="org-card" key={inv.id}>
                      <div className="org-card-head">
                        <span className="avatar sm">{invitedInitials(inv)}</span>
                        <div className="org-card-title">
                          <span className="name">{invitedLabel(inv)}</span>
                          <span className="sub">
                            <span className={`invite-status ${st}`}>
                              <span className="dot" style={DOT_STYLE} />
                              {INVITATION_STATUS[st] || st}
                            </span>
                          </span>
                        </div>
                      </div>
                      <div className="org-card-meta">
                        <span className="meta-item">
                          <Icon name="mail" size={13} /> {inv.email}
                        </span>
                        <span className="meta-item">
                          <Icon name="user" size={13} /> {inv.invitedByName || '—'}
                        </span>
                        <span className="meta-item">
                          <Icon name="calendar" size={13} /> {formatDate(inv.createdAt)}
                        </span>
                        <span className="meta-item">
                          <Icon name="clock" size={13} /> Vence:{' '}
                          {inv.expiresAt ? formatDate(inv.expiresAt) : 'Indefinido'}
                        </span>
                      </div>
                      <div className="org-card-actions">{renderActions(inv)}</div>
                    </article>
                  )
                })}
              </div>
            </>
          )}

          {/* La aceptación la realiza el propio invitado (req. 7.5) */}
          <p
            className="text-muted"
            style={{ fontSize: 12.5, marginTop: 12, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Icon name="info" size={14} />
            El invitado acepta desde su Panel de control. Al aceptar ingresa con el rol inicial
            Consulta; los roles se asignan después (sección 7.5).
          </p>
        </>
      )}

      {createOpen && company ? (
        <NewInvitationModal
          company={company}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false)
            load()
          }}
        />
      ) : null}

      {detail && company ? (
        <InvitationDetailModal
          invitation={detail}
          company={company}
          label={invitedLabel(detail)}
          onClose={() => setDetail(null)}
        />
      ) : null}
    </div>
  )
}

/**
 * Modal "Nueva invitación" (req. 7.5 — diseño exacto del requerimiento):
 * invitar por usuario o correo, fecha límite de aceptación opcional y
 * mensaje opcional para el invitado.
 */
function NewInvitationModal({ company, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const { user, profile } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [form, setForm] = useState({
    identifier: '',
    sinVencimiento: true, // req. 7.5: sin vencimiento por defecto
    fecha: '',
    message: '',
  })

  const submit = async (e) => {
    e.preventDefault()
    const identifier = form.identifier.trim()
    if (!identifier) return setError('Ingrese el usuario o correo electrónico del invitado.')
    if (!form.sinVencimiento && !form.fecha) return setError('Seleccione la fecha límite de aceptación.')
    if (!form.sinVencimiento && new Date(`${form.fecha}T23:59:59`) < new Date()) {
      return setError('La fecha límite de aceptación no puede estar en el pasado.')
    }

    const ok = await confirm({
      title: 'Confirmar invitación',
      message: `¿Desea enviar la invitación a "${identifier}" para unirse a la empresa ${company.name}?`,
      type: 'info',
      confirmText: 'Enviar invitación',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      await createInvitation(envId, {
        companyId: company.id,
        identifier,
        // Sin vencimiento → null; con vencimiento → fin del día seleccionado
        expiresAt: form.sinVencimiento ? null : new Date(`${form.fecha}T23:59:59`),
        message: form.message.trim(),
        invitedBy: user?.uid || null,
        invitedByName: profile?.fullName || '',
      })
      toast.success('Invitación enviada.')
      onSaved()
    } catch (e) {
      // El servicio lanza errores con mensajes claros (usuario inexistente,
      // ya pertenece a la empresa, invitación duplicada…)
      toast.error(e?.message || 'No se pudo crear la invitación.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title="Nueva invitación" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          {/* Req. 7.5: invitar por usuario o correo electrónico */}
          <Field label="Invitar por" required htmlFor="inv-identifier">
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13.5,
                fontWeight: 600,
                color: 'var(--text)',
              }}
            >
              <input type="radio" name="invite-by" checked readOnly style={{ accentColor: 'var(--primary)' }} />
              Usuario o correo electrónico
            </label>
            <input
              id="inv-identifier"
              className="input"
              placeholder="Ingrese usuario o correo electrónico…"
              value={form.identifier}
              onChange={(e) => {
                setForm((f) => ({ ...f, identifier: e.target.value }))
                setError(null)
              }}
              autoFocus
            />
          </Field>

          {/* Req. 7.5: fecha límite de aceptación opcional */}
          <Field label="Fecha límite de aceptación" htmlFor="inv-expires">
            <Checkbox
              checked={form.sinVencimiento}
              onChange={(v) => setForm((f) => ({ ...f, sinVencimiento: v }))}
              label="Invitación sin vencimiento"
            />
            <input
              id="inv-expires"
              type="date"
              className="input"
              value={form.fecha}
              min={toDateInputValue(new Date())}
              disabled={form.sinVencimiento}
              onChange={(e) => {
                setForm((f) => ({ ...f, fecha: e.target.value }))
                setError(null)
              }}
            />
          </Field>

          <Field label="Mensaje (opcional)" htmlFor="inv-message">
            <textarea
              id="inv-message"
              className="textarea"
              rows={3}
              placeholder="Escriba un mensaje para el invitado…"
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
            />
          </Field>

          <p className="text-muted" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.5 }}>
            Si el usuario ya existe, se identificará su cuenta y se verificará que no pertenezca ya a
            la empresa. Si no existe, la invitación quedará pendiente para ese correo; el invitado
            podrá registrarse y aceptarla desde su Panel de control.
          </p>

          {error ? (
            <div className="alert alert-error">
              <Icon name="alert" size={15} /> {error}
            </div>
          ) : null}

          <div className="modal-footer" style={{ paddingRight: 0 }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

/** Modal de detalles de una invitación (req. 7) */
function InvitationDetailModal({ invitation: inv, company, label, onClose }) {
  // Estado efectivo en la vista (pendiente vencida → "Vencida")
  const st = inv.status === 'pending' && isExpired(inv.expiresAt) ? 'expired' : inv.status || 'pending'

  return (
    <Modal open title="Detalles de la invitación" onClose={onClose}>
      <div className="data-grid">
        <div className="data-item">
          <span className="di-label">Invitado</span>
          <span className="di-value">{label}</span>
        </div>
        <div className="data-item">
          <span className="di-label">Correo</span>
          <span className="di-value">{inv.email}</span>
        </div>
        <div className="data-item">
          <span className="di-label">Empresa</span>
          <span className="di-value">{company?.name || '—'}</span>
        </div>
        <div className="data-item">
          <span className="di-label">Invitado por</span>
          <span className="di-value">{inv.invitedByName || '—'}</span>
        </div>
        <div className="data-item">
          <span className="di-label">Fecha de invitación</span>
          <span className="di-value">{formatDate(inv.createdAt)}</span>
        </div>
        <div className="data-item">
          <span className="di-label">Vence</span>
          <span className="di-value">{inv.expiresAt ? formatDate(inv.expiresAt) : 'Indefinido'}</span>
        </div>
        <div className="data-item">
          <span className="di-label">Estado</span>
          <span className="di-value">
            <span className={`invite-status ${st}`}>
              <span className="dot" style={DOT_STYLE} />
              {INVITATION_STATUS[st] || st}
            </span>
          </span>
        </div>
        {/* Mensaje: ocupa toda la fila de la grilla */}
        <div className="data-item" style={{ gridColumn: '1 / -1' }}>
          <span className="di-label">Mensaje</span>
          <span className="di-value" style={{ fontWeight: 400, whiteSpace: 'pre-wrap' }}>
            {inv.message || '—'}
          </span>
        </div>
      </div>
    </Modal>
  )
}
