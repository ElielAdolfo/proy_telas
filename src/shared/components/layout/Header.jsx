// ============================================================================
// CABECERA GLOBAL DE CONTEXTO — EMPRESA → SUCURSAL → ROL (v1.2.0)
// ============================================================================
// Reescribe la cabecera de la app integrando el contexto global de trabajo:
//
//   [burger] [título] [entorno] ... [EMPRESA editable] [SUCURSAL] [ROL] [avatar]
//
// - Estados responsivos A/B/C por ESPACIO disponible del propio contenedor
//   (ResizeObserver, sin user-agent ni media queries):
//     A (>=1024px): empresa + sucursal + rol en la cabecera.
//     B (640-1023): la empresa pasa al menú del usuario (sucursal y rol quedan).
//     C (<640):     sucursal y empresa al menú; el rol solo si caben >=380px.
// - La EMPRESA es una etiqueta informativa editable: botón "Editar" (siempre
//   visible) y doble clic sobre el nombre; al activarse se convierte en un
//   select nativo estilizado con las empresas autorizadas.
// - SUCURSAL y ROL son selectores nativos compactos con mini-etiqueta encima.
// - El avatar abre el MENÚ DE USUARIO: cuenta, contexto que no cabe en la
//   cabecera (empresa/sucursal/rol), detalles de usuario y cierre de sesión.
// - Superadmin: sin selectores; badge informativo "Administración global".
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from '../Icon'
import { useAuth } from '../../contexts/AuthContext'
import { useEnvironment } from '../../contexts/EnvironmentContext'
import { initials, formatDate } from '../../utils/format'
import { StatusBadge } from '../Common'
import { Modal } from '../Modal'
import { CampanaNotificaciones } from './CampanaNotificaciones'

// Umbrales de espacio disponible (px) del contenedor de la cabecera
const STATE_A_MIN = 1024
const STATE_B_MIN = 640
const ROLE_MIN = 380

/**
 * Select nativo del flujo de edición de empresa (cabecera y menú de usuario).
 * Al elegir una opción aplica el cambio y cierra la edición; al perder el
 * foco o pulsar Escape vuelve a la etiqueta informativa.
 */
function CompanyEditSelect({ companies, value, onSelect, onClose, className = '' }) {
  const ref = useRef(null)

  useEffect(() => {
    ref.current?.focus()
  }, [])

  return (
    <select
      ref={ref}
      className={className}
      value={value || ''}
      aria-label="Cambiar empresa activa"
      title="Empresas autorizadas para su usuario"
      onChange={(e) => {
        onSelect(e.target.value)
        onClose()
      }}
      onBlur={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {value ? null : <option value="">Seleccionar empresa…</option>}
      {companies.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.code ? ` · ${c.code}` : ''}
        </option>
      ))}
    </select>
  )
}

/**
 * Empresa como ETIQUETA INFORMATIVA EDITABLE (solo estado A de la cabecera).
 * - "Empresa: {nombre}" con botón "Editar" y doble clic sobre el nombre.
 * - Sin empresas asignadas: "Empresa: —" con tooltip explicativo.
 */
function CompanyTag() {
  const { visibleCompanies, activeCompany, setActiveCompany } = useAuth()
  const [editing, setEditing] = useState(false)
  const hasCompanies = visibleCompanies.length > 0

  if (editing && hasCompanies) {
    return (
      <div className="app-header-company">
        <CompanyEditSelect
          className="ctx-select-mini app-header-co-select"
          companies={visibleCompanies}
          value={activeCompany?.id || ''}
          onSelect={setActiveCompany}
          onClose={() => setEditing(false)}
        />
      </div>
    )
  }

  return (
    <div className="app-header-company">
      <span className="app-header-co-label">Empresa:</span>
      <span
        className="app-header-co-name"
        title={hasCompanies ? activeCompany?.name || 'Sin empresa activa' : 'Sin empresa asignada'}
        onDoubleClick={() => {
          if (hasCompanies) setEditing(true)
        }}
      >
        {activeCompany?.name || '—'}
      </span>
      {hasCompanies ? (
        <button
          type="button"
          className="app-header-co-edit"
          onClick={() => setEditing(true)}
          aria-label="Editar empresa activa"
          title="Cambiar de empresa"
        >
          <Icon name="pencil" size={12} /> Editar
        </button>
      ) : null}
    </div>
  )
}

/** Selector SUCURSAL: mini-etiqueta + select nativo estilizado + chevron */
function BranchPicker() {
  const { branchOptions, activeBranch, setActiveBranch } = useAuth()

  return (
    <div className="ctx-picker ctx-slot-branch">
      <span className="ctx-picker-label" aria-hidden="true">
        Sucursal
      </span>
      <span className="ctx-picker-control">
        <select
          className="ctx-picker-select"
          value={activeBranch?.id || ''}
          onChange={(e) => setActiveBranch(e.target.value)}
          aria-label="Cambiar sucursal de trabajo"
        >
          {branchOptions.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
              {b.code ? ` · ${b.code}` : ''}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={13} className="ctx-picker-chevron" />
      </span>
    </div>
  )
}

/** Selector ROL: mini-etiqueta + select nativo estilizado + chevron */
function RolePicker() {
  const { roleOptions, activeRoleRef, setActiveRole } = useAuth()

  return (
    <div className="ctx-picker ctx-slot-role">
      <span className="ctx-picker-label" aria-hidden="true">
        Rol
      </span>
      <span className="ctx-picker-control">
        <select
          className="ctx-picker-select"
          value={activeRoleRef?.key || ''}
          onChange={(e) => setActiveRole(e.target.value)}
          aria-label="Cambiar rol de trabajo"
        >
          {roleOptions.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={13} className="ctx-picker-chevron" />
      </span>
    </div>
  )
}

/**
 * MENÚ DE USUARIO (botón avatar con iniciales). Contiene:
 * 1. Nombre/correo + empresa editable (mini-select dentro del menú).
 * 2. Sucursal y rol cuando NO son visibles en la cabecera (estados B/C).
 * 3. Detalles de usuario (modal) y cierre de sesión.
 * Implementado inline (no el Dropdown genérico) porque el trigger es custom
 * y los selectores interiores no deben cerrar el menú al usarse.
 */
function UserMenu({ onLogout, showBranch, showRole }) {
  const {
    user,
    profile,
    role,
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    branchOptions,
    activeBranch,
    roleOptions,
    activeRoleRef,
    setActiveCompany,
    setActiveBranch,
    setActiveRole,
  } = useAuth()
  const { envMeta } = useEnvironment()

  const [open, setOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [editingCompany, setEditingCompany] = useState(false)
  const rootRef = useRef(null)

  /** Cierra el menú y cancela la edición de empresa pendiente */
  const closeMenu = () => {
    setOpen(false)
    setEditingCompany(false)
  }

  // Cierre por clic externo o Escape (patrón del Dropdown genérico)
  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) closeMenu()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') closeMenu()
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const hasCompanies = visibleCompanies.length > 0

  return (
    <div className="umenu" ref={rootRef}>
      <button
        type="button"
        className="umenu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menú de usuario"
        title={profile?.fullName || 'Menú de usuario'}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      >
        {initials(profile?.fullName)}
      </button>

      {open ? (
        <div className="umenu-panel" role="menu" aria-label="Menú de usuario">
          <div className="umenu-head">
            <span className="umenu-name">{profile?.fullName || 'Usuario'}</span>
            <span className="umenu-mail">{profile?.email || user?.email || ''}</span>
          </div>

          {isSuperAdmin ? (
            <span
              className="umenu-global"
              title="El superadministrador accede a todas las empresas, sucursales y roles desde el módulo Organización"
            >
              <Icon name="globe" size={13} /> Administración global
            </span>
          ) : (
            <div className="umenu-ctx">
              {/* Empresa: etiqueta editable dentro del menú */}
              <div className="umenu-ctx-row">
                <span className="umenu-ctx-label" aria-hidden="true">
                  Empresa
                </span>
                {hasCompanies ? (
                  editingCompany ? (
                    <CompanyEditSelect
                      className="ctx-select-mini umenu-select"
                      companies={visibleCompanies}
                      value={activeCompany?.id || ''}
                      onSelect={setActiveCompany}
                      onClose={() => setEditingCompany(false)}
                    />
                  ) : (
                    <span className="umenu-ctx-line">
                      <span className="umenu-ctx-value" title={activeCompany?.name || ''}>
                        {activeCompany?.name || '—'}
                      </span>
                      <button
                        type="button"
                        className="umenu-ctx-edit"
                        onClick={() => setEditingCompany(true)}
                        aria-label="Editar empresa activa"
                        title="Cambiar de empresa"
                      >
                        <Icon name="pencil" size={12} /> Editar
                      </button>
                    </span>
                  )
                ) : (
                  <span className="umenu-muted" title="Sin empresa asignada">
                    Sin empresa asignada
                  </span>
                )}
              </div>

              {/* Sucursal: solo si no es visible en la cabecera (estados B/C) */}
              {showBranch ? (
                <div className="umenu-ctx-row">
                  <span className="umenu-ctx-label" aria-hidden="true">
                    Sucursal
                  </span>
                  {branchOptions.length > 0 ? (
                    <select
                      className="ctx-select-mini umenu-select"
                      value={activeBranch?.id || ''}
                      onChange={(e) => setActiveBranch(e.target.value)}
                      aria-label="Cambiar sucursal de trabajo"
                    >
                      {branchOptions.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                          {b.code ? ` · ${b.code}` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className="umenu-muted"
                      title="Actualmente no tienes ninguna sucursal asignada en esta empresa"
                    >
                      Sin sucursales asignadas
                    </span>
                  )}
                </div>
              ) : null}

              {/* Rol: solo si no es visible en la cabecera */}
              {showRole ? (
                <div className="umenu-ctx-row">
                  <span className="umenu-ctx-label" aria-hidden="true">
                    Rol
                  </span>
                  {roleOptions.length > 0 ? (
                    <select
                      className="ctx-select-mini umenu-select"
                      value={activeRoleRef?.key || ''}
                      onChange={(e) => setActiveRole(e.target.value)}
                      aria-label="Cambiar rol de trabajo"
                    >
                      {roleOptions.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="umenu-muted">Sin roles asignados</span>
                  )}
                </div>
              ) : null}
            </div>
          )}

          <div className="umenu-sep" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="umenu-item"
            onClick={() => {
              closeMenu()
              setDetailsOpen(true)
            }}
          >
            <Icon name="user" size={15} /> Detalles de usuario
          </button>
          <button type="button" role="menuitem" className="umenu-item danger" onClick={onLogout}>
            <Icon name="log-out" size={15} /> Cerrar sesión
          </button>
        </div>
      ) : null}

      {/* Detalles de usuario (modal) */}
      <Modal open={detailsOpen} onClose={() => setDetailsOpen(false)} title="Detalles de usuario">
        <div className="detail-section">
          <div className="detail-section-title">
            <Icon name="user" size={14} /> Cuenta
          </div>
          <div className="detail-section-body">
            <div className="data-grid">
              <div className="data-item">
                <span className="di-label">Nombre completo</span>
                <span className="di-value">{profile?.fullName || '—'}</span>
              </div>
              <div className="data-item">
                <span className="di-label">Correo electrónico</span>
                <span className="di-value">{profile?.email || user?.email || '—'}</span>
              </div>
              <div className="data-item">
                <span className="di-label">Usuario</span>
                <span className="di-value">{profile?.username || '—'}</span>
              </div>
              <div className="data-item">
                <span className="di-label">Estado</span>
                <span className="di-value">
                  <StatusBadge enabled={profile?.enabled !== false} />
                </span>
              </div>
              <div className="data-item">
                <span className="di-label">Rol global del perfil</span>
                <span className="di-value">{role?.name || '—'}</span>
              </div>
              <div className="data-item">
                <span className="di-label">Entorno activo</span>
                <span className="di-value">{envMeta?.label || '—'}</span>
              </div>
            </div>
          </div>
        </div>
        <div className="detail-section">
          <div className="detail-section-title">
            <Icon name="layers" size={14} /> Contexto de trabajo
          </div>
          <div className="detail-section-body">
            <div className="data-grid">
              <div className="data-item">
                <span className="di-label">Empresa activa</span>
                <span className="di-value">
                  {isSuperAdmin ? 'Administración global' : activeCompany?.name || '—'}
                </span>
              </div>
              <div className="data-item">
                <span className="di-label">Sucursal activa</span>
                <span className="di-value">{activeBranch?.name || '—'}</span>
              </div>
              <div className="data-item">
                <span className="di-label">Rol activo</span>
                <span className="di-value">{activeRoleRef?.label || '—'}</span>
              </div>
              <div className="data-item">
                <span className="di-label">Último acceso</span>
                <span className="di-value">
                  <Icon name="clock" size={13} /> {formatDate(profile?.lastLoginAt)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}

/**
 * Cabecera de la aplicación con el contexto global de trabajo.
 * Props: onOpenSidebar (burger móvil) y onLogout (pasadas por MainLayout).
 */
export function Header({ onOpenSidebar, onLogout }) {
  const { pathname } = useLocation()
  const { nav, isSuperAdmin, activeCompany, branchOptions, roleOptions } = useAuth()
  const { envMeta } = useEnvironment()

  // Estado responsivo A/B/C: mide el ANCHO REAL del contenedor con
  // ResizeObserver (espacio disponible, no user-agent).
  const headerRef = useRef(null)
  const [layout, setLayout] = useState({ state: 'a', roleVisible: true })

  useEffect(() => {
    const el = headerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => {
      const w = el.offsetWidth || 0
      const state = w >= STATE_A_MIN ? 'a' : w >= STATE_B_MIN ? 'b' : 'c'
      const roleVisible = w >= ROLE_MIN
      setLayout((prev) =>
        prev.state === state && prev.roleVisible === roleVisible ? prev : { state, roleVisible }
      )
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const currentSub = nav.flatMap((m) => m.submenus).find((s) => pathname.startsWith(s.path))
  const title = currentSub?.name || 'Panel'

  // Qué contexto se muestra en la CABECERA (lo no visible va al menú usuario)
  const branchInHeader = layout.state !== 'c' && branchOptions.length > 0
  const roleInHeader = layout.roleVisible && roleOptions.length > 0

  return (
    <header
      className="app-header"
      ref={headerRef}
      data-state={layout.state}
      data-role={layout.roleVisible ? 'on' : 'off'}
    >
      <button
        type="button"
        className="icon-btn header-burger"
        onClick={onOpenSidebar}
        aria-label="Abrir menú de navegación"
      >
        <Icon name="menu" size={20} />
      </button>

      <span className="header-title" title={title}>
        {title}
      </span>

      <span className="env-badge" title={`Entorno: ${envMeta?.name || ''}`}>
        <span className="dot" style={{ background: envMeta?.dotColor || '#64748b' }} />
        {envMeta?.label}
      </span>

      {isSuperAdmin ? (
        <span
          className="app-header-global"
          title="Administración global: accede a todas las empresas, sucursales y roles desde el módulo Organización"
        >
          <Icon name="globe" size={13} /> Administración global
        </span>
      ) : (
        <div className="app-header-ctx">
          {/* Empresa: etiqueta informativa editable (visible en estado A) */}
          <CompanyTag />

          {/* Sucursal: selector o mini-aviso si no hay asignadas */}
          {branchOptions.length > 0 ? (
            <BranchPicker />
          ) : activeCompany ? (
            <span
              className="ctx-notice-mini ctx-slot-branch"
              title="Actualmente no tienes ninguna sucursal asignada en esta empresa"
            >
              <Icon name="alert" size={12} /> Sin sucursales asignadas
            </span>
          ) : null}

          {/* Rol: solo con sucursal activa y espacio suficiente */}
          {roleInHeader ? <RolePicker /> : null}
        </div>
      )}

      {/* Campana de notificaciones (clase nueva) */}
      <CampanaNotificaciones />

      <UserMenu
        onLogout={onLogout}
        showBranch={!branchInHeader}
        showRole={!roleInHeader}
      />
    </header>
  )
}
