export function Spinner({ size = 22, light = false, className }) {
  return <span className={`spinner ${light ? 'light' : ''} ${className || ''}`} style={{ width: size, height: size }} />
}

/** Carga a pantalla completa */
export function FullLoading({ label = 'Cargando…', onDark = false }) {
  return (
    <div className={`full-loading ${onDark ? 'auth-bg' : ''}`} role="status" aria-live="polite">
      <Spinner size={30} light={onDark} />
      <span>{label}</span>
    </div>
  )
}
