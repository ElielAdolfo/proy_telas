import { Icon } from '../../../shared/components/Icon'
import { EnvironmentSelector } from './EnvironmentSelector'

/**
 * Contenedor visual compartido por las pantallas de acceso
 * (login, registro, recuperación de contraseña).
 * El selector de entorno se ubica en la parte superior izquierda (req. 3.1).
 */
export function AuthShell({ children, footer = true }) {
  return (
    <div className="auth-screen">
      <div className="auth-env">
        <EnvironmentSelector />
      </div>
      {children}
      {footer ? (
        <div className="auth-footer">Sistema Modular · React + Vite + Firebase</div>
      ) : null}
    </div>
  )
}

/** Logo del sistema */
export function AuthLogo() {
  return (
    <span className="auth-logo">
      <Icon name="boxes" size={26} />
    </span>
  )
}
