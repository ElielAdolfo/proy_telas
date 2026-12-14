
// ============================================================================
// SERVICIO DE TRAZABILIDAD DE STOCK — Reparación manual rollo por rollo
// ============================================================================
// Esta colección NO modifica cantidades del inventario.
// Guarda únicamente los datos descriptivos de cada rollo físico que el usuario
// verificó manualmente: número, costo de compra, fecha y responsable de ingreso.
// La clave determinista evita crear dos veces la misma ficha al reintentar.
// ============================================================================

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { getAuth } from 'firebase/auth'
import { getDbInstance } from '../../../config/firebase'
import { listAll } from '../firestoreService'

export const COL_STOCK_TRAZABILIDAD = 'stock_trazabilidad'

const envPath = (envId, collectionName) =>
  `environments/${envId}/${collectionName}`

export function idTrazabilidadRollo(inventarioId, slot) {
  return `${String(inventarioId)}__ROLLO_${String(slot).padStart(4, '0')}`
}

export async function listarStockTrazabilidad(envId, companyId) {
  const docs = await listAll(envId, COL_STOCK_TRAZABILIDAD)

  return (docs || []).filter(
    (d) =>
      !d.deleted &&
      String(d.companyId || '') === String(companyId || '')
  )
}

export async function cargarDatosReparacionStock(envId, companyId) {
  const [inventarios, traspasos, stockCentral, trazabilidad] =
    await Promise.all([
      listAll(envId, 'inventario_sucursal'),
      listAll(envId, 'traspasos'),
      listAll(envId, 'textil_stock'),
      listarStockTrazabilidad(envId, companyId),
    ])

  return {
    inventarios: (inventarios || []).filter(
      (i) =>
        !i.deleted &&
        String(i.companyId || '') === String(companyId || '') &&
        (Number(i.rollosCerrados) || 0) > 0
    ),

    traspasos: (traspasos || []).filter(
      (t) =>
        !t.deleted &&
        String(t.companyId || '') === String(companyId || '') &&
        String(t.estado || '').toUpperCase() === 'RECIBIDO'
    ),

    stockCentral: (stockCentral || []).filter(
      (s) =>
        !s.deleted &&
        String(s.companyId || '') === String(companyId || '')
    ),

    trazabilidad,
  }
}

export async function guardarTrazabilidadRollo(envId, registro) {
  if (!envId || !registro?.companyId || !registro?.inventarioId) {
    throw new Error(
      'Faltan datos de empresa o inventario para guardar el rollo.'
    )
  }

  const slot = Math.max(
    1,
    Math.floor(Number(registro.slot) || 1)
  )

  const numeroRollo = String(
    registro.numeroRollo || ''
  ).trim()

  const responsable = String(
    registro.responsableIngreso || ''
  ).trim()

  const fechaIngreso = String(
    registro.fechaIngreso || ''
  ).trim()

  const costoBaseUnitario = Number(
    registro.costoBaseUnitario
  )

  if (!numeroRollo) {
    throw new Error('Indica el número o código del rollo.')
  }

  if (!fechaIngreso) {
    throw new Error('Indica la fecha real de ingreso.')
  }

  if (!responsable) {
    throw new Error(
      'Indica quién recibió físicamente el rollo.'
    )
  }

  if (
    !Number.isFinite(costoBaseUnitario) ||
    costoBaseUnitario < 0
  ) {
    throw new Error(
      'Indica un costo base de compra válido.'
    )
  }

  const id = idTrazabilidadRollo(
    registro.inventarioId,
    slot
  )

  const db = getDbInstance(envId)

  const ref = doc(
    db,
    envPath(envId, COL_STOCK_TRAZABILIDAD),
    id
  )

  const authUser = getAuth().currentUser

  const snap = await getDoc(ref)

  const payload = {
    ...registro,
    id,
    slot,
    numeroRollo,
    fechaIngreso,
    responsableIngreso: responsable,
    costoBaseUnitario,

    estado: 'ACTIVO',
    verificadoManualmente: true,

    updatedAt: serverTimestamp(),
    actualizadoPorUid: authUser?.uid || null,
  }

  if (!snap.exists()) {
    payload.createdAt = serverTimestamp()
    payload.creadoPorUid = authUser?.uid || null
  }

  await setDoc(ref, payload, { merge: true })

  return {
    id,
    ...payload,
  }
}
