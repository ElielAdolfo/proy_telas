import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll } from '../../../shared/services/firestoreService'
import {
  listPendingInvitationsForUser,
  acceptInvitation,
  rejectInvitation,
} from '../../../shared/services/organizationService'

/** Tarjeta de invitaciones pendientes dirigidas al usuario (sección 7.5) */
function PendingInvitations() {
  const { user, profile, refreshMyOrganization } = useAuth()
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()
  const [items, setItems] = useState(null)

  const load = useCallback(async () => {
    try {
      const pending = await listPendingInvitationsForUser(envId, user?.email)
      // Resuelve nombres de empresa
      const companies = await listAll(envId, 'companies')
      setItems(
        pending.map((i) => ({
          ...i,
          company: companies.find((c) => c.id === i.companyId) || null,
        }))
      )
    } catch {
      setItems([])
    }
  }, [envId, user])

  useEffect(() => {
    // Carga asíncrona original: el setState ocurre tras los await, no de forma
    // síncrona en el cuerpo del efecto.
     
    load()
  }, [load])

  if (items === null || items.length === 0) return null

  const handleAccept = async (invitation) => {
    const ok = await confirm({
      title: 'Aceptar invitación',
      message: `¿Desea unirse a "${invitation.company?.name || 'la empresa'}"? Ingresá con el rol inicial Consulta; un administrador le asignará luego sus roles y permisos.`,
      type: 'success',
      confirmText: 'Unirme a la empresa',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await acceptInvitation(envId, { invitation, user: { uid: user.uid, email: user.email || profile?.email } })
      toast.success('¡Bienvenido! Ya es miembro de la empresa.')
      await refreshMyOrganization()
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo aceptar la invitación.')
      load()
    }
  }

  const handleReject = async (invitation) => {
    const ok = await confirm({
      title: 'Rechazar invitación',
      message: `¿Rechazar la invitación de "${invitation.company?.name || 'la empresa'}"?`,
      type: 'warning',
      confirmText: 'Rechazar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await rejectInvitation(envId, { invitation, user: { uid: user.uid, email: user.email || profile?.email } })
      toast.info('Invitación rechazada.')
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo rechazar la invitación.')
    }
  }

  return (
    <div className="detail-section" style={{ marginBottom: 18 }}>
      <div className="detail-section-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <Icon name="user-plus" size={15} /> Invitaciones pendientes ({items.length})
        </span>
      </div>
      <div className="detail-section-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {items.map((i) => (
          <div
            key={i.id}
            style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'space-between' }}
          >
            <span style={{ fontSize: 13.5 }}>
              <strong>{i.company?.name || 'Una empresa'}</strong>
              <span className="text-muted" style={{ display: 'block', fontSize: 12.5 }}>
                Invitada por {i.invitedByName || 'un administrador'}
                {i.message ? ` · “${i.message}”` : ''}
              </span>
            </span>
            <span style={{ display: 'inline-flex', gap: 8 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => handleAccept(i)}>
                <Icon name="check" size={14} /> Aceptar
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => handleReject(i)}>
                Rechazar
              </button>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Panel de control: resumen general del sistema, invitaciones pendientes y
 * accesos rápidos a los módulos autorizados para el contexto activo.
 */
export default function DashboardScreen() {
  const {
    profile,
    role,
    nav,
    can,
    isSuperAdmin,
    activeCompany,
    activeBranch,
    activeRoleRef,
    visibleCompanies,
    branchOptions,
    branches,
    warehouses,
  } = useAuth()
  const { envId, envMeta } = useEnvironment()
  const [stats, setStats] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [users, menus, submenus, roles, companies, branchesList, warehousesList] = await Promise.all([
          listAll(envId, 'users'),
          listAll(envId, 'menus'),
          listAll(envId, 'submenus'),
          listAll(envId, 'roles'),
          listAll(envId, 'companies'),
          listAll(envId, 'branches'),
          listAll(envId, 'warehouses'),
        ])
        if (cancelled) return
        setStats({
          users: users.filter((u) => !u.deleted).length,
          menus: menus.filter((m) => !m.deleted).length,
          submenus: submenus.filter((s) => !s.deleted).length,
          roles: roles.filter((r) => !r.deleted).length,
          companies: companies.filter((c) => !c.deleted).length,
          branches: branchesList.filter((b) => !b.deleted).length,
          warehouses: warehousesList.filter((w) => !w.deleted).length,
        })
      } catch (e) {
        if (!cancelled) setError('No se pudo cargar la información del entorno.')
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [envId])

  const quickAccess = nav.flatMap((m) => m.submenus).filter((s) => s.key !== 'dashboard')

  // Etiqueta de contexto bajo el nuevo modelo jerárquico (empresa/sucursal/rol)
  const contextLabel = isSuperAdmin
    ? 'Administración global'
    : `${activeCompany?.name || 'Sin empresa activa'}${
        activeBranch ? ` · Sucursal ${activeBranch.name}` : ''
      }${activeRoleRef ? ` · Rol ${activeRoleRef.label}` : ''}`

  const myBranches = activeCompany ? branches.filter((b) => b.companyId === activeCompany.id).length : 0
  const myWarehouses = activeCompany ? warehouses.filter((w) => w.companyId === activeCompany.id).length : 0

  const cards = isSuperAdmin
    ? [
        { label: 'Usuarios', value: stats?.users, icon: 'users', tone: 'var(--primary-soft)', color: 'var(--primary)' },
        { label: 'Empresas', value: stats?.companies, icon: 'building', tone: 'var(--info-soft)', color: 'var(--info)' },
        { label: 'Sucursales', value: stats?.branches, icon: 'store', tone: 'var(--warning-soft)', color: 'var(--warning)' },
        { label: 'Almacenes', value: stats?.warehouses, icon: 'warehouse', tone: 'var(--success-soft)', color: 'var(--success)' },
      ]
    : [
        { label: 'Mis empresas', value: visibleCompanies.length, icon: 'building', tone: 'var(--primary-soft)', color: 'var(--primary)' },
        { label: 'Menús', value: stats?.menus, icon: 'list', tone: 'var(--info-soft)', color: 'var(--info)' },
        { label: 'Sucursales', value: myBranches, icon: 'store', tone: 'var(--warning-soft)', color: 'var(--warning)' },
        { label: 'Almacenes', value: myWarehouses, icon: 'warehouse', tone: 'var(--success-soft)', color: 'var(--success)' },
      ]

  return (
    <div>
      <PageHeader
        icon="gauge"
        title={`Hola, ${profile?.fullName?.split(' ')[0] || 'bienvenido'}`}
        description={`Contexto: ${contextLabel} · Entorno ${envMeta?.label}`}
      />

      {error ? <div className="alert alert-error mb-4"><Icon name="alert" size={16} /> {error}</div> : null}

      {/* Estados informativos del contexto de trabajo (§8 y §9) */}
      {!isSuperAdmin && visibleCompanies.length === 0 ? (
        <div className="ctx-state-card">
          <span className="ctx-state-icon">
            <Icon name="building" size={22} />
          </span>
          <div className="ctx-state-body">
            <h4 className="ctx-state-title">No tienes ninguna empresa asignada</h4>
            <p className="ctx-state-text">
              Puede esperar a que un administrador le envíe una invitación para unirse a su
              empresa (las invitaciones pendientes se muestran más abajo)
              {can('companies', 'create') ? ' o crear una empresa nueva ahora.' : '.'}
            </p>
            {can('companies', 'create') ? (
              <div className="ctx-state-actions">
                <Link to="/organizacion/empresas" className="btn btn-primary btn-sm">
                  <Icon name="plus" size={14} /> Crear empresa
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!isSuperAdmin && activeCompany && branchOptions.length === 0 ? (
        <div className="ctx-state-card">
          <span className="ctx-state-icon">
            <Icon name="store" size={22} />
          </span>
          <div className="ctx-state-body">
            <h4 className="ctx-state-title">
              Actualmente no tienes ninguna sucursal asignada en esta empresa
            </h4>
            <p className="ctx-state-text">
              {can('branches', 'create')
                ? 'Puede crear una sucursal para comenzar a trabajar en esta empresa.'
                : 'Necesita que un administrador le asigne una sucursal.'}
            </p>
            {can('branches', 'create') ? (
              <div className="ctx-state-actions">
                <Link to="/organizacion/sucursales" className="btn btn-primary btn-sm">
                  <Icon name="plus" size={14} /> Crear sucursal
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!isSuperAdmin ? <PendingInvitations /> : null}

      <div className="stats-grid">
        {cards.map((c) => (
          <div className="card stat-card" key={c.label}>
            <span className="stat-icon" style={{ background: c.tone, color: c.color }}>
              <Icon name={c.icon} size={21} />
            </span>
            <span>
              <span className="stat-value">
                {stats == null ? <span className="skeleton" style={{ display: 'block', width: 44, height: 24 }} /> : c.value}
              </span>
              <span className="stat-label">{c.label}</span>
            </span>
          </div>
        ))}
      </div>

      {can('permissions', 'view') ? (
        <div className="alert alert-info mb-4">
          <Icon name="sparkles" size={16} />
          <span>
            Puedes administrar la navegación y los permisos en <strong>Administración</strong>: menús, submenús,
            funcionalidades, roles y usuarios se gestionan desde la propia base de datos, sin tocar el código.
          </span>
        </div>
      ) : null}

      <h3 className="section-title">
        <Icon name="layers" size={17} /> Accesos rápidos
      </h3>
      <div className="quick-grid">
        {quickAccess.length === 0 ? (
          <div className="card" style={{ gridColumn: '1/-1' }}>
            <p className="text-muted" style={{ fontSize: 14 }}>
              Su rol no tiene módulos asignados todavía. Contacte a un administrador.
            </p>
          </div>
        ) : (
          quickAccess.map((s) => (
            <Link to={s.path} key={s.id} className="quick-card">
              <span className="q-icon">
                <Icon name={s.icon || 'circle'} size={19} />
              </span>
              <span>
                <span className="q-title">{s.name}</span>
                <span className="q-sub">{s.description || 'Módulo del sistema'}</span>
              </span>
            </Link>
          ))
        )}
      </div>
    </div>
  )
}
