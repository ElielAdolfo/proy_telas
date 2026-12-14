// ============================================================================
// SERVICIO DE NOTIFICACIONES — CLASE NUEVA (no modifica servicios existentes)
// ============================================================================
// Colección: environments/{envId}/notificaciones
//
//   {
//     tipo: 'traspaso_enviado' | ...,
//     titulo: 'Transferencia asignada',
//     mensaje: 'Se le asignó a la sucursal "X" una transferencia desde "Y" (TRS-001-25).',
//     destinatarios: [uid, uid, ...],        // users que deben verla
//     leidoPor: { [uid]: Timestamp },
//     companyId, referenciaId, referenciaTipo, meta: {...},
//     createdBy, createdByName, createdAt, updatedAt, deleted, enabled
//   }
//
// Uso en tiempo real (campana del Header):
//   const off = suscribirseNotificaciones(envId, user.uid, (lista) => {...}, (err) => {...})
// ============================================================================

import {
  collection,
  doc,
  addDoc,
  updateDoc,
  writeBatch,
  onSnapshot,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore'
import { getDbInstance } from '../../config/firebase'
import { listAll } from './firestoreService'

export const COL_NOTIFICACIONES = 'notificaciones'

const envPath = (envId, name) => `environments/${envId}/${name}`

// Códigos de rol que SIEMPRE reciben notificaciones administrativas
const CODIGOS_ADMIN = ['ADMIN', 'SUPERADMIN']
const CODIGOS_RESPONSABLE = ['BRANCH_MANAGER']
// Heurística por nombre de rol (mismo criterio que usa TraspasosScreen)
const PATRON_RESPONSABLE =
  /(responsable|encargado|jefe\s+de\s+sucursal|gerente\s+de\s+sucursal)/i

/** Timestamp de Firestore/Date/otro → ms (0 si no se puede resolver) */
export function tiempoEnMs(t) {
  if (!t) return 0
  try {
    if (typeof t.toMillis === 'function') return t.toMillis()
    if (t instanceof Date) return t.getTime()
    if (typeof t === 'number') return t
    if (typeof t === 'string') return Date.parse(t) || 0
    if (t.seconds != null) return t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6)
  } catch {
    /* ignore */
  }
  return 0
}

/**
 * Resuelve los uids de los destinatarios de notificaciones administrativas:
 * TODOS los usuarios con rol de RESPONSABLE DE SUCURSAL y TODOS los
 * ADMINISTRADORES (admin / superadmin) de la empresa indicada.
 *
 * Usa el modelo jerárquico (userRoles) y, como respaldo, el modelo legado
 * (assignments). Nunca lanza: devuelve [] si algo falla.
 */
export async function resolverDestinatariosAdministracion(envId, companyId) {
  try {
    // 1. Catálogo de roles: identificar ids de roles admin / responsable
    const idsAdmin = new Set(['role_admin', 'role_superadmin'])
    const idsResponsable = new Set(['role_branch_manager'])

    const roles = await listAll(envId, 'roles')
    for (const r of roles) {
      if (!r || r.deleted || r.enabled === false) continue
      const code = String(r.code || '').toUpperCase()
      const nombre = String(r.name || '')
      if (CODIGOS_ADMIN.includes(code)) idsAdmin.add(r.id)
      else if (CODIGOS_RESPONSABLE.includes(code) || PATRON_RESPONSABLE.test(nombre)) {
        idsResponsable.add(r.id)
      }
    }

    const esDestinatario = (roleId) =>
      idsAdmin.has(roleId) || idsResponsable.has(roleId)

    const destinatarios = new Set()

    // 2. Modelo jerárquico: userRoles { userId, companyId, branchId, roleId }
    const userRoles = await listAll(envId, 'userRoles')
    for (const ur of userRoles) {
      if (!ur || ur.deleted || ur.enabled === false) continue
      if (companyId && String(ur.companyId) !== String(companyId)) continue
      if (esDestinatario(ur.roleId)) destinatarios.add(String(ur.userId))
    }

    // 3. Respaldo modelo legado: assignments { userId, companyId, roleId }
    if (destinatarios.size === 0) {
      const assignments = await listAll(envId, 'assignments')
      for (const a of assignments) {
        if (!a || a.deleted || a.enabled === false) continue
        if (companyId && String(a.companyId) !== String(companyId)) continue
        if (esDestinatario(a.roleId)) destinatarios.add(String(a.userId))
      }
    }

    return [...destinatarios]
  } catch (error) {
    console.warn('[notificaciones] No se pudieron resolver destinatarios:', error?.message)
    return []
  }
}

/**
 * Crea una notificación. Devuelve el id del documento (o null si falla).
 * Nunca lanza para no interrumpir el flujo de negocio que la origina.
 */
export async function crearNotificacion(envId, p = {}) {
  try {
    const destinatarios = Array.isArray(p.destinatarios) ? p.destinatarios.filter(Boolean) : []
    if (destinatarios.length === 0) return null

    const db = getDbInstance(envId)
    const ref = await addDoc(collection(db, envPath(envId, COL_NOTIFICACIONES)), {
      tipo: String(p.tipo || 'general'),
      titulo: String(p.titulo || 'Notificación'),
      mensaje: String(p.mensaje || ''),
      destinatarios,
      leidoPor: {},
      companyId: p.companyId ?? null,
      referenciaId: p.referenciaId ?? null,
      referenciaTipo: p.referenciaTipo ?? null,
      meta: p.meta || {},
      createdBy: p.createdBy ?? null,
      createdByName: p.createdByName ?? '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      deleted: false,
      enabled: true,
    })
    return ref.id
  } catch (error) {
    console.warn('[notificaciones] No se pudo crear la notificación:', error?.message)
    return null
  }
}

/**
 * NOTIFICACIÓN DE TRASPASO ENVIADO (requerimiento del usuario).
 * Se le avisa a todos los responsables de sucursal y administradores:
 *   "Se le asignó a la sucursal X una transferencia desde Y (código)".
 * Fire-and-forget: nunca rompe el envío del traspaso.
 */
export async function notificarTraspasoEnviado(envId, { companyId, traspaso, actor } = {}) {
  try {
    if (!envId || !traspaso) return null

    const destinoNombre =
      traspaso.destinoNombre || (traspaso.destinoTipo === 'central' ? 'Almacén Central' : 'sucursal destino')
    const origenNombre =
      traspaso.origenNombre || (traspaso.origenTipo === 'central' ? 'Almacén Central' : 'sucursal de origen')
    const codigo = traspaso.codigo || ''

    const destinatarios = await resolverDestinatariosAdministracion(envId, companyId)
    if (destinatarios.length === 0) return null

    return crearNotificacion(envId, {
      tipo: 'traspaso_enviado',
      titulo: 'Transferencia asignada',
      mensaje: `Se le asignó a la sucursal "${destinoNombre}" una transferencia desde "${origenNombre}"${
        codigo ? ` (${codigo})` : ''
      }.`,
      destinatarios,
      companyId: companyId ?? traspaso.companyId ?? null,
      referenciaId: traspaso.id ?? null,
      referenciaTipo: 'traspaso',
      meta: {
        traspasoCodigo: codigo,
        codigoTrans: traspaso.codigoTrans || '',
        sucursalDestinoId: traspaso.destinoId ?? null,
        sucursalDestinoNombre: destinoNombre,
        sucursalOrigenId: traspaso.origenId ?? null,
        sucursalOrigenNombre: origenNombre,
        estado: 'EN_TRANSITO',
      },
      createdBy: actor?.usuarioId ?? null,
      createdByName: actor?.usuarioNombre ?? '',
    })
  } catch (error) {
    console.warn('[notificaciones] Error notificando traspaso:', error?.message)
    return null
  }
}

/**
 * Suscripción en TIEMPO REAL a las notificaciones del usuario.
 * Devuelve función para cancelar la suscripción. Con cache offline de
 * Firestore sigue funcionando sin conexión (datos en cache).
 */
export function suscribirseNotificaciones(envId, uid, onDatos, onError) {
  try {
    const db = getDbInstance(envId)
    const q = query(
      collection(db, envPath(envId, COL_NOTIFICACIONES)),
      where('destinatarios', 'array-contains', String(uid)),
      limit(50)
    )
    return onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((n) => !n.deleted && n.enabled !== false)
          .sort((a, b) => tiempoEnMs(b.createdAt) - tiempoEnMs(a.createdAt))
        onDatos?.(items)
      },
      (error) => {
        // Silencioso en offline/cache: la UI ya muestra el último estado
        onError?.(error)
      }
    )
  } catch (error) {
    onError?.(error)
    return () => {}
  }
}

/** Marca UNA notificación como leída para el usuario indicado */
export async function marcarNotificacionLeida(envId, notificacionId, uid) {
  try {
    const db = getDbInstance(envId)
    await updateDoc(doc(db, envPath(envId, COL_NOTIFICACIONES), String(notificacionId)), {
      [`leidoPor.${uid}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    return true
  } catch (error) {
    console.warn('[notificaciones] No se pudo marcar como leída:', error?.message)
    return false
  }
}

/** Marca TODAS las notificaciones recibidas como leídas (lote) */
export async function marcarTodasNotificacionesLeidas(envId, uid, notificaciones = []) {
  try {
    const pendientes = notificaciones.filter((n) => !n.leidoPor?.[uid])
    if (pendientes.length === 0) return true

    const db = getDbInstance(envId)
    const batch = writeBatch(db)
    for (const n of pendientes) {
      batch.update(doc(db, envPath(envId, COL_NOTIFICACIONES), String(n.id)), {
        [`leidoPor.${uid}`]: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    }
    await batch.commit()
    return true
  } catch (error) {
    console.warn('[notificaciones] No se pudo marcar todo como leído:', error?.message)
    return false
  }
}

/** Cuenta las notificaciones NO leídas por el usuario */
export function contarNoLeidas(notificaciones = [], uid) {
  return notificaciones.filter((n) => !n.leidoPor?.[String(uid)]).length
}
