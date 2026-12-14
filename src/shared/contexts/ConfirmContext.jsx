// ============================================================================
// SISTEMA GLOBAL DE CONFIRMACIÓN DE ACCIONES (Requerimiento 8)
// ============================================================================
// Componente único y reutilizable para TODO el sistema. Uso:
//
//   const confirm = useConfirm()
//
//   const ok = await confirm({
//     title: 'Confirmar eliminación',
//     message: '¿Está seguro de que desea eliminar este registro?…',
//     type: 'danger',            // danger | warning | info | success
//     confirmText: 'Eliminar',   // texto del botón de confirmación
//     cancelText: 'Cancelar',    // texto del botón de cancelación
//   })
//   if (!ok) return          // el usuario canceló: NO se modifica ningún dato
//   setSaving(true)          // indicador de carga de la operación
//   try { …ejecutar operación… } finally { setSaving(false) }
//
// Notas de diseño (requerimiento 8.2):
//   - Ninguna acción se ejecuta hasta que el usuario confirma.
//   - Al cancelar no se modifica ningún dato.
//   - Las operaciones de navegación, búsqueda y consulta no usan este sistema.
// ============================================================================

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { Modal } from '../components/Modal'
import { Icon } from '../components/Icon'

const ConfirmContext = createContext(null)

const TYPE_CONFIG = {
  danger: { icon: 'trash', btnClass: 'btn-danger' },
  warning: { icon: 'alert', btnClass: 'btn-primary' },
  info: { icon: 'info', btnClass: 'btn-primary' },
  success: { icon: 'check-circle', btnClass: 'btn-primary' },
}

const DEFAULTS = {
  title: 'Confirmar acción',
  message: '¿Está seguro de que desea continuar?',
  type: 'warning',
  confirmText: 'Confirmar',
  cancelText: 'Cancelar',
}

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null) // { options, resolve }

  const confirm = useCallback((options) => {
    return new Promise((resolve) => {
      setState({ options: { ...DEFAULTS, ...options }, resolve })
    })
  }, [])

  const finish = useCallback((result) => {
    setState((prev) => {
      prev?.resolve(result)
      return null
    })
  }, [])

  const value = useMemo(() => ({ confirm }), [confirm])

  const options = state?.options
  const cfg = TYPE_CONFIG[options?.type] || TYPE_CONFIG.warning

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Modal open={Boolean(state)} onClose={() => finish(false)} size="sm" closeOnBackdrop title="">
        {options ? (
          <div className="confirm-modal">
            <span className={`confirm-icon ${options.type}`}>
              <Icon name={cfg.icon} size={26} />
            </span>
            <h3 className="confirm-title">{options.title}</h3>
            <p className="confirm-message">{options.message}</p>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => finish(false)}>
                {options.cancelText}
              </button>
              <button type="button" className={`btn ${cfg.btnClass}`} onClick={() => finish(true)}>
                {options.confirmText}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </ConfirmContext.Provider>
  )
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error('useConfirm debe usarse dentro de <ConfirmProvider>')
  return ctx.confirm
}
