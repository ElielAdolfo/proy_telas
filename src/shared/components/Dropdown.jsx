import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

/**
 * Dropdown genérico con cierre por clic externo.
 * trigger: (props) => JSX  |  children: contenido del menú
 */
export function Dropdown({ trigger, children, align = 'left' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="dropdown" ref={ref}>
      <button
        type="button"
        className="dropdown-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger()}
        <Icon name="chevron-down" size={15} />
      </button>
      {open ? (
        <div className={`dropdown-menu ${align === 'right' ? 'align-right' : ''}`} role="menu">
          {children}
        </div>
      ) : null}
    </div>
  )
}
