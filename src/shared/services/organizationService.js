// ============================================================================
// SERVICIO DE ORGANIZACIÓN (modelo v1.2.0 — Usuario → Empresa → Sucursal → Rol)
// ============================================================================
// Colecciones gestionadas (todas bajo environments/{envId}/…):
//
//   companies/{id}          Empresas del entorno.
//   branches/{id}           Sucursales (código único dentro de su empresa).
//   warehouses/{id}         Almacenes (pertenecen a una empresa y, opcionalmente,
//                           a una sucursal de la misma empresa).
//   memberships/{id}        Membresía: usuario ↔ empresa con roles de empresa.
//   assignments/{id}        Asignación de rol con alcance de sucursal o almacén
//                           (con fecha de inicio y vencimiento opcional).
//   invitations/{id}        Invitaciones de usuarios a una empresa.
//   locationPermissions/{id} Permiso de rol con alcance de ubicación:
//                           id = `lp_{tipo}_{ubicacionId}_{roleCode}`.
//   userCompanies/{id}      Asignación jerárquica v1.2.0: usuario ↔ empresa
//                           { userId, companyId, order, isDefault, enabled }.
//   userBranches/{id}       Asignación jerárquica v1.2.0: usuario ↔ sucursal
//                           { userId, companyId, branchId, order, isDefault, enabled }.
//   userRoles/{id}          Asignación jerárquica v1.2.0: usuario ↔ rol en una
//                           sucursal { userId, companyId, branchId, roleId, order,
//                           isDefault, enabled }.
//
// Reglas de negocio implementadas (documentadas en los requerimientos):
//   - Los códigos son únicos dentro de su empresa (EMP/SUC/ALM).
//   - No se puede eliminar una empresa con sucursales o almacenes activos.
//   - No se puede eliminar una sucursal con almacenes activos.
//   - Las asignaciones vencidas no otorgan autorización (se evalúan en tiempo
//     real y pueden depurarse con pruneExpiredAssignments).
//   - Aceptar una invitación NO convierte a nadie en Administrador: crea la
//     membresía con el rol Consulta; los roles se asignan luego con permiso.
//   - Los permisos de una ubicación solo afectan a esa ubicación.
// ============================================================================

import { getDoc, doc } from 'firebase/firestore'
import { getDbInstance } from '../../config/firebase'
import {
  listAll,
  listWhere,
  getById,
  createDoc,
  updateDocById,
  logicalDelete,
  setEnabled,
  overwriteDoc,
} from './firestoreService'

const path = (envId, ...parts) => ['environments', envId, ...parts].join('/')

// ---------------------------------------------------------------------------
// UTILIDADES
// ---------------------------------------------------------------------------

/** ¿Una fecha de vencimiento ya pasó? (null/'' = sin vencimiento) */
export function isExpired(expiryDate) {
  if (!expiryDate) return false
  try {
    const d = typeof expiryDate?.toDate === 'function' ? expiryDate.toDate() : new Date(expiryDate)
    return d.getTime() < Date.now()
  } catch {
    return false
  }
}

/** Convierte un valor de fecha de input a Timestamp de Firestore (o null) */
export function toTimestampOrNull(value) {
  if (!value) return null
  try {
    const d = new Date(`${value}T23:59:59`)
    return Number.isNaN(d.getTime()) ? null : d
  } catch {
    return null
  }
}

/** Siguiente código secuencial de una colección según prefijo y empresa */
export async function nextCode(envId, collectionName, prefix, companyId, companyFilterField = 'companyId') {
  const all = await listAll(envId, collectionName)
  const relevant = companyId ? all.filter((x) => x[companyFilterField] === companyId && !x.deleted) : all.filter((x) => !x.deleted)
  let max = 0
  for (const item of relevant) {
    const m = String(item.code || '').match(/(\d+)$/)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`
}

// ---------------------------------------------------------------------------
// EMPRESAS
// ---------------------------------------------------------------------------

/** Crea una empresa. El creador queda como miembro inicial (rol Administrador). */
export async function createCompany(envId, { data, owner }) {
  const code = data.code?.trim() || (await nextCode(envId, 'companies', 'EMP'))
  const companyId = await createDoc(envId, 'companies', null, {
    ...data,
    code,
    ownerUid: owner?.uid || null,
    ownerName: owner?.fullName || '',
    enabled: data.enabled !== false,
  })
  // El creador queda asociado como miembro inicial (req. pantalla Empresas),
  // con el rol Administrador de empresa (sin permisos globales).
  // Modelo jerárquico v1.2.0: también queda en userCompanies (orden 1,
  // predeterminada) para la pantalla Asignaciones de usuarios.
  if (owner?.uid) {
    await createDoc(envId, 'memberships', null, {
      userId: owner.uid,
      companyId,
      roleIds: ['role_admin'],
      enabled: true,
    })
    await createDoc(envId, 'userCompanies', null, {
      userId: owner.uid,
      companyId,
      order: 1,
      isDefault: true,
      enabled: true,
    })
  }
  return companyId
}

/** Reglas de dependencia antes de eliminar una empresa */
export async function canDeleteCompany(envId, companyId) {
  const [branches, warehouses] = await Promise.all([
    listWhere(envId, 'branches', [['companyId', '=', companyId]]),
    listWhere(envId, 'warehouses', [['companyId', '=', companyId]]),
  ])
  const activeBranches = branches.filter((b) => !b.deleted)
  const activeWarehouses = warehouses.filter((w) => !w.deleted)
  if (activeBranches.length > 0) {
    return { ok: false, reason: `La empresa tiene ${activeBranches.length} sucursal(es) activa(s). Debe eliminarlas o deshabilitarlas primero.` }
  }
  if (activeWarehouses.length > 0) {
    return { ok: false, reason: `La empresa tiene ${activeWarehouses.length} almacén(es) activo(s). Debe eliminarlos o deshabilitarlos primero.` }
  }
  return { ok: true }
}

/** Elimina lógicamente una empresa (previa validación de dependencias) */
export async function deleteCompany(envId, companyId) {
  const check = await canDeleteCompany(envId, companyId)
  if (!check.ok) throw new Error(check.reason)
  await logicalDelete(envId, 'companies', companyId)
}

export const updateCompany = (envId, id, data) => updateDocById(envId, 'companies', id, data)
export const setCompanyEnabled = (envId, id, enabled) => setEnabled(envId, 'companies', id, enabled)

/** Miembros (membresías) de una empresa con datos de usuario resueltos */
export async function listCompanyMembers(envId, companyId) {
  const [memberships, users] = await Promise.all([
    listWhere(envId, 'memberships', [['companyId', '=', companyId]]),
    listAll(envId, 'users'),
  ])
  const usersById = new Map(users.map((u) => [u.id, u]))
  return memberships
    .filter((m) => !m.deleted && m.enabled !== false)
    .map((m) => ({ ...m, user: usersById.get(m.userId) || null }))
}

// ---------------------------------------------------------------------------
// SUCURSALES
// ---------------------------------------------------------------------------

export async function createBranch(envId, { data }) {
  const code = data.code?.trim() || (await nextCode(envId, 'branches', 'SUC', data.companyId))
  // Código único dentro de la empresa
  const siblings = await listWhere(envId, 'branches', [['companyId', '=', data.companyId]])
  if (siblings.some((b) => !b.deleted && b.code === code)) {
    throw new Error(`El código "${code}" ya existe en esta empresa.`)
  }
  return createDoc(envId, 'branches', null, { ...data, code, enabled: data.enabled !== false })
}

export async function updateBranch(envId, id, data) {
  if (data.code) {
    const current = await getById(envId, 'branches', id)
    if (current && current.code !== data.code) {
      const siblings = await listWhere(envId, 'branches', [['companyId', '=', current.companyId]])
      if (siblings.some((b) => !b.deleted && b.id !== id && b.code === data.code)) {
        throw new Error(`El código "${data.code}" ya existe en esta empresa.`)
      }
    }
  }
  return updateDocById(envId, 'branches', id, data)
}

export async function deleteBranch(envId, branchId) {
  const warehouses = await listWhere(envId, 'warehouses', [['branchId', '=', branchId]])
  const active = warehouses.filter((w) => !w.deleted)
  if (active.length > 0) {
    throw new Error(`La sucursal tiene ${active.length} almacén(es) activo(s). Debe eliminarlos o deshabilitarlos primero.`)
  }
  await logicalDelete(envId, 'branches', branchId)
}

export const setBranchEnabled = (envId, id, enabled) => setEnabled(envId, 'branches', id, enabled)

// ---------------------------------------------------------------------------
// ALMACENES
// ---------------------------------------------------------------------------

export async function createWarehouse(envId, { data }) {
  const code = data.code?.trim() || (await nextCode(envId, 'warehouses', 'ALM', data.companyId))
  const siblings = await listWhere(envId, 'warehouses', [['companyId', '=', data.companyId]])
  if (siblings.some((w) => !w.deleted && w.code === code)) {
    throw new Error(`El código "${code}" ya existe en esta empresa.`)
  }
  // La sucursal relacionada debe pertenecer a la misma empresa
  if (data.branchId) {
    const branch = await getById(envId, 'branches', data.branchId)
    if (!branch || branch.companyId !== data.companyId) {
      throw new Error('La sucursal relacionada debe pertenecer a la empresa seleccionada.')
    }
  }
  return createDoc(envId, 'warehouses', null, { ...data, code, enabled: data.enabled !== false })
}

export async function updateWarehouse(envId, id, data) {
  if (data.code) {
    const current = await getById(envId, 'warehouses', id)
    if (current && current.code !== data.code) {
      const siblings = await listWhere(envId, 'warehouses', [['companyId', '=', current.companyId]])
      if (siblings.some((w) => !w.deleted && w.id !== id && w.code === data.code)) {
        throw new Error(`El código "${data.code}" ya existe en esta empresa.`)
      }
    }
  }
  if (data.branchId) {
    const current = await getById(envId, 'warehouses', id)
    if (current) {
      const branch = await getById(envId, 'branches', data.branchId)
      if (!branch || branch.companyId !== current.companyId) {
        throw new Error('La sucursal relacionada debe pertenecer a la misma empresa.')
      }
    }
  }
  return updateDocById(envId, 'warehouses', id, data)
}

export const deleteWarehouse = (envId, id) => logicalDelete(envId, 'warehouses', id)
export const setWarehouseEnabled = (envId, id, enabled) => setEnabled(envId, 'warehouses', id, enabled)

// ---------------------------------------------------------------------------
// MEMBRESÍAS (usuario ↔ empresa, roles de alcance empresa)
// ---------------------------------------------------------------------------

/** Membresías de un usuario */
export async function listUserMemberships(envId, userId) {
  return listWhere(envId, 'memberships', [['userId', '=', userId]])
}

/** Añade/actualiza roles de empresa de un usuario en una membresía */
export async function setMembershipRoles(envId, membershipId, roleIds) {
  return updateDocById(envId, 'memberships', membershipId, { roleIds })
}

/** Crea una membresía (usado al aceptar invitaciones: rol inicial Consulta) */
export async function createMembership(envId, { userId, companyId, roleIds = ['role_consult'] }) {
  const existing = await listWhere(envId, 'memberships', [['userId', '=', userId], ['companyId', '=', companyId]])
  const active = existing.filter((m) => !m.deleted)
  if (active.length > 0) return active[0].id
  return createDoc(envId, 'memberships', null, { userId, companyId, roleIds, enabled: true })
}

/** Revoca una membresía (eliminación lógica: no borra al usuario) */
export const revokeMembership = (envId, id) => logicalDelete(envId, 'memberships', id)
export const setMembershipEnabled = (envId, id, enabled) => setEnabled(envId, 'memberships', id, enabled)

// ---------------------------------------------------------------------------
// ASIGNACIONES POR UBICACIÓN (rol con alcance de sucursal o almacén)
// ---------------------------------------------------------------------------

/**
 * Crea una asignación de rol con alcance de ubicación.
 * Valida: el usuario debe ser miembro de la empresa; la ubicación debe
 * pertenecer a la misma empresa; no duplicar asignación activa equivalente.
 */
export async function createAssignment(envId, { userId, companyId, roleId, locationType, locationId, startDate, expiryDate }) {
  // 1. El usuario debe pertenecer a la empresa activa
  const memberships = await listWhere(envId, 'memberships', [['userId', '=', userId], ['companyId', '=', companyId]])
  if (!memberships.some((m) => !m.deleted && m.enabled !== false)) {
    throw new Error('Solo se pueden asignar usuarios que pertenezcan a la empresa activa.')
  }
  // 2. La ubicación debe pertenecer a la empresa
  const location = await getById(envId, locationType === 'branch' ? 'branches' : 'warehouses', locationId)
  if (!location || location.companyId !== companyId) {
    throw new Error('La ubicación no pertenece a la empresa activa.')
  }
  // 3. Evitar duplicados activos equivalentes (misma empresa+rol+ubicación)
  const existing = await listWhere(envId, 'assignments', [['userId', '=', userId], ['companyId', '=', companyId]])
  const duplicated = existing.some(
    (a) =>
      !a.deleted &&
      a.enabled !== false &&
      a.roleId === roleId &&
      a.locationType === locationType &&
      a.locationId === locationId &&
      !isExpired(a.expiryDate)
  )
  if (duplicated) {
    throw new Error('El usuario ya tiene esa asignación activa en esta ubicación.')
  }
  return createAssignmentDoc(envId, {
    userId,
    companyId,
    roleId,
    locationType,
    locationId,
    startDate: startDate || null,
    expiryDate: expiryDate || null,
    enabled: true,
  })
}

/**
 * Crea el documento de la asignación legada y la refleja en el árbol
 * jerárquico del usuario (userCompanies/userBranches/userRoles).
 * El flujo legado ("Usuarios de la ubicación") sigue funcionando y el
 * nuevo modelo queda coherente (§ v1.2.0):
 *   - siempre asegura userCompanies del usuario;
 *   - si la ubicación es una sucursal: asegura userBranches + userRoles
 *     (orden siguiente, no predeterminado salvo que sea la primera);
 *   - si es un almacén: solo mantiene la empresa en el árbol.
 */
async function createAssignmentDoc(envId, payload) {
  const assignmentId = await createDoc(envId, 'assignments', null, payload)
  try {
    const companyEntry = await findUserCompany(envId, payload.userId, payload.companyId)
    if (!companyEntry) {
      // El usuario pertenece a la empresa pero no estaba en el árbol jerárquico
      await setUserCompany(envId, { userId: payload.userId, companyId: payload.companyId })
    }
    if (payload.locationType === 'branch') {
      const branchEntry = await findUserBranch(envId, payload.userId, payload.locationId)
      if (branchEntry) {
        // La sucursal ya estaba asignada: asegura solo el rol solicitado
        await ensureUserRoleEntry(envId, payload.userId, payload.companyId, payload.locationId, payload.roleId)
      } else {
        await setUserBranch(envId, {
          userId: payload.userId,
          companyId: payload.companyId,
          branchId: payload.locationId,
          roleIds: [payload.roleId],
        })
      }
    }
  } catch (e) {
    // La asignación legada ya quedó creada; el árbol se completa desde
    // la pantalla Asignaciones de usuarios (no se interrumpe el flujo).
    console.warn('Sincronización jerárquica de la asignación:', e?.message || e)
  }
  return assignmentId
}

/** Crea userRoles solo si no existe una entrada activa equivalente */
async function ensureUserRoleEntry(envId, userId, companyId, branchId, roleId) {
  const entries = await activeEntries(envId, 'userRoles', [
    ['userId', '=', userId],
    ['branchId', '=', branchId],
    ['roleId', '=', roleId],
  ])
  if (entries.length > 0) return entries[0].id
  return setUserRole(envId, { userId, companyId, branchId, roleId })
}

/** Asignaciones activas de una ubicación, con datos de usuario y rol */
export async function listLocationAssignments(envId, { locationType, locationId }) {
  const [assignments, users] = await Promise.all([
    listWhere(envId, 'assignments', [['locationType', '=', locationType], ['locationId', '=', locationId]]),
    listAll(envId, 'users'),
  ])
  const usersById = new Map(users.map((u) => [u.id, u]))
  return assignments
    .filter((a) => !a.deleted && a.enabled !== false && !isExpired(a.expiryDate))
    .map((a) => ({ ...a, user: usersById.get(a.userId) || null }))
}

/** Quita una asignación (eliminación lógica: NO elimina la membresía) */
export const revokeAssignment = (envId, id) => logicalDelete(envId, 'assignments', id)
export const setAssignmentEnabled = (envId, id, enabled) => setEnabled(envId, 'assignments', id, enabled)

/**
 * Depura asignaciones vencidas (las marca deshabilitadas).
 * Se invoca al construir la sesión: un rol vencido no sigue otorgando
 * autorización (regla de la sección 11).
 */
export async function pruneExpiredAssignments(envId, userId) {
  const all = await listWhere(envId, 'assignments', [['userId', '=', userId]])
  const expired = all.filter((a) => !a.deleted && a.enabled !== false && isExpired(a.expiryDate))
  for (const a of expired) {
    await setEnabled(envId, 'assignments', a.id, false)
  }
  return expired.length
}

// ---------------------------------------------------------------------------
// PERMISOS DE ROL POR UBICACIÓN (alcance sucursal / almacén)
// ---------------------------------------------------------------------------

export function locationPermissionId(locationType, locationId, roleCode) {
  return `lp_${locationType}_${locationId}_${roleCode}`
}

/** Obtiene el permiso de un rol en una ubicación (null si no hay override) */
export async function getLocationPermission(envId, locationType, locationId, roleCode) {
  const id = locationPermissionId(locationType, locationId, roleCode)
  const db = getDbInstance(envId)
  const snap = await getDoc(doc(db, path(envId, 'locationPermissions', id)))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

/** Guarda (crea o reemplaza) el override de permisos de un rol en una ubicación */
export async function saveLocationPermission(envId, { locationType, locationId, companyId, roleId, roleCode, featureIds }) {
  const id = locationPermissionId(locationType, locationId, roleCode)
  await overwriteDoc(envId, 'locationPermissions', id, {
    locationType,
    locationId,
    companyId,
    roleId,
    roleCode,
    featureIds,
  })
  return id
}

/** Elimina el override (el rol vuelve a sus permisos base) */
export async function removeLocationPermission(envId, locationType, locationId, roleCode) {
  const id = locationPermissionId(locationType, locationId, roleCode)
  await logicalDelete(envId, 'locationPermissions', id)
}

// ---------------------------------------------------------------------------
// INVITACIONES (Administración → Usuarios invitados)
// ---------------------------------------------------------------------------

/**
 * Crea una invitación por nombre de usuario o correo.
 * - Si el usuario existe: verifica que no pertenezca ya a la empresa y que
 *   no tenga otra invitación activa.
 * - Si no existe: la invitación queda pendiente para ese correo; el invitado
 *   se registra y la acepta desde su panel.
 */
export async function createInvitation(envId, { companyId, identifier, expiresAt, message, invitedBy, invitedByName }) {
  const value = String(identifier || '').trim()
  if (!value) throw new Error('Ingrese un usuario o correo electrónico.')

  let email = null
  let username = null
  if (value.includes('@')) {
    email = value.toLowerCase()
  } else {
    username = value.toLowerCase()
    const db = getDbInstance(envId)
    const snap = await getDoc(doc(db, path(envId, 'usernames', username)))
    if (!snap.exists()) throw new Error('No existe un usuario con ese nombre de usuario. Use su correo para invitar a una persona no registrada.')
    email = snap.data().email
    if (!email) throw new Error('El usuario no tiene un correo asociado.')
  }

  // ¿El invitado ya pertenece a la empresa?
  const users = await listAll(envId, 'users')
  const invitedUser = users.find((u) => u.email?.toLowerCase() === email && !u.deleted)
  if (invitedUser) {
    const memberships = await listWhere(envId, 'memberships', [['userId', '=', invitedUser.id]])
    if (memberships.some((m) => m.companyId === companyId && !m.deleted && m.enabled !== false)) {
      throw new Error('Ese usuario ya pertenece a la empresa.')
    }
  }

  // ¿Ya existe una invitación activa para ese correo en la empresa?
  const companyInvites = await listWhere(envId, 'invitations', [['companyId', '=', companyId]])
  if (
    companyInvites.some(
      (i) => !i.deleted && i.email === email && (i.status === 'pending') && !isExpired(i.expiresAt)
    )
  ) {
    throw new Error('Ya existe una invitación pendiente para ese usuario en esta empresa.')
  }

  return createDoc(envId, 'invitations', null, {
    companyId,
    email,
    username: username || invitedUser?.username || null,
    invitedBy: invitedBy || null,
    invitedByName: invitedByName || '',
    message: message || '',
    status: 'pending',
    expiresAt: expiresAt || null,
    acceptedAt: null,
    enabled: true,
  })
}

/** Reenvía una invitación: renueva el vencimiento y la vuelve "pendiente" */
export async function resendInvitation(envId, invitationId) {
  return updateDocById(envId, 'invitations', invitationId, {
    status: 'pending',
    // nuevo vencimiento: 7 días (configurable)
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  })
}

/** Cancela una invitación pendiente (el vínculo deja de ser válido) */
export async function cancelInvitation(envId, invitationId) {
  return updateDocById(envId, 'invitations', invitationId, { status: 'cancelled' })
}

/**
 * Acepta una invitación (la ejecuta el propio invitado).
 * Crea la membresía con el rol inicial CONSULTA — aceptar NO otorga roles
 * de administración (sección 7.5 de los requerimientos).
 */
export async function acceptInvitation(envId, { invitation, user }) {
  if (invitation.status !== 'pending') throw new Error('La invitación ya no está pendiente.')
  if (isExpired(invitation.expiresAt)) {
    await updateDocById(envId, 'invitations', invitation.id, { status: 'expired' })
    throw new Error('La invitación ha vencido.')
  }
  const email = String(user?.email || '').toLowerCase()
  if (invitation.email !== email) throw new Error('Esta invitación está dirigida a otro correo.')

  await createMembership(envId, {
    userId: user.uid,
    companyId: invitation.companyId,
    roleIds: ['role_consult'],
  })
  // Modelo jerárquico v1.2.0: la empresa aceptada entra al árbol del usuario
  // (userCompanies, orden siguiente, predeterminada si es su primera empresa).
  await setUserCompany(envId, { userId: user.uid, companyId: invitation.companyId })
  await updateDocById(envId, 'invitations', invitation.id, {
    status: 'accepted',
    acceptedAt: new Date(),
  })
}

/** Rechaza una invitación (la ejecuta el propio invitado) */
export async function rejectInvitation(envId, { invitation, user }) {
  const email = String(user?.email || '').toLowerCase()
  if (invitation.email !== email) throw new Error('Esta invitación está dirigida a otro correo.')
  await updateDocById(envId, 'invitations', invitation.id, { status: 'rejected' })
}

export const deleteInvitation = (envId, id) => logicalDelete(envId, 'invitations', id)

/** Invitaciones pendientes dirigidas al correo de un usuario (todas las empresas) */
export async function listPendingInvitationsForUser(envId, email) {
  const mail = String(email || '').toLowerCase()
  if (!mail) return []
  const all = await listAll(envId, 'invitations')
  return all.filter(
    (i) => !i.deleted && i.email === mail && i.status === 'pending' && !isExpired(i.expiresAt)
  )
}

// ---------------------------------------------------------------------------
// ASIGNACIONES JERÁRQUICAS (v1.2.0) — Usuario → Empresa → Sucursal → Rol
// ---------------------------------------------------------------------------
//
// Colecciones nuevas (convención { enabled, deleted } como el resto):
//   userCompanies/{id}  { userId, companyId, order, isDefault, enabled }
//   userBranches/{id}   { userId, companyId, branchId, order, isDefault, enabled }
//   userRoles/{id}      { userId, companyId, branchId, roleId, order, isDefault, enabled }
//
// Reglas de negocio (documentación §10-17):
//   - Siempre hay un predeterminado por nivel; al quitarlo se promueve la
//     entrada de menor orden (§13).
//   - Una sucursal asignada SIN roles recibe automáticamente el rol Consulta
//     (asignación REAL registrada — §10).
//   - Aceptar invitación/crear empresa sincroniza también el modelo legado
//     (memberships) para las pantallas antiguas.
// ---------------------------------------------------------------------------

/** Orden por campo `order` (null al final) */
const byOrderNum = (a, b) => Number(a.order ?? 99) - Number(b.order ?? 99)

/** Entradas activas (no deleted) de una colección de asignaciones */
async function activeEntries(envId, name, filters) {
  const all = await listWhere(envId, name, filters)
  return all.filter((e) => !e.deleted).sort(byOrderNum)
}

/** Entrada activa userCompanies de un usuario en una empresa (null si no) */
async function findUserCompany(envId, userId, companyId) {
  const entries = await activeEntries(envId, 'userCompanies', [
    ['userId', '=', userId],
    ['companyId', '=', companyId],
  ])
  return entries[0] || null
}

/** Entrada activa userBranches de un usuario en una sucursal (null si no) */
async function findUserBranch(envId, userId, branchId) {
  const entries = await activeEntries(envId, 'userBranches', [
    ['userId', '=', userId],
    ['branchId', '=', branchId],
  ])
  return entries[0] || null
}

/**
 * Árbol completo de asignaciones de un usuario (§17.2):
 *   { user, companies: [{ ...entrada, company, branches: [{ ...entrada,
 *     branch, roles: [{ ...entrada, role }] }] }] }
 * Solo entradas no deleted (las deshabilitadas se incluyen marcadas para
 * mostrar su estado); todo ordenado por `order`.
 */
export async function listUserAssignmentsTree(envId, userId) {
  const [user, companies, branches, roles, uc, ub, ur] = await Promise.all([
    getById(envId, 'users', userId),
    listAll(envId, 'companies'),
    listAll(envId, 'branches'),
    listAll(envId, 'roles'),
    listWhere(envId, 'userCompanies', [['userId', '=', userId]]),
    listWhere(envId, 'userBranches', [['userId', '=', userId]]),
    listWhere(envId, 'userRoles', [['userId', '=', userId]]),
  ])
  const companiesById = new Map(companies.map((c) => [c.id, c]))
  const branchesById = new Map(branches.map((b) => [b.id, b]))
  const rolesById = new Map(roles.map((r) => [r.id, r]))

  const companyEntries = uc.filter((e) => !e.deleted).sort(byOrderNum)
  const branchEntries = ub.filter((e) => !e.deleted).sort(byOrderNum)
  const roleEntries = ur.filter((e) => !e.deleted).sort(byOrderNum)

  return {
    user: user || null,
    companies: companyEntries.map((entry) => ({
      ...entry,
      company: companiesById.get(entry.companyId) || null,
      branches: branchEntries
        .filter((b) => b.companyId === entry.companyId)
        .map((bEntry) => ({
          ...bEntry,
          branch: branchesById.get(bEntry.branchId) || null,
          roles: roleEntries
            .filter((r) => r.companyId === entry.companyId && r.branchId === bEntry.branchId)
            .map((rEntry) => ({ ...rEntry, role: rolesById.get(rEntry.roleId) || null })),
        })),
    })),
  }
}

/**
 * Asigna una empresa al usuario (crea la entrada userCompanies).
 * - Valida que la empresa exista y no esté eliminada.
 * - Si es la primera empresa del usuario → isDefault automático.
 * - Si se pide isDefault → quita el predeterminado de las demás.
 * - Sincroniza la membresía legada (memberships con roleIds vacíos).
 * Devuelve el id de la entrada creada.
 */
export async function setUserCompany(envId, { userId, companyId, order, isDefault }) {
  const company = await getById(envId, 'companies', companyId)
  if (!company || company.deleted) throw new Error('La empresa no existe o fue eliminada.')

  const dup = await findUserCompany(envId, userId, companyId)
  if (dup) throw new Error('El usuario ya tiene esa empresa asignada.')

  const others = await activeEntries(envId, 'userCompanies', [['userId', '=', userId]])
  const isDefaultFinal = isDefault === true || others.length === 0
  const finalOrder = order != null && order !== '' ? Number(order) : others.length + 1

  if (isDefaultFinal) {
    for (const e of others.filter((x) => x.isDefault)) {
      await updateDocById(envId, 'userCompanies', e.id, { isDefault: false })
    }
  }

  const entryId = await createDoc(envId, 'userCompanies', null, {
    userId,
    companyId,
    order: finalOrder,
    isDefault: isDefaultFinal,
    enabled: true,
  })

  // Membresía legada para pantallas antiguas (si ya existe no se toca)
  await createMembership(envId, { userId, companyId, roleIds: [] })

  return entryId
}

/**
 * Quita la empresa del usuario (eliminación lógica) con CASCADA sobre sus
 * userBranches y userRoles de esa empresa. Si la empresa era la
 * predeterminada, promueve la de menor orden (§13). Marca deleted también la
 * membresía legada.
 */
export async function removeUserCompany(envId, entryId) {
  const entry = await getById(envId, 'userCompanies', entryId)
  if (!entry || entry.deleted) throw new Error('La asignación de empresa no existe.')

  const { userId, companyId } = entry

  // Cascada: sucursales y roles del usuario dentro de esa empresa
  const [ubs, urs] = await Promise.all([
    activeEntries(envId, 'userBranches', [['userId', '=', userId], ['companyId', '=', companyId]]),
    activeEntries(envId, 'userRoles', [['userId', '=', userId], ['companyId', '=', companyId]]),
  ])
  for (const b of ubs) await logicalDelete(envId, 'userBranches', b.id)
  for (const r of urs) await logicalDelete(envId, 'userRoles', r.id)

  await logicalDelete(envId, 'userCompanies', entryId)

  // Promover otra empresa como predeterminada si hacía falta (§13)
  const remaining = await activeEntries(envId, 'userCompanies', [['userId', '=', userId]])
  if (entry.isDefault && remaining.length > 0) {
    await updateDocById(envId, 'userCompanies', remaining[0].id, { isDefault: true })
  }

  // Membresía legada también queda revocada
  const memberships = await listWhere(envId, 'memberships', [
    ['userId', '=', userId],
    ['companyId', '=', companyId],
  ])
  for (const m of memberships.filter((x) => !x.deleted)) {
    await logicalDelete(envId, 'memberships', m.id)
  }
}

/**
 * Asigna una sucursal al usuario dentro de una empresa (crea userBranches).
 * - La sucursal debe pertenecer a la empresa y no estar eliminada.
 * - El usuario debe tener la empresa asignada activa.
 * - Si es la primera sucursal del usuario en esa empresa → isDefault.
 * - Roles (§10): si roleIds viene vacío/undefined → asignación REAL de
 *   Consulta (orden 1, predeterminado); si se pasan, se crean en orden
 *   secuencial (la primera predeterminada).
 */
export async function setUserBranch(envId, { userId, companyId, branchId, order, isDefault, roleIds }) {
  const branch = await getById(envId, 'branches', branchId)
  if (!branch || branch.deleted) throw new Error('La sucursal no existe o fue eliminada.')
  if (branch.companyId !== companyId) {
    throw new Error('La sucursal no pertenece a la empresa indicada.')
  }

  const companyEntry = await findUserCompany(envId, userId, companyId)
  if (!companyEntry) throw new Error('El usuario no tiene esa empresa asignada. Asígnela primero.')

  const dup = await findUserBranch(envId, userId, branchId)
  if (dup) throw new Error('El usuario ya tiene esa sucursal asignada.')

  const siblings = await activeEntries(envId, 'userBranches', [
    ['userId', '=', userId],
    ['companyId', '=', companyId],
  ])
  const isDefaultFinal = isDefault === true || siblings.length === 0
  const finalOrder = order != null && order !== '' ? Number(order) : siblings.length + 1

  if (isDefaultFinal) {
    for (const e of siblings.filter((x) => x.isDefault)) {
      await updateDocById(envId, 'userBranches', e.id, { isDefault: false })
    }
  }

  const entryId = await createDoc(envId, 'userBranches', null, {
    userId,
    companyId,
    branchId,
    order: finalOrder,
    isDefault: isDefaultFinal,
    enabled: true,
  })

  // Roles de la sucursal: auto-Consulta o los indicados (§10)
  const list = Array.isArray(roleIds) ? roleIds.filter(Boolean) : []
  if (list.length === 0) {
    await setUserRole(envId, { userId, companyId, branchId, roleId: 'role_consult', order: 1, isDefault: true })
  } else {
    for (let i = 0; i < list.length; i++) {
      await setUserRole(envId, {
        userId,
        companyId,
        branchId,
        roleId: list[i],
        order: i + 1,
        isDefault: i === 0,
      })
    }
  }

  return entryId
}

/**
 * Quita la sucursal (eliminación lógica) con CASCADA sobre sus userRoles.
 * Si era la predeterminada → promueve la de menor orden (§13).
 */
export async function removeUserBranch(envId, entryId) {
  const entry = await getById(envId, 'userBranches', entryId)
  if (!entry || entry.deleted) throw new Error('La asignación de sucursal no existe.')

  const roles = await activeEntries(envId, 'userRoles', [
    ['userId', '=', entry.userId],
    ['branchId', '=', entry.branchId],
  ])
  for (const r of roles) await logicalDelete(envId, 'userRoles', r.id)

  await logicalDelete(envId, 'userBranches', entryId)

  const remaining = await activeEntries(envId, 'userBranches', [
    ['userId', '=', entry.userId],
    ['companyId', '=', entry.companyId],
  ])
  if (entry.isDefault && remaining.length > 0) {
    await updateDocById(envId, 'userBranches', remaining[0].id, { isDefault: true })
  }
}

/**
 * Asigna un rol del usuario en una sucursal (crea userRoles).
 * - El rol debe existir y no estar eliminado.
 * - El usuario debe tener la sucursal asignada activa.
 * - Sin duplicados activos (misma sucursal+rol).
 * - isDefault limpia los demás predeterminados de esa sucursal.
 * - Añade roleId en memberships.roleIds si no está (coherencia legada).
 */
export async function setUserRole(envId, { userId, companyId, branchId, roleId, order, isDefault }) {
  const role = await getById(envId, 'roles', roleId)
  if (!role || role.deleted) throw new Error('El rol no existe o fue eliminado.')

  const branchEntry = await findUserBranch(envId, userId, branchId)
  if (!branchEntry) throw new Error('El usuario no tiene esa sucursal asignada. Asígnela primero.')
  const finalCompanyId = companyId || branchEntry.companyId

  const siblings = await activeEntries(envId, 'userRoles', [
    ['userId', '=', userId],
    ['branchId', '=', branchId],
  ])
  if (siblings.some((r) => r.roleId === roleId)) {
    throw new Error('El usuario ya tiene ese rol asignado en la sucursal.')
  }

  const isDefaultFinal = isDefault === true || siblings.length === 0
  const finalOrder = order != null && order !== '' ? Number(order) : siblings.length + 1

  if (isDefaultFinal) {
    for (const e of siblings.filter((x) => x.isDefault)) {
      await updateDocById(envId, 'userRoles', e.id, { isDefault: false })
    }
  }

  const entryId = await createDoc(envId, 'userRoles', null, {
    userId,
    companyId: finalCompanyId,
    branchId,
    roleId,
    order: finalOrder,
    isDefault: isDefaultFinal,
    enabled: true,
  })

  // Coherencia con el modelo legado: el rol queda en memberships.roleIds
  const memberships = await listWhere(envId, 'memberships', [
    ['userId', '=', userId],
    ['companyId', '=', finalCompanyId],
  ])
  const active = memberships.filter((m) => !m.deleted)
  if (active.length > 0) {
    const m = active[0]
    const current = Array.isArray(m.roleIds) ? [...m.roleIds] : []
    if (!current.includes(roleId)) {
      current.push(roleId)
      await updateDocById(envId, 'memberships', m.id, { roleIds: current })
    }
  }

  return entryId
}

/**
 * Quita el rol (eliminación lógica). Si era el predeterminado → promueve
 * otro (menor orden). §10: si la sucursal queda SIN roles, se crea
 * automáticamente la asignación Consulta (asignación real).
 */
export async function removeUserRole(envId, entryId) {
  const entry = await getById(envId, 'userRoles', entryId)
  if (!entry || entry.deleted) throw new Error('La asignación de rol no existe.')

  await logicalDelete(envId, 'userRoles', entryId)

  const remaining = await activeEntries(envId, 'userRoles', [
    ['userId', '=', entry.userId],
    ['branchId', '=', entry.branchId],
  ])
  if (entry.isDefault && remaining.length > 0) {
    await updateDocById(envId, 'userRoles', remaining[0].id, { isDefault: true })
  }
  if (remaining.length === 0) {
    await setUserRole(envId, {
      userId: entry.userId,
      companyId: entry.companyId,
      branchId: entry.branchId,
      roleId: 'role_consult',
      order: 1,
      isDefault: true,
    })
  }
}

/** Habilitar/deshabilitar entradas de cada nivel */
export const setUserCompanyEnabled = (envId, entryId, enabled) =>
  setEnabled(envId, 'userCompanies', entryId, enabled)
export const setUserBranchEnabled = (envId, entryId, enabled) =>
  setEnabled(envId, 'userBranches', entryId, enabled)
export const setUserRoleEnabled = (envId, entryId, enabled) =>
  setEnabled(envId, 'userRoles', entryId, enabled)

/**
 * Reordenar: reescribe `order` 1..N según el arreglo de ids entregado.
 */
export async function reorderUserCompanies(envId, userId, orderedIds) {
  for (let i = 0; i < orderedIds.length; i++) {
    await updateDocById(envId, 'userCompanies', orderedIds[i], { order: i + 1 })
  }
  return orderedIds.length
}

export async function reorderUserBranches(envId, userId, companyId, orderedIds) {
  for (let i = 0; i < orderedIds.length; i++) {
    await updateDocById(envId, 'userBranches', orderedIds[i], { order: i + 1 })
  }
  return orderedIds.length
}

export async function reorderUserRoles(envId, userId, companyId, branchId, orderedIds) {
  for (let i = 0; i < orderedIds.length; i++) {
    await updateDocById(envId, 'userRoles', orderedIds[i], { order: i + 1 })
  }
  return orderedIds.length
}

/**
 * Marca el predeterminado de cada nivel y limpia los demás del mismo nivel.
 */
export async function setDefaultUserCompany(envId, userId, companyId) {
  const entries = await activeEntries(envId, 'userCompanies', [['userId', '=', userId]])
  for (const e of entries) {
    await updateDocById(envId, 'userCompanies', e.id, { isDefault: e.companyId === companyId })
  }
}

export async function setDefaultUserBranch(envId, userId, companyId, branchId) {
  const entries = await activeEntries(envId, 'userBranches', [
    ['userId', '=', userId],
    ['companyId', '=', companyId],
  ])
  for (const e of entries) {
    await updateDocById(envId, 'userBranches', e.id, { isDefault: e.branchId === branchId })
  }
}

export async function setDefaultUserRole(envId, userId, companyId, branchId, roleId) {
  const entries = await activeEntries(envId, 'userRoles', [
    ['userId', '=', userId],
    ['branchId', '=', branchId],
  ])
  for (const e of entries) {
    await updateDocById(envId, 'userRoles', e.id, { isDefault: e.roleId === roleId })
  }
}
