#!/usr/bin/env node

// ============================================================================
// INSTALADOR / SEMBRADO DE DATOS INICIALES - Sistema Modular
// HELP / PROD - Firebase Admin SDK
// ============================================================================

import admin from 'firebase-admin'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  INITIAL_ROLES,
  INITIAL_MENUS,
  INITIAL_SUBMENUS,
  INITIAL_FEATURES,
  INITIAL_PERMISSIONS,
  DEMO_USERS,
  DEMO_COMPANIES,
  DEMO_BRANCHES,
  DEMO_WAREHOUSES,
  DEMO_MEMBERSHIPS,
  DEMO_ASSIGNMENTS,
  DEMO_USER_ASSIGNMENTS,
  DEMO_LOCATION_PERMISSIONS,
  TEXTIL_DEMO_MONEDAS,
  TEXTIL_DEMO_PAISES,
  TEXTIL_DEMO_PROVEEDORES,
  TEXTIL_DEMO_TIPOS_TELA,
  TEXTIL_DEMO_COLORES,
  TEXTIL_DEMO_UNIDADES,
  TEXTIL_DEMO_VARIABLES,
  TEXTIL_DEMO_PTC,
  TEXTIL_DEMO_PTV,
  TEXTIL_DEMO_PRESUPUESTOS,
  TEXTIL_DEMO_PEDIDOS,
  SCHEMA_VERSION,
  featureIds,
} from '../src/seeding/initialData.js'

// ============================================================================
// 1. ARGUMENTOS
// ============================================================================

function parseArgs() {
  const raw = process.argv.slice(2)
  const args = { env: 'help', demo: false }

  for (let i = 0; i < raw.length; i++) {
    switch (raw[i]) {
      case '--env':
        args.env = raw[++i]
        break

      case '--demo':
        args.demo = true
        break

      case '--admin-email':
        args.adminEmail = raw[++i]
        break

      case '--admin-password':
        args.adminPassword = raw[++i]
        break

      case '--project':
        args.project = raw[++i]
        break

      case '--help':
      case '-h':
        args.help = true
        break

      default:
        throw new Error(`Argumento desconocido: ${raw[i]}`)
    }
  }

  return args
}

const args = parseArgs()

if (args.help) {
  console.log(`
USO:

HELP:
node scripts/seed.mjs --env help

PROD:
node scripts/seed.mjs --env prod --admin-email admin@empresa.com --admin-password "ClaveSegura123"

PROYECTO EXPLÍCITO:
node scripts/seed.mjs --env prod --project invtelas --admin-email admin@empresa.com --admin-password "ClaveSegura123"
`)
  process.exit(0)
}

// ============================================================================
// 2. VALIDACIÓN DEL ENTORNO
// ============================================================================

const envId = String(args.env || 'help').trim().toLowerCase()

if (!['help', 'prod'].includes(envId)) {
  throw new Error('Entorno inválido. Utiliza --env help o --env prod.')
}

const usingEmulators = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST
)

// PROD nunca debe recibir datos demo.
if (envId === 'prod' && args.demo) {
  throw new Error(
    'No se permite --demo en PROD. Los datos demo pertenecen exclusivamente a HELP.'
  )
}

const allowDemo = envId === 'help'

// ============================================================================
// 3. VALIDACIÓN DE CREDENCIALES
// ============================================================================

if (!usingEmulators && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error(`
[!] No se encontraron credenciales de Firebase.

Para proyecto REAL utiliza:

PowerShell:

$env:GOOGLE_APPLICATION_CREDENTIALS = (Resolve-Path .\\serviceAccountKey.json).Path

node scripts/seed.mjs --env help

O:

node scripts/seed.mjs --env prod --admin-email admin@empresa.com --admin-password "ClaveSegura123"

Para EMULADORES:

FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
`)
  process.exit(1)
}

// ============================================================================
// 4. DETECCIÓN AUTOMÁTICA DEL PROYECTO FIREBASE
// ============================================================================

function defaultProjectId() {
  try {
    const rc = JSON.parse(
      readFileSync(
        new URL('../.firebaserc', import.meta.url),
        'utf8'
      )
    )

    return rc.projects?.default || null
  } catch {
    return null
  }
}

function projectIdFromDotEnv() {
  try {
    const content = readFileSync(
      new URL('../.env', import.meta.url),
      'utf8'
    )

    const match = content.match(
      /^\s*VITE_FB_PROJECT_ID\s*=\s*['"]?([^'"\r\n#]+)['"]?\s*$/m
    )

    return match?.[1]?.trim() || null
  } catch {
    return null
  }
}

function projectIdFromCredentials() {
  const credentialsPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS

  if (!credentialsPath) return null

  const absolutePath = resolve(
    process.cwd(),
    credentialsPath
  )

  let credentials

  try {
    credentials = JSON.parse(
      readFileSync(absolutePath, 'utf8')
    )
  } catch (error) {
    throw new Error(
      `No se pudo leer el archivo de credenciales: ${error.message}`
    )
  }

  if (!credentials.project_id) {
    throw new Error(
      'El archivo de credenciales no contiene project_id.'
    )
  }

  return credentials.project_id
}

const credentialsProjectId = usingEmulators
  ? null
  : projectIdFromCredentials()

const envProjectId = projectIdFromDotEnv()

const firebaseCliProjectId = defaultProjectId()

// Prioridad:
// 1. Argumento explícito.
// 2. Proyecto de las credenciales.
// 3. GOOGLE_CLOUD_PROJECT.
// 4. Proyecto del .env.
// 5. Proyecto de .firebaserc.

const projectId =
  args.project ||
  credentialsProjectId ||
  process.env.GOOGLE_CLOUD_PROJECT ||
  envProjectId ||
  firebaseCliProjectId

if (!projectId) {
  throw new Error(
    'No se pudo determinar el proyecto Firebase.'
  )
}

// ============================================================================
// 5. PROTECCIÓN CONTRA PROYECTOS INCORRECTOS
// ============================================================================

if (
  credentialsProjectId &&
  args.project &&
  args.project !== credentialsProjectId
) {
  throw new Error(
    `El proyecto indicado (${args.project}) no coincide con las credenciales (${credentialsProjectId}).`
  )
}

if (
  credentialsProjectId &&
  process.env.GOOGLE_CLOUD_PROJECT &&
  process.env.GOOGLE_CLOUD_PROJECT !== credentialsProjectId
) {
  throw new Error(
    `GOOGLE_CLOUD_PROJECT no coincide con las credenciales Firebase.`
  )
}

if (
  credentialsProjectId &&
  envProjectId &&
  envProjectId !== credentialsProjectId
) {
  throw new Error(
    `VITE_FB_PROJECT_ID (${envProjectId}) no coincide con las credenciales (${credentialsProjectId}).`
  )
}

console.log('\n========================================')
console.log(' CONFIGURACIÓN FIREBASE')
console.log('========================================')
console.log(`Proyecto: ${projectId}`)
console.log(`Entorno: ${envId.toUpperCase()}`)
console.log(`Modo: ${usingEmulators ? 'EMULADORES' : 'PROYECTO REAL'}`)

if (
  firebaseCliProjectId &&
  firebaseCliProjectId !== projectId
) {
  console.warn(
    `[AVISO] .firebaserc apunta a ${firebaseCliProjectId}. Se utilizará ${projectId}.`
  )
}

// ============================================================================
// 6. INICIALIZACIÓN FIREBASE ADMIN
// ============================================================================

const appOptions = {
  projectId,
}

if (!usingEmulators) {
  appOptions.credential =
    admin.credential.applicationDefault()
}

admin.initializeApp(appOptions)

const db = admin.firestore()
const auth = admin.auth()

const ts = () =>
  admin.firestore.FieldValue.serverTimestamp()

// Todas las colecciones del sistema utilizan esta ruta.
const path = (...parts) =>
  ['environments', envId, ...parts].join('/')

// ============================================================================
// 7. CONTADORES
// ============================================================================

let created = 0
let skipped = 0
let merged = 0

// ============================================================================
// 8. FUNCIONES GENERALES
// ============================================================================

async function seedIfMissing(docPath, data) {
  const ref = db.doc(docPath)

  const snapshot = await ref.get()

  if (snapshot.exists) {
    skipped++
    return false
  }

  await ref.set({
    ...data,
    createdAt: ts(),
    updatedAt: ts(),
  })

  created++

  return true
}

// ============================================================================
// 9. USUARIOS FIREBASE AUTH
// ============================================================================

async function ensureAuthUser({
  email,
  password,
  fullName,
}) {
  try {
    const user = await auth.getUserByEmail(email)

    skipped++

    // No cambiar contraseñas de usuarios existentes.
    return user.uid

  } catch (error) {

    // Solo crear cuando Firebase confirma que no existe.
    // No ocultar errores de permisos o conexión.
    if (error?.code !== 'auth/user-not-found') {
      throw error
    }

    const user = await auth.createUser({
      email,
      password,
      emailVerified: false,
      displayName: fullName,
      disabled: false,
    })

    created++

    return user.uid
  }
}

// ============================================================================
// 10. CREACIÓN DE USUARIOS EN FIRESTORE
// ============================================================================

async function ensureUser({
  username,
  email,
  password,
  fullName,
  roleId,
  roleCode,
}) {
  const uid = await ensureAuthUser({
    email,
    password,
    fullName,
  })

  await seedIfMissing(
    `${path('users')}/${uid}`,
    {
      uid,
      username,
      email,
      fullName,
      roleId,
      roleCode,
      enabled: true,
      deleted: false,
    }
  )

  await seedIfMissing(
    `${path('usernames')}/${username}`,
    {
      uid,
      email,
      username,
    }
  )

  return uid
}

// ============================================================================
// 11. PERMISOS Y FUNCIONALIDADES
// ============================================================================

const GLOBAL_ONLY_FEATURE_IDS = [
  ...featureIds('users'),
  ...featureIds('companies'),
]

const PERMISSIONS_BY_ROLE = Object.fromEntries(
  INITIAL_PERMISSIONS.map((p) => [
    p.roleId,
    p.featureIds,
  ])
)

async function mergeRolePermissions() {
  for (
    const [roleId, newFeatureIds]
    of Object.entries(PERMISSIONS_BY_ROLE)
  ) {
    const ref = db.doc(
      `${path('permissions')}/${roleId}`
    )

    const snapshot = await ref.get()

    if (!snapshot.exists) {
      await ref.set({
        roleId,
        featureIds: newFeatureIds,
        createdAt: ts(),
        updatedAt: ts(),
      })

      created++
      continue
    }

    const existingIds =
      snapshot.data().featureIds || []

    let mergedIds = [
      ...new Set([
        ...existingIds,
        ...newFeatureIds,
      ]),
    ]

    // Usuarios y empresas globales:
    // exclusivos del Superadministrador.
    if (roleId !== 'role_superadmin') {
      mergedIds = mergedIds.filter(
        (id) =>
          !GLOBAL_ONLY_FEATURE_IDS.includes(id)
      )
    }

    const changed =
      mergedIds.length !== existingIds.length ||
      mergedIds.some(
        (id, index) => id !== existingIds[index]
      )

    if (changed) {
      await ref.update({
        featureIds: mergedIds,
        updatedAt: ts(),
      })

      merged++
    }
  }
}

// ============================================================================
// 12. INSTALACIÓN PRINCIPAL
// ============================================================================

async function main() {

  console.log(
    `\n=== Sistema Modular v${SCHEMA_VERSION} · Instalación ${envId.toUpperCase()} ===`
  )

  console.log(
    usingEmulators
      ? 'Modo: EMULADORES locales'
      : 'Modo: proyecto REAL (Admin SDK)'
  )

  // --------------------------------------------------------------------------
  // 12.1 Documento raíz del entorno
  // --------------------------------------------------------------------------

  await seedIfMissing(
    `environments/${envId}`,
    {
      name: envId.toUpperCase(),
    }
  )

  // --------------------------------------------------------------------------
  // 12.2 Roles, menús, submenús y funcionalidades
  // --------------------------------------------------------------------------

  for (const role of INITIAL_ROLES) {
    await seedIfMissing(
      `${path('roles')}/${role.id}`,
      {
        ...role,
        deleted: false,
      }
    )
  }

  for (const menu of INITIAL_MENUS) {
    await seedIfMissing(
      `${path('menus')}/${menu.id}`,
      {
        ...menu,
        deleted: false,
      }
    )
  }

  for (const sub of INITIAL_SUBMENUS) {
    await seedIfMissing(
      `${path('submenus')}/${sub.id}`,
      {
        ...sub,
        deleted: false,
      }
    )
  }

  for (const feat of INITIAL_FEATURES) {
    await seedIfMissing(
      `${path('features')}/${feat.id}`,
      {
        ...feat,
        deleted: false,
        enabled: true,
      }
    )
  }

  await mergeRolePermissions()

  console.log('[OK] Roles, menús, submenús y permisos procesados.')

  // --------------------------------------------------------------------------
  // 12.3 ORGANIZACIÓN DEMO - EXCLUSIVA HELP
  // --------------------------------------------------------------------------

  if (allowDemo) {

    for (const company of DEMO_COMPANIES) {
      await seedIfMissing(
        `${path('companies')}/${company.id}`,
        {
          ...company,
          deleted: false,
        }
      )
    }

    for (const branch of DEMO_BRANCHES) {
      await seedIfMissing(
        `${path('branches')}/${branch.id}`,
        {
          ...branch,
          deleted: false,
        }
      )
    }

    for (const wh of DEMO_WAREHOUSES) {
      await seedIfMissing(
        `${path('warehouses')}/${wh.id}`,
        {
          ...wh,
          deleted: false,
        }
      )
    }

    for (const lp of DEMO_LOCATION_PERMISSIONS) {
      await seedIfMissing(
        `${path('locationPermissions')}/${lp.id}`,
        {
          ...lp,
          deleted: false,
        }
      )
    }

    console.log(
      `[OK] Organización demo: ${DEMO_COMPANIES.length} empresas · ${DEMO_BRANCHES.length} sucursales · ${DEMO_WAREHOUSES.length} almacenes`
    )
  }

  // --------------------------------------------------------------------------
  // 12.4 USUARIOS DEMO - EXCLUSIVOS HELP
  // --------------------------------------------------------------------------

  const uidByUsername = {}

  if (allowDemo) {
    for (const user of DEMO_USERS) {
      uidByUsername[user.username] =
        await ensureUser(user)
    }
  }

  // --------------------------------------------------------------------------
  // 12.5 MEMBRESÍAS Y ASIGNACIONES DEMO
  // --------------------------------------------------------------------------

  if (
    allowDemo &&
    Object.keys(uidByUsername).length > 0
  ) {

    const roleCodeById = Object.fromEntries(
      INITIAL_ROLES.map((r) => [
        r.id,
        r.code,
      ])
    )

    for (const membership of DEMO_MEMBERSHIPS) {

      const uid =
        uidByUsername[membership.username]

      if (!uid) continue

      await seedIfMissing(
        `${path('memberships')}/demo_mem_${membership.username}_${membership.companyId}`,
        {
          userId: uid,
          companyId: membership.companyId,
          roleIds: membership.roleIds,
          enabled: true,
          deleted: false,
        }
      )
    }

    for (const assignment of DEMO_ASSIGNMENTS) {

      const uid =
        uidByUsername[assignment.username]

      if (!uid) continue

      const roleCode =
        roleCodeById[assignment.roleId] || 'CUSTOM'

      await seedIfMissing(
        `${path('assignments')}/demo_asg_${assignment.username}_${assignment.locationId}_${roleCode}`,
        {
          userId: uid,
          companyId: assignment.companyId,
          roleId: assignment.roleId,
          locationType: assignment.locationType,
          locationId: assignment.locationId,
          startDate: null,
          expiryDate: null,
          enabled: true,
          deleted: false,
        }
      )
    }

    console.log(
      `[OK] Membresías demo: ${DEMO_MEMBERSHIPS.length} · Asignaciones: ${DEMO_ASSIGNMENTS.length}`
    )
  }

  // --------------------------------------------------------------------------
  // 12.6 ASIGNACIONES JERÁRQUICAS DEMO
  // --------------------------------------------------------------------------

  if (
    allowDemo &&
    Object.keys(uidByUsername).length > 0
  ) {

    const roleCodeById = Object.fromEntries(
      INITIAL_ROLES.map((r) => [
        r.id,
        r.code,
      ])
    )

    for (const entry of DEMO_USER_ASSIGNMENTS) {

      const uid =
        uidByUsername[entry.username]

      if (!uid) continue

      for (const comp of entry.companies) {

        await seedIfMissing(
          `${path('userCompanies')}/demo_uc_${entry.username}_${comp.companyId}`,
          {
            userId: uid,
            companyId: comp.companyId,
            order: comp.order,
            isDefault: comp.isDefault,
            enabled: true,
            deleted: false,
          }
        )

        for (const br of comp.branches) {

          await seedIfMissing(
            `${path('userBranches')}/demo_ub_${entry.username}_${br.branchId}`,
            {
              userId: uid,
              companyId: comp.companyId,
              branchId: br.branchId,
              order: br.order,
              isDefault: br.isDefault,
              enabled: true,
              deleted: false,
            }
          )

          for (const ro of br.roles) {

            const roleCode =
              roleCodeById[ro.roleId] || 'CUSTOM'

            await seedIfMissing(
              `${path('userRoles')}/demo_ur_${entry.username}_${br.branchId}_${roleCode}`,
              {
                userId: uid,
                companyId: comp.companyId,
                branchId: br.branchId,
                roleId: ro.roleId,
                order: ro.order,
                isDefault: ro.isDefault,
                enabled: true,
                deleted: false,
              }
            )
          }
        }
      }
    }

    console.log(
      `[OK] Asignaciones jerárquicas demo: ${DEMO_USER_ASSIGNMENTS.length} usuarios`
    )
  }

  // --------------------------------------------------------------------------
  // 12.7 GESTIÓN TEXTIL DEMO - EXCLUSIVA HELP
  // --------------------------------------------------------------------------

  if (allowDemo) {

    const textilCollections = [
      ['textil_monedas', TEXTIL_DEMO_MONEDAS],
      ['textil_paises', TEXTIL_DEMO_PAISES],
      ['textil_proveedores', TEXTIL_DEMO_PROVEEDORES],
      ['textil_tipos_tela', TEXTIL_DEMO_TIPOS_TELA],
      ['textil_colores', TEXTIL_DEMO_COLORES],
      ['textil_unidades', TEXTIL_DEMO_UNIDADES],
      ['textil_variables', TEXTIL_DEMO_VARIABLES],
      ['textil_prov_tela_color', TEXTIL_DEMO_PTC],
      ['textil_prov_tela_variable', TEXTIL_DEMO_PTV],
      ['textil_presupuestos', TEXTIL_DEMO_PRESUPUESTOS],
      ['textil_pedidos', TEXTIL_DEMO_PEDIDOS],
    ]

    let totalTextil = 0

    for (const [collection, documents] of textilCollections) {

      for (const doc of documents) {

        await seedIfMissing(
          `${path(collection)}/${doc.id}`,
          {
            ...doc,
            deleted: false,
          }
        )

        totalTextil++
      }
    }

    console.log(
      `[OK] Gestión Textil demo: 11 colecciones · ${totalTextil} documentos`
    )
  }

  // --------------------------------------------------------------------------
  // 12.8 SUPERADMINISTRADOR - PROD
  // --------------------------------------------------------------------------

  if (
    Boolean(args.adminEmail) !==
    Boolean(args.adminPassword)
  ) {
    throw new Error(
      'Debes proporcionar ambos argumentos: --admin-email y --admin-password.'
    )
  }

  if (args.adminEmail && args.adminPassword) {

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        String(args.adminEmail)
      )
    ) {
      throw new Error(
        'El correo del administrador no tiene un formato válido.'
      )
    }

    if (String(args.adminPassword).length < 8) {
      throw new Error(
        'La contraseña debe tener al menos 8 caracteres.'
      )
    }

    await ensureUser({
      username: 'admin',
      email: args.adminEmail,
      password: args.adminPassword,
      fullName: 'Superadministrador',
      roleId: 'role_superadmin',
      roleCode: 'SUPERADMIN',
    })

    console.log(
      '[OK] Superadministrador procesado.'
    )

  } else if (envId === 'prod') {

    console.log(
      '[AVISO] PROD sin credenciales de administrador.'
    )
  }

  // --------------------------------------------------------------------------
  // 12.9 CONFIGURACIÓN Y MARCA DE INICIALIZACIÓN
  // --------------------------------------------------------------------------

  const settingsRef = db.doc(
    `${path('settings')}/general`
  )

  const settingsSnap = await settingsRef.get()

  await settingsRef.set(
    {
      ...(settingsSnap.exists
        ? settingsSnap.data()
        : {}),

      initialized: true,

      schemaVersion: SCHEMA_VERSION,
      seedVersion: SCHEMA_VERSION,
      migrationVersion: SCHEMA_VERSION,

      updatedAt: ts(),

      ...(settingsSnap.exists
        ? {}
        : {
            initializedAt: ts(),
            version: SCHEMA_VERSION,
          }),
    },
    {
      merge: true,
    }
  )

  // --------------------------------------------------------------------------
  // 12.10 RESUMEN
  // --------------------------------------------------------------------------

  console.log('\n========================================')
  console.log(' INSTALACIÓN COMPLETADA')
  console.log('========================================')

  console.log(`Proyecto: ${projectId}`)
  console.log(`Entorno: ${envId.toUpperCase()}`)
  console.log(`Creados: ${created}`)
  console.log(`Omitidos: ${skipped}`)
  console.log(`Permisos fusionados: ${merged}`)

  if (allowDemo) {

    console.log('\nUSUARIOS DEMO (contraseña 123456):')

    console.log(
      'admin, gerente, sucursal, almacen, vendedor, consulta, juan, carla, marco, sofia'
    )

    console.log(
      'gerente = Administrador de Shing One'
    )

    console.log(
      'sucursal = Responsable de Sucursal Central'
    )

    console.log(
      'almacen = Almacenero Central'
    )

    console.log(
      'vendedor = Vendedor en dos sucursales'
    )

    console.log(
      'consulta = Miembro de dos empresas'
    )

    console.log(
      'Módulo Gestión Textil demo instalado.'
    )
  }

  console.log('\nProceso finalizado correctamente.\n')
}

// ============================================================================
// 13. EJECUCIÓN Y MANEJO DE ERRORES
// ============================================================================

main()
  .then(async () => {
    await admin.app().delete()
    process.exit(0)
  })
  .catch(async (error) => {

    console.error('\n========================================')
    console.error('[ERROR] INSTALACIÓN FALLIDA')
    console.error('========================================')

    console.error(error.message || error)

    try {
      await admin.app().delete()
    } catch {
      // La aplicación puede no haberse inicializado.
    }

    process.exit(1)
  })
