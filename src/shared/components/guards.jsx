import { useEffect } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { FullLoading } from '../components/Spinner'
import { Icon } from '../components/Icon'
import { useAuth } from '../contexts/AuthContext'

/** Ruta protegida: exige sesión activa (requerimiento 3.3) */
export function ProtectedLayout() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullLoading label="Cargando sesión…" />

  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />

  return <Outlet />
}

/** Bloqueo por falta de permiso de consulta en un módulo (requerimiento 4.3) */
export function NoPermission() {
  return (
    <div className="empty" style={{ padding: '80px 20px' }}>
      <span className="empty-icon">
        <Icon name="ban" size={24} />
      </span>
      <h4>Acceso no autorizado</h4>
      <p>No tiene permisos para consultar este módulo. Contacte a un administrador si cree que se trata de un error.</p>
      <Link className="btn btn-outline btn-sm" to="/">
        Volver al panel
      </Link>
    </div>
  )
}

/** Pantalla 404 */
export function NotFound() {
  return (
    <div className="empty" style={{ padding: '80px 20px' }}>
      <span className="empty-icon">
        <Icon name="search" size={24} />
      </span>
      <h4>Página no encontrada</h4>
      <p>La dirección solicitada no existe o fue removida.</p>
      <Link className="btn btn-outline btn-sm" to="/">
        Volver al panel
      </Link>
    </div>
  )
}

/** Error de configuración de Firebase (.env incompleto) */
export function ConfigError() {
  return (
    <div className="auth-screen">
      <div className="auth-card" style={{ maxWidth: 560 }}>
        <div className="auth-header">
          <span className="auth-logo" style={{ background: 'linear-gradient(140deg,#f59e0b,#d97706)', boxShadow: '0 10px 24px rgba(217,119,6,.35)' }}>
            <Icon name="alert" size={26} />
          </span>
          <div>
            <h1 className="auth-title">Configuración de Firebase incompleta</h1>
            <p className="auth-subtitle">Falta completar las variables de entorno de la aplicación.</p>
          </div>
        </div>
        <div className="alert alert-warning" role="alert">
          <Icon name="info" size={17} />
          <span>
            Copia <strong>.env.example</strong> como <strong>.env</strong> (o <strong>.env.local</strong>) y completa los
            valores de tu proyecto Firebase (<em>VITE_FB_API_KEY</em>, <em>VITE_FB_PROJECT_ID</em>, etc.). Luego reinicia el
            servidor de desarrollo.
          </span>
        </div>
      </div>
    </div>
  )
}

/** Redirige "/" al primer módulo disponible si no hay permiso del panel */
export function DashboardRedirect() {
  const { nav, loading } = useAuth()

  useEffect(() => {}, [loading])

  if (loading) return <FullLoading />
  const first = nav?.[0]?.submenus?.[0]
  if (first) return <Navigate to={first.path} replace />
  return <NoPermission />
}
