// ============================================================================
// CONTEXTO DE ENTORNO
//
// BUILD HELP:
//   Permite seleccionar HELP o PROD.
//
// BUILD PROD:
//   Fuerza PROD.
//   No permite cambiar a HELP, ni siquiera desde localStorage.
// ============================================================================

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  ENVIRONMENTS,
  DEFAULT_ENV_ID,
  FIXED_ENV_ID,
  IS_PROD_BUILD,
  getEnvMeta,
} from '../../config/environments'

const STORAGE_KEY = 'sistema.entorno'

const EnvironmentContext = createContext(null)

// Comprueba que el entorno guardado sea válido para ESTA compilación.
function readStoredEnv() {
  if (IS_PROD_BUILD) {
    return FIXED_ENV_ID
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY)

    if (ENVIRONMENTS.some((env) => env.id === stored)) {
      return stored
    }
  } catch {
    // Sin localStorage, se utiliza el entorno predeterminado.
  }

  return DEFAULT_ENV_ID
}

export function EnvironmentProvider({ children }) {
  const [envId, setEnvIdState] = useState(readStoredEnv)

  // Mantiene sincronizado el almacenamiento con el entorno válido.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, envId)
    } catch {
      // La aplicación puede funcionar sin localStorage.
    }
  }, [envId])

  // Cambia de entorno únicamente cuando la compilación lo permite.
  const setEnv = useCallback((id) => {
    // En PROD no se permite cambiar de entorno.
    if (IS_PROD_BUILD) {
      return
    }

    // En HELP solo se aceptan los entornos registrados.
    if (!ENVIRONMENTS.some((env) => env.id === id)) {
      return
    }

    setEnvIdState(id)
  }, [])

  const value = useMemo(
    () => ({
      envId,
      envMeta: getEnvMeta(envId),
      environments: ENVIRONMENTS,
      setEnv,

      // Indica si el entorno está bloqueado por compilación.
      isFixedEnv: IS_PROD_BUILD,
    }),
    [envId, setEnv]
  )

  return (
    <EnvironmentContext.Provider value={value}>
      {children}
    </EnvironmentContext.Provider>
  )
}

export function useEnvironment() {
  const ctx = useContext(EnvironmentContext)

  if (!ctx) {
    throw new Error(
      'useEnvironment debe usarse dentro de <EnvironmentProvider>'
    )
  }

  return ctx
}