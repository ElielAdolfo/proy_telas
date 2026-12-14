import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AuthShell, AuthLogo } from '../components/AuthShell'
import { Icon } from '../../../shared/components/Icon'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { loginWithIdentifier } from '../../../shared/services/authService'
import { friendlyError } from '../../../shared/utils/firebaseErrors'

/**
 * Pantalla de inicio de sesión (requerimiento 3).
 * - Campo "Usuario o correo electrónico" (permite ambos).
 * - Contraseña con botón mostrar/ocultar.
 * - «¿Olvidaste tu contraseña?», «Iniciar sesión» y «Registrarse».
 * - Verifica credenciales con Firebase Authentication y valida el acceso
 *   al entorno seleccionado (mensajes claros, sin datos sensibles).
 */
export default function LoginScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const { envId, envMeta } = useEnvironment()
  const { user, loading, error } = useAuth()

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState(null)
  const [notice, setNotice] = useState(location.state?.registered ? 'Cuenta creada correctamente. Inicie sesión.' : null)

  // Redirige al sistema cuando la sesión queda establecida
  useEffect(() => {
    if (!loading && user) navigate('/', { replace: true })
  }, [loading, user, navigate])

  // Muestra el motivo de rechazo reportado por el contexto (sin sesión)
  useEffect(() => {
    if (error) {
      setFormError(friendlyError(error))
      setBusy(false)
    }
  }, [error])

  const onSubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    setFormError(null)
    setNotice(null)

    if (!identifier.trim() || !password) {
      setFormError('Ingrese su usuario/correo y contraseña.')
      return
    }

    setBusy(true)
    try {
      await loginWithIdentifier(envId, identifier, password)
      // La sesión la establece el listener de AuthContext; al completarse,
      // el efecto de arriba redirige a la pantalla principal.
    } catch (err) {
      setFormError(friendlyError(err))
      setBusy(false)
    }
  }

  return (
    <AuthShell>
      <div className="auth-card">
        <div className="auth-header">
          <AuthLogo />
          <div>
            <h1 className="auth-title">Sistema Modular</h1>
            <p className="auth-subtitle">
              Ingresa al entorno <strong>{envMeta?.label}</strong>
              {envMeta?.name ? ` · ${envMeta.name.toLowerCase()}` : ''}
            </p>
          </div>
        </div>

        {notice ? (
          <div className="alert alert-success mb-3" role="status">
            <Icon name="check-circle" size={17} />
            <span>{notice}</span>
          </div>
        ) : null}

        {formError ? (
          <div className="alert alert-error mb-3" role="alert">
            <Icon name="alert" size={17} />
            <span>{formError}</span>
          </div>
        ) : null}

        <form className="auth-form" onSubmit={onSubmit} noValidate>
          <div className="field">
            <label className="field-label" htmlFor="login-identifier">
              Usuario o correo electrónico <span className="req">*</span>
            </label>
            <div className="input-group">
              <span className="lead-icon">
                <Icon name="user" size={17} />
              </span>
              <input
                id="login-identifier"
                className="input"
                type="text"
                autoComplete="username"
                placeholder="admin o correo@empresa.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                disabled={busy}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="login-password">
              Contraseña <span className="req">*</span>
            </label>
            <div className="input-group">
              <span className="lead-icon">
                <Icon name="lock" size={17} />
              </span>
              <input
                id="login-password"
                className={`input has-trailing${formError ? '' : ''}`}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="trailing"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                tabIndex={-1}
              >
                <Icon name={showPassword ? 'eye-off' : 'eye'} size={17} />
              </button>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <Link to="/forgot-password" style={{ fontSize: 13 }}>
              ¿Olvidaste tu contraseña?
            </Link>
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? <Spinner size={16} /> : <Icon name="log-out" size={17} />}
            {busy ? 'Verificando…' : 'Iniciar sesión'}
          </button>
        </form>

        <div className="auth-links">
          <span>
            ¿No tienes cuenta? <Link to="/register">Registrarse</Link>
          </span>
        </div>
      </div>
    </AuthShell>
  )
}
