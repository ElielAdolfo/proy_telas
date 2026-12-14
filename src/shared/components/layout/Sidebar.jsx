import { NavLink } from 'react-router-dom'
import { Icon } from '../Icon'
import { useAuth } from '../../contexts/AuthContext'

/**
 * Barra lateral con navegación DINÁMICA (requerimiento 5).
 * - Los menús y submenús se obtienen desde Firestore (nav del AuthContext).
 * - Solo se muestran los elementos habilitados y autorizados para el rol.
 * - En móviles se comporta como drawer (requerimiento 7).
 */
export function Sidebar({ open, onClose }) {
  const { nav } = useAuth()

  return (
    <aside className={`app-sidebar ${open ? 'open' : ''}`} aria-label="Navegación principal">
      <div className="sidebar-brand">
        <span className="brand-logo">
          <Icon name="boxes" size={20} />
        </span>
        <span>
          <span className="brand-name">Sistema Modular</span>
          <span className="brand-sub">Gestión administrativa</span>
        </span>
        <button type="button" className="sidebar-close" onClick={onClose} aria-label="Cerrar menú">
          <Icon name="x" size={18} />
        </button>
      </div>

      <nav className="sidebar-nav">
        {!nav || nav.length === 0 ? (
          <div style={{ padding: '12px 10px', color: 'var(--sidebar-text)', fontSize: 13 }}>
            No hay módulos disponibles para su rol.
          </div>
        ) : (
          nav.map((menu) => (
            <div className="nav-group" key={menu.id}>
              <div className="nav-group-title">{menu.name}</div>
              {menu.submenus.map((sub) => (
                <NavLink
                  key={sub.id}
                  to={sub.path}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={onClose}
                >
                  <Icon name={sub.icon || 'circle'} size={18} />
                  <span>{sub.name}</span>
                </NavLink>
              ))}
            </div>
          ))
        )}
      </nav>
    </aside>
  )
}
