import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthShell, AuthLogo } from '../components/AuthShell'
import { Icon } from '../../../shared/components/Icon'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { sendPasswordReset } from '../../../shared/services/authService'
import { friendlyError } from '../../../shared/utils/firebaseErrors'
import { validateEmail } from '../../../shared/utils/validators'

/**
 * Recuperación de contraseña (requerimiento 5).
 * Envía el enlace de recuperación mediante Firebase Authentication.
 */
export default function ForgotPasswordScreen() {
  const navigate = useNavigate()
  const { envId } = useEnvironment()

  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(false)

  const onSubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    setError(null)

    const validation = validateEmail(email)
    if (validation) {
      setError(validation)
      return
    }

    setBusy(true)
    try {
      await sendPasswordReset(envId, email)
      setSent(true)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell>
      <div className="auth-card">
        <a
          href="#"
          className="auth-back"
          onClick={(e) => {
            e.preventDefault()
            navigate('/login')
          }}
          style={{ display: 'inline-flex' }}
        >
          <Icon name="arrow-left" size={16} /> Volver al inicio de sesión
        </a>

        <div className="auth-header">
          <AuthLogo />
          <div>
            <h1 className="auth-title">Recuperar contraseña</h1>
            <p className="auth-subtitle">
              Enviaremos un enlace de restablecimiento a tu correo electrónico.
            </p>
          </div>
        </div>

        {sent ? (
          <>
            <div className="alert alert-success" role="status">
              <Icon name="check-circle" size={17} />
              <span>
                Solicitud procesada correctamente. Si el correo está registrado, recibirás un
                enlace para restablecer tu contraseña (revisa también spam).
              </span>
            </div>
            <button type="button" className="btn btn-primary btn-block mt-4" onClick={() => navigate('/login')}>
              Volver al inicio de sesión
            </button>
          </>
        ) : (
          <>
            {error ? (
              <div className="alert alert-error mb-3" role="alert">
                <Icon name="alert" size={17} />
                <span>{error}</span>
              </div>
            ) : null}

            <form className="auth-form" onSubmit={onSubmit} noValidate>
              <div className="field">
                <label className="field-label" htmlFor="forgot-email">
                  Correo electrónico registrado <span className="req">*</span>
                </label>
                <div className="input-group">
                  <span className="lead-icon">
                    <Icon name="mail" size={17} />
                  </span>
                  <input
                    id="forgot-email"
                    className="input"
                    type="email"
                    autoComplete="email"
                    placeholder="correo@empresa.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      setError(null)
                    }}
                    disabled={busy}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? <Spinner size={16} /> : <Icon name="send" size={16} />}
                {busy ? 'Enviando…' : 'Enviar enlace de recuperación'}
              </button>
            </form>

            <div className="auth-links">
              <span>
                ¿Recordaste tu contraseña? <Link to="/login">Iniciar sesión</Link>
              </span>
            </div>
          </>
        )}
      </div>
    </AuthShell>
  )
}
