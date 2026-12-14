// ============================================================================
// CONTEXTO GLOBAL DE TRABAJO — EMPRESA → SUCURSAL → ROL (v1.2.0)
// ============================================================================
// Documentación funcional unificada: el contexto global de trabajo del
// usuario es la pieza central y transversal del sistema.
//
//   Empresa (etiqueta informativa editable)
//     └── Sucursal (selector dependiente de la empresa)
//           └── Rol (selector dependiente de la sucursal)
//
// - Escucha el estado de autenticación del entorno seleccionado.
// - Al iniciar/restaurarse la sesión carga: perfil, catálogo (roles, menús,
//   submenús, funcionalidades, permisos base), empresas y el MODELO DE
//   ASIGNACIONES JERÁRQUICO por usuario:
//       userCompanies  → { userId, companyId, order, isDefault, enabled }
//       userBranches   → { userId, companyId, branchId, order, isDefault, enabled }
//       userRoles      → { userId, companyId, branchId, roleId, order, isDefault, enabled }
// - Gestiona el CONTEXTO ACTIVO (empresa/sucursal/rol) con cascada:
//     · cambiar de empresa  → sucursal predeterminada → rol predeterminado
//     · cambiar de sucursal → rol predeterminado de esa sucursal
//     · cambiar de rol      → recalcula permisos y navegación
// - La selección se recuerda por usuario y entorno (localStorage) y se
//   valida contra las asignaciones vigentes (revocación = invalidación).
// - Calcula los PERMISOS EFECTIVOS según el rol activo con alcance de
//   sucursal (override en locationPermissions si existe, si no, base del rol)
//   y construye la navegación dinámica.
// - Expone `can(submenuKey, code)` y `myFeatures(submenuKey)`.
// ============================================================================

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { getAuthInstance, isFirebaseConfigured } from '../../config/firebase'
import { useEnvironment } from './EnvironmentContext'
import { loadUserSession, logout as authLogout } from '../services/authService'
import { ensureInitialData } from '../../seeding/seedService'
import {
  computeEffectiveFeatureIds,
  buildNavAndPermissions,
} from '../utils/permissions'
import { byOrder } from '../utils/format'

const AuthContext = createContext(null)

const workspaceStorageKey = (envId, uid) => `sm_workspace_${envId}_${uid}`

/**
 * Carga la sesión con "periodo de gracia": durante el registro,
 * onAuthStateChanged se dispara apenas se crea la cuenta en Firebase Auth,
 * ANTES de que el perfil exista en Firestore. Si la cuenta tiene menos de
 * 30 segundos, se reintenta brevemente antes de rechazar el acceso.
 */
async function loadUserSessionWithGrace(envId, fbUser, attempt = 0) {
  const result = await loadUserSession(envId, fbUser.uid)
  if (result.ok) return result

  if (result.code === 'NO_ENV_ACCESS' && attempt < 4) {
    const createdAt = Number(fbUser.metadata?.createdAt || 0)
    const isFreshAccount = Date.now() - createdAt < 30000
    if (isFreshAccount) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      return loadUserSessionWithGrace(envId, fbUser, attempt + 1)
    }
  }
  return result
}

const EMPTY_SESSION = {
  loading: false,
  user: null,
  profile: null,
  role: null,
  isSuperAdmin: false,
  catalog: null,
  memberships: [],
  assignments: [],
  locationPermissions: [],
  companies: [],
  branches: [],
  warehouses: [],
  roles: [],
  userCompanies: [],
  userBranches: [],
  userRoles: [],
  error: null,
  configError: false,
}

/** clave única de una opción de rol activo (alcance sucursal) */
function roleRefKey(roleId, branchId) {
  return `${roleId}::branch::${branchId || ''}`
}

export function AuthProvider({ children }) {
  const { envId } = useEnvironment()

  // Estado base (datos cargados desde Firestore al autenticarse)
  const [base, setBase] = useState({ ...EMPTY_SESSION, loading: true, user: null })

  // Contexto de trabajo seleccionado (Empresa / Sucursal / Rol)
  const [workspace, setWorkspace] = useState({ companyId: null, branchId: null, roleKey: null })

  const seededForEnv = useRef(null)
  const currentUid = useRef(null)

  useEffect(() => {
    let cancelled = false

    if (!isFirebaseConfigured(envId)) {
      setBase({ ...EMPTY_SESSION, configError: true })
      return undefined
    }

    setBase((s) => ({ ...s, loading: true, error: null, configError: false }))

    const auth = getAuthInstance(envId)

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (cancelled) return

      if (!fbUser) {
        // Al cerrar sesión se limpia la selección de contexto guardada
        if (currentUid.current) {
          window.localStorage.removeItem(workspaceStorageKey(envId, currentUid.current))
        }
        currentUid.current = null
        setBase({ ...EMPTY_SESSION })
        setWorkspace({ companyId: null, branchId: null, roleKey: null })
        return
      }
      currentUid.current = fbUser.uid

      try {
        const result = await loadUserSessionWithGrace(envId, fbUser)
        if (cancelled) return

        if (!result.ok) {
          // Sin acceso al entorno, deshabilitado o rol no disponible:
          // se cierra la sesión y se informa el motivo.
          await authLogout(envId).catch(() => {})
          if (cancelled) return
          setBase({ ...EMPTY_SESSION, error: result.code })
          return
        }

        const {
          profile,
          role,
          memberships,
          assignments,
          companies,
          branches,
          warehouses,
          catalog,
          locationPermissions,
          userCompanies,
          userBranches,
          userRoles,
        } = result.data
        const isSuperAdmin = profile.roleCode === 'SUPERADMIN'

        if (cancelled) return
        setBase({
          loading: false,
          user: fbUser,
          profile,
          role,
          isSuperAdmin,
          catalog,
          memberships,
          assignments,
          locationPermissions,
          companies,
          branches,
          warehouses,
          roles: catalog.roles || [],
          userCompanies,
          userBranches,
          userRoles,
          error: null,
          configError: false,
        })

        // Restaurar la última selección de contexto (por usuario y entorno)
        let saved = null
        try {
          saved = JSON.parse(window.localStorage.getItem(workspaceStorageKey(envId, fbUser.uid)) || 'null')
        } catch {
          saved = null
        }
        setWorkspace({
          companyId: saved?.companyId || null,
          branchId: saved?.branchId || null,
          roleKey: saved?.roleKey || null,
        })

        // Auto-configuración inicial idempotente (requerimientos 2 y 6.3),
        // disparada una sola vez por entorno cuando entra un superadmin.
        if (isSuperAdmin && seededForEnv.current !== envId) {
          seededForEnv.current = envId
          ensureInitialData(envId).catch((e) => console.warn('Auto-configuración inicial:', e?.message || e))
        }
      } catch (e) {
        console.error('Error al cargar la sesión:', e)
        if (cancelled) return
        setBase((s) => ({ ...s, loading: false, error: 'SESSION_ERROR' }))
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [envId])

  // -------------------------------------------------------------------------
  // Derivados: empresas visibles, sucursales, roles y permisos efectivos
  // (todo según el MODELO DE ASIGNACIONES del usuario — documentación §7)
  // -------------------------------------------------------------------------

  const byOrderField = (field) => (a, b) => Number(a[field] ?? 99) - Number(b[field] ?? 99)

  /** Empresas autorizadas del usuario, ordenadas por su prioridad personal */
  const visibleCompanies = useMemo(() => {
    if (base.isSuperAdmin) return [...base.companies].sort(byOrder)
    const entries = base.userCompanies
      .filter((u) => u.enabled !== false)
      .sort(byOrderField('order'))
    return entries
      .map((u) => base.companies.find((c) => c.id === u.companyId && !c.deleted))
      .filter(Boolean)
  }, [base.isSuperAdmin, base.companies, base.userCompanies])

  /** Empresa activa */
  const activeCompany = useMemo(
    () => visibleCompanies.find((c) => c.id === workspace.companyId) || null,
    [visibleCompanies, workspace.companyId]
  )

  /** Sucursales asignadas al usuario DENTRO de la empresa activa (§4) */
  const branchOptions = useMemo(() => {
    if (!workspace.companyId || base.isSuperAdmin) return []
    const entries = base.userBranches
      .filter((u) => u.companyId === workspace.companyId && u.enabled !== false)
      .sort(byOrderField('order'))
    return entries
      .map((u) => {
        const branch = base.branches.find((b) => b.id === u.branchId && !b.deleted)
        return branch ? { ...branch, order: u.order, isDefault: u.isDefault } : null
      })
      .filter(Boolean)
  }, [base.userBranches, base.branches, workspace.companyId, base.isSuperAdmin])

  /** Sucursal activa (validada contra las asignaciones vigentes) */
  const activeBranch = useMemo(
    () => branchOptions.find((b) => b.id === workspace.branchId) || null,
    [branchOptions, workspace.branchId]
  )

  /** Roles asignados al usuario EN la sucursal activa (§5) */
  const roleOptions = useMemo(() => {
    if (!workspace.branchId) return []
    const entries = base.userRoles
      .filter((u) => u.companyId === workspace.companyId && u.branchId === workspace.branchId && u.enabled !== false)
      .sort(byOrderField('order'))
    return entries.map((u) => {
      const role = base.roles.find((r) => r.id === u.roleId && !r.deleted && r.enabled !== false)
      if (!role) return null
      return {
        key: roleRefKey(u.roleId, u.branchId),
        roleId: u.roleId,
        scopeType: 'branch',
        scopeId: u.branchId,
        source: 'userRoles',
        sourceId: u.id,
        label: role.name,
        order: u.order,
        isDefault: u.isDefault,
      }
    }).filter(Boolean)
  }, [base.userRoles, base.roles, workspace.companyId, workspace.branchId])

  /** Rol activo: el guardado si sigue autorizado; si no, el predeterminado (§16) */
  const activeRoleRef = useMemo(() => {
    if (!workspace.branchId) return null
    const saved = roleOptions.find((o) => o.key === workspace.roleKey)
    if (saved) return saved
    const def = roleOptions.find((o) => o.isDefault) || roleOptions[0]
    return def || null
  }, [roleOptions, workspace.branchId, workspace.roleKey])

  // -------------------------------------------------------------------------
  // Normalización del contexto (§16, §20): la selección activa debe ser una
  // asignación vigente. Si fue revocada (o falta), se selecciona la
  // predeterminada y, si no, la primera disponible según el orden.
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (base.loading || !base.user || base.isSuperAdmin) return
    setWorkspace((ws) => {
      // Empresa inválida o ausente → predeterminada o la primera (§16)
      const companyOk = ws.companyId && visibleCompanies.some((c) => c.id === ws.companyId)
      let companyId = companyOk ? ws.companyId : null
      if (!companyId) {
        const def = base.userCompanies.find((u) => u.isDefault && u.enabled !== false && visibleCompanies.some((c) => c.id === u.companyId))
        companyId = def?.companyId || visibleCompanies[0]?.id || null
      }

      // Sucursal inválida para la empresa → predeterminada o la primera
      const branchEntries = companyId ? base.userBranches.filter((u) => u.companyId === companyId && u.enabled !== false) : []
      const validBranch = (id) => branchEntries.some((u) => u.branchId === id && base.branches.some((b) => b.id === id && !b.deleted))
      let branchId = ws.branchId && validBranch(ws.branchId) ? ws.branchId : null
      if (!branchId && branchEntries.length > 0) {
        const def = branchEntries.find((u) => u.isDefault) || [...branchEntries].sort(byOrderField('order'))[0]
        branchId = def.branchId
      }

      // Rol inválido para la sucursal → predeterminado o el primero
      const roleEntries = branchId ? base.userRoles.filter((u) => u.companyId === companyId && u.branchId === branchId && u.enabled !== false) : []
      const roleKeyOf = (r) => roleRefKey(r.roleId, r.branchId)
      const validRole = (key) => roleEntries.some((r) => roleKeyOf(r) === key)
      let roleKey = ws.roleKey && validRole(ws.roleKey) ? ws.roleKey : null
      if (!roleKey && roleEntries.length > 0) {
        const def = roleEntries.find((r) => r.isDefault) || [...roleEntries].sort(byOrderField('order'))[0]
        roleKey = roleKeyOf(def)
      }

      if (companyId === ws.companyId && branchId === ws.branchId && roleKey === ws.roleKey) return ws
      return { companyId, branchId, roleKey }
    })
  }, [base.loading, base.user, base.isSuperAdmin, visibleCompanies, base.userCompanies, base.userBranches, base.userRoles, base.branches])

  // -------------------------------------------------------------------------
  // Permisos efectivos y navegación
  // -------------------------------------------------------------------------

  const effectiveFeatureIds = useMemo(
    () =>
      computeEffectiveFeatureIds({
        isSuperAdmin: base.isSuperAdmin,
        globalRoleId: base.profile?.roleId,
        rolePermissions: base.catalog?.rolePermissions || {},
        memberships: base.memberships,
        assignments: base.assignments,
        locationPermissions: base.locationPermissions,
        activeCompanyId: workspace.companyId,
        activeRoleRef,
      }),
    [base.isSuperAdmin, base.profile, base.catalog, base.memberships, base.assignments, base.locationPermissions, workspace.companyId, activeRoleRef]
  )

  const derived = useMemo(() => {
    if (!base.catalog) {
      return { permissions: {}, featuresBySubmenu: {}, nav: [], allSubmenus: [], allFeatures: [] }
    }
    const result = buildNavAndPermissions({
      menus: base.catalog.menus,
      submenus: base.catalog.submenus,
      features: base.catalog.features,
      effectiveFeatureIds,
    })
    // "Mi empresa" solo tiene sentido con una empresa activa (§8, §9)
    if (!base.isSuperAdmin && !workspace.companyId) {
      result.nav = result.nav
        .map((m) => ({ ...m, submenus: m.submenus.filter((s) => s.key !== 'mycompany') }))
        .filter((m) => m.submenus.length > 0)
    }
    return result
  }, [base.catalog, effectiveFeatureIds, base.isSuperAdmin, workspace.companyId])

  // -------------------------------------------------------------------------
  // Acciones del contexto de trabajo (§18: sin cerrar sesión)
  // -------------------------------------------------------------------------

  const persistWorkspace = useCallback(
    (next) => {
      if (base.user?.uid) {
        window.localStorage.setItem(workspaceStorageKey(envId, base.user.uid), JSON.stringify(next))
      }
    },
    [base.user, envId]
  )

  /** Cambia la empresa activa (§18.1): cascada sucursal → rol */
  const setActiveCompany = useCallback(
    (companyId) => {
      // Sucursal y rol predeterminados de la nueva empresa
      const branchEntries = companyId ? base.userBranches.filter((u) => u.companyId === companyId && u.enabled !== false) : []
      const defBranch = branchEntries.find((u) => u.isDefault) || [...branchEntries].sort(byOrderField('order'))[0]
      const branchId = defBranch?.branchId || null
      let roleKey = null
      if (branchId) {
        const roleEntries = base.userRoles.filter((u) => u.companyId === companyId && u.branchId === branchId && u.enabled !== false)
        const defRole = roleEntries.find((r) => r.isDefault) || [...roleEntries].sort(byOrderField('order'))[0]
        roleKey = defRole ? roleRefKey(defRole.roleId, defRole.branchId) : null
      }
      const next = { companyId, branchId, roleKey }
      setWorkspace(next)
      persistWorkspace(next)
    },
    [base.userBranches, base.userRoles, persistWorkspace]
  )

  /** Cambia la sucursal activa (§18.2): rol predeterminado de la sucursal */
  const setActiveBranch = useCallback(
    (branchId) => {
      const roleEntries = branchId ? base.userRoles.filter((u) => u.companyId === workspace.companyId && u.branchId === branchId && u.enabled !== false) : []
      const defRole = roleEntries.find((r) => r.isDefault) || [...roleEntries].sort(byOrderField('order'))[0]
      const roleKey = defRole ? roleRefKey(defRole.roleId, defRole.branchId) : null
      const next = { ...workspace, branchId, roleKey }
      setWorkspace(next)
      persistWorkspace(next)
    },
    [base.userRoles, workspace.companyId, workspace, persistWorkspace]
  )

  /** Cambia el rol activo (§18.3): recálculo de permisos */
  const setActiveRole = useCallback(
    (roleKey) => {
      const next = { ...workspace, roleKey }
      setWorkspace(next)
      persistWorkspace(next)
    },
    [workspace, persistWorkspace]
  )

  /**
   * Recarga empresas, sucursales y asignaciones del usuario (tras aceptar
   * una invitación, recibir una asignación o que un administrador cambie
   * sus accesos).
   */
  const refreshMyOrganization = useCallback(async () => {
    if (!base.user || !base.catalog) return
    const uid = base.user.uid
    const result = await loadUserSession(envId, uid)
    if (!result.ok) return
    const {
      memberships,
      assignments,
      companies,
      branches,
      warehouses,
      locationPermissions,
      userCompanies,
      userBranches,
      userRoles,
    } = result.data
    setBase((s) => ({
      ...s,
      memberships,
      assignments,
      companies,
      branches,
      warehouses,
      locationPermissions,
      userCompanies: userCompanies.filter((u) => u.userId === uid),
      userBranches: userBranches.filter((u) => u.userId === uid),
      userRoles: userRoles.filter((u) => u.userId === uid),
    }))
  }, [base.user, base.catalog, envId])

  /** Permisos efectivos del contexto activo */
  const can = useCallback(
    (submenuKey, code) => Boolean(derived.permissions?.[submenuKey]?.[code]),
    [derived.permissions]
  )

  const value = useMemo(() => {
    const activeRoleId = activeRoleRef?.roleId || null
    return {
      ...base,
      // Contexto de trabajo global (Empresa → Sucursal → Rol)
      workspace,
      visibleCompanies,
      activeCompany,
      branchOptions,
      activeBranch,
      activeRoleId,
      activeRoleRef,
      roleOptions,
      // Compatibilidad: la "ubicación activa" de las pantallas de
      // organización es la sucursal activa del contexto
      activeLocation: activeBranch ? { id: activeBranch.id, type: 'branch', name: activeBranch.name, code: activeBranch.code } : null,
      setActiveCompany,
      setActiveBranch,
      setActiveRole,
      refreshMyOrganization,
      // Permisos y navegación (efectivos según contexto)
      permissions: derived.permissions,
      nav: derived.nav,
      allSubmenus: derived.allSubmenus,
      allFeatures: derived.allFeatures,
      featuresBySubmenu: derived.featuresBySubmenu,
      can,
      /** Funcionalidades habilitadas para el contexto activo en un submenú */
      myFeatures: (submenuKey) =>
        (derived.featuresBySubmenu?.[submenuKey] || []).filter(
          (f) => f.enabled !== false && Boolean(derived.permissions?.[submenuKey]?.[f.code])
        ),
    }
  }, [
    base,
    workspace,
    visibleCompanies,
    activeCompany,
    branchOptions,
    activeBranch,
    activeRoleRef,
    roleOptions,
    setActiveCompany,
    setActiveBranch,
    setActiveRole,
    refreshMyOrganization,
    derived,
    can,
  ])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return ctx
}
