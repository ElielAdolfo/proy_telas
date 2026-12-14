// ============================================================================
// SERVICIO GENÉRICO DE FIRESTORE (con aislamiento por entorno)
// ============================================================================
// Todas las colecciones viven bajo: environments/{envId}/{coleccion}
// Así, los datos de HELP y PROD (y de futuros entornos) nunca se mezclan,
// y las Security Rules aplican de forma uniforme.
//
// Convención de campos comunes:
//   enabled  : boolean  (habilitado / deshabilitado)
//   deleted  : boolean  (eliminación LÓGICA; el registro se conserva)
//   createdAt / updatedAt : Timestamps de servidor
// ============================================================================

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  serverTimestamp,
  query,
  where,
} from 'firebase/firestore'
import { getDbInstance } from '../../config/firebase'

const envPath = (envId, name) => `environments/${envId}/${name}`

function colRef(envId, name) {
  return collection(getDbInstance(envId), envPath(envId, name))
}

function docRef(envId, name, id) {
  return doc(getDbInstance(envId), envPath(envId, name), id)
}

/**
 * Genera un identificador único compatible con navegadores modernos y
 * WebViews/entornos donde `crypto.randomUUID` no está disponible.
 */
function generarDocId(prefijo = 'doc') {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fallback si crypto.randomUUID falla o no está expuesto
  }

  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(12)
      crypto.getRandomValues(bytes)
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
      return `${prefijo}_${Date.now().toString(36)}_${hex}`
    }
  } catch {
    // Fallback final si crypto no está disponible
  }

  return `${prefijo}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

/** Lista todos los documentos de una colección del entorno */
export async function listAll(envId, name) {
  const snap = await getDocs(colRef(envId, name))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/**
 * Lista los documentos de una colección que cumplen igualdades.
 * Ej.: listWhere(envId, 'branches', [['companyId', '=', id]])
 */
export async function listWhere(envId, name, filters = []) {
  const conds = filters.map(([field, , value]) => where(String(field), '==', value))
  const snap = await getDocs(query(colRef(envId, name), ...conds))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

/** Obtiene un documento por id (null si no existe) */
export async function getById(envId, name, id) {
  const snap = await getDoc(docRef(envId, name, id))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/** Crea un documento con id fijo (o automático si no se envía) */
export async function createDoc(envId, name, id, data) {
  const payload = {
    ...data,
    deleted: data.deleted ?? false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  if (id) {
    await setDoc(docRef(envId, name, id), payload)
    return id
  }
  const newId = generarDocId(name || 'doc')
  await setDoc(docRef(envId, name, newId), payload)
  return newId
}

/** Crea el documento SOLO si no existe (idempotente). Devuelve true si lo creó. */
export async function createIfMissing(envId, name, id, data) {
  const existing = await getDoc(docRef(envId, name, id))
  if (existing.exists()) return false
  await setDoc(docRef(envId, name, id), {
    ...data,
    deleted: data.deleted ?? false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return true
}

/** Actualiza campos de un documento */
export async function updateDocById(envId, name, id, data) {
  await updateDoc(docRef(envId, name, id), { ...data, updatedAt: serverTimestamp() })
}

/** Eliminación LÓGICA: el registro se conserva pero deja de estar disponible */
export async function logicalDelete(envId, name, id) {
  await updateDocById(envId, name, id, { deleted: true, enabled: false })
}

/** Habilitar / deshabilitar */
export async function setEnabled(envId, name, id, enabled) {
  await updateDocById(envId, name, id, { enabled })
}

/** Escribe un documento completo (para permisos: reemplaza la lista) */
export async function overwriteDoc(envId, name, id, data) {
  await setDoc(docRef(envId, name, id), { ...data, updatedAt: serverTimestamp() })
}