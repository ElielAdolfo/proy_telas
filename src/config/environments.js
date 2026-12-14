// ============================================================================
// CONFIGURACIÓN DE ENTORNOS SEGÚN EL MODO DE COMPILACIÓN
//
// HELP:
//   npm run build -- --mode help
//   Selector disponible: HELP / PROD
//
// PROD:
//   npm run build -- --mode prod
//   Selector bloqueado: solamente PROD
//
// BUILD normal:
//   npm run build
//   Se considera PROD.
// ============================================================================

const VITE_MODE = import.meta.env.MODE

export const IS_PROD_BUILD =
  VITE_MODE === 'prod' || VITE_MODE === 'production'

const ENV_HELP = {
  id: 'help',
  label: 'HELP',
  name: 'Pruebas y demostración',
  description: 'Entorno de pruebas con datos de demostración.',
  dotColor: '#f59e0b',
}

const ENV_PROD = {
  id: 'prod',
  label: 'PROD',
  name: 'Producción',
  description: 'Entorno de producción con datos reales.',
  dotColor: '#10b981',
}

// En HELP se muestran los dos entornos.
// En PROD solo existe PROD.
export const ENVIRONMENTS = IS_PROD_BUILD
  ? [ENV_PROD]
  : [ENV_HELP, ENV_PROD]

// El entorno inicial depende de la compilación.
export const DEFAULT_ENV_ID = IS_PROD_BUILD ? 'prod' : 'help'

// Entorno fijo para compilaciones PROD.
export const FIXED_ENV_ID = IS_PROD_BUILD ? 'prod' : null

export function getEnvMeta(envId) {
  return ENVIRONMENTS.find((env) => env.id === envId) || ENVIRONMENTS[0]
}