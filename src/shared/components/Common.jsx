import { Icon } from './Icon'

/** Etiqueta de estado (Habilitado / Deshabilitado / Eliminado) */
export function StatusBadge({ enabled, deleted = false }) {
  if (deleted) {
    return (
      <span className="badge badge-danger">
        <span className="dot" /> Eliminado
      </span>
    )
  }
  return enabled ? (
    <span className="badge badge-success">
      <span className="dot" /> Habilitado
    </span>
  ) : (
    <span className="badge badge-muted">
      <span className="dot" /> Deshabilitado
    </span>
  )
}

/** Interruptor habilitado/deshabilitado accesible */
export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <label className={`switch ${disabled ? 'disabled' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.checked)}
      />
      <span className="track" aria-hidden="true" />
      {label ? <span className="switch-label">{label}</span> : null}
    </label>
  )
}

/** Checkbox accesible */
export function Checkbox({ checked, onChange, label, disabled = false, indeterminate = false }) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = indeterminate
        }}
        onChange={(e) => onChange?.(e.target.checked)}
      />
      <span className="box" aria-hidden="true">
        <Icon name="check" size={13} strokeWidth={3.2} />
      </span>
      {label ? <span className="check-label">{label}</span> : null}
    </label>
  )
}

/** Campo de formulario con etiqueta, pista y error */
export function Field({ label, required = false, error, hint, children, htmlFor }) {
  return (
    <div className="field">
      {label ? (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required ? <span className="req">*</span> : null}
        </label>
      ) : null}
      {children}
      {hint && !error ? <span className="field-hint">{hint}</span> : null}
      {error ? (
        <span className="field-error">
          <Icon name="alert" size={13} /> {error}
        </span>
      ) : null}
    </div>
  )
}

/** Estado vacío reutilizable */
export function EmptyState({ icon = 'inbox', title = 'Sin registros', description, action }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={24} />
      </span>
      <h4>{title}</h4>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  )
}
