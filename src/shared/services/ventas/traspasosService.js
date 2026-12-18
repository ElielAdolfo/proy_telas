// ============================================================================
// SERVICIO DE TRASPASOS DE INVENTARIO — Módulo Ventas (Fuente: textil_stock)
// ============================================================================

import {
  doc,
  serverTimestamp,
  runTransaction,
  increment,
  collection,
  getDocs,
  query,
  where,
} from 'firebase/firestore'
import { getDbInstance } from '../../../config/firebase'
import { listAll } from '../firestoreService'
import { fechaOperativaISO, horaOperativa, redondearMetros, formatMetros } from './arqueo'
import { notificarTraspasoEnviado } from '../notificacionesService'
import { registrarAccionOffline, ejecutarOEncolar } from '../sistemaOfflineService'

export const COL_TRASPASOS = 'traspasos'
export const COL_TEXTIL_STOCK = 'textil_stock'
export const COL_TRASPASO_LOCKS = 'textil_traspaso_locks'

export const ESTADO_TRASPASO = {
  PENDIENTE_ENVIO: 'PENDIENTE_ENVIO',
  EN_TRANSITO: 'EN_TRANSITO',
  RECIBIDO: 'RECIBIDO',
  DEVUELTO: 'DEVUELTO',
}

export const SECUENCIA_TRASPASO = ['PENDIENTE_ENVIO', 'EN_TRANSITO', 'RECIBIDO']

export const ETIQUETA_ESTADO_TRASPASO = {
  PENDIENTE_ENVIO: 'Pendiente de envío',
  EN_TRANSITO: 'En tránsito',
  RECIBIDO: 'Recibido',
  DEVUELTO: 'Devuelto a origen',
}

const envPath = (envId, name) => `environments/${envId}/${name}`

function redondearMoneda(val) {
  const n = Number(val) || 0
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function idCortoTx(id) {
  return `#${String(id || '').slice(0, 6)}`
}

function resolverCodigoTiendaItem(item = {}, origenDoc = {}) {
  const codigoTiendaRaw = String(
    item?.codigoTienda ?? origenDoc?.codigoTienda ?? ''
  )
    .trim()
    .toUpperCase()

  let numero =
    item?.codigoTiendaNumero !== undefined &&
    item?.codigoTiendaNumero !== null &&
    String(item.codigoTiendaNumero).trim() !== ''
      ? Number(item.codigoTiendaNumero)
      : origenDoc?.codigoTiendaNumero !== undefined &&
          origenDoc?.codigoTiendaNumero !== null &&
          String(origenDoc.codigoTiendaNumero).trim() !== ''
        ? Number(origenDoc.codigoTiendaNumero)
        : null

  if ((!Number.isFinite(numero) || numero <= 0) && codigoTiendaRaw) {
    const m = codigoTiendaRaw.match(/(\d+)\s*$/)
    if (m) numero = Number(m[1])
  }

  const codigoTienda = codigoTiendaRaw || null
  const codigoTiendaNumero = Number.isFinite(numero) && numero > 0 ? Math.floor(numero) : null

  return { codigoTienda, codigoTiendaNumero }
}

export function esRolloAbiertoStock(docStock = {}) {
  const estado = String(docStock?.estadoRollo || docStock?.tipoRollo || docStock?.estado || '').toUpperCase()
  if (
    docStock?.esRolloAbierto === true ||
    docStock?.rolloAbierto === true ||
    estado.includes('ABIERTO') ||
    estado === 'OPEN'
  ) {
    return true
  }
  const metInicial = Number(docStock?.metrajeInicial)
  const metActual = Number(
    docStock?.metrajeActual ?? docStock?.metrosRestantes ?? docStock?.metrajeDisponible
  )
  const metRollo = Number(docStock?.metrajePorRollo)
  if (Number.isFinite(metInicial) && Number.isFinite(metActual) && metActual < metInicial - 0.0001) {
    return true
  }
  if (
    Number.isFinite(metActual) &&
    Number.isFinite(metRollo) &&
    metRollo > 0 &&
    metActual < metRollo - 0.0001
  ) {
    return true
  }
  return false
}

export function metrajeDisponibleStock(docStock = {}) {
  const candidatos = [
    docStock?.metrajeActual,
    docStock?.metrosRestantes,
    docStock?.metrajeDisponible,
    docStock?.metrajePorRollo,
    docStock?.metrajeInicial,
    docStock?.metraje,
  ]
  for (const c of candidatos) {
    if (c !== null && c !== undefined && c !== '') {
      const n = Number(c)
      if (Number.isFinite(n) && n >= 0) return redondearMetros(n)
    }
  }
  return 0
}

export function anioCortoDeFecha(fechaIso = '') {
  const matchIso = String(fechaIso || fechaOperativaISO() || '').match(/^(\d{4})/)
  const yearFull = matchIso ? matchIso[1] : String(new Date().getFullYear())
  return yearFull.slice(-2)
}

export function formatearCodigoTraspaso(numero, anio = null) {
  const num = Math.max(1, Math.floor(Number(numero) || 1))
  const anioStr = String(anio ?? anioCortoDeFecha()).replace(/\D/g, '')
  const anio2 = anioStr.length >= 2 ? anioStr.slice(-2) : anioStr.padStart(2, '0')
  const nroStr = num < 1000 ? String(num).padStart(3, '0') : String(num)
  return `TRS-${nroStr}-${anio2}`
}

export function parsearCodigoTraspaso(codigo = '') {
  const limpio = String(codigo || '').trim().toUpperCase()

  const mNuevo = limpio.match(/^TRS-(\d+)-(\d{2})$/)
  if (mNuevo) {
    const numero = Number(mNuevo[1]) || 0
    const anio2 = mNuevo[2]
    const yearFull = String(2000 + Number(anio2))
    return { numero, anio2, yearFull }
  }

  const mViejo = limpio.match(/^TRS-(\d{4})-(\d+)$/)
  if (mViejo) {
    const yearFull = mViejo[1]
    const anio2 = yearFull.slice(-2)
    const numero = Number(mViejo[2]) || 0
    return { numero, anio2, yearFull }
  }

  return null
}

export function formatearCodigoTransStock(codigoTraspaso, traspasoId = '') {
  const base = String(codigoTraspaso || '').trim()
  if (/^TRANS_00/i.test(base)) {
    return base.toUpperCase()
  }
  const parsed = parsearCodigoTraspaso(base)
  if (parsed && parsed.numero > 0) {
    return `TRANS_00${parsed.numero}`
  }
  const matchTrs = base.match(/(\d+)/)
  if (matchTrs) {
    const num = Number(matchTrs[1]) || 1
    return `TRANS_00${num}`
  }
  const fallbackNum = String(traspasoId || '1').replace(/\D/g, '').slice(-2) || '1'
  return `TRANS_00${fallbackNum}`
}

export function obtenerUbicacionStockCentral(docStock = {}) {
  const ub =
    docStock?.destinoUbicacion && typeof docStock.destinoUbicacion === 'object'
      ? docStock.destinoUbicacion
      : docStock?.ubicacion && typeof docStock.ubicacion === 'object'
      ? docStock.ubicacion
      : null

  const rawId =
    ub?.rawId ??
    ub?.id ??
    docStock?.destinoUbicacionId ??
    docStock?.ubicacionId ??
    docStock?.branchId ??
    docStock?.sucursalId ??
    null

  const tipoRaw = String(
    ub?.tipo ?? docStock?.destinoUbicacionTipo ?? docStock?.ubicacionTipo ?? ''
  ).toLowerCase()

  const nombreRaw = String(
    ub?.nombre ??
      ub?.etiqueta ??
      docStock?.destinoUbicacionNombre ??
      docStock?.ubicacionNombre ??
      docStock?.branchNombre ??
      docStock?.sucursalNombre ??
      ''
  ).trim()

  if (!rawId || tipoRaw === 'central' || String(rawId).toLowerCase() === 'central') {
    return {
      id: 'central',
      tipo: 'central',
      nombre: nombreRaw || 'Almacén Central',
      etiqueta: ub?.etiqueta || nombreRaw || 'Almacén Central',
    }
  }

  return {
    id: String(rawId),
    tipo: tipoRaw === 'warehouse' || tipoRaw === 'almacen' ? 'almacen' : 'sucursal',
    nombre: nombreRaw || `Ubicación ${String(rawId).slice(0, 6)}`,
    etiqueta: ub?.etiqueta || nombreRaw || `Ubicación ${String(rawId).slice(0, 6)}`,
  }
}

export function esStockBloqueadoEnTransito(s = {}) {
  return (
    Boolean(s?.bloqueadoEnTransito) ||
    String(s?.estadoTraspaso || '').toUpperCase() === ESTADO_TRASPASO.EN_TRANSITO ||
    String(s?.estado || '').toUpperCase() === ESTADO_TRASPASO.EN_TRANSITO
  )
}

function claveCerradoDeItem(item, origenTipo, origenId) {
  if (item?.origenStockId) {
    return `stock:${String(item.origenStockId)}`
  }
  return [
    String(origenTipo || ''),
    String(origenId ?? ''),
    String(item?.proveedorId ?? ''),
    String(item?.telaId ?? ''),
    String(item?.colorId ?? ''),
    Number(item?.metrajePorRollo) || 0,
  ].join('|')
}

export function calcularComprometidosPendientes(
  traspasos = [],
  companyId,
  origenTipo,
  origenId,
  excluirTraspasoId = null
) {
  const cerradosPorClave = {}
  const abiertosIds = new Set()

  for (const t of traspasos || []) {
    if (!t || t.deleted) continue
    if (String(t.companyId) !== String(companyId)) continue
    if (String(t.estado || '').toUpperCase() !== ESTADO_TRASPASO.PENDIENTE_ENVIO) continue
    if (excluirTraspasoId && String(t.id) === String(excluirTraspasoId)) continue
    if (String(t.origenTipo) !== String(origenTipo) || String(t.origenId) !== String(origenId)) {
      continue
    }

    for (const item of t.items || []) {
      if (!item) continue
      if (item.tipo === 'ROLLO_CERRADO') {
        const k = claveCerradoDeItem(item, origenTipo, origenId)
        cerradosPorClave[k] = (cerradosPorClave[k] || 0) + (Number(item.cantidadRollos) || 0)
      } else if (item.tipo === 'ROLLO_ABIERTO') {
        const refId = item.rolloAbiertoId || item.origenStockId
        if (refId) abiertosIds.add(String(refId))
      }
    }
  }

  return { cerradosPorClave, abiertosIds }
}

function validarBaseTraspaso(
  items = [],
  origenId,
  origenTipo,
  destinoId,
  destinoTipo,
  permitirRollosAbiertos = false
) {
  const limpios = (items || []).filter(Boolean)
  if (limpios.length === 0) {
    throw new Error('Agregue al menos un ítem del Stock actual al traspaso.')
  }
  const conAbiertos = limpios.filter((i) => i.tipo === 'ROLLO_ABIERTO')
  if (conAbiertos.length > 0 && !permitirRollosAbiertos) {
    throw new Error(
      'Habilite la opción de traspasar rollos abiertos si desea incluir rollos abiertos en este traspaso.'
    )
  }
  for (const i of conAbiertos) {
    if (!i.motivoExcepcion || String(i.motivoExcepcion).trim().length < 5) {
      throw new Error(
        'El traspaso de rollos ABIERTOS exige un motivo de excepción (mínimo 5 caracteres).'
      )
    }
    if (!(Number(i.metraje) > 0)) {
      throw new Error('El rollo abierto seleccionado debe tener metraje mayor a 0.')
    }
  }
  if (!origenId || !destinoId) {
    throw new Error('Debe seleccionar el origen y el destino del traspaso.')
  }
  if (String(origenId) === String(destinoId) && origenTipo === destinoTipo) {
    throw new Error('El origen y el destino no pueden ser la misma ubicación.')
  }
  return limpios.map((i) => ({
    ...i,
    codigoTienda: i.codigoTienda ? String(i.codigoTienda).trim().toUpperCase() : null,
    codigoTiendaNumero:
      i.codigoTiendaNumero !== undefined && i.codigoTiendaNumero !== null
        ? Number(i.codigoTiendaNumero) || null
        : null,
    motivoExcepcion:
      i.tipo === 'ROLLO_ABIERTO' ? String(i.motivoExcepcion).trim() : null,
  }))
}

async function validarStockDisponibleEnTx(
  db,
  tx,
  { envId, companyId, origenTipo, origenId, items, excluirTraspasoId = null }
) {
  const qPendientes = query(
    collection(db, envPath(envId, COL_TRASPASOS)),
    where('companyId', '==', companyId),
    where('estado', '==', ESTADO_TRASPASO.PENDIENTE_ENVIO)
  )
  const snapPendientes = await getDocs(qPendientes)
  const pendientesDocs = snapPendientes.docs.map((d) => ({ id: d.id, ...d.data() }))
  const { cerradosPorClave } = calcularComprometidosPendientes(
    pendientesDocs,
    companyId,
    origenTipo,
    origenId,
    excluirTraspasoId
  )

  const solicitadosPorStock = new Map()
  for (const item of items) {
    const stockId = String(item?.origenStockId || '').trim()
    if (!stockId) {
      throw new Error(
        `El ítem "${item.telaNombre || 'rollo'}" no tiene referencia válida en Stock actual (textil_stock).`
      )
    }
    const prev = solicitadosPorStock.get(stockId) || { cantidad: 0, item }
    prev.cantidad += Number(item.cantidadRollos) || 1
    solicitadosPorStock.set(stockId, prev)
  }

  const lecturas = []
  for (const [stockId, info] of solicitadosPorStock.entries()) {
    const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), stockId)
    const lRef = doc(db, envPath(envId, COL_TRASPASO_LOCKS), `${companyId}__${stockId}`)
    const [sSnap, lSnap] = await Promise.all([tx.get(sRef), tx.get(lRef)])
    lecturas.push({ stockId, info, sRef, lRef, sSnap, lSnap })
  }

  for (const { info, sSnap, lSnap } of lecturas) {
    const { cantidad: cantSolicitada, item } = info
    const labelRollo =
      item.codigoTienda ||
      item.numeroRollo ||
      `${item.telaNombre || 'Rollo'} · ${item.colorNombre || ''}`

    if (lSnap.exists()) {
      const lockData = lSnap.data() || {}
      if (lockData.activo && lockData.traspasoId && lockData.traspasoId !== excluirTraspasoId) {
        throw new Error(
          `El rollo "${labelRollo}" ya ha sido enviado a tránsito en el traspaso ${
            lockData.traspasoCodigo || idCortoTx(lockData.traspasoId)
          } y no se puede enviar por ese motivo.`
        )
      }
    }

    if (!sSnap.exists()) {
      throw new Error(`El rollo "${labelRollo}" ya no existe en Stock actual.`)
    }

    const sData = sSnap.data() || {}
    if (sData.deleted || sData.enabled === false) {
      throw new Error(`El rollo "${labelRollo}" no está habilitado en Stock actual.`)
    }

    if (esStockBloqueadoEnTransito(sData)) {
      throw new Error(
        `El rollo "${labelRollo}" está bloqueado En tránsito (${
          sData.traspasoCodigoEnTransito || 'envío activo'
        }) y no se puede vender ni usar para otro traspaso.`
      )
    }

    const stockFisico = Number(sData.cantidadRollos) || 0
    const k = claveCerradoDeItem({ ...item, origenStockId: sSnap.id }, origenTipo, origenId)
    const comprometido = Number(cerradosPorClave[k]) || 0
    const disponibleReal = Math.max(0, stockFisico - comprometido)

    if (cantSolicitada < 1 || cantSolicitada > disponibleReal) {
      throw new Error(
        `Stock insuficiente en Stock actual para "${labelRollo}": hay ${stockFisico} rollo(s) físico(s) y ${comprometido} en otros traspasos pendientes (${disponibleReal} disponible(s); solicitó ${cantSolicitada}).`
      )
    }
  }
}

export function siguienteCodigoTraspaso(envId, companyId, fechaIso = null) {
  return resolverCodigoTraspaso(envId, companyId, fechaIso)
}

async function resolverCodigoTraspaso(envId, companyId, fechaIso = null) {
  const traspasos = await listAll(envId, COL_TRASPASOS)
  const anio2Objetivo = anioCortoDeFecha(fechaIso)
  const yearFullObjetivo = `20${anio2Objetivo}`

  const usados = traspasos
    .filter((t) => !t?.deleted && String(t.companyId) === String(companyId))
    .map((t) => parsearCodigoTraspaso(t.codigo))
    .filter(
      (parsed) =>
        parsed &&
        parsed.numero > 0 &&
        (parsed.anio2 === anio2Objetivo || parsed.yearFull === yearFullObjetivo)
    )
    .map((parsed) => parsed.numero)

  const sig = (usados.length ? Math.max(...usados) : 0) + 1
  return formatearCodigoTraspaso(sig, anio2Objetivo)
}

export function parsearCorrelativoAjuste(correlativo = '') {
  const limpio = String(correlativo || '').trim().toUpperCase()
  const mNuevo = limpio.match(/^AJT-(\d+)-(\d{2})$/)
  if (mNuevo) {
    return {
      numero: Number(mNuevo[1]) || 0,
      anio2: mNuevo[2],
      yearFull: String(2000 + Number(mNuevo[2])),
    }
  }
  const mViejo = limpio.match(/^AJT-(\d{4})-(\d+)$/)
  if (mViejo) {
    return {
      numero: Number(mViejo[2]) || 0,
      anio2: mViejo[1].slice(-2),
      yearFull: mViejo[1],
    }
  }
  return null
}

async function resolverSiguienteCorrelativoAjuste(envId, companyId, traspasosCache = null) {
  const traspasos = traspasosCache || (await listAll(envId, COL_TRASPASOS))
  const anio2Objetivo = anioCortoDeFecha()
  const yearFullObjetivo = `20${anio2Objetivo}`
  let maxNum = 0

  for (const t of traspasos || []) {
    if (String(t?.companyId) !== String(companyId)) continue
    for (const aj of t?.ajustes || []) {
      const parsed = parsearCorrelativoAjuste(aj?.correlativo)
      if (
        parsed &&
        parsed.numero > 0 &&
        (parsed.anio2 === anio2Objetivo || parsed.yearFull === yearFullObjetivo) &&
        parsed.numero > maxNum
      ) {
        maxNum = parsed.numero
      }
    }
  }

  const num = maxNum + 1
  const nroStr = num < 1000 ? String(num).padStart(3, '0') : String(num)
  return `AJT-${nroStr}-${anio2Objetivo}`
}

export async function listarStockCentral(envId, companyId, ubicacionId = null) {
  const docs = await listAll(envId, COL_TEXTIL_STOCK)
  const target = ubicacionId ? String(ubicacionId).trim().toLowerCase() : null

  return docs
    .filter(
      (s) =>
        !s.deleted &&
        s.enabled !== false &&
        String(s.companyId) === String(companyId) &&
        (Number(s.cantidadRollos) || 0) > 0 &&
        !esStockBloqueadoEnTransito(s)
    )
    .map((s) => {
      const destId = s?.ubicacionDestinoId ?? s?.destinoUbicacion?.rawId ?? s?.destinoUbicacion?.id
      const ub = destId
        ? {
            id: String(destId),
            tipo: String(destId).toLowerCase() === 'central' ? 'central' : 'sucursal',
            nombre:
              s?.sucursalDestino ||
              s?.destinoUbicacion?.nombre ||
              s?.destinoTraspasoNombre ||
              `Ubicación ${String(destId).slice(0, 6)}`,
            etiqueta:
              s?.sucursalDestino ||
              s?.destinoUbicacion?.etiqueta ||
              s?.destinoUbicacion?.nombre ||
              '',
          }
        : obtenerUbicacionStockCentral(s)

      const esAbierto = esRolloAbiertoStock(s)
      const metrajeDisp = metrajeDisponibleStock(s)
      return {
        ...s,
        rollosDisponibles: Number(s.cantidadRollos) || 0,
        esRolloAbierto: esAbierto,
        metrajeDisponible: metrajeDisp,
        ubicacionId: ub.id,
        ubicacionTipo: ub.tipo,
        ubicacionNombre: ub.nombre,
        ubicacionEtiqueta: ub.etiqueta,
      }
    })
    .filter((s) => {
      if (!target) return true
      return String(s.ubicacionId || '').trim().toLowerCase() === target
    })
}

export async function listarTraspasos(envId, companyId, estado = null) {
  const docs = await listAll(envId, COL_TRASPASOS)
  return docs
    .filter(
      (t) =>
        !t.deleted &&
        String(t.companyId) === String(companyId) &&
        (estado ? t.estado === estado : true)
    )
    .sort((a, b) => {
      const pa = parsearCodigoTraspaso(a.codigo)
      const pb = parsearCodigoTraspaso(b.codigo)
      if (pa && pb) {
        if (pa.yearFull !== pb.yearFull) return pb.yearFull.localeCompare(pa.yearFull)
        return pb.numero - pa.numero
      }
      return String(b.codigo || '').localeCompare(String(a.codigo || ''), 'es', { numeric: true })
    })
}

async function crearTraspasoEjecutar(envId, p) {
  const permitirAbiertos = Boolean(p.permitirRollosAbiertos)
  const itemsNormalizados = validarBaseTraspaso(
    p.items,
    p.origenId,
    p.origenTipo,
    p.destinoId,
    p.destinoTipo,
    permitirAbiertos
  )

  const codigo = await resolverCodigoTraspaso(envId, p.companyId, p.fechaIso)
  const db = getDbInstance(envId)
  const nuevaRef = doc(collection(db, envPath(envId, COL_TRASPASOS)))

  await runTransaction(db, async (tx) => {
    await validarStockDisponibleEnTx(db, tx, {
      envId,
      companyId: p.companyId,
      origenTipo: p.origenTipo,
      origenId: p.origenId,
      items: itemsNormalizados,
      excluirTraspasoId: null,
    })

    tx.set(nuevaRef, {
      codigo,
      companyId: p.companyId,
      origenTipo: p.origenTipo,
      origenId: p.origenId,
      origenNombre: p.origenNombre || '',
      destinoTipo: p.destinoTipo,
      destinoId: p.destinoId,
      destinoNombre: p.destinoNombre || '',
      permitirRollosAbiertos: permitirAbiertos,
      creadoPor: p.creadoPor || null,
      responsable: p.responsable || null,
      estado: ESTADO_TRASPASO.PENDIENTE_ENVIO,
      items: itemsNormalizados,
      envio: null,
      recepcion: null,
      devolucion: null,
      ajustes: [],
      historial: [
        {
          de: null,
          a: ESTADO_TRASPASO.PENDIENTE_ENVIO,
          fecha: fechaOperativaISO(),
          hora: horaOperativa(),
          usuarioId: p.actor?.usuarioId ?? null,
          usuarioNombre: p.actor?.usuarioNombre ?? '',
          responsable: p.responsable?.nombre || '',
          observacion: 'Traspaso creado (pendiente de envío)',
        },
      ],
      createdBy: p.actor,
      createdAt: serverTimestamp(),
      deleted: false,
      enabled: true,
    })
  })

  return nuevaRef.id
}

async function actualizarTraspasoEjecutar(envId, traspasoId, p) {
  if (!traspasoId) throw new Error('Falta el identificador del traspaso.')
  const permitirAbiertos = Boolean(p.permitirRollosAbiertos)
  const itemsNormalizados = validarBaseTraspaso(
    p.items,
    p.origenId,
    p.origenTipo,
    p.destinoId,
    p.destinoTipo,
    permitirAbiertos
  )

  const db = getDbInstance(envId)
  await runTransaction(db, async (tx) => {
    const tRef = doc(db, envPath(envId, COL_TRASPASOS), traspasoId)
    const tSnap = await tx.get(tRef)
    if (!tSnap.exists()) throw new Error('El traspaso no existe.')
    const actual = tSnap.data() || {}
    if (actual.deleted) throw new Error('El traspaso fue eliminado.')
    if (actual.estado !== ESTADO_TRASPASO.PENDIENTE_ENVIO) {
      throw new Error('Solo se pueden editar traspasos en estado PENDIENTE_ENVIO.')
    }

    await validarStockDisponibleEnTx(db, tx, {
      envId,
      companyId: actual.companyId || p.companyId,
      origenTipo: p.origenTipo,
      origenId: p.origenId,
      items: itemsNormalizados,
      excluirTraspasoId: traspasoId,
    })

    tx.update(tRef, {
      origenTipo: p.origenTipo,
      origenId: p.origenId,
      origenNombre: p.origenNombre || '',
      destinoTipo: p.destinoTipo,
      destinoId: p.destinoId,
      destinoNombre: p.destinoNombre || '',
      permitirRollosAbiertos: permitirAbiertos,
      responsable: p.responsable ?? actual.responsable ?? null,
      items: itemsNormalizados,
      updatedBy: p.actor || null,
      updatedAt: serverTimestamp(),
      historial: [
        ...(actual.historial || []),
        {
          de: ESTADO_TRASPASO.PENDIENTE_ENVIO,
          a: ESTADO_TRASPASO.PENDIENTE_ENVIO,
          fecha: fechaOperativaISO(),
          hora: horaOperativa(),
          usuarioId: p.actor?.usuarioId ?? null,
          usuarioNombre: p.actor?.usuarioNombre ?? '',
          observacion: 'Traspaso editado antes de envío',
        },
      ],
    })
  })
}

async function eliminarTraspasoEjecutar(envId, traspasoId, actor = null) {
  if (!traspasoId) throw new Error('Falta el identificador del traspaso.')
  const db = getDbInstance(envId)
  await runTransaction(db, async (tx) => {
    const tRef = doc(db, envPath(envId, COL_TRASPASOS), traspasoId)
    const tSnap = await tx.get(tRef)
    if (!tSnap.exists()) throw new Error('El traspaso no existe.')
    const actual = tSnap.data() || {}
    if (actual.estado !== ESTADO_TRASPASO.PENDIENTE_ENVIO) {
      throw new Error('Solo se pueden eliminar traspasos en estado PENDIENTE_ENVIO.')
    }

    tx.update(tRef, {
      deleted: true,
      enabled: false,
      deletedBy: actor || null,
      deletedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      historial: [
        ...(actual.historial || []),
        {
          de: ESTADO_TRASPASO.PENDIENTE_ENVIO,
          a: 'ELIMINADO',
          fecha: fechaOperativaISO(),
          hora: horaOperativa(),
          usuarioId: actor?.usuarioId ?? null,
          usuarioNombre: actor?.usuarioNombre ?? '',
          observacion: 'Traspaso pendiente eliminado antes de enviar',
        },
      ],
    })
  })
}

async function enviarTraspasoEjecutar(envId, traspaso, actor) {
  if (traspaso.estado !== ESTADO_TRASPASO.PENDIENTE_ENVIO) {
    throw new Error('Solo se pueden enviar traspasos en estado PENDIENTE_ENVIO.')
  }
  const db = getDbInstance(envId)
  const codigoTrans = formatearCodigoTransStock(traspaso.codigo, traspaso.id)

  await runTransaction(db, async (tx) => {
    const tRef = doc(db, envPath(envId, COL_TRASPASOS), traspaso.id)
    const tSnap = await tx.get(tRef)
    if (!tSnap.exists() || tSnap.data().deleted) {
      throw new Error('El traspaso no existe o fue eliminado.')
    }
    const tActual = tSnap.data() || {}
    if (tActual.estado !== ESTADO_TRASPASO.PENDIENTE_ENVIO) {
      throw new Error('El traspaso ya fue enviado, recibido o devuelto.')
    }

    const items = Array.isArray(tActual.items) ? tActual.items : traspaso.items || []
    if (items.length === 0) {
      throw new Error('El traspaso no tiene ítems para enviar.')
    }

    const lecturas = []
    for (const item of items) {
      const stockId = String(item?.origenStockId || '').trim()
      if (!stockId) {
        throw new Error(
          `El ítem "${item.telaNombre || 'rollo'}" no tiene documento en Stock actual para descontar.`
        )
      }
      const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), stockId)
      const lRef = doc(db, envPath(envId, COL_TRASPASO_LOCKS), `${tActual.companyId}__${stockId}`)
      const [sSnap, lSnap] = await Promise.all([tx.get(sRef), tx.get(lRef)])
      lecturas.push({ stockId, item, sRef, lRef, sSnap, lSnap })
    }

    const planesActualizacion = []

    for (const { stockId, item, sRef, lRef, sSnap, lSnap } of lecturas) {
      const labelRollo =
        item.codigoTienda ||
        item.numeroRollo ||
        `${item.telaNombre || 'Rollo'} · ${item.colorNombre || ''}`

      if (lSnap.exists()) {
        const lockData = lSnap.data() || {}
        if (lockData.activo && lockData.traspasoId !== traspaso.id) {
          throw new Error(
            `El rollo "${labelRollo}" ya ha sido enviado a tránsito en el traspaso ${
              lockData.traspasoCodigo || idCortoTx(lockData.traspasoId)
            } y no se puede enviar por ese motivo.`
          )
        }
      }

      if (!sSnap.exists()) {
        throw new Error(`El rollo "${labelRollo}" ya no existe en Stock actual.`)
      }

      const sData = sSnap.data() || {}
      if (sData.deleted || sData.enabled === false) {
        throw new Error(`El rollo "${labelRollo}" no está activo en Stock actual.`)
      }

      if (esStockBloqueadoEnTransito(sData)) {
        throw new Error(
          `El rollo "${labelRollo}" ya ha sido enviado a tránsito (${
            sData.traspasoCodigoEnTransito || 'otro envío'
          }) y no se puede enviar por ese motivo.`
        )
      }

      const disponibles = Number(sData.cantidadRollos) || 0
      const cantEnviar = Number(item.cantidadRollos) || 1
      if (cantEnviar < 1 || cantEnviar > disponibles) {
        throw new Error(
          `Stock insuficiente en origen para "${labelRollo}" (disponible: ${disponibles}, solicitado: ${cantEnviar}).`
        )
      }

      const nuevaCantidad = Math.max(0, disponibles - cantEnviar)
      planesActualizacion.push({
        stockId,
        item,
        sRef,
        lRef,
        sData,
        cantEnviar,
        nuevaCantidad,
      })
    }

    const fecha = fechaOperativaISO()
    const hora = horaOperativa()

    for (const p of planesActualizacion) {
      const historialPrevio = Array.isArray(p.sData.historialTrazabilidad)
        ? p.sData.historialTrazabilidad
        : []
      const { codigoTienda, codigoTiendaNumero } = resolverCodigoTiendaItem(p.item, p.sData)

      tx.set(p.lRef, {
        companyId: tActual.companyId,
        stockDocId: p.stockId,
        traspasoId: traspaso.id,
        traspasoCodigo: tActual.codigo || traspaso.codigo || '',
        codigoTrans,
        codigoTienda,
        codigoTiendaNumero,
        origenId: tActual.origenId || '',
        origenNombre: tActual.origenNombre || '',
        destinoId: tActual.destinoId || '',
        destinoNombre: tActual.destinoNombre || '',
        cantidadBloqueada: p.cantEnviar,
        activo: true,
        bloqueadoFecha: fecha,
        bloqueadoHora: hora,
        bloqueadoPor: actor?.usuarioNombre || '',
        bloqueadoAt: serverTimestamp(),
      })

      tx.update(p.sRef, {
        cantidadRollos: p.nuevaCantidad,
        estadoTraspaso: p.nuevaCantidad === 0 ? ESTADO_TRASPASO.EN_TRANSITO : 'DISPONIBLE',
        bloqueadoEnTransito: p.nuevaCantidad === 0,
        traspasoIdEnTransito: p.nuevaCantidad === 0 ? traspaso.id : null,
        traspasoCodigoEnTransito: p.nuevaCantidad === 0 ? codigoTrans : null,
        historialTrazabilidad: [
          ...historialPrevio,
          {
            tipo: 'TRASPASO_EN_TRANSITO',
            traspasoId: traspaso.id,
            traspasoCodigo: tActual.codigo || traspaso.codigo || '',
            codigoTrans,
            codigoTienda,
            cantidadMovida: p.cantEnviar,
            cantidadRestante: p.nuevaCantidad,
            origenNombre: tActual.origenNombre || '',
            destinoNombre: tActual.destinoNombre || '',
            usuarioNombre: actor?.usuarioNombre || '',
            fecha,
            hora,
          },
        ],
        updatedAt: serverTimestamp(),
      })
    }

    tx.update(tRef, {
      estado: ESTADO_TRASPASO.EN_TRANSITO,
      codigoTrans,
      envio: {
        fecha,
        hora,
        usuarioId: actor?.usuarioId ?? null,
        usuarioNombre: actor?.usuarioNombre ?? '',
      },
      updatedAt: serverTimestamp(),
      historial: [
        ...(tActual.historial || []),
        {
          de: ESTADO_TRASPASO.PENDIENTE_ENVIO,
          a: ESTADO_TRASPASO.EN_TRANSITO,
          fecha,
          hora,
          usuarioId: actor?.usuarioId ?? null,
          usuarioNombre: actor?.usuarioNombre ?? '',
          observacion: `Envío realizado (${codigoTrans}): stock descontado y bloqueado en tránsito`,
        },
      ],
    })
  })

  try {
    notificarTraspasoEnviado(envId, { companyId: traspaso.companyId, traspaso, actor })
  } catch {
    /* la notificación es opcional */
  }
}

async function recibirTraspasoEjecutar(
  envId,
  traspaso,
  { cantidadesCerradas = {}, validacionesAbiertos = {}, gastoTransporte = 0, observacionRecepcion = '' } = {},
  actor
) {
  if (traspaso.estado !== ESTADO_TRASPASO.EN_TRANSITO) {
    throw new Error('Solo se pueden recibir traspasos en estado EN_TRANSITO.')
  }

  const montoTransporte = redondearMoneda(Number(gastoTransporte) || 0)
  if (montoTransporte < 0) {
    throw new Error('El gasto de transporte/pasaje no puede ser negativo.')
  }

  const listaItems = traspaso.items || []

  for (let idx = 0; idx < listaItems.length; idx += 1) {
    const item = listaItems[idx]
    if (item.tipo === 'ROLLO_ABIERTO') {
      const claveAbierto = item.rolloAbiertoId || `idx_${idx}`
      const val =
        validacionesAbiertos[claveAbierto] !== undefined
          ? validacionesAbiertos[claveAbierto]
          : validacionesAbiertos[item.rolloAbiertoId]
      if (val === undefined || val === null || val === '' || Number.isNaN(Number(val)) || Number(val) < 0) {
        throw new Error(
          `Debe validar el metraje físico recibido del rollo abierto ${
            item.origenNumeroRollo || item.telaNombre || claveAbierto
          }.`
        )
      }
    }
  }

  let totalRollosRecibidos = 0
  let totalMetrosRecibidos = 0

  listaItems.forEach((item, idx) => {
    if (item.tipo === 'ROLLO_CERRADO') {
      const raw = cantidadesCerradas[idx]
      const cantRec =
        raw === undefined || raw === null || raw === ''
          ? Number(item.cantidadRollos) || 0
          : Math.max(0, Math.floor(Number(raw) || 0))
      totalRollosRecibidos += cantRec
      totalMetrosRecibidos = redondearMetros(
        totalMetrosRecibidos + cantRec * (Number(item.metrajePorRollo) || 0)
      )
    } else {
      const claveAbierto = item.rolloAbiertoId || `idx_${idx}`
      const val =
        validacionesAbiertos[claveAbierto] !== undefined
          ? validacionesAbiertos[claveAbierto]
          : validacionesAbiertos[item.rolloAbiertoId]
      const metRec = redondearMetros(Number(val))
      totalRollosRecibidos += 1
      totalMetrosRecibidos = redondearMetros(totalMetrosRecibidos + metRec)
    }
  })

  if (totalRollosRecibidos <= 0) {
    throw new Error('Debe recibir al menos 1 rollo para confirmar la recepción.')
  }

  const costoTransportePorRollo =
    totalRollosRecibidos > 0 ? redondearMoneda(montoTransporte / totalRollosRecibidos) : 0
  const costoTransportePorMetro =
    totalMetrosRecibidos > 0 ? redondearMoneda(montoTransporte / totalMetrosRecibidos) : 0

  const db = getDbInstance(envId)
  const codigoTrans = formatearCodigoTransStock(traspaso.codigo || traspaso.codigoTrans, traspaso.id)

  const stockOrigenMap = new Map()
  for (const item of listaItems) {
    const stockId = String(item?.origenStockId || '').trim()
    if (stockId && !stockOrigenMap.has(stockId)) {
      const snap = await getDocs(
        query(collection(db, envPath(envId, COL_TEXTIL_STOCK)), where('__name__', '==', stockId))
      )
      if (!snap.empty) {
        stockOrigenMap.set(stockId, { id: snap.docs[0].id, ...snap.docs[0].data() })
      }
    }
  }

  await runTransaction(db, async (tx) => {
    const tRef = doc(db, envPath(envId, COL_TRASPASOS), traspaso.id)
    const tSnap = await tx.get(tRef)
    if (!tSnap.exists()) throw new Error('El traspaso no existe.')
    const tActual = tSnap.data() || {}
    if (tActual.estado !== ESTADO_TRASPASO.EN_TRANSITO) {
      throw new Error('El traspaso ya fue recibido o devuelto.')
    }

    const recepcionCerrados = []
    const recepcionValidaciones = []
    const fecha = fechaOperativaISO()
    const hora = horaOperativa()
    const recepcionInfo = {
      fecha,
      hora,
      codigoTrans,
      usuarioId: actor?.usuarioId ?? null,
      usuarioNombre: actor?.usuarioNombre ?? '',
      observacion: String(observacionRecepcion || '').trim(),
    }

    for (let idx = 0; idx < listaItems.length; idx++) {
      const item = listaItems[idx]
      const stockId = String(item?.origenStockId || '').trim()
      const origenDoc = stockOrigenMap.get(stockId) || {}
      const { codigoTienda, codigoTiendaNumero } = resolverCodigoTiendaItem(item, origenDoc)
      const codigoColorProveedor = String(
        item?.codigoColorProveedor ?? origenDoc?.codigoColorProveedor ?? ''
      ).trim()

      if (stockId) {
        const lRef = doc(db, envPath(envId, COL_TRASPASO_LOCKS), `${tActual.companyId}__${stockId}`)
        tx.set(
          lRef,
          {
            activo: false,
            recibidoEn: serverTimestamp(),
            recibidoPor: actor?.usuarioNombre || '',
            codigoTrans,
          },
          { merge: true }
        )
      }

      if (item.tipo === 'ROLLO_CERRADO') {
        const raw = cantidadesCerradas[idx]
        const cantDeclarada = Number(item.cantidadRollos) || 0
        const cantRecibida =
          raw === undefined || raw === null || raw === ''
            ? cantDeclarada
            : Math.max(0, Math.floor(Number(raw) || 0))
        const diferenciaRollos = cantRecibida - cantDeclarada
        const metrajePorRollo =
          Number(item.metrajePorRollo) || Number(origenDoc.metrajePorRollo) || 0
        const metrosRecibidos = redondearMetros(cantRecibida * metrajePorRollo)
        const transporteItem = redondearMoneda(costoTransportePorRollo * cantRecibida)
        const costoBaseUnit = redondearMoneda(
          Number(item.costoUnitario) ||
            Number(item.costoPorRollo) ||
            Number(origenDoc.costoTelaBase) ||
            0
        )
        const costoBaseItem = redondearMoneda(costoBaseUnit * cantRecibida)

        if (cantRecibida > 0) {
          const historialPrevio = Array.isArray(origenDoc.historialTrazabilidad)
            ? origenDoc.historialTrazabilidad
            : []

          for (let u = 0; u < cantRecibida; u += 1) {
            const nuevoStockRef = doc(collection(db, envPath(envId, COL_TEXTIL_STOCK)))
            const codigoUnidad =
              cantRecibida === 1 && codigoTienda
                ? codigoTienda
                : u === 0 && codigoTienda && cantDeclarada === 1
                  ? codigoTienda
                  : null
            const numeroUnidad =
              codigoUnidad && codigoTiendaNumero ? codigoTiendaNumero : null

            tx.set(nuevoStockRef, {
              companyId: tActual.companyId,
              codigoEnvio: codigoTrans,
              codigoTrans,
              traspasoId: traspaso.id,
              traspasoCodigo: tActual.codigo || traspaso.codigo || '',
              origenTraspasoId: stockId || null,
              origenTraspasoNombre: tActual.origenNombre || '',
              destinoTraspasoNombre: tActual.destinoNombre || '',
              envioTraspaso: tActual.envio || null,
              recepcionTraspaso: recepcionInfo,
              pedidoCodigo: codigoTrans,
              pedidoId: traspaso.id || null,
              presupuestoId: origenDoc.presupuestoId ?? null,
              presupuestoCodigo: codigoTrans,
              sucursalDestino: tActual.destinoNombre || '',
              destinoUbicacion: {
                id: String(tActual.destinoId || ''),
                rawId: String(tActual.destinoId || ''),
                col: 'branches',
                tipo: tActual.destinoTipo || 'branch',
                tipoLabel: 'Sucursal',
                nombre: tActual.destinoNombre || '',
                etiqueta: tActual.destinoNombre || '',
              },
              ubicacionDestinoId: String(tActual.destinoId || ''),
              ubicacionDestinoTipo: tActual.destinoTipo || 'branch',
              proveedorId: item.proveedorId ?? origenDoc.proveedorId ?? null,
              proveedorNombre: item.proveedorNombre || origenDoc.proveedorNombre || '',
              telaId: item.telaId ?? origenDoc.telaId ?? null,
              telaNombre: item.telaNombre || origenDoc.telaNombre || '',
              configuracion: item.configuracion || origenDoc.configuracion || '',
              colorId: item.colorId ?? origenDoc.colorId ?? null,
              colorNombre: item.colorNombre || origenDoc.colorNombre || '',
              colorHex: item.colorHex || origenDoc.colorHex || '#cbd5e1',
              codigoColorProveedor: codigoColorProveedor || null,
              codigoTienda: codigoUnidad,
              codigoTiendaNumero: numeroUnidad,
              numeroRollo: codigoUnidad || `R-${u + 1}`,
              cantidadRollos: 1,
              esRolloAbierto: false,
              estadoRollo: 'CERRADO',
              metrajePorRollo,
              monedaId: item.monedaId ?? origenDoc.monedaId ?? null,
              costoTelaBase: costoBaseUnit,
              costoPilotero: redondearMoneda(Number(origenDoc.costoPilotero) || 0),
              gastosAdicionalesBs: costoTransportePorRollo,
              costoFinalTotal: redondearMoneda(costoBaseUnit + costoTransportePorRollo),
              estadoTraspaso: 'RECIBIDO_DISPONIBLE',
              bloqueadoEnTransito: false,
              observacion: `${codigoTrans} · Traspaso ${tActual.codigo || ''} (${
                tActual.origenNombre || 'origen'
              } → ${tActual.destinoNombre || 'destino'})`,
              historialTrazabilidad: [
                ...historialPrevio,
                {
                  tipo: 'TRASPASO_RECIBIDO',
                  codigoTrans,
                  codigoTienda: codigoUnidad,
                  traspasoId: traspaso.id,
                  traspasoCodigo: tActual.codigo || traspaso.codigo || '',
                  origenNombre: tActual.origenNombre || '',
                  destinoNombre: tActual.destinoNombre || '',
                  usuarioNombre: actor?.usuarioNombre || '',
                  fecha,
                  hora,
                },
              ],
              responsable: {
                usuarioId: actor?.usuarioId ?? null,
                nombre: actor?.usuarioNombre || 'Recepción traspaso',
              },
              fechaIngreso: fecha,
              horaIngreso: hora,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              deleted: false,
              enabled: true,
            })
          }
        }

        recepcionCerrados.push({
          index: idx,
          codigoTrans,
          codigoTienda,
          codigoTiendaNumero,
          codigoColorProveedor,
          proveedorId: item.proveedorId || '',
          proveedorNombre: item.proveedorNombre || '',
          telaId: item.telaId || '',
          telaNombre: item.telaNombre || '',
          colorId: item.colorId || '',
          colorNombre: item.colorNombre || '',
          cantidadDeclarada: cantDeclarada,
          cantidadRecibida: cantRecibida,
          diferenciaRollos,
          metrajePorRollo,
          metrosRecibidos,
          transporteItem,
          costoTransportePorRollo,
          costoBaseItem,
          costoTotalConTransporte: redondearMoneda(costoBaseItem + transporteItem),
        })
      } else {
        const claveAbierto = item.rolloAbiertoId || `idx_${idx}`
        const val =
          validacionesAbiertos[claveAbierto] !== undefined
            ? validacionesAbiertos[claveAbierto]
            : validacionesAbiertos[item.rolloAbiertoId]
        const metrajeRecibido = redondearMetros(Number(val))
        const declarado = redondearMetros(Number(item.metraje))
        const diferencia = redondearMetros(metrajeRecibido - declarado)
        const transporteItem = costoTransportePorRollo

        recepcionValidaciones.push({
          rolloAbiertoId: claveAbierto,
          origenNumeroRollo: item.origenNumeroRollo || '',
          codigoTienda,
          codigoTiendaNumero,
          metrajeDeclarado: declarado,
          metrajeRecibido,
          diferencia,
          transporteItem,
          ok: Math.abs(diferencia) <= 0.01,
        })

        const historialPrevio = Array.isArray(origenDoc.historialTrazabilidad)
          ? origenDoc.historialTrazabilidad
          : []

        const nuevoStockAbiertoRef = doc(collection(db, envPath(envId, COL_TEXTIL_STOCK)))
        tx.set(nuevoStockAbiertoRef, {
          companyId: tActual.companyId,
          codigoEnvio: codigoTrans,
          codigoTrans,
          traspasoId: traspaso.id,
          traspasoCodigo: tActual.codigo || traspaso.codigo || '',
          origenTraspasoId: stockId || null,
          origenTraspasoNombre: tActual.origenNombre || '',
          destinoTraspasoNombre: tActual.destinoNombre || '',
          envioTraspaso: tActual.envio || null,
          recepcionTraspaso: recepcionInfo,
          pedidoCodigo: codigoTrans,
          presupuestoCodigo: codigoTrans,
          sucursalDestino: tActual.destinoNombre || '',
          destinoUbicacion: {
            id: String(tActual.destinoId || ''),
            rawId: String(tActual.destinoId || ''),
            col: 'branches',
            tipo: tActual.destinoTipo || 'branch',
            tipoLabel: 'Sucursal',
            nombre: tActual.destinoNombre || '',
            etiqueta: tActual.destinoNombre || '',
          },
          ubicacionDestinoId: String(tActual.destinoId || ''),
          ubicacionDestinoTipo: tActual.destinoTipo || 'branch',
          proveedorId: item.proveedorId ?? origenDoc.proveedorId ?? null,
          proveedorNombre: item.proveedorNombre || origenDoc.proveedorNombre || '',
          telaId: item.telaId ?? origenDoc.telaId ?? null,
          telaNombre: item.telaNombre || origenDoc.telaNombre || '',
          colorId: item.colorId ?? origenDoc.colorId ?? null,
          colorNombre: item.colorNombre || origenDoc.colorNombre || '',
          colorHex: item.colorHex || origenDoc.colorHex || '#cbd5e1',
          codigoColorProveedor: codigoColorProveedor || null,
          codigoTienda,
          codigoTiendaNumero,
          numeroRollo: codigoTienda || item.origenNumeroRollo || 'ABIERTO-1',
          cantidadRollos: 1,
          esRolloAbierto: true,
          rolloAbierto: true,
          estadoRollo: 'ABIERTO',
          metrajePorRollo: metrajeRecibido,
          metrajeActual: metrajeRecibido,
          monedaId: item.monedaId ?? origenDoc.monedaId ?? null,
          gastosAdicionalesBs: transporteItem,
          estadoTraspaso: 'RECIBIDO_DISPONIBLE',
          bloqueadoEnTransito: false,
          historialTrazabilidad: [
            ...historialPrevio,
            {
              tipo: 'TRASPASO_RECIBIDO',
              codigoTrans,
              codigoTienda,
              traspasoId: traspaso.id,
              traspasoCodigo: tActual.codigo || traspaso.codigo || '',
              origenNombre: tActual.origenNombre || '',
              destinoNombre: tActual.destinoNombre || '',
              usuarioNombre: actor?.usuarioNombre || '',
              fecha,
              hora,
            },
          ],
          responsable: {
            usuarioId: actor?.usuarioId ?? null,
            nombre: actor?.usuarioNombre || 'Recepción traspaso',
          },
          fechaIngreso: fecha,
          horaIngreso: hora,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          deleted: false,
          enabled: true,
        })
      }
    }

    const obsLimpia = String(observacionRecepcion || '').trim()

    tx.update(tRef, {
      estado: ESTADO_TRASPASO.RECIBIDO,
      codigoTrans,
      recepcion: {
        ...recepcionInfo,
        cerrados: recepcionCerrados,
        validaciones: recepcionValidaciones,
        totalRollosRecibidos,
        totalMetrosRecibidos,
        transporte: {
          montoTotal: montoTransporte,
          prorrateoPorRollo: costoTransportePorRollo,
          prorrateoPorMetro: costoTransportePorMetro,
        },
      },
      updatedAt: serverTimestamp(),
      historial: [
        ...(tActual.historial || []),
        {
          de: ESTADO_TRASPASO.EN_TRANSITO,
          a: ESTADO_TRASPASO.RECIBIDO,
          fecha,
          hora,
          usuarioId: actor?.usuarioId ?? null,
          usuarioNombre: actor?.usuarioNombre ?? '',
          observacion: `Recepción confirmada (${codigoTrans} · ${totalRollosRecibidos} rollo(s) · ${formatMetros(
            totalMetrosRecibidos
          )} m${
            montoTransporte > 0
              ? ` · transporte Bs ${montoTransporte.toFixed(2)} (${costoTransportePorRollo.toFixed(2)}/rollo)`
              : ''
          }${obsLimpia ? ` · ${obsLimpia}` : ''})`,
        },
      ],
    })
  })
}

async function crearAjusteTraspasoEjecutar(
  envId,
  traspaso,
  {
    itemIndex = 0,
    nuevaCantidadRollos,
    nuevoMetraje,
    motivo = '',
    aplicarStock = true,
    deltaOrigenRollos = 0,
    deltaDestinoRollos = 0,
  } = {},
  actor
) {
  if (!traspaso?.id) {
    throw new Error('Debe seleccionar un traspaso para registrar el ajuste.')
  }

  const motivoLimpio = String(motivo || '').trim()
  if (motivoLimpio.length < 4) {
    throw new Error('Ingrese el motivo o detalle del ajuste (mínimo 4 caracteres).')
  }

  const listaItems = traspaso.items || []
  const idx = Math.max(0, Math.min(Number(itemIndex) || 0, Math.max(0, listaItems.length - 1)))
  const item = listaItems[idx] || {}
  const { codigoTienda, codigoTiendaNumero } = resolverCodigoTiendaItem(item, {})
  const codigoColorProveedor = String(item?.codigoColorProveedor || '').trim()

  const cantidadAnterior = Number(item.cantidadRollos) || 0
  const cantidadNueva =
    nuevaCantidadRollos !== undefined && nuevaCantidadRollos !== ''
      ? Math.max(0, Math.floor(Number(nuevaCantidadRollos) || 0))
      : cantidadAnterior

  const metrajePorRollo = Number(item.metrajePorRollo) || 0
  const metrosAnteriores = redondearMetros(
    item.tipo === 'ROLLO_ABIERTO'
      ? Number(item.metraje) || 0
      : cantidadAnterior * metrajePorRollo
  )
  const metrosNuevos = redondearMetros(
    nuevoMetraje !== undefined && nuevoMetraje !== ''
      ? Number(nuevoMetraje) || 0
      : item.tipo === 'ROLLO_ABIERTO'
      ? Number(item.metraje) || 0
      : cantidadNueva * metrajePorRollo
  )

  const deltaRollos = cantidadNueva - cantidadAnterior
  const deltaMetros = redondearMetros(metrosNuevos - metrosAnteriores)
  const dOrigen = Number(deltaOrigenRollos) || 0
  const dDestino = Number(deltaDestinoRollos) || 0

  const correlativo = await resolverSiguienteCorrelativoAjuste(envId, traspaso.companyId)
  const db = getDbInstance(envId)

  await runTransaction(db, async (tx) => {
    const tRef = doc(db, envPath(envId, COL_TRASPASOS), traspaso.id)
    const tSnap = await tx.get(tRef)
    if (!tSnap.exists()) throw new Error('El traspaso enlazado no existe.')
    const actual = tSnap.data() || {}

    if (aplicarStock && dOrigen !== 0 && item.origenStockId) {
      const origStockRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), item.origenStockId)
      const origSnap = await tx.get(origStockRef)
      if (origSnap.exists()) {
        const dispOrig = Number(origSnap.data()?.cantidadRollos) || 0
        if (dispOrig + dOrigen < 0) {
          throw new Error(
            `Stock insuficiente en ${actual.origenNombre || 'origen'} para descontar ${Math.abs(
              dOrigen
            )} rollo(s) (disponible: ${dispOrig}).`
          )
        }
        tx.update(origStockRef, {
          cantidadRollos: increment(dOrigen),
          updatedAt: serverTimestamp(),
        })
      }
    }

    if (aplicarStock && dDestino !== 0 && actual.destinoId && item.telaId && item.colorId) {
      if (dDestino > 0) {
        const codigoTrans = formatearCodigoTransStock(actual.codigo || traspaso.codigo, traspaso.id)
        for (let u = 0; u < dDestino; u += 1) {
          const destStockRef = doc(collection(db, envPath(envId, COL_TEXTIL_STOCK)))
          const codUnidad = dDestino === 1 && codigoTienda ? codigoTienda : null
          const numUnidad = codUnidad && codigoTiendaNumero ? codigoTiendaNumero : null
          tx.set(destStockRef, {
            companyId: actual.companyId,
            codigoEnvio: codigoTrans,
            codigoTrans,
            traspasoId: traspaso.id,
            traspasoCodigo: actual.codigo || traspaso.codigo || '',
            pedidoCodigo: correlativo,
            presupuestoCodigo: `Ajuste ${correlativo}`,
            sucursalDestino: actual.destinoNombre || '',
            destinoUbicacion: {
              id: String(actual.destinoId || ''),
              rawId: String(actual.destinoId || ''),
              col: 'branches',
              tipo: actual.destinoTipo || 'branch',
              tipoLabel: 'Sucursal',
              nombre: actual.destinoNombre || '',
              etiqueta: actual.destinoNombre || '',
            },
            ubicacionDestinoId: String(actual.destinoId || ''),
            ubicacionDestinoTipo: actual.destinoTipo || 'branch',
            proveedorId: item.proveedorId ?? null,
            proveedorNombre: item.proveedorNombre || '',
            telaId: item.telaId ?? null,
            telaNombre: item.telaNombre || '',
            colorId: item.colorId ?? null,
            colorNombre: item.colorNombre || '',
            colorHex: item.colorHex || '#cbd5e1',
            codigoColorProveedor: codigoColorProveedor || null,
            codigoTienda: codUnidad,
            codigoTiendaNumero: numUnidad,
            numeroRollo: codUnidad || `AJT-${u + 1}`,
            cantidadRollos: 1,
            metrajePorRollo,
            bloqueadoEnTransito: false,
            responsable: {
              usuarioId: actor?.usuarioId ?? null,
              nombre: actor?.usuarioNombre || 'Ajuste traspaso',
            },
            fechaIngreso: fechaOperativaISO(),
            horaIngreso: horaOperativa(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            deleted: false,
            enabled: true,
          })
        }
      }
    }

    const fecha = fechaOperativaISO()
    const hora = horaOperativa()
    const usuarioNombre = String(actor?.usuarioNombre || '').trim() || 'Usuario'

    const nuevoAjuste = {
      correlativo,
      traspasoId: actual.id || traspaso.id,
      traspasoCodigo: actual.codigo || traspaso.codigo || '',
      itemIndex: idx,
      telaNombre: item.telaNombre || '',
      colorNombre: item.colorNombre || '',
      proveedorNombre: item.proveedorNombre || '',
      codigoTienda,
      cantidadAnterior,
      cantidadNueva,
      deltaRollos,
      metrosAnteriores,
      metrosNuevos,
      deltaMetros,
      aplicarStock: Boolean(aplicarStock),
      deltaOrigenRollos: dOrigen,
      deltaDestinoRollos: dDestino,
      motivo: motivoLimpio,
      fecha,
      hora,
      usuarioId: actor?.usuarioId ?? null,
      usuarioNombre,
    }

    tx.update(tRef, {
      ajustes: [...(actual.ajustes || []), nuevoAjuste],
      updatedAt: serverTimestamp(),
      historial: [
        ...(actual.historial || []),
        {
          de: actual.estado,
          a: actual.estado,
          fecha,
          hora,
          usuarioId: actor?.usuarioId ?? null,
          usuarioNombre,
          observacion: `Ajuste ${correlativo} enlazado a ${actual.codigo || traspaso.codigo}: ${
            item.telaNombre || 'Ítem'
          } ${cantidadAnterior} → ${cantidadNueva} rollo(s) (${formatMetros(
            metrosAnteriores
          )} m → ${formatMetros(metrosNuevos)} m) · Motivo: ${motivoLimpio}`,
        },
      ],
    })
  })

  return correlativo
}

async function devolverTraspasoEnTransitoEjecutar(envId, traspaso, motivo, actor) {
  if (traspaso.estado !== ESTADO_TRASPASO.EN_TRANSITO) {
    throw new Error('Solo se pueden devolver traspasos que se encuentren EN_TRANSITO.')
  }
  const motivoLimpio = String(motivo || '').trim()
  if (motivoLimpio.length < 5) {
    throw new Error('Debe indicar el motivo de la devolución (mínimo 5 caracteres).')
  }
  const usuarioNombre = String(actor?.usuarioNombre || '').trim()
  const usuarioId = actor?.usuarioId ?? null
  if (!usuarioNombre && !usuarioId) {
    throw new Error('No se pudo identificar al usuario que realiza la devolución.')
  }

  const db = getDbInstance(envId)

  await runTransaction(db, async (tx) => {
    const tRef = doc(db, envPath(envId, COL_TRASPASOS), traspaso.id)
    const tSnap = await tx.get(tRef)
    if (!tSnap.exists()) throw new Error('El traspaso no existe.')
    const actual = tSnap.data() || {}
    if (actual.estado !== ESTADO_TRASPASO.EN_TRANSITO) {
      throw new Error('El traspaso ya fue recibido o devuelto anteriormente.')
    }

    const fecha = fechaOperativaISO()
    const hora = horaOperativa()
    const quienTexto = usuarioNombre || `ID ${usuarioId}`

    for (const item of actual.items || []) {
      const stockId = String(item?.origenStockId || '').trim()
      if (!stockId) continue

      const lRef = doc(db, envPath(envId, COL_TRASPASO_LOCKS), `${actual.companyId}__${stockId}`)
      tx.set(
        lRef,
        {
          activo: false,
          devueltoEn: serverTimestamp(),
          devueltoPor: quienTexto,
          motivoDevolucion: motivoLimpio,
        },
        { merge: true }
      )

      const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), stockId)
      const sSnap = await tx.get(sRef)
      if (sSnap.exists()) {
        const sData = sSnap.data() || {}
        const histPrevio = Array.isArray(sData.historialTrazabilidad)
          ? sData.historialTrazabilidad
          : []
        const cantDevuelta = Number(item.cantidadRollos) || 0

        tx.update(sRef, {
          cantidadRollos: increment(cantDevuelta),
          estadoTraspaso: 'DISPONIBLE',
          bloqueadoEnTransito: false,
          traspasoIdEnTransito: null,
          traspasoCodigoEnTransito: null,
          historialTrazabilidad: [
            ...histPrevio,
            {
              tipo: 'TRASPASO_DEVUELTO',
              traspasoId: traspaso.id,
              traspasoCodigo: actual.codigo || traspaso.codigo || '',
              codigoTienda: item?.codigoTienda || sData?.codigoTienda || null,
              cantidadDevuelta,
              motivo: motivoLimpio,
              usuarioNombre: quienTexto,
              fecha,
              hora,
            },
          ],
          updatedAt: serverTimestamp(),
        })
      }
    }

    tx.update(tRef, {
      estado: ESTADO_TRASPASO.DEVUELTO,
      devolucion: {
        motivo: motivoLimpio,
        fecha,
        hora,
        usuarioId,
        usuarioNombre: quienTexto,
        sucursalOrigenId: actual.origenId || null,
        sucursalOrigenNombre: actual.origenNombre || '',
      },
      updatedAt: serverTimestamp(),
      historial: [
        ...(actual.historial || []),
        {
          de: ESTADO_TRASPASO.EN_TRANSITO,
          a: ESTADO_TRASPASO.DEVUELTO,
          fecha,
          hora,
          usuarioId,
          usuarioNombre: quienTexto,
          motivo: motivoLimpio,
          observacion: `Devuelto a ${actual.origenNombre || 'origen'} por ${quienTexto} — Motivo: ${motivoLimpio}`,
        },
      ],
    })
  })
}

export const rechazarTraspaso = devolverTraspasoEnTransito

export async function crearTraspaso(envId, p) {
  const res = await ejecutarOEncolar(envId, 'traspasos.crearTraspaso', [envId, p], {
    etiqueta: 'El traspaso',
  })
  return res.resultado
}

export async function actualizarTraspaso(envId, traspasoId, p) {
  const res = await ejecutarOEncolar(
    envId,
    'traspasos.actualizarTraspaso',
    [envId, traspasoId, p],
    { etiqueta: 'La edición del traspaso' }
  )
  return res.resultado
}

export async function eliminarTraspaso(envId, traspasoId, actor = null) {
  const res = await ejecutarOEncolar(
    envId,
    'traspasos.eliminarTraspaso',
    [envId, traspasoId, actor],
    { etiqueta: 'La eliminación del traspaso' }
  )
  return res.resultado
}

export async function enviarTraspaso(envId, traspaso, actor) {
  const res = await ejecutarOEncolar(envId, 'traspasos.enviarTraspaso', [envId, traspaso, actor], {
    etiqueta: 'El envío del traspaso',
  })
  return res.resultado
}

export async function recibirTraspaso(envId, traspaso, opciones, actor) {
  const res = await ejecutarOEncolar(
    envId,
    'traspasos.recibirTraspaso',
    [envId, traspaso, opciones, actor],
    { etiqueta: 'La recepción del traspaso' }
  )
  return res.resultado
}

export async function crearAjusteTraspaso(envId, traspaso, opciones, actor) {
  const res = await ejecutarOEncolar(
    envId,
    'traspasos.crearAjusteTraspaso',
    [envId, traspaso, opciones, actor],
    { etiqueta: 'El ajuste del traspaso' }
  )
  return res.resultado
}

export async function devolverTraspasoEnTransito(envId, traspaso, motivo, actor) {
  const res = await ejecutarOEncolar(
    envId,
    'traspasos.devolverTraspasoEnTransito',
    [envId, traspaso, motivo, actor],
    { etiqueta: 'La devolución del traspaso' }
  )
  return res.resultado
}

registrarAccionOffline('traspasos.crearTraspaso', crearTraspasoEjecutar)
registrarAccionOffline('traspasos.actualizarTraspaso', actualizarTraspasoEjecutar)
registrarAccionOffline('traspasos.eliminarTraspaso', eliminarTraspasoEjecutar)
registrarAccionOffline('traspasos.enviarTraspaso', enviarTraspasoEjecutar)
registrarAccionOffline('traspasos.recibirTraspaso', recibirTraspasoEjecutar)
registrarAccionOffline('traspasos.crearAjusteTraspaso', crearAjusteTraspasoEjecutar)
registrarAccionOffline('traspasos.devolverTraspasoEnTransito', devolverTraspasoEnTransitoEjecutar)