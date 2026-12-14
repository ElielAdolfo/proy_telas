// ============================================================================
// VENTAS OFFLINE — CLASE NUEVA: vender SIN INTERNET o con internet MUY LENTO
// ============================================================================
// Requerimiento del usuario: "en la parte de ventas si está muy lento el
// internet debería poder utilizarlo sin internet y cuando es así el fondo
// debería ponerse rojo".
//
// Estrategia (sin romper las clases existentes):
// 1. Firestore se configura con CACHE PERSISTENTE (ver firebase.js): los
//    listados del POS (stock, precios, jornada, caja) se sirven del cache
//    aunque no haya red.
// 2. `registrarVenta` usa runTransaction, que NO funciona sin red. Cuando la
//    red está caída (o el envío falla por red), la venta se guarda en una
//    COLA LOCAL (localStorage) con CÓDIGO PROVISIONAL y se avisa al usuario:
//    la venta quedó registrada y se enviará sola al reconectar.
// 3. `sincronizarVentasPendientes()` reenvía cada venta EN ORDEN usando el
//    MISMO `registrarVenta` original (valida stock, actualiza caja e
//    inventario). Si al sincronizar hay error de validación (stock
//    insuficiente, caja cerrada...), la venta queda marcada como ERROR con
//    su mensaje: nunca se pierde una venta.
// ============================================================================

import { registrarVenta } from './ventasService'
import { fechaOperativaISO, horaOperativa } from './arqueo'

const PREFIJO_COLA = 'sistema.ventasOffline'

// ---------------------------------------------------------------------------
// Estado de red informado por ConnectividadContext (evita esperar timeouts
// largos cuando ya SABEMOS que no hay internet)
// ---------------------------------------------------------------------------
let estadoRedActual = 'online'

/** ConnectividadContext informa el estado ('online' | 'lento' | 'offline') */
export function informarEstadoRed(estado) {
  estadoRedActual = String(estado || 'online')
}

/** true si la venta debe ir directo a la cola local (red caída) */
export function redSinConexion() {
  return estadoRedActual === 'offline'
}

// ---------------------------------------------------------------------------
// Eventos para que la UI (chip del POS, banner global) refresque el contador
// ---------------------------------------------------------------------------
const oyentes = new Set()

export function suscribirseCola(oyente) {
  oyentes.add(oyente)
  return () => oyentes.delete(oyente)
}

function emitirCambio(envId) {
  for (const oyente of oyentes) {
    try {
      oyente(envId)
    } catch {
      /* oyente roto no afecta a los demás */
    }
  }
}

// ---------------------------------------------------------------------------
// Cola local (localStorage por entorno)
// ---------------------------------------------------------------------------
function claveCola(envId) {
  return `${PREFIJO_COLA}.${envId}`
}

function leerCola(envId) {
  try {
    const raw = localStorage.getItem(claveCola(envId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function escribirCola(envId, cola) {
  try {
    localStorage.setItem(claveCola(envId), JSON.stringify(cola))
  } catch (error) {
    console.warn('[ventasOffline] No se pudo guardar la cola local:', error?.message)
  }
  emitirCambio(envId)
}

/** Lista completa de la cola (PENDIENTE + ERROR) */
export function listarCola(envId) {
  return leerCola(envId).sort((a, b) => String(a.creadoEn || '').localeCompare(String(b.creadoEn || '')))
}

/** Solo las ventas pendientes de enviar */
export function listarVentasPendientes(envId) {
  return listarCola(envId).filter((v) => v.estado === 'PENDIENTE')
}

/** Cantidad de ventas guardadas sin conexión que faltan sincronizar */
export function contarVentasPendientes(envId) {
  return listarVentasPendientes(envId).length
}

/** Elimina un registro de la cola (para revisión manual desde la UI) */
export function eliminarRegistroCola(envId, idLocal) {
  const cola = leerCola(envId).filter((v) => v.idLocal !== String(idLocal))
  escribirCola(envId, cola)
}

/** Código provisional para una venta guardada sin conexión */
export function codigoProvisionalVenta(fechaISO = fechaOperativaISO()) {
  const compacta = String(fechaISO).replace(/-/g, '').slice(2)
  const hora = horaOperativa().replace(/:/g, '')
  const azar = Math.floor(Math.random() * 900 + 100)
  return `VTA-LOC-${compacta}-${hora}-${azar}`
}

// ---------------------------------------------------------------------------
// Clasificación de errores: ¿falló por RED o por VALIDACIÓN de negocio?
// ---------------------------------------------------------------------------
const CODIGOS_RED = new Set([
  'unavailable',
  'network-request-failed',
  'deadline-exceeded',
  'cancelled',
  'aborted',
  'internal',
])

export function esErrorDeRed(error) {
  if (!error) return false
  if (error.code && CODIGOS_RED.has(String(error.code))) return true
  const msg = String(error.message || error || '').toLowerCase()
  return /network|unavailable|failed to fetch|offline|failed to get documents|no se pudo contactar|web channel|transport/.test(
    msg
  )
}

// ---------------------------------------------------------------------------
// Registro local de una venta sin conexión
// ---------------------------------------------------------------------------
function encolarVenta(envId, payload) {
  const registro = {
    idLocal: `local_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    codigoProvisional: codigoProvisionalVenta(),
    estado: 'PENDIENTE',
    intentos: 0,
    error: null,
    fechaOperativa: payload?.fecha || fechaOperativaISO(),
    creadoEn: new Date().toISOString(),
    payload,
  }

  const cola = leerCola(envId)
  cola.push(registro)
  escribirCola(envId, cola)
  return registro
}

// ---------------------------------------------------------------------------
// API PRINCIPAL: registra una venta con respaldo offline automático
// ---------------------------------------------------------------------------
/**
 * Igual que `registrarVenta` (mismo payload), pero si no hay internet o el
 * envío falla por red, guarda la venta en la cola local y devuelve un
 * resultado con `offline: true` y código provisional.
 *
 * @returns {Promise<{ ventaId?: string, codigo: string, offline: boolean, pendientes?: number }>}
 */
export async function registrarVentaResiliente(envId, p) {
  // Red caída conocida: directo a la cola (sin esperar timeout largo)
  if (redSinConexion()) {
    const registro = encolarVenta(envId, p)
    return {
      ventaId: registro.idLocal,
      codigo: registro.codigoProvisional,
      offline: true,
      pendientes: contarVentasPendientes(envId),
    }
  }

  try {
    const res = await registrarVenta(envId, p)
    return { ...res, offline: false }
  } catch (error) {
    if (!esErrorDeRed(error)) {
      // Error de VALIDACIÓN (stock, caja cerrada, etc.): se muestra igual
      throw error
    }

    // Falló por red: la venta se guarda localmente y se sincronizará sola
    const registro = encolarVenta(envId, p)
    return {
      ventaId: registro.idLocal,
      codigo: registro.codigoProvisional,
      offline: true,
      pendientes: contarVentasPendientes(envId),
    }
  }
}

// ---------------------------------------------------------------------------
// SINCRONIZACIÓN (al reconectar / al abrir la app / manual)
// ---------------------------------------------------------------------------
let sincronizando = false

/**
 * Envía en ORDEN todas las ventas PENDIENTES de la cola local usando el
 * `registrarVenta` original. Se detiene ante la primera falla de red
 * (el resto necesita que el stock/caja se actualicen en orden).
 *
 * @returns {Promise<{ sincronizadas: number, conError: number, quedan: number }>}
 */
export async function sincronizarVentasPendientes(envId, { silencioso = false } = {}) {
  if (sincronizando) return { sincronizadas: 0, conError: 0, quedan: contarVentasPendientes(envId) }
  sincronizando = true

  let sincronizadas = 0
  let conError = 0

  try {
    // Si la red sigue caída, no intentar (evita marcar ERROR por nada)
    if (redSinConexion()) return { sincronizadas: 0, conError: 0, quedan: contarVentasPendientes(envId) }

    const cola = listarCola(envId)
    const pendientes = cola.filter((v) => v.estado === 'PENDIENTE')

    for (const registro of pendientes) {
      try {
        await registrarVenta(envId, registro.payload)
        eliminarRegistroCola(envId, registro.idLocal)
        sincronizadas += 1
      } catch (error) {
        if (esErrorDeRed(error)) {
          // La red volvió a fallar: detener el ciclo en orden
          break
        }

        // Error de VALIDACIÓN (stock/caja/etc.): marcar para revisión
        const colaActual = listarCola(envId)
        const target = colaActual.find((v) => v.idLocal === registro.idLocal)
        if (target) {
          target.estado = 'ERROR'
          target.error = error?.message || 'Error de validación al sincronizar'
          target.intentos = (Number(target.intentos) || 0) + 1
          escribirCola(envId, colaActual)
        }
        conError += 1
      }
    }
  } finally {
    sincronizando = false
  }

  const quedan = contarVentasPendientes(envId)
  emitirCambio(envId)

  if (!silencioso && (sincronizadas > 0 || conError > 0)) {
    // La UI (ConnectividadContext) muestra el resultado con toasts
    return { sincronizadas, conError, quedan }
  }
  return { sincronizadas, conError, quedan }
}

/** Marca una venta con ERROR como PENDIENTE para reintentar */
export function reintentarRegistro(envId, idLocal) {
  const cola = listarCola(envId)
  const target = cola.find((v) => v.idLocal === String(idLocal))
  if (!target) return
  target.estado = 'PENDIENTE'
  target.error = null
  escribirCola(envId, cola)
}
