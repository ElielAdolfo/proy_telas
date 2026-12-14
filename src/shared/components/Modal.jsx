import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'

/**
 * Modal genérico reutilizable.
 *
 * - NO cierra al hacer clic en el fondo gris.
 * - Cierra con Escape.
 * - Cierra mediante el botón X.
 * - Bloquea el scroll del body mientras está abierto.
 * - Se renderiza en un portal.
 */
export function Modal({
  open,
  onClose,
  title,
  size = '',
  footer = null,
  children,
}) {
  useEffect(() => {
    if (!open) return undefined

    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose?.()
      }
    }

    document.addEventListener('keydown', onKey)

    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="modal-backdrop">
      <div
        className={`modal ${size ? `modal-${size}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Ventana'}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="modal-body">
          {children}
        </div>

        {footer ? (
          <div className="modal-footer">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  )
}