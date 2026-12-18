// ============================================================================
// REGISTRO DE MÓDULOS DEL SISTEMA (punto de extensión principal)
// ============================================================================
// Cada submenú configurado en la base de datos tiene un campo `key`
// (identificador interno). Este registro conecta ese key con la pantalla
// (componente) que lo implementa.
//
// ¿CÓMO AGREGAR UN MÓDULO NUEVO EN EL FUTURO?
//   1. Crea la carpeta src/modules/tu-modulo/screens/TuPantalla.jsx
//   2. Regístrala aquí:  tuModulo: lazy(() => import('...'))
//   3. Crea el submenú desde Administración -> Submenús con
//      identificador `tuModulo` y la ruta /tu-menu/tu-modulo
//   4. Configura sus funcionalidades y permisos en Administración -> Permisos
//   (Ver docs/AGREGAR-MODULOS.md para la guía completa)
//
// IMPORTANTE: las funcionalidades configuradas deben corresponder a
// operaciones reales implementadas por el módulo (requerimiento 3.3).
// ============================================================================

import { lazy } from 'react'

const registry = {
  // Módulo: Panel de control
  dashboard: lazy(() => import('./dashboard/screens/DashboardScreen')),

  // Módulo: Administración (global — Superadministrador)
  menus: lazy(() => import('./administration/screens/MenusScreen')),
  submenus: lazy(() => import('./administration/screens/SubmenusScreen')),
  roles: lazy(() => import('./administration/screens/RolesScreen')),
  permissions: lazy(() => import('./administration/screens/PermissionsScreen')),
  users: lazy(() => import('./administration/screens/UsersScreen')),

  // Módulo: Asignaciones de usuarios (modelo jerárquico v1.2.0)
  user_assignments: lazy(() => import('./administration/screens/AssignmentsScreen')),

  // Módulo: Administración (empresa — Administrador de empresa)
  invitations: lazy(() => import('./administration/screens/InvitationsScreen')),

  // Módulo: Organización (v1.1.0)
  companies: lazy(() => import('./organization/screens/CompaniesScreen')),
  mycompany: lazy(() => import('./organization/screens/MyCompanyScreen')),
  branches: lazy(() => import('./organization/screens/BranchesScreen')),
  warehouses: lazy(() => import('./organization/screens/WarehousesScreen')),

  // Módulo: Gestión Textil (integración del sistema textil en vanilla JS)
  textil_monedas: lazy(() => import('./textil/screens/MonedasScreen')),
  textil_paises: lazy(() => import('./textil/screens/PaisesScreen')),
  textil_proveedores: lazy(() => import('./textil/screens/ProveedoresScreen')),
  textil_tipos_tela: lazy(() => import('./textil/screens/TiposTelaScreen')),
  textil_colores: lazy(() => import('./textil/screens/ColoresScreen')),
  textil_unidades: lazy(() => import('./textil/screens/UnidadesScreen')),
  textil_variables: lazy(() => import('./textil/screens/VariablesScreen')),
  textil_prov_tela_color: lazy(() => import('./textil/screens/ProvTelaColorScreen')),
  textil_prov_tela_variable: lazy(() => import('./textil/screens/ProvTelaVariableScreen')),
  textil_presupuestos: lazy(() => import('./textil/screens/PresupuestosScreen')),
  textil_pedidos: lazy(() => import('./textil/screens/PedidosScreen')),
  textil_transito: lazy(() => import('./textil/screens/TransitoScreen')),
  textil_revision: lazy(() => import('./textil/screens/RevisionScreen')),
  textil_entrada_directa: lazy(() => import('./textil/screens/EntradaDirectaScreen')),
  textil_gastos: lazy(() => import('./textil/screens/GastosScreen')),
  textil_stock: lazy(() => import('./textil/screens/StockScreen')),
  textil_audit: lazy(() => import('./textil/screens/AuditoriaScreen')),

  // Módulo: Ventas y Cajas (bóveda → jornada → cajas → POS + inventario)
  ventas_boveda: lazy(() => import('./ventas/screens/BovedaScreen')),
  ventas_jornada: lazy(() => import('./ventas/screens/JornadaCajasScreen')),
  ventas_micaja: lazy(() => import('./ventas/screens/MiCajaScreen')),
  ventas_pos: lazy(() => import('./ventas/screens/PuntoVentaScreen')),
  ventas_precios: lazy(() => import('./ventas/screens/PreciosSucursalScreen')),
  ventas_rollos: lazy(() => import('./ventas/screens/GestionRollosScreen')),
  ventas_traspasos: lazy(() => import('./ventas/screens/TraspasosScreen')),

    // Módulo: Consultas y reportes
  ventas_reporte_ventas_dia: lazy(
    () => import('./ventas/screens/ReporteVentasDiaScreen')
  ),

  ventas_reporte_stock_sucursal: lazy(
    () => import('./ventas/screens/ReporteStockSucursalScreen')
  ),
  resumido: lazy(
    () => import('./ventas/screens/ReporteStockSucursalResumidoScreen')
  ),
}

export function getModule(key) {
  return registry[key] || null
}

export function moduleExists(key) {
  return Boolean(registry[key])
}
