// ============================================================================
// UTILIDADES DE ARQUEO MONETARIO (Bolivia) Y FECHA OPERATIVA — Módulo Ventas
// ============================================================================
// Estructura de arqueo compartida por Bóveda, Jornadas y Cajas:
//
//   {
//     modo: 'cortes' | 'total',          // cómo se ingresó el EFECTIVO
//     cortes: {                          // conteo por denominación
//       b200, b100, b50, b20, b10,       // billetes
//       m5, m2, m1, m050, m020, m010,    // monedas
//     },
//     efectivoTotal: number,             // total en efectivo (calculado o directo)
//     cuentas: [{ id, nombre, tipo, monto }],   // QRs / bancos (dinámico)
//     totalBs: number,                   // efectivo + cuentas
//   }
// ============================================================================

import { redondearMax5 } from '../textilService'

/** Denominaciones monetarias de Bolivia (cortes priorizados en el arqueo) */
export const DENOMINACIONES_BILLETES = [
  { key: 'b200', valor: 200, etiqueta: '200 Bs', tipo: 'billete' },
  { key: 'b100', valor: 100, etiqueta: '100 Bs', tipo: 'billete' },
  { key: 'b50', valor: 50, etiqueta: '50 Bs', tipo: 'billete' },
  { key: 'b20', valor: 20, etiqueta: '20 Bs', tipo: 'billete' },
  { key: 'b10', valor: 10, etiqueta: '10 Bs', tipo: 'billete' },
]

export const DENOMINACIONES_MONEDAS = [
  { key: 'm5', valor: 5, etiqueta: '5 Bs', tipo: 'moneda' },
  { key: 'm2', valor: 2, etiqueta: '2 Bs', tipo: 'moneda' },
  { key: 'm1', valor: 1, etiqueta: '1 Bs', tipo: 'moneda' },
  { key: 'm050', valor: 0.5, etiqueta: '0.50 Bs', tipo: 'moneda' },
  { key: 'm020', valor: 0.2, etiqueta: '0.20 Bs', tipo: 'moneda' },
  { key: 'm010', valor: 0.1, etiqueta: '0.10 Bs', tipo: 'moneda' },
]

export const TODAS_DENOMINACIONES = [...DENOMINACIONES_BILLETES, ...DENOMINACIONES_MONEDAS]

/** Cortes vacíos (todas las denominaciones en 0) */
export function cortesVacios() {
  return TODAS_DENOMINACIONES.reduce((acc, d) => ({ ...acc, [d.key]: 0 }), {})
}

/**
 * Total del efectivo según el modo del arqueo.
 * - modo 'cortes': suma cantidad × denominación (prioridad por cortes).
 * - modo 'total' : usa directamente el monto global ingresado.
 */
export function calcularEfectivoTotal(arqueo = {}) {
  const modo = arqueo.modo === 'total' ? 'total' : 'cortes'
  if (modo === 'total') {
    return redondearMax5(Number(arqueo.efectivoTotal) || 0)
  }
  const cortes = { ...cortesVacios(), ...(arqueo.cortes || {}) }
  const total = TODAS_DENOMINACIONES.reduce(
    (acc, d) => acc + (Number(cortes[d.key]) || 0) * d.valor,
    0
  )
  return redondearMax5(total)
}

/** Suma de los montos de las cuentas QR/banco del arqueo */
export function calcularTotalCuentas(arqueo = {}) {
  const cuentas = Array.isArray(arqueo.cuentas) ? arqueo.cuentas : []
  return redondearMax5(cuentas.reduce((acc, c) => acc + (Number(c?.monto) || 0), 0))
}

/** Total general del arqueo: efectivo + cuentas */
export function calcularTotalArqueo(arqueo = {}) {
  return redondearMax5(calcularEfectivoTotal(arqueo) + calcularTotalCuentas(arqueo))
}

/** Normaliza/valida un arqueo para persistirlo (campos garantizados) */
export function normalizarArqueo(arqueo = {}) {
  const modo = arqueo.modo === 'total' ? 'total' : 'cortes'
  const cortes = { ...cortesVacios(), ...(arqueo.cortes || {}) }
  const efectivoTotal = calcularEfectivoTotal({ ...arqueo, modo, cortes })
  const cuentas = (Array.isArray(arqueo.cuentas) ? arqueo.cuentas : [])
    .filter((c) => c && String(c.nombre || '').trim() !== '')
    .map((c, i) => ({
      id: c.id || `cuenta_${i + 1}_${Date.now()}`,
      nombre: String(c.nombre).trim(),
      tipo: c.tipo === 'banco' ? 'banco' : 'qr',
      monto: redondearMax5(Number(c.monto) || 0),
    }))
  const totalCuentas = calcularTotalCuentas({ cuentas })
  return { modo, cortes, efectivoTotal, cuentas, totalCuentas, totalBs: redondearMax5(efectivoTotal + totalCuentas) }
}

/** Arqueo vacío listo para un modal de apertura/cierre */
export function arqueoVacio(modo = 'cortes') {
  return { modo, cortes: cortesVacios(), efectivoTotal: 0, cuentas: [], totalCuentas: 0, totalBs: 0 }
}

// ---------------------------------------------------------------------------
// FECHA OPERATIVA (zona horaria de la operación: Bolivia, UTC-4 fijo)
// ---------------------------------------------------------------------------
// La jornada es por DÍA CALENDARIO LOCAL. Usar toISOString() (UTC) desfasa el
// día a partir de las 20:00 locales, por lo que TODA fecha operativa se
// calcula con la zona America/La_Paz.
// ---------------------------------------------------------------------------

export const ZONA_OPERATIVA = 'America/La_Paz'

/** Fecha local (Bolivia) como 'YYYY-MM-DD' */
export function fechaOperativaISO(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_OPERATIVA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return fmt.format(date)
}

/** Hora local (Bolivia) como 'HH:MM:SS' */
export function horaOperativa(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONA_OPERATIVA,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  return fmt.format(date)
}

/** Timestamp (epoch ms) de la medianoche LOCAL (Bolivia) de una fecha 'YYYY-MM-DD' */
export function medianocheLocalMs(fechaISO) {
  // Bolivia es UTC-4 fijo: medianoche local = 04:00 UTC del mismo día.
  return Date.parse(`${fechaISO}T04:00:00.000Z`)
}

/** ¿La fecha del documento corresponde al día operativo actual (local)? */
export function esFechaOperativaActual(fechaISO) {
  return String(fechaISO) === fechaOperativaISO()
}

/** ¿La fecha es anterior al día operativo actual? (jornada/caja vencida) */
export function esFechaOperativaPasada(fechaISO) {
  const f = String(fechaISO || '')
  if (!f) return false
  return f < fechaOperativaISO()
}

/** Formatea un monto en bolivianos (2 decimales, separador de miles) */
export function formatBs(monto) {
  const n = Number(monto) || 0
  return n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Formatea metros (máx. 2 decimales) */
export function formatMetros(m) {
  const n = Number(m) || 0
  return n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Redondea metros a 2 decimales (operativa de rollos) */
export function redondearMetros(m) {
  const n = Number(m)
  if (!isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Redondea montos en Bs a 2 decimales (dinero) */
export function redondearBs(m) {
  const n = Number(m)
  if (!isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Diferencia de arqueo: conteo real vs teórico → 'cuadrada' | 'sobrante' | 'faltante' */
export function clasificarDiferencia(teorico, real, tolerancia = 0.01) {
  const dif = redondearMax5(Number(real) - Number(teorico))
  if (Math.abs(dif) <= tolerancia) return { tipo: 'cuadrada', monto: 0 }
  return { tipo: dif > 0 ? 'sobrante' : 'faltante', monto: Math.abs(dif) }
}

/** Genera un id de cuenta QR/banco */
export function nuevaCuentaId() {
  return `cta_${Date.now()}_${Math.floor(Math.random() * 10000)}`
}
