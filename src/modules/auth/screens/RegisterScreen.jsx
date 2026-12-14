import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthShell, AuthLogo } from '../components/AuthShell'
import { Icon } from '../../../shared/components/Icon'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { registerUser } from '../../../shared/services/authService'
import { friendlyError } from '../../../shared/utils/firebaseErrors'
import {
  validateFullName,
  validateUsername,
  validateEmail,
  validatePassword,
  validateConfirmation,
} from '../../../shared/utils/validators'

const EMPTY = { fullName: '', username: '', email: '', password: '', confirmation: '' }

/**
 * Registro de usuarios (requerimiento 4).
 * - Nombre completo, nombre de usuario, correo, contraseña y confirmación.
 * - El nombre de usuario es único dentro del entorno.
 * - Rol inicial: CONSULTA (Consulta). Sin permisos de administración.
 */
export default function RegisterScreen() {
  const navigate = useNavigate()
  const { envId, envMeta } = useEnvironment()
  const toast = useToast()

  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setErrors((er) => ({ ...er, [key]: null }))
  }

  const emailValid = useMemo(() => !form.email || !validateEmail(form.email), [form.email])

  const validate = () => {
    const next = {
      fullName: validateFullName(form.fullName),
      username: validateUsername(form.username),
      email: validateEmail(form.email),
      password: validatePassword(form.password),
      confirmation: validateConfirmation(form.password, form.confirmation),
    }
    setErrors(next)
    return !Object.values(next).some(Boolean)
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (!validate()) return

    setBusy(true)
    try {
      await registerUser(envId, {
        fullName: form.fullName,
        username: form.username,
        email: form.email,
        password: form.password,
      })
      toast.success('Cuenta registrada. Ya puede iniciar sesión.')
      navigate('/login', { state: { registered: true } })
    } catch (err) {
      const message = friendlyError(err)
      setErrors((er) => ({
        ...er,
        ...(err.code === 'USERNAME_TAKEN' ? { username: message } : null),
        ...(err.code === 'auth/email-already-in-use' ? { email: message } : null),
        ...(err.code === 'auth/weak-password' ? { password: message } : null),
        ...(err.code === 'auth/invalid-email' ? { email: message } : null),
      }))
      if (!['USERNAME_TAKEN', 'auth/email-already-in-use', 'auth/weak-password', 'auth/invalid-email'].includes(err.code)) {
        toast.error(message)
      }
      setBusy(false)
    }
  }

  return (
    <AuthShell>
      <div className="auth-card">
        <a href="#" className="auth-back" onClick={(e) => { e.preventDefault(); navigate('/login') }} style={{ display: 'inline-flex' }}>
          <Icon name="arrow-left" size={16} /> Volver al inicio de sesión
        </a>

        <div className="auth-header">
          <AuthLogo />
          <div>
            <h1 className="auth-title">Crear cuenta</h1>
            <p className="auth-subtitle">
              Registrarse en el entorno <strong>{envMeta?.label}</strong>
            </p>
          </div>
        </div>

        <form className="auth-form" onSubmit={onSubmit} noValidate>
          <div className="field">
            <label className="field-label" htmlFor="reg-name">
              Nombre completo <span className="req">*</span>
            </label>
            <input
              id="reg-name"
              className="input"
              type="text"
              autoComplete="name"
              placeholder="Ej.: María Pérez"
              value={form.fullName}
              onChange={set('fullName')}
              aria-invalid={Boolean(errors.fullName)}
              disabled={busy}
            />
            {errors.fullName ? (
              <span className="field-error"><Icon name="alert" size={13} /> {errors.fullName}</span>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="reg-username">
              Nombre de usuario <span className="req">*</span>
            </label>
            <div className="input-group">
              <span className="lead-icon"><Icon name="user" size={17} /></span>
              <input
                id="reg-username"
                className="input"
                type="text"
                autoComplete="username"
                placeholder="maria.perez"
                value={form.username}
                onChange={set('username')}
                aria-invalid={Boolean(errors.username)}
                disabled={busy}
              />
            </div>
            {errors.username ? (
              <span className="field-error"><Icon name="alert" size={13} /> {errors.username}</span>
            ) : (
              <span className="field-hint">Será único dentro del entorno {envMeta?.label}.</span>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="reg-email">
              Correo electrónico <span className="req">*</span>
            </label>
            <div className="input-group">
              <span className="lead-icon"><Icon name="mail" size={17} /></span>
              <input
                id="reg-email"
                className="input"
                type="email"
                autoComplete="email"
                placeholder="maria@empresa.com"
                value={form.email}
                onChange={set('email')}
                aria-invalid={Boolean(errors.email)}
                disabled={busy}
              />
            </div>
            {errors.email ? (
              <span className="field-error"><Icon name="alert" size={13} /> {errors.email}</span>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="reg-password">
              Contraseña <span className="req">*</span>
            </label>
            <div className="input-group">
              <span className="lead-icon"><Icon name="lock" size={17} /></span>
              <input
                id="reg-password"
                className="input has-trailing"
                type="password"
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                value={form.password}
                onChange={set('password')}
                aria-invalid={Boolean(errors.password)}
                disabled={busy}
              />
            </div>
            {errors.password ? (
              <span className="field-error"><Icon name="alert" size={13} /> {errors.password}</span>
            ) : (
              <span className="field-hint">Mínimo 8 caracteres, con letras y números.</span>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="reg-confirm">
              Confirmar contraseña <span className="req">*</span>
            </label>
            <div className="input-group">
              <span className="lead-icon"><Icon name="lock" size={17} /></span>
              <input
                id="reg-confirm"
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder="Repite la contraseña"
                value={form.confirmation}
                onChange={set('confirmation')}
                aria-invalid={Boolean(errors.confirmation)}
                disabled={busy}
              />
            </div>
            {errors.confirmation ? (
              <span className="field-error"><Icon name="alert" size={13} /> {errors.confirmation}</span>
            ) : null}
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={busy || !emailValid}>
            {busy ? <Spinner size={16} /> : <Icon name="user-plus" size={17} />}
            {busy ? 'Registrando…' : 'Registrarse'}
          </button>

          <button type="button" className="btn btn-outline btn-block" onClick={() => setForm(EMPTY)} disabled={busy}>
            Cancelar
          </button>
        </form>

        <div className="auth-links">
          <span>
            ¿Ya tienes cuenta? <Link to="/login">Iniciar sesión</Link>
          </span>
        </div>
      </div>
    </AuthShell>
  )
}
