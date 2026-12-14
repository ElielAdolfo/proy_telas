// ============================================================================
// SERVICIO DE TESORERÍA — BÓVEDA → JORNADAS → CAJAS (Módulo Ventas)
// ============================================================================
// JERARQUÍA OPERATIVA (de arriba hacia abajo):
//   Bóveda (capital central de la empresa, solo ADMIN_EMPRESA)
//     └── Jornada Diaria (UNA por fecha + sucursal)
//           └── Cajas Individuales (N por jornada: turnos/relevos)
//                 └── Punto de Venta (POS)
//
// REGLAS IMPLEMENTADAS (invariantes):
//   1. Unicidad: solo existe UNA jornada por (fecha, sucursal).
//   2. Cierre definitivo: una jornada CERRADA no se reabre, EXCEPTO
//      ADMIN_EMPRESA con registro de auditoría obligatorio (usuario,
//      timestamp y motivo) en jornada.auditoriaReaperturas.
//   3. Bloqueo por cambio de día: no se puede abrir la jornada de HOY si
//      existen jornadas ABIERTAS de días anteriores (vencidas) en la misma
//      sucursal; el flujo obliga a cerrar caja + jornada vencida primero.
//   4. Condición de cierre: NO se puede cerrar la jornada mientras exista
//      al menos una caja ABIERTA de esa jornada.
//   5. Las cajas SÍ pueden abrirse/cerrarse varias veces al día (turnos),
//      siempre con la jornada ABIERTA y vigente (fecha === hoy).
//   6. Apertura/cierre de jornada entregan/reciben fondos a la Bóveda
//      (movimientos en `bovedaMovimientos`).
//   7. Vigencia del vendedor (permisos con fecha límite): la caja valida
//      assignment.expiryDate (validUntil) de su rol en la sucursal.
// ============================================================================

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { getDbInstance } from '../../../config/firebase'
import { createDoc, listAll, getById, updateDocById } from '../firestoreService'
import {
  normalizarArqueo,
  fechaOperativaISO,
  horaOperativa,
  medianocheLocalMs,
  clasificarDiferencia,
} from './arqueo'

const envPath = (envId, name) => `environments/${envId}/${name}`

export const TESO_COLS = {
  bovedas: 'bovedas',
  bovedaMovimientos: 'bovedaMovimientos',
  jornadas: 'jornadas',
  cajas: 'cajas',
}

export const ESTADO_JORNADA = { ABIERTA: 'ABIERTA', CERRADA: 'CERRADA' }
export const ESTADO_CAJA = { ABIERTA: 'ABIERTA', CERRADA: 'CERRADA' }

function colRef(envId, name) {
  return collection(getDbInstance(envId), envPath(envId, name))
}

// ---------------------------------------------------------------------------
// BÓVEDA (capital central)
// ---------------------------------------------------------------------------

/** Documento de bóveda por empresa (id = companyId). Lo crea si no existe. */
export async function ensureBoveda(envId, companyId) {
  const ref = doc(getDbInstance(envId), envPath(envId, 'bovedas'), companyId)
  const snap = await getDoc(ref)
  if (snap.exists()) return { id: snap.id, ...snap.data() }
  const inicial = {
    companyId,
    efectivo: normalizarArqueo({ modo: 'cortes' }),
    cuentas: [],
    totalBs: 0,
    deleted: false,
    enabled: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  await setDoc(ref, inicial)
  return { id: companyId, ...inicial }
}

export async function getBoveda(envId, companyId) {
  const snap = await getDoc(doc(getDbInstance(envId), envPath(envId, 'bovedas'), companyId))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/**
 * Guarda el capital central de la bóveda (ajuste directo del Administrador).
 * @param {object} arqueo arqueo normalizado del efectivo
 * @param {Array} cuentas cuentas QR/banco [{ nombre, tipo, monto }]
 */
export async function guardarBoveda(envId, companyId, arqueo, cuentas, ctx = {}) {
  const efectivo = normalizarArqueo(arqueo)
  const cuentasNorm = (Array.isArray(cuentas) ? cuentas : [])
    .filter((c) => c && String(c.nombre || '').trim() !== '')
    .map((c, i) => ({
      id: c.id || `cta_${i + 1}_${Date.now()}`,
      nombre: String(c.nombre).trim(),
      tipo: c.tipo === 'banco' ? 'banco' : 'qr',
      monto: Number(c.monto) || 0,
    }))
  const totalBs = Number((efectivo.totalBs + cuentasNorm.reduce((a, c) => a + c.monto, 0)).toFixed(2))
  await setDoc(
    doc(getDbInstance(envId), envPath(envId, 'bovedas'), companyId),
    { companyId, efectivo, cuentas: cuentasNorm, totalBs, updatedAt: serverTimestamp() },
    { merge: true }
  )
  await registrarMovimientoBoveda(envId, {
    companyId,
    tipo: 'AJUSTE_INVENTARIO',
    descripcion: ctx.descripcion || 'Ajuste manual del capital central',
    ...ctx,
  })
  return totalBs
}

/** Registra un movimiento de bóveda (entrega/recepción de jornadas, ajustes) */
export async function registrarMovimientoBoveda(envId, entrada) {
  try {
    await createDoc(envId, TESO_COLS.bovedaMovimientos, null, {
      companyId: entrada.companyId,
      tipo: entrada.tipo, // 'ENTREGA_JORNADA' | 'RECEPCION_JORNADA' | 'AJUSTE_INVENTARIO'
      jornadaId: entrada.jornadaId ?? null,
      jornadaFecha: entrada.jornadaFecha ?? null,
      branchId: entrada.branchId ?? null,
      branchNombre: entrada.branchNombre ?? '',
      descripcion: entrada.descripcion || '',
      arqueo: entrada.arqueo || null, // arqueo normalizado del movimiento
      totalBs: Number(entrada.totalBs) || 0,
      usuarioId: entrada.actor?.usuarioId ?? null,
      usuarioNombre: entrada.actor?.usuarioNombre ?? '',
      fecha: fechaOperativaISO(),
      hora: horaOperativa(),
    })
  } catch (e) {
    console.warn('No se pudo registrar el movimiento de bóveda:', e?.message || e)
  }
}

export async function listarMovimientosBoveda(envId, companyId, limite = 50) {
  const movs = await listAll(envId, TESO_COLS.bovedaMovimientos)
  return movs
    .filter((m) => String(m.companyId) === String(companyId) && !m.deleted)
    .sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`))
    .slice(0, limite)
}

// ---------------------------------------------------------------------------
// JORNADAS DIARIAS
// ---------------------------------------------------------------------------

/**
 * Devuelve el estado de tesorería del día para una sucursal:
 * jornadas de HOY y jornadas ABIERTAS VENCIDAS (bloqueo por cambio de día).
 */
export async function getEstadoJornadaSucursal(envId, companyId, branchId) {
  const hoy = fechaOperativaISO()
  const todas = (await listAll(envId, TESO_COLS.jornadas)).filter(
    (j) => !j.deleted && String(j.companyId) === String(companyId) && String(j.branchId) === String(branchId)
  )
  todas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))

  const jornadaHoy = todas.find((j) => j.fecha === hoy) || null
  const jornadasVencidasAbiertas = todas.filter((j) => j.estado === ESTADO_JORNADA.ABIERTA && j.fecha < hoy)
  const jornadasVencidasCerradas = todas.filter((j) => j.estado === ESTADO_JORNADA.ABIERTA && j.fecha < hoy)

  return { hoy, jornadaHoy, jornadasVencidasAbiertas, historial: todas.slice(0, 30) }
}

/** Obtiene una jornada por id */
export const getJornada = (envId, id) => getById(envId, TESO_COLS.jornadas, id)

/**
 * ABRE LA JORNADA DEL DÍA para una sucursal (con arqueo de apertura).
 * Validaciones aplicadas en orden:
 *   1. Ya existe jornada de HOY para la sucursal (abierta o cerrada).
 *   2. Existen jornadas ABIERTAS de días anteriores (vencidas) → bloqueo.
 * @returns id de la jornada creada
 */
export async function abrirJornada(envId, { companyId, branchId, branchNombre = '', arqueo, actor }) {
  const hoy = fechaOperativaISO()
  const existentes = (await listAll(envId, TESO_COLS.jornadas)).filter(
    (j) =>
      !j.deleted &&
      String(j.companyId) === String(companyId) &&
      String(j.branchId) === String(branchId) &&
      j.fecha === hoy
  )
  if (existentes.length > 0) {
    throw new Error('Ya existe una jornada registrada HOY para esta sucursal. Cada fecha permite una única jornada por sucursal.')
  }

  const vencidas = (await listAll(envId, TESO_COLS.jornadas)).filter(
    (j) =>
      !j.deleted &&
      String(j.companyId) === String(companyId) &&
      String(j.branchId) === String(branchId) &&
      j.estado === ESTADO_JORNADA.ABIERTA &&
      j.fecha < hoy
  )
  if (vencidas.length > 0) {
    throw new Error(
      `Bloqueo por cambio de día: la jornada del ${vencidas[0].fecha} sigue ABIERTA. Debe cerrar sus cajas y cerrar esa jornada antes de abrir la jornada de hoy.`
    )
  }

  const apertura = normalizarArqueo(arqueo)
  const id = await createDoc(envId, TESO_COLS.jornadas, null, {
    companyId,
    branchId,
    branchNombre,
    fecha: hoy,
    fechaMs: medianocheLocalMs(hoy),
    estado: ESTADO_JORNADA.ABIERTA,
    apertura,
    cierre: null,
    ventasResumen: { cantidadVentas: 0, ventasBs: 0, anuladas: 0, anuladasBs: 0 },
    cajasResumen: { abiertas: 0, cerradas: 0, total: 0 },
    auditoriaReaperturas: [],
    openedBy: actor,
    openedAt: serverTimestamp(),
    deleted: false,
    enabled: true,
  })

  // La apertura de jornada ENTREGA fondos desde la bóveda central
  await registrarMovimientoBoveda(envId, {
    companyId,
    tipo: 'ENTREGA_JORNADA',
    jornadaId: id,
    jornadaFecha: hoy,
    branchId,
    branchNombre,
    descripcion: `Apertura de jornada ${branchNombre} (${hoy})`,
    arqueo: apertura,
    totalBs: apertura.totalBs,
    actor,
  })
  return id
}

/**
 * CIERRA LA JORNADA (con arqueo de cierre).
 * Validación dura: NO existen cajas ABIERTAS de esta jornada.
 * Los fondos se reciben en la bóveda central (movimiento).
 */
export async function cerrarJornada(envId, jornada, arqueoCierre, actor, ctx = {}) {
  const cajas = (await listAll(envId, TESO_COLS.cajas)).filter(
    (c) => !c.deleted && String(c.jornadaId) === String(jornada.id)
  )
  const abiertas = cajas.filter((c) => c.estado === ESTADO_CAJA.ABIERTA)
  if (abiertas.length > 0) {
    throw new Error(
      `No se puede cerrar la jornada: hay ${abiertas.length} caja(s) ABIERTA(s) (${abiertas
        .map((c) => c.usuarioNombre)
        .join(', ')}). Cierre todas las cajas primero.`
    )
  }

  // Teórico de la jornada = apertura + ventas − anuladas (para comparar)
  const resumen = await calcularResumenVentasJornada(envId, jornada.id)
  const teorico = Number((jornada.apertura?.totalBs || 0) + resumen.ventasBs).toFixed(2)
  const cierre = normalizarArqueo(arqueoCierre)
  const diferencia = clasificarDiferencia(teorico, cierre.totalBs)

  await updateDocById(envId, TESO_COLS.jornadas, jornada.id, {
    estado: ESTADO_JORNADA.CERRADA,
    cierre,
    ventasResumen: resumen,
    cajasResumen: {
      abiertas: abiertas.length,
      cerradas: cajas.filter((c) => c.estado === ESTADO_CAJA.CERRADA).length,
      total: cajas.length,
    },
    diferenciaCierre: diferencia,
    closedBy: actor,
    closedAt: serverTimestamp(),
  })

  await registrarMovimientoBoveda(envId, {
    companyId: jornada.companyId,
    tipo: 'RECEPCION_JORNADA',
    jornadaId: jornada.id,
    jornadaFecha: jornada.fecha,
    branchId: jornada.branchId,
    branchNombre: jornada.branchNombre,
    descripcion: `Cierre de jornada ${jornada.branchNombre || ''} (${jornada.fecha}) · ${
      diferencia.tipo === 'cuadrada' ? 'cuadrada' : `${diferencia.tipo} de ${diferencia.monto} Bs`
    }`,
    arqueo: cierre,
    totalBs: cierre.totalBs,
    actor,
    ...ctx,
  })
  return { diferencia, resumen }
}

/**
 * REAPERTURA EXCEPCIONAL de una jornada CERRADA.
 * EXCLUSIVA de ADMIN_EMPRESA (o Superadministrador) con auditoría obligatoria:
 * usuario, timestamp y motivo en jornada.auditoriaReaperturas.
 */
export async function reabrirJornada(envId, jornada, motivo, actor) {
  if (!motivo || String(motivo).trim().length < 5) {
    throw new Error('El motivo de la reapertura excepcional es obligatorio (mínimo 5 caracteres).')
  }
  const entrada = {
    usuarioId: actor?.usuarioId ?? null,
    usuarioNombre: actor?.usuarioNombre ?? '',
    usuarioUsername: actor?.usuarioUsername ?? '',
    motivo: String(motivo).trim(),
    fecha: fechaOperativaISO(),
    hora: horaOperativa(),
    // Firestore NO permite serverTimestamp() dentro de arrays: se usa
    // un timestamp de cliente (milisegundos) como marca temporal de la auditoría.
    timestampMs: Date.now(),
  }
  await updateDocById(envId, TESO_COLS.jornadas, jornada.id, {
    estado: ESTADO_JORNADA.ABIERTA,
    auditoriaReaperturas: [...(jornada.auditoriaReaperturas || []), entrada],
    reopenedAt: serverTimestamp(),
  })
}

/** ¿Puede el usuario reabrir jornadas cerradas? (solo ADMIN_EMPRESA) */
export function puedeReabrirJornada(isSuperAdmin, roleId) {
  return Boolean(isSuperAdmin || roleId === 'role_admin')
}

// ---------------------------------------------------------------------------
// CAJAS INDIVIDUALES
// ---------------------------------------------------------------------------

export const getCaja = (envId, id) => getById(envId, TESO_COLS.cajas, id)

/** Cajas de una jornada (con estado) */
export async function listarCajasDeJornada(envId, jornadaId) {
  const cajas = (await listAll(envId, TESO_COLS.cajas)).filter(
    (c) => !c.deleted && String(c.jornadaId) === String(jornadaId)
  )
  return cajas.sort((a, b) => Number(a.numero || 0) - Number(b.numero || 0))
}

/** Resumen de ventas de una caja (COMPLETADAS − ANULADAS) */
export async function calcularResumenVentasCaja(envId, cajaId) {
  const ventas = (await listAll(envId, 'ventas')).filter((v) => !v.deleted && String(v.cajaId) === String(cajaId))
  const completadas = ventas.filter((v) => v.estado === 'COMPLETADA')
  const anuladas = ventas.filter((v) => v.estado === 'ANULADA')
  const sum = (list) => Number(list.reduce((acc, v) => acc + (Number(v.totalBs) || 0), 0).toFixed(2))
  return { ventas, cantidadVentas: completadas.length, ventasBs: sum(completadas), anuladas: anuladas.length, anuladasBs: sum(anuladas) }
}

/** Resumen de ventas de una jornada (suma de sus cajas por jornadaId) */
export async function calcularResumenVentasJornada(envId, jornadaId) {
  const ventas = (await listAll(envId, 'ventas')).filter((v) => !v.deleted && String(v.jornadaId) === String(jornadaId))
  const completadas = ventas.filter((v) => v.estado === 'COMPLETADA')
  const anuladas = ventas.filter((v) => v.estado === 'ANULADA')
  const sum = (list) => Number(list.reduce((acc, v) => acc + (Number(v.totalBs) || 0), 0).toFixed(2))
  return { cantidadVentas: completadas.length, ventasBs: sum(completadas), anuladas: anuladas.length, anuladasBs: sum(anuladas) }
}

/**
 * Verifica la VIGENCIA del vendedor (permisos con fecha límite).
 * Usa las asignaciones por ubicación (assignments): valida que exista una
 * asignación activa del rol en la sucursal cuya expiryDate (validUntil)
 * aún no venció. Devuelve { vigente, assignment, venceEn }.
 */
export async function verificarVigenciaVendedor(envId, userId, companyId, branchId, roleId = 'role_seller') {
  const asignaciones = (await listAll(envId, 'assignments')).filter(
    (a) =>
      !a.deleted &&
      a.enabled !== false &&
      String(a.userId) === String(userId) &&
      String(a.companyId) === String(companyId) &&
      String(a.locationId) === String(branchId) &&
      (roleId ? String(a.roleId) === String(roleId) : true)
  )
  const ahora = Date.now()
  const vigente = asignaciones.find((a) => {
    if (!a.expiryDate) return true // sin fecha límite = vigente indefinido
    const d = typeof a.expiryDate?.toDate === 'function' ? a.expiryDate.toDate() : new Date(a.expiryDate)
    return !Number.isNaN(d.getTime()) && d.getTime() >= ahora
  })
  let venceEn = null
  if (vigente?.expiryDate) {
    const d = typeof vigente.expiryDate?.toDate === 'function' ? vigente.expiryDate.toDate() : new Date(vigente.expiryDate)
    if (!Number.isNaN(d.getTime())) venceEn = d
  }
  return { vigente: Boolean(vigente), assignment: vigente || null, venceEn, asignaciones }
}

/**
 * ABRE UNA CAJA INDIVIDUAL para el usuario (turno) dentro de la jornada HOY.
 * REGLAS:
 *   - La jornada debe estar ABIERTA y ser del día operativo actual.
 *   - El vendedor necesita vigencia válida (validUntil) en la sucursal.
 *   - Se permiten MÚLTIPLES aperturas/cierres por día (turnos/relevos):
 *     cada apertura crea un NUEVO documento de caja con número correlativo.
 */
export async function abrirCaja(envId, { jornada, usuario, arqueo, vigencia = null }) {
  if (!jornada || jornada.estado !== ESTADO_JORNADA.ABIERTA) {
    throw new Error('La jornada diaria no está abierta. No se puede abrir caja.')
  }
  if (jornada.fecha !== fechaOperativaISO()) {
    throw new Error('Bloqueo por cambio de día: la jornada abierta NO es del día actual. Cierre la jornada vencida antes de operar.')
  }

  // Vigencia: si se envía una verificación, debe estar vigente
  if (vigencia && vigencia.requerida && !vigencia.vigente) {
    throw new Error('Su permiso de venta en esta sucursal está VENCIDO. Solicite al administrador que extienda la fecha límite de su vigencia.')
  }

  const existentes = await listarCajasDeJornada(envId, jornada.id)
  const numero = existentes.reduce((max, c) => Math.max(max, Number(c.numero) || 0), 0) + 1
  const apertura = normalizarArqueo(arqueo)

  const id = await createDoc(envId, TESO_COLS.cajas, null, {
    jornadaId: jornada.id,
    companyId: jornada.companyId,
    branchId: jornada.branchId,
    branchNombre: jornada.branchNombre || '',
    fecha: jornada.fecha,
    fechaMs: jornada.fechaMs || medianocheLocalMs(jornada.fecha),
    numero,
    estado: ESTADO_CAJA.ABIERTA,
    apertura,
    cierre: null,
    usuarioId: usuario.usuarioId,
    usuarioNombre: usuario.usuarioNombre,
    vigencia: vigencia
      ? {
          validFrom: vigencia.validFrom ?? null,
          validUntil: vigencia.validUntil ?? null,
          validUntilMs: vigencia.validUntilMs ?? null,
        }
      : null,
    openedAt: serverTimestamp(),
    deleted: false,
    enabled: true,
  })
  return { id, numero }
}

/**
 * CIERRA UNA CAJA INDIVIDUAL (con arqueo de cierre y cuadre automático).
 * Teórico = apertura.totalBs + ventas completadas de la caja (− anuladas).
 */
export async function cerrarCaja(envId, caja, arqueoCierre, actor = null) {
  if (caja.estado !== ESTADO_CAJA.ABIERTA) throw new Error('La caja ya está cerrada.')
  const resumen = await calcularResumenVentasCaja(envId, caja.id)
  const teorico = Number(((caja.apertura?.totalBs || 0) + resumen.ventasBs).toFixed(2))
  const cierre = normalizarArqueo(arqueoCierre)
  const diferencia = clasificarDiferencia(teorico, cierre.totalBs)

  await updateDocById(envId, TESO_COLS.cajas, caja.id, {
    estado: ESTADO_CAJA.CERRADA,
    cierre,
    ventasResumen: resumen,
    teoricoCierreBs: teorico,
    diferenciaCierre: diferencia,
    closedBy: actor,
    closedAt: serverTimestamp(),
  })
  return { diferencia, resumen, teorico }
}

/** ¿El usuario tiene una caja ABIERTA en la jornada? (para el POS) */
export async function getCajaAbiertaDeUsuario(envId, jornadaId, userId) {
  const cajas = (await listAll(envId, TESO_COLS.cajas)).filter(
    (c) => !c.deleted && String(c.jornadaId) === String(jornadaId) && c.estado === ESTADO_CAJA.ABIERTA
  )
  if (userId) {
    return cajas.find((c) => String(c.usuarioId) === String(userId)) || null
  }
  return cajas[0] || null
}

/**
 * Extiende la vigencia (validUntil) de la asignación de un vendedor.
 * Operación de ADMIN_EMPRESA desde la vista Jornada y Cajas.
 * @param {string|null} fechaLimite 'YYYY-MM-DD' (null = sin límite)
 */
export async function extenderVigencia(envId, assignmentId, fechaLimite) {
  const value = fechaLimite ? new Date(`${fechaLimite}T23:59:59-04:00`) : null
  await updateDocById(envId, 'assignments', assignmentId, { expiryDate: value })
}

/** Lista las vigencias (asignaciones de vendedor) de una sucursal */
export async function listarVigenciasSucursal(envId, companyId, branchId) {
  const [asignaciones, usuarios] = await Promise.all([
    listAll(envId, 'assignments'),
    listAll(envId, 'users'),
  ])
  return asignaciones
    .filter(
      (a) =>
        !a.deleted &&
        String(a.companyId) === String(companyId) &&
        String(a.locationId) === String(branchId) &&
        String(a.roleId) === 'role_seller'
    )
    .map((a) => ({
      ...a,
      usuario: usuarios.find((u) => String(u.id) === String(a.userId) || String(u.uid) === String(a.userId)) || null,
    }))
}

// ---------------------------------------------------------------------------
// CONSOLIDADO PARA VISTAS
// ---------------------------------------------------------------------------

/** Estado completo de caja/jornada para las vistas de tesorería */
export async function getPanelTesoreria(envId, companyId, branchId, userId = null) {
  const estado = await getEstadoJornadaSucursal(envId, companyId, branchId)
  let cajaAbierta = null
  let cajas = []
  if (estado.jornadaHoy) {
    cajas = await listarCajasDeJornada(envId, estado.jornadaHoy.id)
    cajaAbierta = userId
      ? cajas.find((c) => String(c.usuarioId) === String(userId) && c.estado === ESTADO_CAJA.ABIERTA) || null
      : cajas.find((c) => c.estado === ESTADO_CAJA.ABIERTA) || null
  }
  const jornadasVencidas = estado.historial.filter(
    (j) => j.estado === ESTADO_JORNADA.ABIERTA && j.fecha < estado.hoy
  )
  return { ...estado, cajas, cajaAbierta, jornadasVencidas }
}
