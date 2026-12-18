// ============================================================================
// SERVICIO DEL MÓDULO TEXTIL (integración del sistema Gestión Textil)
// ============================================================================
// Port del dominio de negocio del sistema HTML/JS original (localStorage
// 'sistema_textil_db') a la arquitectura modular del proyecto:
//
//  - Almacenamiento: colecciones `textil_*` bajo environments/{envId}/...,
//    con `companyId` (empresa activa) + `deleted`/`enabled`/timestamps,
//    igual que el resto del sistema (branches, warehouses, ...).
//  - AUDITORÍA: toda operación de escritura registra en `textil_audit`
//    el usuario de la SESIÓN actual (ID, nombre, username), la empresa
//    activa, fecha, hora, operación, colección/registro afectado y las
//    diferencias anteriores → nuevas. El responsable ASIGNADO del registro
//    se guarda aparte (siempre distinguir ejecutor ≠ responsable).
//  - RESPONSABLE: modelo dual { tipo: 'usuario' | 'manual', usuarioId, nombre }
//    con compatibilidad hacia responsables solo-texto (cadenas legadas).
//  - MOTOR DE VARIABLES: instancias repetibles, generales/ordenables,
//    combinaciones de precios, subtotales y códigos correlativos.
// ============================================================================

import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore'
import { getDbInstance } from '../../config/firebase'
import {
  listAll,
  listWhere,
  getById,
  createDoc,
  updateDocById,
  logicalDelete,
  setEnabled,
} from './firestoreService'

// ---------------------------------------------------------------------------
// CONSTANTES DE COLECCIONES DEL DOMINIO TEXTIL
// ---------------------------------------------------------------------------

export const TEXTIL_COLS = {
  monedas: 'textil_monedas',
  paises: 'textil_paises',
  proveedores: 'textil_proveedores',
  tiposTela: 'textil_tipos_tela',
  colores: 'textil_colores',
  unidades: 'textil_unidades',
  variables: 'textil_variables',
  provTelaColor: 'textil_prov_tela_color',
  provTelaVariable: 'textil_prov_tela_variable',
  presupuestos: 'textil_presupuestos',
  pedidos: 'textil_pedidos',
  transito: 'textil_transito_envios',
  revision: 'textil_revision_envios',
  gastos: 'textil_gastos',
  stock: 'textil_stock',
  audit: 'textil_audit',
}

// ---------------------------------------------------------------------------
// UTILIDADES NUMÉRICAS Y DE FECHA (port de app.js)
// ---------------------------------------------------------------------------

export function redondearMax5(num) {
  const n = Number(num)
  if (!isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 100000) / 100000
}

export function formatear5Decimales(num) {
  const n = redondearMax5(num)
  if (!isFinite(n)) return '0'
  return String(n)
}

export function hoyISO() {
  return new Date().toISOString().slice(0, 10)
}

export function horaActual() {
  return new Date().toISOString().slice(11, 19)
}

export function uidAleatorio(prefijo = 'id') {
  return `${prefijo}_${Date.now()}_${Math.floor(Math.random() * 10000)}`
}

const mismoId = (a, b) => String(a ?? '') === String(b ?? '') && String(a ?? '') !== ''

// ---------------------------------------------------------------------------
// RESPONSABLE (modelo dual: usuario de la empresa | manual)
// ---------------------------------------------------------------------------

export function normalizeResponsable(raw) {
  if (raw === null || raw === undefined) {
    return { tipo: 'manual', usuarioId: null, nombre: '' }
  }
  if (typeof raw === 'string') {
    return { tipo: 'manual', usuarioId: null, nombre: raw.trim() }
  }
  if (typeof raw === 'object') {
    const tipo = raw.tipo === 'usuario' ? 'usuario' : 'manual'
    const usuarioId = tipo === 'usuario' && raw.usuarioId ? String(raw.usuarioId) : null
    return { tipo, usuarioId, nombre: String(raw.nombre ?? '').trim() }
  }
  return { tipo: 'manual', usuarioId: null, nombre: String(raw) }
}

export function responsableNombre(raw) {
  return normalizeResponsable(raw).nombre || '—'
}

export function esResponsableUsuario(raw) {
  return normalizeResponsable(raw).tipo === 'usuario' && Boolean(normalizeResponsable(raw).usuarioId)
}

// ---------------------------------------------------------------------------
// CONTEXTO DE AUDITORÍA (usuario de la sesión actual — NUNCA se pregunta)
// ---------------------------------------------------------------------------

export function actorFromSession(user, empresa) {
  const email = user?.email || ''
  return {
    usuarioId: user?.uid || user?.id || null,
    usuarioNombre: user?.fullName || user?.displayName || user?.username || email || null,
    usuarioUsername: user?.username || (email ? email.split('@')[0] : ''),
    empresaId: empresa?.id || null,
    empresaNombre: empresa?.name || null,
  }
}

export async function registrarAuditoria(envId, entrada) {
  try {
    const actor = entrada.actor || {}
    const payload = {
      companyId: entrada.companyId ?? actor.empresaId ?? null,
      operacion: entrada.operacion,
      coleccion: entrada.coleccion,
      registroId: entrada.registroId ?? null,
      registroLabel: entrada.registroLabel ?? '',
      usuarioId: actor.usuarioId ?? null,
      usuarioNombre: actor.usuarioNombre ?? '',
      usuarioUsername: actor.usuarioUsername ?? '',
      empresaId: actor.empresaId ?? null,
      empresaNombre: actor.empresaNombre ?? '',
      fecha: hoyISO(),
      hora: horaActual(),
      responsable: entrada.responsable ? normalizeResponsable(entrada.responsable) : null,
      diferencias: Array.isArray(entrada.diferencias) ? entrada.diferencias : [],
    }
    await createDoc(envId, TEXTIL_COLS.audit, null, payload)
    return true
  } catch (e) {
    console.warn('No se pudo registrar la auditoría textil:', e?.message || e)
    return false
  }
}

// ---------------------------------------------------------------------------
// CRUD GENÉRICO CON SCOPE DE EMPRESA + AUDITORÍA
// ---------------------------------------------------------------------------

export async function listarTextil(envId, col, companyId) {
  const docs = await listAll(envId, col)
  return docs.filter((d) => !d.deleted && String(d.companyId ?? '') === String(companyId ?? ''))
}

export async function listarTextilTodo(envId, col, companyId) {
  const docs = await listAll(envId, col)
  return docs.filter((d) => String(d.companyId ?? '') === String(companyId ?? ''))
}

export async function obtenerTextil(envId, col, id) {
  return getById(envId, col, id)
}

export async function crearTextil(envId, col, companyId, data, ctx = {}) {
  const id = await createDoc(envId, col, null, { ...data, companyId, enabled: data.enabled ?? true })
  await registrarAuditoria(envId, {
    ...ctx,
    companyId,
    operacion: ctx.operacion || 'crear',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || data.nombre || data.codigo || data.concepto || id,
    diferencias: ctx.diferencias || [],
  })
  return id
}

export async function editarTextil(envId, col, id, data, ctx = {}) {
  await updateDocById(envId, col, id, data)
  await registrarAuditoria(envId, {
    ...ctx,
    operacion: ctx.operacion || 'editar',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || '',
    diferencias: ctx.diferencias || [],
  })
}

export async function eliminarTextil(envId, col, id, ctx = {}) {
  await logicalDelete(envId, col, id)
  await registrarAuditoria(envId, {
    ...ctx,
    operacion: ctx.operacion || 'eliminar',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || '',
    diferencias: ctx.diferencias || [],
  })
}

export async function setTextilEnabled(envId, col, id, enabled, ctx = {}) {
  await setEnabled(envId, col, id, enabled)
  await registrarAuditoria(envId, {
    ...ctx,
    operacion: enabled ? 'habilitar' : 'deshabilitar',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || '',
    diferencias: [
      { campo: 'enabled', antes: String(!enabled), despues: String(enabled) },
    ],
  })
}

export async function auditarOperacion(envId, col, id, operacion, ctx = {}) {
  await registrarAuditoria(envId, { ...ctx, operacion, coleccion: col, registroId: id })
}

// ---------------------------------------------------------------------------
// USUARIOS VINCULADOS A UNA EMPRESA (para el select de Responsable)
// ---------------------------------------------------------------------------

export async function listarUsuariosDeEmpresa(envId, companyId) {
  if (!companyId) return []
  const [userCompanies, users] = await Promise.all([
    listAll(envId, 'userCompanies'),
    listAll(envId, 'users'),
  ])
  const activos = userCompanies.filter(
    (uc) =>
      String(uc.companyId ?? '') === String(companyId) &&
      uc.enabled !== false &&
      !uc.deleted
  )
  const vistos = new Set()
  const resultado = []
  for (const uc of activos) {
    const perfil = users.find((u) => String(u.uid ?? u.id) === String(uc.userId))
    if (!perfil || perfil.deleted || perfil.enabled === false) continue
    const uid = String(perfil.uid ?? perfil.id)
    if (vistos.has(uid)) continue
    vistos.add(uid)
    resultado.push({
      id: uid,
      nombre: perfil.fullName || perfil.username || perfil.email,
      username: perfil.username || '',
      email: perfil.email || '',
    })
  }
  resultado.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
  return resultado
}

// ---------------------------------------------------------------------------
// GENERADORES DE CÓDIGO CORRELATIVO (por empresa)
// ---------------------------------------------------------------------------

function maxSufijo(lista, matcher) {
  return lista.reduce((max, item) => {
    const m = matcher(item)
    return m ? Math.max(max, Number(m[1]) || 0) : max
  }, 0)
}

export async function siguienteCodigoCatalogo(envId, col, companyId, prefijo) {
  const lista = await listarTextil(envId, col, companyId)
  const re = new RegExp(`^${prefijo}-(\\d+)$`, 'i')
  const sig = maxSufijo(lista, (x) => String(x.codigo || '').trim().match(re)) + 1
  return `${prefijo}-${String(sig).padStart(3, '0')}`
}

export async function siguienteCodigoPedido(envId, companyId) {
  const [presupuestos, pedidos] = await Promise.all([
    listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
    listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
  ])
  const candidatos = [
    ...pedidos,
    ...presupuestos.flatMap((p) => p.pedidos || []),
  ]
  const sig = maxSufijo(candidatos, (x) => String(x.codigo || '').trim().match(/^PED-(\d+)$/i)) + 1
  return `PED-${String(sig).padStart(3, '0')}`
}

export async function siguienteCodigoEntradaDirecta(envId, companyId) {
  const [presupuestos, pedidos] = await Promise.all([
    listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
    listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
  ])
  const candidatos = [
    ...pedidos,
    ...presupuestos.flatMap((p) => p.pedidos || []),
  ]
  const sig = maxSufijo(candidatos, (x) => String(x.codigo || '').trim().match(/^DIR-(\d+)$/i)) + 1
  return `DIR-${String(sig).padStart(3, '0')}`
}

export async function siguienteCodigoPresupuesto(envId, companyId, anio) {
  const year = Number(anio) || new Date().getFullYear()
  const presupuestos = await listarTextil(envId, TEXTIL_COLS.presupuestos, companyId)
  const usados = presupuestos
    .map((p) => String(p.codigo || '').trim().match(/^PRES-(\d{4})-(\d+)$/i))
    .filter((m) => m && Number(m[1]) === year)
    .map((m) => Number(m[2]))
  const sig = (usados.length ? Math.max(...usados) : 0) + 1
  return `PRES-${year}-${String(sig).padStart(3, '0')}`
}

// ---------------------------------------------------------------------------
// CÓDIGOS ÚNICOS DE TIENDA (correlativo INDEPENDIENTE por prefijo)
// ---------------------------------------------------------------------------
// Reglas:
//  - El prefijo es OPCIONAL por tipo de tela: 1-3 letras A-Z, se guarda
//    en mayúsculas y NO puede repetirse entre tipos de tela ACTIVOS de
//    la misma empresa.
//  - El correlativo (P1, P2, ..., R1, R2, ..., M1, M2...) es INDEPENDIENTE
//    por prefijo: cada prefijo empieza en 1 y avanza por su cuenta.
//  - Pueden coexistir P1, R1, M1, T1 al mismo tiempo; solo se prohíbe
//    repetir el código completo (ej. dos M1).
//  - El código vive en el documento del rollo en `textil_stock` como
//    { codigoTienda: 'M1', codigoTiendaNumero: 1 }.
// ---------------------------------------------------------------------------

/** Normaliza un prefijo: solo A-Z, sin acentos, mayúsculas, máx. 3 letras. */
export function normalizarPrefijoTela(raw) {
  const limpio = String(raw ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z]/g, '')
  return limpio.slice(0, 3)
}

/** Extrae el prefijo (solo letras iniciales) de un código de tienda (ej. "M14" -> "M"). */
function extraerPrefijoDeCodigo(codigo) {
  const m = String(codigo ?? '').trim().toUpperCase().match(/^([A-Z]+)/)
  return m ? m[1] : ''
}

/**
 * Valida formato + unicidad del prefijo entre los tipos de tela activos
 * de la empresa. Devuelve { ok, prefijo, error, choque }.
 */
export async function validarPrefijoTela(envId, companyId, prefijoRaw, tipoIdExcluir = null) {
  const prefijo = normalizarPrefijoTela(prefijoRaw)
  if (!prefijo) return { ok: true, prefijo: '', error: null, choque: null }

  const tipos = await listarTextil(envId, TEXTIL_COLS.tiposTela, companyId)
  const choque = tipos.find(
    (t) =>
      normalizarPrefijoTela(t?.prefijo) === prefijo &&
      String(t?.id ?? '') !== String(tipoIdExcluir ?? '')
  )
  if (choque) {
    return {
      ok: false,
      prefijo,
      choque,
      error: `El prefijo "${prefijo}" ya lo usa el tipo de tela "${choque.nombre}" (${choque.codigo}). Elija otro prefijo.`,
    }
  }
  return { ok: true, prefijo, error: null, choque: null }
}

/** Busca el tipo de tela ACTIVO que tiene ese prefijo (para bloquear en POS). */
export function tipoConPrefijo(tipos = [], prefijoRaw) {
  const prefijo = normalizarPrefijoTela(prefijoRaw)
  if (!prefijo) return null
  return (
    tipos.find(
      (t) => t && t.enabled !== false && !t.deleted && normalizarPrefijoTela(t.prefijo) === prefijo
    ) || null
  )
}

/**
 * Mapa de números de código de tienda YA USADOS.
 * Si se indica `prefijoFiltro` (ej. 'M'), filtra únicamente los rollos que
 * comparten ese prefijo, permitiendo que cada prefijo lleve su propia serie 1..N.
 * Devuelve Map<numero, { codigo, prefijo, telaNombre, docId }>.
 */
export async function numerosUsadosCodigoTienda(
  envId,
  excluirDocIds = [],
  prefijoFiltro = null,
  companyId = null
) {
  const docs = await listAll(envId, TEXTIL_COLS.stock)
  const excl = new Set((excluirDocIds || []).map(String))
  const prefBuscado = prefijoFiltro ? normalizarPrefijoTela(prefijoFiltro) : ''
  const companyBuscada = companyId ? String(companyId) : ''
  const mapa = new Map()
  for (const d of docs || []) {
    if (!d || d.deleted) continue
    if (companyBuscada && String(d?.companyId ?? '') !== companyBuscada) continue
    const n = Number(d?.codigoTiendaNumero)
    if (!Number.isFinite(n) || n <= 0) continue
    if (excl.has(String(d.id))) continue
    const prefDoc = extraerPrefijoDeCodigo(d?.codigoTienda)
    if (prefBuscado && prefDoc !== prefBuscado) continue
    mapa.set(n, {
      codigo: d?.codigoTienda || '',
      prefijo: prefDoc,
      telaNombre: d?.telaNombre || '',
      docId: String(d.id),
    })
  }
  return mapa
}

export async function maxNumeroCodigoTienda(envId, prefijoFiltro = null, companyId = null) {
  const mapa = await numerosUsadosCodigoTienda(envId, [], prefijoFiltro, companyId)
  let max = 0
  for (const n of mapa.keys()) {
    if (n > max) max = n
  }
  return max
}

export async function siguienteNumeroCodigoTienda(envId, prefijoFiltro = null, companyId = null) {
  return (await maxNumeroCodigoTienda(envId, prefijoFiltro, companyId)) + 1
}

/**
 * Analiza un número manual contra los usados del mismo prefijo.
 * Devuelve { ok, salto, faltantes, existente }:
 *  - ok: false si el número ya está ocupado en ese prefijo (no se puede guardar).
 *  - salto: true si se saltaron números (el más alto usado en ese prefijo + 1 < numero).
 *  - faltantes: lista de números intermedios libres entre el máximo y el
 *    pedido (ej. [4,5] si el máximo es 3 y se pide 6).
 *  - existente: info del rollo que ya usa ese número (cuando ok=false).
 */
export function analizarNumeroCodigoTienda(numero, usadosMapa) {
  const n = Math.floor(Number(numero) || 0)
  if (!Number.isFinite(n) || n <= 0) {
    return { ok: false, salto: false, faltantes: [], existente: null, error: 'Número inválido.' }
  }
  let max = 0
  for (const k of (usadosMapa || new Map()).keys()) {
    if (k > max) max = k
  }
  const existente = (usadosMapa || new Map()).get(n) || null
  if (existente) {
    return {
      ok: false,
      salto: false,
      faltantes: [],
      existente,
      error: `El número ${n} ya está ocupado por el código "${existente.codigo}" (${existente.telaNombre || 'otra tela'
        }).`,
    }
  }
  const faltantes = []
  if (max > 0 && n > max + 1) {
    for (let i = max + 1; i < n; i += 1) {
      if (!(usadosMapa || new Map()).has(i)) faltantes.push(i)
    }
  } else if (max === 0 && n > 1) {
    for (let i = 1; i < n; i += 1) {
      faltantes.push(i)
    }
  }
  return { ok: true, salto: faltantes.length > 0, faltantes, existente: null, error: null }
}

/** Construye el objeto de código de tienda para guardar en el rollo. */
export function construirCodigoTienda(prefijo, numero) {
  const pref = normalizarPrefijoTela(prefijo)
  const n = Math.floor(Number(numero) || 0)
  if (!pref || n <= 0) return { codigoTienda: null, codigoTiendaNumero: null }
  return { codigoTienda: `${pref}${n}`, codigoTiendaNumero: n }
}

/**
 * Guarda (asigna / corrige / limpia) códigos de tienda de uno o más rollos
 * dentro de una TRANSACCIÓN de Firestore, revalidando que ningún código
 * (prefijo + número) esté ocupado por otro rollo en el momento exacto del guardado.
 *
 * cambios: [{ docId, prefijo, numero|null }]  (numero null = limpiar código)
 * Devuelve { guardados: n, codigos: [...] }.
 */
export async function guardarCodigosTiendaTransaccion(envId, companyId, cambios = [], actor = null) {
  if (!envId || !companyId || !Array.isArray(cambios) || cambios.length === 0) {
    throw new Error('No hay cambios de códigos de tienda para guardar.')
  }

  const companyBuscada = String(companyId)

  // Normaliza entradas: prefijo válido + numero positivo o null
  const norm = cambios.map((c) => {
    const docId = String(c?.docId ?? '').trim()
    if (!docId) {
      throw new Error('Falta el ID de documento del rollo para guardar el código de tienda.')
    }
    const prefijo = normalizarPrefijoTela(c?.prefijo)
    const numero =
      c?.numero === null || c?.numero === undefined || String(c.numero).trim() === ''
        ? null
        : Math.floor(Number(c.numero))
    if (numero !== null && (!Number.isFinite(numero) || numero <= 0)) {
      throw new Error(`Número inválido para el rollo ${docId}.`)
    }
    if (numero !== null && !prefijo) {
      throw new Error('El tipo de tela no tiene prefijo definido. Defínalo primero en Tipos de Tela.')
    }
    return { docId, prefijo, numero }
  })

  // Evita dos entradas distintas para el mismo docId en un mismo guardado
  const porDocId = new Map()
  for (const c of norm) {
    porDocId.set(c.docId, c)
  }
  const cambiosUnicos = Array.from(porDocId.values())

  // Ningún código completo (PREFIJO+NUMERO) repetido dentro del mismo lote
  const vistosEnLote = new Map()
  for (const c of cambiosUnicos) {
    if (c.numero === null) continue
    const clave = `${c.prefijo}${c.numero}`
    if (vistosEnLote.has(clave)) {
      throw new Error(
        `El código ${clave} se asignó a dos rollos distintos en este guardado (${vistosEnLote.get(
          clave
        )} y ${c.docId}).`
      )
    }
    vistosEnLote.set(clave, c.docId)
  }

  const db = getDbInstance(envId)
  const resultado = await runTransaction(db, async (tx) => {
    // 1. Lee TODOS los rollos involucrados dentro de la transacción
    const refs = new Map()
    const snaps = new Map()
    for (const c of cambiosUnicos) {
      const ref = doc(db, `environments/${envId}/${TEXTIL_COLS.stock}`, c.docId)
      refs.set(c.docId, ref)
    }
    for (const [docId, ref] of refs.entries()) {
      const snap = await tx.get(ref)
      if (!snap.exists()) {
        throw new Error(`El rollo ${docId} ya no existe en Stock actual.`)
      }
      const data = snap.data() || {}
      if (data.deleted) {
        throw new Error(`El rollo ${docId} está eliminado y no admite cambios de código.`)
      }
      if (String(data.companyId ?? '') !== companyBuscada) {
        throw new Error(`El rollo ${docId} no pertenece a la empresa activa.`)
      }
      snaps.set(docId, snap)
    }

    // 2. Reconstruye los números ocupados por OTROS rollos de la misma empresa,
    //    agrupados por prefijo (excluye los documentos de este lote).
    const excluir = cambiosUnicos.map((c) => c.docId)
    const usadosPorPrefijo = new Map()
    const prefijosEnLote = new Set(
      cambiosUnicos.filter((c) => c.numero !== null).map((c) => c.prefijo)
    )
    for (const pref of prefijosEnLote) {
      const mapaPref = await numerosUsadosCodigoTienda(envId, excluir, pref, companyBuscada)
      usadosPorPrefijo.set(pref, mapaPref)
    }

    // 3. Asigna / corrige / limpia cada código
    const asignaciones = []
    for (const c of cambiosUnicos) {
      const snap = snaps.get(c.docId)
      const data = snap.data() || {}
      const codigoPrevio = data?.codigoTienda || null
      const numeroPrevio =
        data?.codigoTiendaNumero === null || data?.codigoTiendaNumero === undefined
          ? null
          : Number(data.codigoTiendaNumero)
      const cantActual = Math.max(1, Number(data?.cantidadRollos) || 1)
      const ahora = serverTimestamp()

      if (c.numero === null) {
        // LIMPIAR código (solo aplica a documentos de 1 rollo con código)
        if (codigoPrevio && cantActual === 1) {
          tx.update(refs.get(c.docId), {
            codigoTienda: null,
            codigoTiendaNumero: null,
            codigoTiendaActualizadoEn: ahora,
            codigoTiendaActualizadoPor: actor?.usuarioNombre || '',
            updatedAt: ahora,
          })
          asignaciones.push({
            docId: c.docId,
            codigoTienda: null,
            codigoTiendaNumero: null,
            codigoPrevio,
          })
        }
        continue
      }

      // Verifica contra números ocupados por otros rollos del MISMO prefijo y empresa
      const mapaPref = usadosPorPrefijo.get(c.prefijo) || new Map()
      const ocupadoPor = mapaPref.get(c.numero)
      if (ocupadoPor) {
        throw new Error(
          `El código ${c.prefijo}${c.numero} ya está ocupado por "${ocupadoPor.codigo}" (${ocupadoPor.telaNombre || 'otra tela'
          }). Actualice y pruebe otro número.`
        )
      }

      const prefijoDoc = normalizarPrefijoTela(c.prefijo)
      const codigoFinal = `${prefijoDoc}${c.numero}`

      if (cantActual > 1) {
        // LOTE de N rollos: se separa 1 rollo en un documento nuevo con el
        // código; el lote original queda con N-1 rollos sin código heredado.
        const copia = { ...data }
        delete copia.id
        copia.cantidadRollos = 1
        copia.codigoTienda = codigoFinal
        copia.codigoTiendaNumero = c.numero
        copia.codigoTiendaActualizadoEn = ahora
        copia.codigoTiendaActualizadoPor = actor?.usuarioNombre || ''
        copia.createdAt = ahora
        copia.updatedAt = ahora
        copia.historialTrazabilidad = [
          ...(Array.isArray(data.historialTrazabilidad) ? data.historialTrazabilidad : []),
          {
            tipo: 'ROLLO_SEPARADO_CON_CODIGO',
            fecha: hoyISO(),
            hora: horaActual(),
            usuarioNombre: actor?.usuarioNombre || '',
            detalle: `Se separó 1 rollo del lote (quedan ${cantActual - 1}) y se le asignó el código de tienda ${codigoFinal}.`,
          },
        ]
        const nuevoRef = doc(db, `environments/${envId}/${TEXTIL_COLS.stock}`)
        tx.set(nuevoRef, copia)
        tx.update(refs.get(c.docId), {
          cantidadRollos: cantActual - 1,
          codigoTienda: null,
          codigoTiendaNumero: null,
          updatedAt: ahora,
          historialTrazabilidad: [
            ...(Array.isArray(data.historialTrazabilidad) ? data.historialTrazabilidad : []),
            {
              tipo: 'ROLLO_SEPARADO_CON_CODIGO',
              fecha: hoyISO(),
              hora: horaActual(),
              usuarioNombre: actor?.usuarioNombre || '',
              detalle: `Se separó 1 rollo del lote con el código de tienda ${codigoFinal}.`,
            },
          ],
        })
        asignaciones.push({
          docId: c.docId,
          nuevoDocId: nuevoRef.id,
          codigoTienda: codigoFinal,
          codigoTiendaNumero: c.numero,
          codigoPrevio,
        })
        continue
      }

      // Documento de 1 rollo: si ya tiene exactamente el mismo código, no reescribe
      if (codigoPrevio === codigoFinal && numeroPrevio === c.numero) {
        continue
      }

      tx.update(refs.get(c.docId), {
        codigoTienda: codigoFinal,
        codigoTiendaNumero: c.numero,
        codigoTiendaActualizadoEn: ahora,
        codigoTiendaActualizadoPor: actor?.usuarioNombre || '',
        updatedAt: ahora,
      })
      asignaciones.push({
        docId: c.docId,
        codigoTienda: codigoFinal,
        codigoTiendaNumero: c.numero,
        codigoPrevio,
      })
    }
    return asignaciones
  })

  if (resultado.length > 0 && actor) {
    await registrarAuditoria(envId, {
      companyId: companyBuscada,
      actor,
      operacion: 'asignar_codigo_tienda',
      coleccion: TEXTIL_COLS.stock,
      registroId: resultado[0].docId,
      registroLabel: resultado.map((r) => r.codigoTienda || 'SIN_CODIGO').join(', '),
      diferencias: resultado.map((r) => ({
        campo: `codigoTienda:${r.docId}`,
        antes: r.codigoPrevio || '(vacío)',
        despues: r.codigoTienda || '(limpiado)',
      })),
    })
  }

  return { guardados: resultado.length, codigos: resultado }
}
// ---------------------------------------------------------------------------
// MOTOR DE VARIABLES (port de prov_tela_variable.js / presupuesto.js)
// ---------------------------------------------------------------------------

export function normalizarInstancias(instancias = []) {
  return (instancias || []).map((inst, idx) => {
    const esGen = inst.esGeneral !== undefined ? Boolean(inst.esGeneral) : inst.clasificacion === 'general'
    const esOrd = inst.esOrdenable !== undefined ? Boolean(inst.esOrdenable) : inst.clasificacion === 'ordenable'
    return {
      ...inst,
      esGeneral: esGen,
      esOrdenable: esOrd,
      ordenGeneral: esGen ? Number(inst.ordenGeneral) || idx + 1 : null,
      orden: esOrd ? Number(inst.orden) || idx + 1 : null,
      mostrarPresupuesto: inst.mostrarPresupuesto !== false,
      valores: Array.isArray(inst.valores) ? inst.valores : [],
    }
  })
}

export function obtenerRelacionPTV(relaciones, proveedorId, telaId) {
  return (
    (relaciones || []).find(
      (r) => mismoId(r.proveedorId, proveedorId) && mismoId(r.telaId, telaId)
    ) || null
  )
}

export function obtenerColumnasDinamicas(rel, soloPresupuesto = true) {
  const insts = normalizarInstancias(rel?.instanciasVariables || [])
  return insts
    .filter((x) => x.esOrdenable && (!soloPresupuesto || x.mostrarPresupuesto))
    .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999))
}

export function generarCombinaciones(instanciasGenerales, combinacionesPrevias = [], unidadDefault = null) {
  const activas = instanciasGenerales.filter((inst) =>
    (inst.valores || []).some((v) => String(v.valor).trim() !== '')
  )
  if (activas.length === 0) return []

  let resultado = [{ clave: '', partes: [] }]
  for (const inst of activas) {
    const valsValidos = (inst.valores || []).filter((v) => String(v.valor).trim() !== '')
    const siguiente = []
    for (const base of resultado) {
      for (const val of valsValidos) {
        const sufijo = unidadDefault && val.unidadId ? ` ${unidadDefault}` : ''
        const textoParte = `${inst.etiquetaInstancia}: ${val.valor}${sufijo}`
        const token = `${inst.instanciaId}=${val.id}`
        siguiente.push({
          clave: base.clave ? `${base.clave}|${token}` : token,
          partes: [
            ...base.partes,
            {
              instanciaId: inst.instanciaId,
              etiquetaInstancia: inst.etiquetaInstancia,
              valorId: val.id,
              valor: val.valor,
              unidadId: val.unidadId ?? null,
              texto: textoParte,
            },
          ],
        })
      }
    }
    resultado = siguiente
  }

  return resultado.map((comb) => {
    const previa = (combinacionesPrevias || []).find((p) => p.clave === comb.clave)
    return {
      clave: comb.clave,
      partes: comb.partes,
      activa: previa ? previa.activa : true,
      precio: previa ? previa.precio : 0,
      monedaId: previa ? previa.monedaId : null,
      unidadCobro: previa ? previa.unidadCobro : 'metro',
    }
  })
}

export function obtenerOpcionesGenerales(rel, ctx = {}) {
  if (!rel) return []
  const monedas = ctx.monedas || []
  const monedaDefault = ctx.monedaDefaultId || (monedas[0]?.id ?? null)
  const insts = normalizarInstancias(rel.instanciasVariables || [])
    .filter((x) => x.esGeneral)
    .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999))

  if (rel.modalidadPrecio === 'combinacion' && (rel.combinacionesPrecios || []).length > 0) {
    return (rel.combinacionesPrecios || [])
      .filter((c) => c.activa)
      .map((c) => {
        const porOrden = [...(c.partes || [])].sort((a, b) => {
          const ia = insts.find((x) => x.instanciaId === a.instanciaId)
          const ib = insts.find((x) => x.instanciaId === b.instanciaId)
          return (Number(ia?.ordenGeneral) || 999) - (Number(ib?.ordenGeneral) || 999)
        })
        return {
          clave: c.clave,
          etiqueta: porOrden.map((p) => p.texto).join(' · ') || 'Configuración',
          precio: redondearMax5(c.precio || 0),
          monedaId: c.monedaId || monedaDefault,
          unidadCobro: c.unidadCobro || 'metro',
          valoresGenerales: Object.fromEntries(porOrden.map((p) => [p.instanciaId, p.valor])),
        }
      })
  }

  const pu = rel.precioUnico || { precio: 0, monedaId: monedaDefault, unidadCobro: 'metro' }
  if (insts.length === 0) {
    return [
      {
        clave: 'base_unica',
        etiqueta: 'Configuración Estándar',
        precio: redondearMax5(pu.precio || 0),
        monedaId: pu.monedaId || monedaDefault,
        unidadCobro: pu.unidadCobro || 'metro',
        valoresGenerales: {},
      },
    ]
  }

  let combList = [{ clave: '', partes: [], valoresGenerales: {} }]
  for (const g of insts) {
    const vals = (g.valores || []).filter((v) => String(v.valor).trim() !== '')
    if (vals.length === 0) {
      combList = combList.map((b) => ({
        ...b,
        clave: b.clave ? `${b.clave}|${g.instanciaId}=libre` : `${g.instanciaId}=libre`,
        partes: [...b.partes, `${g.etiquetaInstancia}: General`],
        valoresGenerales: { ...b.valoresGenerales, [g.instanciaId]: '' },
      }))
    } else {
      const next = []
      for (const b of combList) {
        for (const v of vals) {
          const txt = `${g.etiquetaInstancia}: ${v.valor}`
          next.push({
            clave: b.clave ? `${b.clave}|${g.instanciaId}=${v.id}` : `${g.instanciaId}=${v.id}`,
            partes: [...b.partes, txt],
            valoresGenerales: { ...b.valoresGenerales, [g.instanciaId]: v.valor },
          })
        }
      }
      combList = next
    }
  }

  return combList.map((c) => ({
    clave: c.clave,
    etiqueta: c.partes.join(' · ') || 'Configuración Estándar',
    precio: redondearMax5(pu.precio || 0),
    monedaId: pu.monedaId || monedaDefault,
    unidadCobro: pu.unidadCobro || 'metro',
    valoresGenerales: c.valoresGenerales,
  }))
}

export function crearFilaRollo(rel, cfg = null, responsableNombreStr = '', ctx = {}) {
  const insts = normalizarInstancias(rel?.instancancias || rel?.instanciasVariables || [])
  const valoresDinamicos = {}
  const colorInicial = ctx.colorInicial ?? null
  const metrajeRef = Number(rel?.metrajeReferencia || 0)

  insts
    .filter((x) => x.esOrdenable)
    .forEach((col) => {
      const base = String(col.nombreBase || '').toLowerCase()
      if (base.includes('precio') && cfg) {
        valoresDinamicos[col.instanciaId] = cfg.precio ?? 0
      } else if (base.includes('metraje')) {
        valoresDinamicos[col.instanciaId] = (col.valores?.[0]?.valor ?? '') || metrajeRef || ''
      } else if (base === 'color') {
        valoresDinamicos[col.instanciaId] = colorInicial ?? ''
      } else {
        valoresDinamicos[col.instanciaId] = col.valores?.[0]?.valor ?? ''
      }
    })

  const fila = {
    id: uidAleatorio('rol'),
    colorId: colorInicial ?? null,
    cantidad: 1,
    metraje: metrajeRef,
    numeroRollo: '',
    precioPersonalizado: cfg?.precio !== undefined ? redondearMax5(cfg.precio) : null,
    valoresDinamicos,
    modificadoPor: responsableNombreStr || '',
    fechaModificacion: hoyISO(),
    estadoInicial: null,
  }
  fila.estadoInicial = JSON.parse(JSON.stringify(fila))
  return fila
}

export function debeMostrarColumnaMetraje(cfg, columnas = []) {
  if ((cfg?.unidadCobro || 'metro') !== 'metro') return false
  const yaExiste = (columnas || []).some((c) =>
    String(c.nombreBase || c.etiquetaInstancia || '').toLowerCase().includes('metraje')
  )
  return !yaExiste
}

export function obtenerMetrajeRollo(rol, cfg, columnas = []) {
  const colMetraje = (columnas || []).find((c) =>
    String(c.nombreBase || c.etiquetaInstancia || '').toLowerCase().includes('metraje')
  )
  if (
    colMetraje &&
    rol?.valoresDinamicos?.[colMetraje.instanciaId] !== undefined &&
    String(rol.valoresDinamicos[colMetraje.instanciaId]).trim() !== ''
  ) {
    return parseFloat(rol.valoresDinamicos[colMetraje.instanciaId]) || 0
  }
  if (rol?.metraje !== undefined && rol?.metraje !== null && String(rol.metraje).trim() !== '') {
    return parseFloat(rol.metraje) || 0
  }
  return 0
}

export function obtenerPrecioEfectivoRollo(rol, cfg) {
  const raw =
    rol?.precioPersonalizado !== null &&
      rol?.precioPersonalizado !== undefined &&
      String(rol.precioPersonalizado).trim() !== ''
      ? rol.precioPersonalizado
      : cfg?.precio ?? 0
  return redondearMax5(parseFloat(raw || 0) || 0)
}

export function calcularSubtotalRollo(rol, cfg, columnas = []) {
  const colPrecio = (columnas || []).find((c) => String(c.nombreBase || '').toLowerCase().includes('precio'))
  let precio = Number(cfg?.precio || 0)
  if (
    colPrecio &&
    rol?.valoresDinamicos?.[colPrecio.instanciaId] !== undefined &&
    String(rol.valoresDinamicos[colPrecio.instanciaId]).trim() !== ''
  ) {
    precio = Number(rol.valoresDinamicos[colPrecio.instanciaId])
  } else if (
    rol?.precioPersonalizado !== null &&
    rol?.precioPersonalizado !== undefined &&
    String(rol.precioPersonalizado).trim() !== ''
  ) {
    precio = Number(rol.precioPersonalizado)
  }
  precio = redondearMax5(precio)

  const cantidad = Number(rol?.cantidad || 1)
  let metraje = 1
  if ((cfg?.unidadCobro || 'metro') === 'metro') {
    metraje = obtenerMetrajeRollo(rol, cfg, columnas) || 0
  }
  const total = (cfg?.unidadCobro || 'metro') === 'rollo' ? cantidad * precio : cantidad * metraje * precio
  return redondearMax5(total)
}

export function calcularTotalesPedidoPorMoneda(pedido) {
  const totales = {}
  const columnas = pedido?.columnasCache || []
    ; (pedido?.configuraciones || []).forEach((cfg) => {
      const monId = cfg.monedaId ?? null
      const sub = (cfg.rollos || []).reduce((acc, rol) => acc + calcularSubtotalRollo(rol, cfg, columnas), 0)
      const prev = totales[monId] || 0
      totales[monId] = redondearMax5(prev + sub)
    })
  return totales
}

export function formatearMapaMonedas(mapaTotales, monedas = []) {
  const entries = Object.entries(mapaTotales || {}).filter(([, val]) => Number(val) > 0)
  if (entries.length === 0) return '0'
  return entries
    .map(([monId, monto]) => {
      const mon = (monedas || []).find((m) => mismoId(m.id, monId))
      return `${formatear5Decimales(monto)} ${mon?.codigo || ''}`.trim()
    })
    .join(' · ')
}

// ---------------------------------------------------------------------------
// ESTADOS DE PRESUPUESTO / PEDIDO Y HISTORIAL GIT
// ---------------------------------------------------------------------------

export const SECUENCIA_PEDIDO = ['Borrador', 'Presupuesto', 'Compra', 'Tránsito', 'Revisión', 'Almacén', 'Finalizado']
export const SECUENCIA_BOLIVIA = ['Borrador', 'Compra', 'Almacén']

export function evaluarEstadoPresupuesto(pres) {
  const peds = pres?.pedidos || []
  if (peds.length > 0 && peds.every((p) => p.estado === 'Borrador')) return 'Borrador'
  if (peds.length > 0 && peds.every((p) => p.estado === 'Finalizado' || p.estado === 'Almacén')) return 'Finalizado'
  const avanzados = ['Presupuesto', 'Compra', 'Tránsito', 'Revisión', 'Almacén', 'Finalizado']
  if (peds.length > 0 && peds.every((p) => avanzados.includes(p.estado))) return 'Presupuesto'
  return 'Borrador'
}

export function siguienteEstadoPedido(pedido) {
  const secuencia = pedido?.origenCompra === 'bolivia' ? SECUENCIA_BOLIVIA : SECUENCIA_PEDIDO
  const idx = secuencia.indexOf(pedido?.estado)
  if (idx < 0 || idx >= secuencia.length - 1) return null
  return secuencia[idx + 1]
}

export function registrarHistorial(target, entrada) {
  if (!target) return
  target.historial = Array.isArray(target.historial) ? target.historial : []
  const actor = entrada.actor || {}
  const responsable = normalizeResponsable(entrada.responsable)
  target.historial.push({
    fecha: entrada.fecha || hoyISO(),
    hora: horaActual(),
    responsable: responsable.nombre || 'Responsable no especificado',
    responsableTipo: responsable.tipo,
    responsableUsuarioId: responsable.usuarioId ?? null,
    usuarioId: actor.usuarioId ?? null,
    usuarioNombre: actor.usuarioNombre ?? '',
    de: entrada.de ?? null,
    a: entrada.a ?? null,
    observacion: entrada.observacion || '',
    cambiosGit: Array.isArray(entrada.cambiosGit) ? entrada.cambiosGit : [],
  })
}

export function diferenciasEntre(anterior, nuevo, campos = []) {
  const diffs = []
  const claves = campos.length ? campos : Object.keys(nuevo || {})
  for (const campo of claves) {
    const antes = anterior?.[campo]
    const despues = nuevo?.[campo]
    if (JSON.stringify(antes ?? null) !== JSON.stringify(despues ?? null)) {
      diffs.push({
        campo,
        antes: antes === undefined || antes === null ? '(vacío)' : String(antes),
        despues: despues === undefined || despues === null ? '(vacío)' : String(despues),
      })
    }
  }
  return diffs
}