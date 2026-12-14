// ============================================================================
// LÓGICA DE PERMISOS EFECTIVOS (modelo v1.1.0) — funciones PURAS
// ============================================================================
// La autorización de un usuario NO es una lista fija: depende del CONTEXTO
// DE TRABAJO activo (Empresa / Rol / Ubicación), como exigen los
// requerimientos (secciones 8.1, 9.5 y 11):
//
//   Superadministrador
//     → permisos de su rol global (role_superadmin). Por semilla tiene todas
//       las funcionalidades, pero son CONFIGURABLES: tener el rol no implica
//       que toda operación esté habilitada (sección 4.2).
//
//   Usuario sin empresa activa
//     → permisos del rol global de respaldo del perfil (Consulta).
//
//   Usuario con empresa activa y ROL DE EMPRESA (membresía)
//     → permisos base del rol: permissions/{roleId}.featureIds.
//
//   Usuario con empresa activa y ROL DE UBICACIÓN (asignación a sucursal o
//   almacén, no vencida)
//     → permisos del rol CON ALCANCE DE UBICACIÓN: si existe un override en
//       locationPermissions, se usan esos; si no, los base del rol.
//
//   Los permisos efectivos se recalculan al cambiar de empresa, rol o
//   ubicación, y de ellos depende la navegación dinámica.
// ============================================================================

import { byOrder } from './format'

/**
 * Construye el mapa de catálogo: funcionalidades agrupadas por submenú y
 * el mapa submenuId → submenu.
 */
export function buildCatalog(submenus = [], features = []) {
  const submenusById = new Map(submenus.map((s) => [s.id, s]))
  const featuresBySubmenuKey = {}
  for (const f of features) {
    if (f.deleted) continue
    const sub = submenusById.get(f.submenuId)
    if (!sub) continue
    if (!featuresBySubmenuKey[sub.key]) featuresBySubmenuKey[sub.key] = []
    featuresBySubmenuKey[sub.key].push(f)
  }
  for (const key of Object.keys(featuresBySubmenuKey)) {
    featuresBySubmenuKey[key].sort(byOrder)
  }
  return { submenusById, featuresBySubmenuKey }
}

/** clave única de una opción de rol activo */
export function roleRefKey({ roleId, scopeType = 'company', scopeId = null }) {
  return `${roleId}::${scopeType}::${scopeId || ''}`
}

/**
 * Opciones de rol del usuario dentro de una empresa:
 *   - Roles de membresía (alcance "Empresa").
 *   - Roles de asignaciones activas (alcance "Sucursal X" / "Almacén Y").
 * Cada opción referencia su origen para poder revocarla/inspeccionarla.
 */
export function buildRoleOptions({ memberships = [], assignments = [], companyId, roles = [], branches = [], warehouses = [] }) {
  if (!companyId) return []
  const rolesById = new Map(roles.map((r) => [r.id, r]))
  const branchById = new Map(branches.map((b) => [b.id, b]))
  const warehouseById = new Map(warehouses.map((w) => [w.id, w]))

  const options = []
  const membership = memberships.find((m) => m.companyId === companyId)
  for (const roleId of membership?.roleIds || []) {
    const role = rolesById.get(roleId)
    if (!role || role.deleted || role.enabled === false) continue
    options.push({
      key: roleRefKey({ roleId, scopeType: 'company', scopeId: null }),
      roleId,
      scopeType: 'company',
      scopeId: null,
      source: 'membership',
      sourceId: membership.id,
      label: `${role.name} · Empresa`,
    })
  }
  for (const a of assignments.filter((x) => x.companyId === companyId)) {
    const role = rolesById.get(a.roleId)
    if (!role || role.deleted || role.enabled === false) continue
    const locName =
      a.locationType === 'branch'
        ? branchById.get(a.locationId)?.name || 'Sucursal'
        : warehouseById.get(a.locationId)?.name || 'Almacén'
    const locTypeLabel = a.locationType === 'branch' ? 'Sucursal' : 'Almacén'
    options.push({
      key: roleRefKey({ roleId: a.roleId, scopeType: a.locationType, scopeId: a.locationId }),
      roleId: a.roleId,
      scopeType: a.locationType,
      scopeId: a.locationId,
      source: 'assignment',
      sourceId: a.id,
      label: `${role.name} · ${locTypeLabel} ${locName}`,
      assignmentId: a.id,
    })
  }
  return options
}

/**
 * Permisos EFECTIVOS (ids de funcionalidad) para el contexto activo.
 * Ver el diagrama del encabezado del archivo.
 */
export function computeEffectiveFeatureIds({
  isSuperAdmin,
  globalRoleId,
  rolePermissions = {},
  memberships = [],
  assignments = [],
  locationPermissions = [],
  activeCompanyId = null,
  activeRoleRef = null,
}) {
  // 1. Superadministrador: permisos de su rol global (configurables).
  if (isSuperAdmin) {
    return new Set(rolePermissions['role_superadmin'] || [])
  }

  // 2. Sin empresa activa: rol global de respaldo del perfil (Consulta).
  if (!activeCompanyId || !activeRoleRef) {
    return new Set(rolePermissions[globalRoleId || 'role_consult'] || [])
  }

  // 3. Rol con alcance de UBICACIÓN: el override de la ubicación manda;
  //    si no existe, se usan los permisos base del rol.
  if (activeRoleRef.scopeType === 'branch' || activeRoleRef.scopeType === 'warehouse') {
    const override = locationPermissions.find(
      (lp) =>
        lp.locationType === activeRoleRef.scopeType &&
        lp.locationId === activeRoleRef.scopeId &&
        lp.roleId === activeRoleRef.roleId
    )
    if (override) return new Set(override.featureIds || [])
  }

  // 4. Rol de empresa (o de ubicación sin override): permisos base.
  return new Set(rolePermissions[activeRoleRef.roleId] || [])
}

/**
 * Convierte un conjunto de featureIds en:
 *   - permissions: { [submenuKey]: { [featureCode]: true } }
 *   - featuresBySubmenu: catálogo completo (para pantallas de administración)
 *   - nav: menús con submenús visibles (permiso view) y sus features
 */
export function buildNavAndPermissions({ menus = [], submenus = [], features = [], effectiveFeatureIds = new Set() }) {
  const { submenusById, featuresBySubmenuKey } = buildCatalog(submenus, features)

  const permissions = {}
  for (const f of features) {
    if (f.deleted || !effectiveFeatureIds.has(f.id)) continue
    const sub = submenusById.get(f.submenuId)
    if (!sub) continue
    if (!permissions[sub.key]) permissions[sub.key] = {}
    permissions[sub.key][f.code] = true
  }

  const visibleSubmenus = submenus
    .filter((s) => !s.deleted && s.enabled !== false)
    .filter((s) => Boolean(permissions[s.key]?.view))
    .map((s) => ({
      ...s,
      features: (featuresBySubmenuKey[s.key] || []).filter((f) => f.enabled !== false),
    }))
    .sort(byOrder)

  const nav = menus
    .filter((m) => !m.deleted && m.enabled !== false)
    .map((m) => ({ ...m, submenus: visibleSubmenus.filter((s) => s.menuId === m.id) }))
    .filter((m) => m.submenus.length > 0)
    .sort(byOrder)

  return { permissions, featuresBySubmenu: featuresBySubmenuKey, nav, allSubmenus: submenus, allFeatures: features }
}
