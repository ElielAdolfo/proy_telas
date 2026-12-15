import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import {
  registrarModalAbierto,
  desregistrarModalAbierto,
  esModalSuperior,
} from '../services/botonAtrasService'

/**
 * Modal genérico reutilizable.
 *
 * - NO cierra al hacer clic en el fondo gris.
 * - Cierra con Escape (solo el modal SUPERIOR cuando hay varios apilados;
 *   también es el que cierra el botón ATRÁS del celular, ver botonAtrasService).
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
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return undefined

    // Registra el modal en la pila global (botón atrás de Android + Escape)
    const idModal = registrarModalAbierto(() => onCloseRef.current?.())

    const onKey = (e) => {
      if (e.key === 'Escape' && esModalSuperior(idModal)) {
        onCloseRef.current?.()
      }
    }

    document.addEventListener('keydown', onKey)

    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      desregistrarModalAbierto(idModal)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open])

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