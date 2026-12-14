import { Icon } from '../../../shared/components/Icon'
import { Dropdown } from '../../../shared/components/Dropdown'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'

/**
 * Selector de entorno:
 *
 * BUILD HELP:
 *   Muestra HELP / PROD y permite cambiar.
 *
 * BUILD PROD:
 *   Muestra solamente PROD, sin desplegable.
 */
export function EnvironmentSelector() {
  const {
    envId,
    envMeta,
    environments,
    setEnv,
    isFixedEnv,
  } = useEnvironment()

  const { user, loading } = useAuth()
  const confirm = useConfirm()

  const handleSelect = async (id) => {
    if (id === envId || isFixedEnv) return

    if (user && !loading) {
      const ok = await confirm({
        title: 'Cambiar de entorno',
        message: `Se cerrará la sesión actual para conectarse al entorno ${id.toUpperCase()}. ¿Desea continuar?`,
        type: 'warning',
        confirmText: 'Cambiar entorno',
        cancelText: 'Cancelar',
      })

      if (!ok) return
    }

    setEnv(id)
  }

  const indicator = (
    <>
      <span
        className="dot"
        style={{
          background: envMeta?.dotColor || '#64748b',
        }}
      />

      {envMeta?.label || envId.toUpperCase()}
    </>
  )

  // -------------------------------------------------------------------------
  // BUILD PROD: solamente muestra PROD. No hay botón ni desplegable.
  // -------------------------------------------------------------------------
  if (isFixedEnv) {
    return (
      <div
        className="dropdown-trigger"
        role="status"
        aria-label="Entorno fijo PROD"
        title="Esta compilación utiliza exclusivamente PROD"
        style={{ cursor: 'default' }}
      >
        {indicator}
      </div>
    )
  }

  // -------------------------------------------------------------------------
  // BUILD HELP: mantiene el selector normal.
  // -------------------------------------------------------------------------
  return (
    <Dropdown
      trigger={() => indicator}
    >
      {environments.map((env) => (
        <button
          key={env.id}
          type="button"
          className={`dropdown-item ${env.id === envId ? 'active' : ''}`}
          role="menuitem"
          onClick={() => handleSelect(env.id)}
        >
          <span
            className="item-dot"
            style={{ background: env.dotColor }}
          />

          <span>
            <span className="item-title">
              {env.label}
            </span>

            <span className="item-sub">
              {env.description}
            </span>
          </span>

          {env.id === envId ? (
            <Icon
              name="check"
              size={16}
              className="item-check"
            />
          ) : null}
        </button>
      ))}
    </Dropdown>
  )
}