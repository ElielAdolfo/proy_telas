// ============================================================================
// AUTO-CONFIGURACIÓN INICIAL + MIGRACIONES (requerimientos 2, 6.3 y 14)
// ============================================================================
// Al iniciar sesión un Superadministrador, el entorno se auto-configura:
//   1. SEMILLA BASE (solo si el entorno nunca fue inicializado): roles,
//      menús, submenús, funcionalidades y permisos iniciales.
//   2. MIGRACIONES PENDIENTES: actualizaciones de estructura versionadas
//      (schemaVersion / seedVersion / migrationVersion en settings/general).
//
// Todo es IDEMPOTENTE y NO DESTRUCTIVO: reejecutar la app o el instalador
// no duplica registros, no sobrescribe la configuración personalizada y
// jamás elimina usuarios, empresas, sucursales ni información registrada.
// ============================================================================

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { getDbInstance } from '../config/firebase'
import { createIfMissing } from '../shared/services/firestoreService'
import { runPendingMigrations } from './migrations'
import {
  INITIAL_ROLES,
  INITIAL_MENUS,
  INITIAL_SUBMENUS,
  INITIAL_FEATURES,
  INITIAL_PERMISSIONS,
  SCHEMA_VERSION,
} from './initialData'

const path = (envId, ...parts) => ['environments', envId, ...parts].join('/')

/**
 * Ejecuta la configuración inicial del entorno (semilla base si falta)
 * y luego las migraciones pendientes.
 *
 * @param {string} envId  id del entorno ('help' | 'prod' | ...)
 * @returns {Promise<{ initialized: boolean, migrations: string[] }>}
 */
export async function ensureInitialData(envId) {
  const db = getDbInstance(envId)

  // 1. ¿Ya fue inicializado este entorno?
  const settingsSnap = await getDoc(doc(db, path(envId, 'settings', 'general')))
  const wasInitialized = settingsSnap.exists() && settingsSnap.data().initialized === true

  // 2. Semilla base (solo entornos vírgenes)
  if (!wasInitialized) {
    for (const role of INITIAL_ROLES) {
      await createIfMissing(envId, 'roles', role.id, { ...role, deleted: false })
    }
    for (const menu of INITIAL_MENUS) {
      await createIfMissing(envId, 'menus', menu.id, { ...menu, deleted: false })
    }
    for (const sub of INITIAL_SUBMENUS) {
      await createIfMissing(envId, 'submenus', sub.id, { ...sub, deleted: false })
    }
    for (const feature of INITIAL_FEATURES) {
      await createIfMissing(envId, 'features', feature.id, { ...feature, deleted: false, enabled: true })
    }
    for (const perm of INITIAL_PERMISSIONS) {
      await createIfMissing(envId, 'permissions', perm.roleId, { roleId: perm.roleId, featureIds: perm.featureIds })
    }

    // Marca de inicialización (solo si no existía: nunca se sobrescribe)
    if (!settingsSnap.exists()) {
      await setDoc(doc(db, path(envId, 'settings', 'general')), {
        initialized: true,
        initializedAt: serverTimestamp(),
        version: SCHEMA_VERSION,
        schemaVersion: SCHEMA_VERSION,
        seedVersion: SCHEMA_VERSION,
        migrationVersion: '1.0.0',
      })
    }
  }

  // 3. Migraciones pendientes (la organización de demostración solo se crea
  //    en el entorno HELP; PROD nunca recibe datos de prueba).
  const result = await runPendingMigrations(envId, { allowDemo: envId === 'help' })

  return { initialized: !wasInitialized, migrations: result.applied }
}
