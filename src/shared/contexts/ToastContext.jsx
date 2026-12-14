// ============================================================================
// SISTEMA GLOBAL DE NOTIFICACIONES (toasts)
// ============================================================================
// Uso:
//   const toast = useToast()
//   toast.success('Operación completada correctamente')
//   toast.error('Ocurrió un error inesperado')
// ============================================================================

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'

const ToastContext = createContext(null)

const TYPE_META = {
  success: { icon: 'check-circle' },
  error: { icon: 'x-circle' },
  warning: { icon: 'alert' },
  info: { icon: 'info' },
}

let toastId = 0

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef({})

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, closing: true } : t)))
    clearTimeout(timers.current[id])
    timers.current[id] = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 220)
  }, [])

  const push = useCallback(
    (type, message) => {
      const id = ++toastId
      setToasts((prev) => [...prev, { id, type, message, closing: false }])
      timers.current[id] = setTimeout(() => dismiss(id), 4400)
    },
    [dismiss]
  )

  const value = useMemo(
    () => ({
      success: (msg) => push('success', msg),
      error: (msg) => push('error', msg),
      warning: (msg) => push('warning', msg),
      info: (msg) => push('info', msg),
    }),
    [push]
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => {
          const meta = TYPE_META[t.type] || TYPE_META.info
          return (
            <div key={t.id} className={`toast ${t.type} ${t.closing ? 'closing' : ''}`} role="status">
              <span className="toast-icon">
                <Icon name={meta.icon} size={19} />
              </span>
              <span className="toast-msg">{t.message}</span>
              <button type="button" className="toast-close" onClick={() => dismiss(t.id)} aria-label="Cerrar notificación">
                <Icon name="x" size={15} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast debe usarse dentro de <ToastProvider>')
  return ctx
}
