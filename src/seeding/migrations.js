// ============================================================================
// SISTEMA DE MIGRACIONES DE DATOS (requerimiento 14)
// ============================================================================
// Permite reconstruir o volver a inicializar la estructura de Firestore sin
// destruir la información registrada (usuarios, empresas, sucursales, etc.).
//
// Cada migración:
//   - Tiene una `version` única y creciente (formato semver).
//   - Es IDEMPOTENTE: puede ejecutarse varias veces sin duplicar.
//   - NUNCA elimina datos registrados por los usuarios: como máximo crea
//     documentos faltantes o FUSIONA listas de permisos (agregando, jamás
//     quitando funcionalidades otorgadas manualmente).
//
// Versiones de control en `environments/{env}/settings/general`:
//   - schemaVersion    : versión de la ESTRUCTURA de datos esperada.
//   - seedVersion      : versión de la SEMILLA base instalada.
//   - migrationVersion : última migración aplicada.
//
// ¿CÓMO AGREGAR UNA MIGRACIÓN NUEVA EN EL FUTURO?
//   1. Incrementa SCHEMA_VERSION en ./initialData.js.
//   2. Agrega un objeto { version, description, up(envId, ctx) } a MIGRATIONS.
//   3. La app y el script de instalación la aplicarán automáticamente.
// ============================================================================

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { getDbInstance } from '../config/firebase'
import { createIfMissing, overwriteDoc, getById, listAll } from '../shared/services/firestoreService'
import {
  SCHEMA_VERSION,
  INITIAL_ROLES,
  INITIAL_MENUS,
  INITIAL_SUBMENUS,
  INITIAL_FEATURES,
  INITIAL_PERMISSIONS,
  DEMO_COMPANIES,
  DEMO_BRANCHES,
  DEMO_WAREHOUSES,
  DEMO_LOCATION_PERMISSIONS,
  VENTAS_DEMO_STOCK_CENTRAL,
  VENTAS_DEMO_PRECIOS,
  VENTAS_DEMO_VARIABLES_CARRITO,
  featureIds,
} from './initialData'

const path = (envId, ...parts) => ['environments', envId, ...parts].join('/')

/** Compara dos versiones semver: -1 | 0 | 1 */
export function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map(Number)
  const pb = String(b || '0').split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** Ids de features de un submenú por key (para fusiones de permisos) */
const FEATURE_IDS_BY_ROLE = Object.fromEntries(INITIAL_PERMISSIONS.map((p) => [p.roleId, p.featureIds]))

/**
 * Funcionalidades de pantallas GLOBAL-ONLY del v1.1.0: "Usuarios" y el
 * listado global de "Empresas" pasan a ser exclusivas del Superadministrador.
 * En la migración se RETIRAN de los roles de empresa (ajuste deliberado del
 * modelo de seguridad, documentado en CHANGELOG; no afecta datos registrados).
 */
const GLOBAL_ONLY_FEATURE_IDS = [...featureIds('users'), ...featureIds('companies')]

/**
 * v1.1.0 — Organización multiempresa.
 * - Crea los submenús "Usuarios invitados" y "Empresa" y sus funcionalidades.
 * - Agrega las funcionalidades de asignación (assign_users / assign_roles).
 * - Ajusta los permisos de los roles del sistema al nuevo modelo:
 *   agrega las funcionalidades nuevas y retira de los roles de empresa el
 *   acceso a las pantallas globales (Usuarios / Empresas).
 * - Crea la organización de demostración si corresponde (solo HELP / --demo).
 */
async function migration_1_1_0(envId, { allowDemo } = {}) {
  let touched = 0

  // 1. Roles, menús y submenús (createIfMissing: no sobrescribe nada)
  for (const role of INITIAL_ROLES) {
    if (await createIfMissing(envId, 'roles', role.id, { ...role, deleted: false })) touched++
  }
  for (const menu of INITIAL_MENUS) {
    if (await createIfMissing(envId, 'menus', menu.id, { ...menu, deleted: false })) touched++
  }
  for (const sub of INITIAL_SUBMENUS) {
    if (await createIfMissing(envId, 'submenus', sub.id, { ...sub, deleted: false })) touched++
  }

  // 2. Funcionalidades (incluidas las nuevas de asignación e invitaciones)
  for (const feat of INITIAL_FEATURES) {
    if (await createIfMissing(envId, 'features', feat.id, { ...feat, deleted: false, enabled: true })) touched++
  }

  // 3. Permisos por rol al nuevo modelo:
  //    - UNIÓN con las funcionalidades nuevas (nunca se quitan permisos
  //      personalizados de módulos propios).
  //    - RETIRO de las pantallas globales (Usuarios/Empresas) en los roles
  //      de empresa: esos submenús ahora son exclusivos del Superadministrador.
  for (const [roleId, newFeatureIds] of Object.entries(FEATURE_IDS_BY_ROLE)) {
    const current = await getById(envId, 'permissions', roleId)
    if (!current) {
      await createIfMissing(envId, 'permissions', roleId, { roleId, featureIds: newFeatureIds })
      touched++
      continue
    }
    const existingIds = current.featureIds || []
    let merged = [...new Set([...existingIds, ...newFeatureIds])]
    if (roleId !== 'role_superadmin') {
      merged = merged.filter((id) => !GLOBAL_ONLY_FEATURE_IDS.includes(id))
    }
    const changed =
      merged.length !== existingIds.length || merged.some((id, i) => id !== existingIds[i])
    if (changed) {
      await overwriteDoc(envId, 'permissions', roleId, { roleId, featureIds: merged })
      touched++
    }
  }

  // 4. Organización de demostración (solo HELP / instalación con --demo).
  //    Las membresías y asignaciones de usuarios demo las crea el script
  //    de instalación (necesita resolver los uid reales de cada usuario).
  if (allowDemo) {
    for (const company of DEMO_COMPANIES) {
      if (await createIfMissing(envId, 'companies', company.id, { ...company, deleted: false })) touched++
    }
    for (const branch of DEMO_BRANCHES) {
      if (await createIfMissing(envId, 'branches', branch.id, { ...branch, deleted: false })) touched++
    }
    for (const wh of DEMO_WAREHOUSES) {
      if (await createIfMissing(envId, 'warehouses', wh.id, { ...wh, deleted: false })) touched++
    }
    for (const lp of DEMO_LOCATION_PERMISSIONS) {
      if (await createIfMissing(envId, 'locationPermissions', lp.id, { ...lp, deleted: false })) touched++
    }
  }

  return touched
}

/**
 * v1.5.0 — MÓDULO VENTAS Y CAJAS (Bóveda · Jornadas · Cajas · POS · Precios ·
 * Rollos · Traspasos).
 *  1. Crea el menú "Ventas y Cajas", sus 7 submenús y sus funcionalidades.
 *  2. FUSIONA permisos de los roles del sistema (unión: nunca quita otorgados).
 *  3. Agrega el flag `mostrarEnCarrito` a TODAS las variables textil que no
 *     lo tengan (default false, no destructivo).
 *  4. Solo HELP: siembra stock central + precios por sucursal de demostración
 *     para que el flujo Traspasos → POS sea operable de inmediato.
 */
async function migration_1_5_0(envId, { allowDemo } = {}) {
  let touched = 0

  // 1. Menú, submenús y funcionalidades del módulo Ventas (idempotente)
  for (const menu of INITIAL_MENUS) {
    if (await createIfMissing(envId, 'menus', menu.id, { ...menu, deleted: false })) touched++
  }
  for (const sub of INITIAL_SUBMENUS) {
    if (await createIfMissing(envId, 'submenus', sub.id, { ...sub, deleted: false })) touched++
  }
  for (const feat of INITIAL_FEATURES) {
    if (await createIfMissing(envId, 'features', feat.id, { ...feat, deleted: false, enabled: true })) touched++
  }

  // 2. Fusión de permisos (UNIÓN con las funcionalidades nuevas)
  for (const [roleId, newFeatureIds] of Object.entries(FEATURE_IDS_BY_ROLE)) {
    const current = await getById(envId, 'permissions', roleId)
    if (!current) {
      await createIfMissing(envId, 'permissions', roleId, { roleId, featureIds: newFeatureIds })
      touched++
      continue
    }
    const existingIds = current.featureIds || []
    const merged = [...new Set([...existingIds, ...newFeatureIds])]
    const changed = merged.length !== existingIds.length
    if (changed) {
      await overwriteDoc(envId, 'permissions', roleId, { roleId, featureIds: merged })
      touched++
    }
  }

  // 3. `mostrarEnCarrito` en variables textil (todas las empresas del entorno)
  const variables = await listAll(envId, 'textil_variables')
  for (const v of variables) {
    if (v.deleted) continue
    if (typeof v.mostrarEnCarrito !== 'boolean') {
      const demoFlag = allowDemo && VENTAS_DEMO_VARIABLES_CARRITO.includes(String(v.id))
      await overwriteDoc(envId, 'textil_variables', v.id, { ...v, mostrarEnCarrito: demoFlag })
      touched++
    }
  }

  // 4. Datos de demostración de ventas (solo HELP): stock central + precios
  if (allowDemo) {
    const stockActual = await listAll(envId, 'textil_stock')
    for (const s of VENTAS_DEMO_STOCK_CENTRAL) {
      if (!stockActual.some((x) => x.id === s.id)) {
        await createIfMissing(envId, 'textil_stock', s.id, { ...s, deleted: false })
        touched++
      }
    }
    const preciosActual = await listAll(envId, 'precios_sucursal')
    for (const p of VENTAS_DEMO_PRECIOS) {
      // El POS resuelve precios por ID determinista
      // {companyId}__{branchId}__{proveedorId}__{telaId} (preciosService).
      const idDeterminista = `${p.companyId}__${p.branchId}__${p.proveedorId}__${p.telaId}`
      if (!preciosActual.some((x) => x.id === idDeterminista)) {
        await createIfMissing(envId, 'precios_sucursal', idDeterminista, {
          ...p,
          id: idDeterminista,
          deleted: false,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        })
        touched++
      }
    }
  }

  return touched
}

/**
 * v1.6.0 — REPORTES DEL ROL CONSULTA.
 *
 * Crea el menú Consultas, dos submenús y sus funcionalidades.
 * Fusiona los permisos de consulta sin sobrescribir permisos personalizados.
 */
async function migration_1_6_0(envId) {
  let touched = 0

  const menu = INITIAL_MENUS.find((x) => x.id === 'menu_consultas')

  const submenus = INITIAL_SUBMENUS.filter(
    (x) =>
      x.id === 'sub_consultas_ventas_dia' ||
      x.id === 'sub_consultas_stock_sucursal'
  )

  const features = INITIAL_FEATURES.filter(
    (x) =>
      x.submenuId === 'sub_consultas_ventas_dia' ||
      x.submenuId === 'sub_consultas_stock_sucursal'
  )

  if (menu) {
    if (
      await createIfMissing(envId, 'menus', menu.id, {
        ...menu,
        deleted: false,
      })
    ) touched++
  }

  for (const sub of submenus) {
    if (
      await createIfMissing(envId, 'submenus', sub.id, {
        ...sub,
        deleted: false,
      })
    ) touched++
  }

  for (const feature of features) {
    if (
      await createIfMissing(envId, 'features', feature.id, {
        ...feature,
        deleted: false,
        enabled: true,
      })
    ) touched++
  }

  // Solo el rol Consulta recibe estos dos permisos nuevos.
  const nuevosPermisos = [
    ...featureIds('ventas_reporte_ventas_dia', ['view']),
    ...featureIds('ventas_reporte_stock_sucursal', ['view']),
  ]

  const current = await getById(envId, 'permissions', 'role_consult')

  if (current) {
    const anteriores = current.featureIds || []
    const fusionados = [...new Set([...anteriores, ...nuevosPermisos])]

    if (fusionados.length !== anteriores.length) {
      await overwriteDoc(envId, 'permissions', 'role_consult', {
        ...current,
        roleId: 'role_consult',
        featureIds: fusionados,
      })
      touched++
    }
  } else {
    await createIfMissing(envId, 'permissions', 'role_consult', {
      roleId: 'role_consult',
      featureIds: nuevosPermisos,
    })
    touched++
  }

  return touched
}

/** Registro de migraciones del sistema (ordenadas por versión) */
export const MIGRATIONS = [
  {
    version: '1.1.0',
    description:
      'Organización multiempresa: submenús de Usuarios invitados y Empresa, funcionalidades de asignación por ubicación, fusión de permisos al nuevo modelo y organización de demostración.',
    up: migration_1_1_0,
  },
  {
    version: '1.5.0',
    description:
      'Módulo Ventas y Cajas: menú con 7 submenús (bóveda, jornada, mi caja, POS, precios, rollos, traspasos), funcionalidades y permisos fusionados, flag mostrarEnCarrito en variables y datos demo (stock central + precios).',
    up: migration_1_5_0,
  },
  {
    version: '1.6.0',
    description: 'Menú Consultas con reportes de ventas por usuario y stock por sucursal para el rol Consulta.',
    up: migration_1_6_0,
  },
]

/**
 * Aplica las migraciones pendientes a un entorno.
 * Devuelve { applied: [versiones], from, to }.
 *
 * @param {string} envId      id del entorno (help | prod | ...)
 * @param {object} options    { allowDemo }: crear datos de demostración.
 */
export async function runPendingMigrations(envId, { allowDemo = false } = {}) {
  const db = getDbInstance(envId)
  const settingsRef = doc(db, path(envId, 'settings', 'general'))
  const snap = await getDoc(settingsRef)
  const settings = snap.exists() ? snap.data() : {}
  const from = settings.migrationVersion || '1.0.0'

  const pending = MIGRATIONS.filter((m) => compareVersions(m.version, from) > 0).sort(
    (a, b) => compareVersions(a.version, b.version)
  )

  const applied = []
  for (const migration of pending) {
    await migration.up(envId, { allowDemo })
    applied.push(migration.version)
  }

  if (applied.length > 0 || !snap.exists()) {
    await setDoc(
      settingsRef,
      {
        ...(snap.exists() ? settings : {}),
        initialized: true,
        schemaVersion: SCHEMA_VERSION,
        seedVersion: settings.seedVersion || SCHEMA_VERSION,
        migrationVersion: applied.length > 0 ? applied[applied.length - 1] : from,
        ...(snap.exists() ? {} : { initializedAt: serverTimestamp(), version: SCHEMA_VERSION }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    )
  }

  return { applied, from, to: applied.length > 0 ? applied[applied.length - 1] : from }
}

/**
 * Utilidad para el script de instalación: fusión de permisos "de rol del
 * sistema" (usada al reinstalar sin destruir la configuración existente).
 */
export function systemRoleFeatureIds(roleId) {
  return FEATURE_IDS_BY_ROLE[roleId] || []
}
