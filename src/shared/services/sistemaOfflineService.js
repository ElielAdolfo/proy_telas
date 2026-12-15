// ============================================================================
// SISTEMA OFFLINE GLOBAL — CLASE NUEVA (todo el sistema sin conexión / lenta)
// ============================================================================
// Requerimiento del usuario: "todo el proyecto puede funcionar sin conexión y
// conexión lenta". Esta clase GENERALIZA al resto del sistema la estrategia
// que ya usa el Punto de Venta (ventasOfflineService), sin tocar las clases
// existentes.
//
// Cómo funciona el sistema completo sin internet:
// 1. LECTURAS: ya funcionan sin conexión en TODOS los módulos gracias al
//    cache persistente de Firestore (ver src/config/firebase.js).
// 2. Escrituras SIMPLES (setDoc / updateDoc / batch): Firestore las encola y
//    las envía solo al reconectar. No requieren nada extra.
// 3. Operaciones con TRANSACTIONS (traspasos, etc.): NO funcionan sin red.
//    Esta clase las guarda en una COLA LOCAL por orden de llegada y las
//    vuelve a ejecutar con el MISMO código original al reconectar. Si al
//    sincronizar falla una validación de negocio (stock, estado, caja…),
//    queda marcada como ERROR para revisión: nunca se pierde la operación.
//
// Uso (patrón para cualquier servicio del sistema):
//   // 1. Renombrar la función original (se conserva intacta):
//   async function enviarTraspasoEjecutar(envId, traspaso, actor) { … }
//   // 2. Registrarla como re-ejecutable:
//   registrarAccionOffline('traspasos.enviarTraspaso', enviarTraspasoEjecutar)
//   // 3. La función pública pasa por la cola:
//   export async function enviarTraspaso(envId, traspaso, actor) {
//     const res = await ejecutarOEncolar(envId, 'traspasos.enviarTraspaso',
//       [envId, traspaso, actor], { etiqueta: 'El envío del traspaso' })
//     return res.resultado
//   }
// Con conexión funciona igual que siempre; sin conexión la operación queda
// guardada en el equipo y el usuario recibe un aviso claro.
// ============================================================================

import { esErrorDeRed, redSinConexion } from './ventas/ventasOfflineService'

const PREFIJO_COLA = 'sistema.offlineOps'

// ---------------------------------------------------------------------------
// REGISTRO DE ACCIONES RE-EJECUTABLES
// ---------------------------------------------------------------------------
const ACCIONES = {}

/**
 * Registra la función que sabe ejecutar una operación con sus argumentos
 * originales. `clave` tiene la forma `modulo.nombreFuncion`.
 */
export function registrarAccionOffline(clave, fn) {
  ACCIONES[String(clave)] = fn
}

// ---------------------------------------------------------------------------
// Errores amigables para el usuario cuando la operación va a la cola local
// ---------------------------------------------------------------------------
export class ErrorOffline extends Error {
  constructor(etiqueta = 'La operación') {
    super(
      `Sin conexión: ${etiqueta} quedó guardada en este equipo y se enviará automáticamente al reconectar.`
    )
    this.name = 'ErrorOffline'
    this.offline = true
  }
}

/** true si el error es un ErrorOffline (operación guardada en la cola local) */
export function esErrorOffline(error) {
  return Boolean(error && error.offline === true)
}

// ---------------------------------------------------------------------------
// Cola local (localStorage por entorno, igual que la cola de ventas)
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
    console.warn('[sistemaOffline] No se pudo guardar la cola local:', error?.message)
  }
  emitirCambio(envId)
}

/** Lista completa de la cola general (PENDIENTE + ERROR) */
export function listarColaGeneral(envId) {
  return leerCola(envId).sort((a, b) =>
    String(a.creadoEn || '').localeCompare(String(b.creadoEn || ''))
  )
}

/** Solo las operaciones pendientes de enviar */
export function listarOperacionesPendientes(envId) {
  return listarColaGeneral(envId).filter((r) => r.estado === 'PENDIENTE')
}

/** Cantidad de operaciones guardadas sin conexión que faltan sincronizar */
export function contarOperacionesPendientes(envId) {
  return listarOperacionesPendientes(envId).length
}

/** Elimina un registro de la cola general (revisión manual desde la UI) */
export function eliminarRegistroColaGeneral(envId, idLocal) {
  const cola = leerCola(envId).filter((r) => r.idLocal !== String(idLocal))
  escribirCola(envId, cola)
}

/** Marca una operación con ERROR como PENDIENTE para reintentar */
export function reintentarRegistroGeneral(envId, idLocal) {
  const cola = listarColaGeneral(envId)
  const target = cola.find((r) => r.idLocal === String(idLocal))
  if (!target) return
  target.estado = 'PENDIENTE'
  target.error = null
  escribirCola(envId, cola)
}

// ---------------------------------------------------------------------------
// Eventos para que la UI refresque el contador de pendientes
// ---------------------------------------------------------------------------
const oyentes = new Set()

export function suscribirseColaGeneral(oyente) {
  oyentes.add(oyente)
  return () => oyentes.delete(oyente)
}

function emitirCambio(envId) {
  for (const oyente of oyentes) {
    try {
      oyente(envId)
    } catch {
      /* un oyente roto no afecta a los demás */
    }
  }
}

function encolarOperacion(envId, clave, args, etiqueta, descripcion) {
  const registro = {
    idLocal: `op_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    clave,
    args,
    etiqueta: etiqueta || descripcion || 'La operación',
    estado: 'PENDIENTE',
    intentos: 0,
    error: null,
    creadoEn: new Date().toISOString(),
  }
  const cola = leerCola(envId)
  cola.push(registro)
  escribirCola(envId, cola)
  return registro
}

// ---------------------------------------------------------------------------
// API PRINCIPAL: ejecuta la operación o la guarda en la cola local
// ---------------------------------------------------------------------------
/**
 * Ejecuta `fn(...args)` con respaldo offline automático:
 * - SIN conexión: guarda (clave + args) en la cola local y lanza ErrorOffline
 *   para que la pantalla avise al usuario con un mensaje claro.
 * - CON conexión: ejecuta la función original; si falla por red, también va a
 *   la cola. Los errores de VALIDACIÓN (stock, estado, caja…) se propagan tal
 *   cual para que la pantalla los muestre.
 *
 * @returns {Promise<{ resultado: any, offline: boolean, pendientes: number }>}
 */
export async function ejecutarOEncolar(envId, clave, args, { etiqueta, descripcion } = {}) {
  const fn = ACCIONES[String(clave)]

  if (typeof fn !== 'function') {
    throw new Error(`[sistemaOffline] Operación no registrada: ${clave}`)
  }

  const texto = etiqueta || descripcion || 'La operación'

  // Red caída conocida: directo a la cola (sin esperar timeouts largos)
  if (redSinConexion()) {
    encolarOperacion(envId, clave, args, texto, descripcion)
    throw new ErrorOffline(texto)
  }

  try {
    const resultado = await fn(...args)
    return { resultado, offline: false, pendientes: contarOperacionesPendientes(envId) }
  } catch (error) {
    if (!esErrorDeRed(error)) {
      // Error de VALIDACIÓN de negocio: se muestra tal cual en la pantalla
      throw error
    }
    // Falló por red: la operación se guarda localmente y se sincronizará sola
    encolarOperacion(envId, clave, args, texto, descripcion)
    throw new ErrorOffline(texto)
  }
}

// ---------------------------------------------------------------------------
// SINCRONIZACIÓN (al reconectar / al abrir la app / manual)
// ---------------------------------------------------------------------------
let sincronizandoOps = false

/**
 * Reenvía EN ORDEN todas las operaciones PENDIENTES de la cola general usando
 * el código original registrado. Se detiene ante la primera falla de red.
 *
 * @returns {Promise<{ sincronizadas: number, conError: number, quedan: number }>}
 */
export async function sincronizarOperacionesPendientes(envId, { silencioso = false } = {}) {
  if (sincronizandoOps) {
    return { sincronizadas: 0, conError: 0, quedan: contarOperacionesPendientes(envId) }
  }
  sincronizandoOps = true

  let sincronizadas = 0
  let conError = 0

  try {
    // Si la red sigue caída, no intentar (evita marcar ERROR por nada)
    if (redSinConexion()) {
      return { sincronizadas: 0, conError: 0, quedan: contarOperacionesPendientes(envId) }
    }

    const cola = listarColaGeneral(envId)
    const pendientes = cola.filter((r) => r.estado === 'PENDIENTE')

    for (const registro of pendientes) {
      const fn = ACCIONES[String(registro.clave)]

      if (typeof fn !== 'function') {
        const colaActual = listarColaGeneral(envId)
        const target = colaActual.find((r) => r.idLocal === registro.idLocal)
        if (target) {
          target.estado = 'ERROR'
          target.error = `Operación no registrada en esta versión: ${registro.clave}`
          escribirCola(envId, colaActual)
        }
        conError += 1
        continue
      }

      try {
        await fn(...(registro.args || []))
        eliminarRegistroColaGeneral(envId, registro.idLocal)
        sincronizadas += 1
      } catch (error) {
        if (esErrorDeRed(error)) {
          // La red volvió a fallar: detener el ciclo en orden
          break
        }
        // Error de VALIDACIÓN (stock/estado/etc.): marcar para revisión
        const colaActual = listarColaGeneral(envId)
        const target = colaActual.find((r) => r.idLocal === registro.idLocal)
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
    sincronizandoOps = false
  }

  const quedan = contarOperacionesPendientes(envId)

  if (!silencioso && (sincronizadas > 0 || conError > 0)) {
    console.info(
      `[sistemaOffline] Sincronización: ${sincronizadas} completada(s), ${conError} con error, ${quedan} pendiente(s).`
    )
  }
  return { sincronizadas, conError, quedan }
}
