// ============================================================================
// SERVICIO DE AUTENTICACIÓN (Firebase Authentication + Firestore)
// ============================================================================
// Flujo de inicio de sesión (requerimiento 3.3):
//   1. Resolver identificador: si no es un correo, buscar el nombre de
//      usuario en environments/{env}/usernames para obtener su correo.
//   2. Verificar credenciales con Firebase Authentication.
//   3. Consultar el perfil del usuario EN EL ENTORNO seleccionado.
//   4. Verificar que esté habilitado y no eliminado.
//   5. Cargar catálogo (roles, menús, submenús, funcionalidades, permisos),
//      membresías, asignaciones por ubicación y empresas visibles.
//
// Modelo v1.2.0 (Usuario → Empresa → Sucursal → Rol):
//   - El rol GLOBAL del perfil solo distingue SUPERADMIN del resto.
//   - Los roles reales de empresa viven en `memberships` y, con alcance de
//     sucursal/almacén, en `assignments` (con vencimiento).
//   - El modelo JERÁRQUICO del usuario (userCompanies / userBranches /
//     userRoles) define el contexto de trabajo Empresa → Sucursal → Rol.
//   - La construcción de permisos efectivos y navegación la realiza el
//     AuthContext según el contexto de trabajo activo.
// ============================================================================
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  sendPasswordResetEmail,
  deleteUser,
  updateProfile,
} from 'firebase/auth'
import { collection, doc, getDoc, getDocs, setDoc, serverTimestamp, updateDoc } from 'firebase/firestore'
import {
  getAuthInstance,
  getDbInstance,
  getSecondaryAuthInstance,
} from '../../config/firebase'
import { byOrder } from '../utils/format'
import { isExpired, pruneExpiredAssignments } from './organizationService'

const path = (envId, ...parts) => ['environments', envId, ...parts].join('/')

/** Resuelve "usuario o correo" -> correo electrónico del entorno */
async function resolveIdentifier(envId, identifier) {
  const value = identifier.trim()
  if (value.includes('@')) return value
  const username = value.toLowerCase()
  const db = getDbInstance(envId)
  const snap = await getDoc(doc(db, path(envId, 'usernames', username)))
  if (!snap.exists()) return null
  return snap.data().email || null
}

/**
 * Inicia sesión. Lanza errores con .code legibles (firebaseErrors).
 * No gestiona la sesión: eso lo hace el listener de AuthContext.
 */
export async function loginWithIdentifier(envId, identifier, password) {
  const auth = getAuthInstance(envId)
  const email = await resolveIdentifier(envId, identifier)
  if (!email) {
    const err = new Error('Credenciales incorrectas')
    err.code = 'auth/invalid-credential'
    throw err
  }
  await signInWithEmailAndPassword(auth, email, password)
}

/**
 * Registra un usuario nuevo (requerimiento 4).
 * - Valida unicidad de nombre de usuario dentro del entorno.
 * - Crea la cuenta en Firebase Authentication.
 * - Guarda el perfil en Firestore con el rol inicial CONSULTA (Consulta).
 * - Un usuario recién registrado NUNCA recibe permisos de administración.
 */
export async function registerUser(envId, { fullName, username, email, password }) {
  const auth = getAuthInstance(envId)
  const db = getDbInstance(envId)
  const uname = username.trim().toLowerCase()
  const mail = email.trim().toLowerCase()

  // 1. Unicidad del nombre de usuario dentro del entorno
  const usernameRef = doc(db, path(envId, 'usernames', uname))
  const usernameSnap = await getDoc(usernameRef)
  if (usernameSnap.exists()) {
    const err = new Error('Nombre de usuario no disponible')
    err.code = 'USERNAME_TAKEN'
    throw err
  }

  // 2. Cuenta en Firebase Authentication
  const cred = await createUserWithEmailAndPassword(auth, mail, password)

  // 3. Perfil + mapping de nombre de usuario
  try {
    const profile = {
      uid: cred.user.uid,
      username: uname,
      email: mail,
      fullName: fullName.trim(),
      roleId: 'role_consult',
      roleCode: 'CONSULT',
      enabled: true,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    await setDoc(doc(db, path(envId, 'users', cred.user.uid)), profile)
    await setDoc(usernameRef, { uid: cred.user.uid, email: mail, username: uname })
  } catch (e) {
    // Limpieza: no dejar cuentas de Auth huérfanas si Firestore falló
    try {
      await deleteUser(cred.user)
    } catch {
      /* ignorar */
    }
    throw e
  } finally {
    // El registro concluye SIN sesión: el usuario pasa a la pantalla de
    // acceso para iniciar sesión con su nueva cuenta.
    try {
      await fbSignOut(auth)
    } catch {
      /* ignorar */
    }
  }

  return { uid: cred.user.uid }
}

/**
 * Crea un usuario GLOBAL desde la administración (Superadministrador),
 * SIN cerrar la sesión del operador.
 *
 * Usa una instancia de Auth secundaria (misma configuración, app distinta):
 * createUserWithEmailAndPassword en la instancia principal "cambiaría" la
 * sesión actual por la de la cuenta nueva.
 *
 * El usuario creado NO pertenece a ninguna empresa: la relación se crea
 * después mediante invitación o asignación expresa (pantalla Usuarios).
 */
export async function adminCreateUser(envId, { fullName, username, email, password, enabled = true }) {
  const db = getDbInstance(envId)
  const uname = String(username || '').trim().toLowerCase()
  const mail = String(email || '').trim().toLowerCase()

  if (!fullName?.trim()) throw new Error('El nombre completo es obligatorio.')
  if (!uname) throw new Error('El nombre de usuario es obligatorio.')
  if (!mail.includes('@')) throw new Error('El correo electrónico no es válido.')
  if (String(password || '').length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.')

  // 1. Unicidad del nombre de usuario en el entorno
  const usernameRef = doc(db, path(envId, 'usernames', uname))
  const usernameSnap = await getDoc(usernameRef)
  if (usernameSnap.exists()) {
    throw new Error('El nombre de usuario ya está en uso en este entorno.')
  }

  // 2. Unicidad del correo (el propio Auth lo exige a nivel de proyecto)
  const usersSnap = await getDocs(collection(db, path(envId, 'users')))
  if (usersSnap.docs.some((d) => (d.data().email || '').toLowerCase() === mail && !d.data().deleted)) {
    throw new Error('Ya existe un usuario registrado con ese correo en este entorno.')
  }

  // 3. Cuenta en la instancia SECUNDARIA (no afecta la sesión actual)
  const secondaryAuth = getSecondaryAuthInstance(envId)
  const cred = await createUserWithEmailAndPassword(secondaryAuth, mail, password)
  try {
    await updateProfile(cred.user, { displayName: fullName.trim() }).catch(() => {})

    // 4. Perfil global + mapping de nombre de usuario
    await setDoc(doc(db, path(envId, 'users', cred.user.uid)), {
      uid: cred.user.uid,
      username: uname,
      email: mail,
      fullName: fullName.trim(),
      roleId: 'role_consult',
      roleCode: 'CONSULT',
      enabled,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    await setDoc(usernameRef, { uid: cred.user.uid, email: mail, username: uname })
  } catch (e) {
    try {
      await deleteUser(cred.user)
    } catch {
      /* ignorar */
    }
    throw e
  } finally {
    // Cierra la sesión de la instancia secundaria (limpieza)
    try {
      await fbSignOut(secondaryAuth)
    } catch {
      /* ignorar */
    }
  }

  return { uid: cred.user.uid, username: uname, email: mail }
}

/** Envía el correo de recuperación de contraseña (requerimiento 5) */
export async function sendPasswordReset(envId, email) {
  const auth = getAuthInstance(envId)
  await sendPasswordResetEmail(auth, email.trim(), {
    url: typeof window !== 'undefined' ? window.location.origin : undefined,
    handleCodeInApp: false,
  })
}

/** Cierra la sesión del entorno actual */
export async function logout(envId) {
  await fbSignOut(getAuthInstance(envId))
}

// ---------------------------------------------------------------------------
// CONSTRUCCIÓN DE LA SESIÓN (perfil + catálogo + organización de trabajo)
// ---------------------------------------------------------------------------

/**
 * Carga y valida la sesión del usuario autenticado en el entorno.
 * Devuelve { ok: false, code } si no debe continuar, o
 * { ok: true, data: { profile, role, catalog, companies, memberships,
 *                     assignments, locationPermissions,
 *                     userCompanies, userBranches, userRoles,
 *                     branches, warehouses } }.
 *
 * `catalog` incluye roles, menús, submenús, funcionalidades y los permisos
 * base de cada rol. El AuthContext deriva de aquí los PERMISOS EFECTIVOS
 * según el contexto de trabajo activo (empresa / sucursal / rol).
 */
export async function loadUserSession(envId, uid) {
  const db = getDbInstance(envId)

  // 3. Perfil del usuario EN ESTE ENTORNO
  let userSnap
  try {
    userSnap = await getDoc(doc(db, path(envId, 'users', uid)))
  } catch {
    return { ok: false, code: 'NO_ENV_ACCESS' }
  }
  if (!userSnap.exists()) return { ok: false, code: 'NO_ENV_ACCESS' }
  const profile = { id: userSnap.id, ...userSnap.data() }

  // 4. ¿Está habilitado y no eliminado?
  if (profile.deleted) return { ok: false, code: 'NO_ENV_ACCESS' }
  if (profile.enabled === false) return { ok: false, code: 'USER_DISABLED' }

  // 5. Rol GLOBAL del perfil (SUPERADMIN o el rol de respaldo del usuario)
  const roleSnap = await getDoc(doc(db, path(envId, 'roles', profile.roleId || 'role_consult')))
  const role = roleSnap.exists() ? { id: roleSnap.id, ...roleSnap.data() } : null
  if (!role || role.deleted || role.enabled === false) return { ok: false, code: 'ROLE_UNAVAILABLE' }

  // Último acceso (best effort: la regla permite auto-actualizar solo este campo)
  updateDoc(doc(db, path(envId, 'users', uid)), { lastLoginAt: serverTimestamp() }).catch(() => {})

  // 6. Catálogo del entorno + organización de trabajo del usuario (incluye el
  //    modelo jerárquico v1.2.0: userCompanies / userBranches / userRoles).
  const [menusRaw, submenusRaw, featuresRaw, rolesRaw, permissionsRaw, membershipsRaw, assignmentsRaw, locationPermsRaw, companiesRaw, branchesRaw, warehousesRaw, userCompaniesRaw, userBranchesRaw, userRolesRaw] =
    await Promise.all([
      getDocs(collection(db, path(envId, 'menus'))),
      getDocs(collection(db, path(envId, 'submenus'))),
      getDocs(collection(db, path(envId, 'features'))),
      getDocs(collection(db, path(envId, 'roles'))),
      getDocs(collection(db, path(envId, 'permissions'))),
      getDocs(collection(db, path(envId, 'memberships'))),
      getDocs(collection(db, path(envId, 'assignments'))),
      getDocs(collection(db, path(envId, 'locationPermissions'))),
      getDocs(collection(db, path(envId, 'companies'))),
      getDocs(collection(db, path(envId, 'branches'))),
      getDocs(collection(db, path(envId, 'warehouses'))),
      getDocs(collection(db, path(envId, 'userCompanies'))),
      getDocs(collection(db, path(envId, 'userBranches'))),
      getDocs(collection(db, path(envId, 'userRoles'))),
    ])

  const menus = menusRaw.docs.map((d) => ({ id: d.id, ...d.data() })).filter((m) => !m.deleted)
  const submenus = submenusRaw.docs.map((d) => ({ id: d.id, ...d.data() })).filter((s) => !s.deleted)
  const features = featuresRaw.docs.map((d) => ({ id: d.id, ...d.data() })).filter((f) => !f.deleted)
  const roles = rolesRaw.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byOrder)
  const rolePermissions = {}
  for (const d of permissionsRaw.docs) {
    rolePermissions[d.id] = d.data().featureIds || []
  }

  // 7. Organización de trabajo del usuario
  //    - Membresías activas (usuario ↔ empresa con roles de empresa).
  //    - Asignaciones activas (rol con alcance de sucursal/almacén).
  //      Las vencidas se deshabilitan automáticamente (regla sección 11).
  const allMemberships = membershipsRaw.docs.map((d) => ({ id: d.id, ...d.data() }))
  const memberships = allMemberships.filter((m) => m.userId === uid && !m.deleted && m.enabled !== false)

  const allAssignments = assignmentsRaw.docs.map((d) => ({ id: d.id, ...d.data() }))
  let assignments = allAssignments.filter(
    (a) => a.userId === uid && !a.deleted && a.enabled !== false && !isExpired(a.expiryDate)
  )
  // Depuración en segundo plano de asignaciones vencidas
  const expiredMine = allAssignments.filter((a) => a.userId === uid && !a.deleted && a.enabled !== false && isExpired(a.expiryDate))
  if (expiredMine.length > 0) {
    pruneExpiredAssignments(envId, uid).catch(() => {})
  }

  const locationPermissions = locationPermsRaw.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((lp) => !lp.deleted)

  const companies = companiesRaw.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => !c.deleted)
  const branches = branchesRaw.docs.map((d) => ({ id: d.id, ...d.data() })).filter((b) => !b.deleted)
  const warehouses = warehousesRaw.docs.map((d) => ({ id: d.id, ...d.data() })).filter((w) => !w.deleted)

  // 8. Modelo jerárquico v1.2.0 del usuario (ordenado por `order` asc)
  const activeOwn = (u) => u.userId === uid && !u.deleted && u.enabled !== false
  const userCompanies = userCompaniesRaw.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter(activeOwn)
    .sort(byOrder)
  const userBranches = userBranchesRaw.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter(activeOwn)
    .sort(byOrder)
  const userRoles = userRolesRaw.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter(activeOwn)
    .sort(byOrder)

  return {
    ok: true,
    data: {
      profile,
      role,
      memberships,
      assignments,
      companies,
      branches,
      warehouses,
      catalog: { menus, submenus, features, roles, rolePermissions },
      locationPermissions,
      userCompanies,
      userBranches,
      userRoles,
    },
  }
}
