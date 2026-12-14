// ============================================================================
// DATOS INICIALES DEL SISTEMA (v1.4.0 — Gestión Textil + organización
// multiempresa + modelo jerárquico de asignaciones)
// ============================================================================
// Este archivo define la configuración inicial: roles, menús, submenús,
// funcionalidades, permisos, usuarios de demostración y la organización
// de demostración (empresas, sucursales, almacenes).
//
// Es un módulo de DATOS PUROS (sin imports de Firebase) para que pueda ser
// consumido tanto por la app (auto-configuración) como por el script de
// instalación `scripts/seed.mjs` (Firebase Admin SDK).
//
// La inicialización es IDEMPOTENTE: si un documento ya existe, se OMITE
// (nunca se duplica ni se sobrescribe la configuración existente).
//
// NOVEDADES v1.3.0 (modelo Usuario → Empresa → Sucursal → Rol):
//   - Nuevo submenú "Asignaciones de usuarios" (modelo jerárquico v1.2.0).
//   - Organización de demostración ampliada: Telas Olimpo (S1, S2, S3) y
//     Distribuidora Andina (La Paz, Cochabamba, Santa Cruz).
//   - Nuevos usuarios demo juan, carla, marco y sofia.
//   - Asignaciones jerárquicas demo (userCompanies / userBranches /
//     userRoles) con órdenes y predeterminados por nivel.
//   - Versiones de esquema/semilla/migración (settings/general).
// NOVEDADES v1.4.0 (GESTIÓN TEXTIL):
//   - Integración del módulo de GESTIÓN TEXTIL (sistema HTML/JS vanilla):
//     menús/submenús/features, permisos por rol y datos demo del catálogo
//     textil (monedas, países, proveedores, telas, colores, unidades,
//     variables, relacionadores y un presupuesto demo + pedido legado con
//     responsable SOLO TEXTO para probar compatibilidad).
// ============================================================================

/** Versión del esquema de datos actual */
export const SCHEMA_VERSION = '1.6.0'

/** Funcionalidades mínimas por defecto para cada submenú */
export const FEATURE_PRESETS = [
  { code: 'view', name: 'Ver/listar', description: 'Consultar los registros existentes.', order: 1 },
  { code: 'create', name: 'Nuevo', description: 'Crear nuevos registros.', order: 2 },
  { code: 'edit', name: 'Editar', description: 'Modificar registros existentes.', order: 3 },
  { code: 'toggle_status', name: 'Habilitar/Deshabilitar', description: 'Cambiar el estado de los registros.', order: 4 },
  { code: 'delete', name: 'Eliminar', description: 'Realizar una eliminación lógica.', order: 5 },
]

/** Funcionalidades adicionales de los módulos con administración por ubicación */
export const ASSIGN_PRESETS = [
  { code: 'assign_users', name: 'Asignar usuarios', description: 'Relacionar usuarios con la sucursal o almacén.', order: 6 },
  { code: 'assign_roles', name: 'Asignar roles y permisos', description: 'Configurar los permisos de los roles dentro de la ubicación.', order: 7 },
]

/** Catálogo de países (editable; ampliable desde el módulo Países futuro) */
export const COUNTRIES = ['Bolivia', 'Argentina', 'Chile', 'Perú', 'Brasil', 'Paraguay', 'Uruguay', 'México', 'Colombia', 'Ecuador', 'España', 'Estados Unidos', 'Otro']

/** Catálogo de monedas (código · nombre) */
export const CURRENCIES = [
  { code: 'BOB', name: 'Boliviano' },
  { code: 'USD', name: 'Dólar estadounidense' },
  { code: 'ARS', name: 'Peso argentino' },
  { code: 'BRL', name: 'Real brasileño' },
  { code: 'CLP', name: 'Peso chileno' },
  { code: 'PEN', name: 'Sol peruano' },
  { code: 'PYG', name: 'Guaraní' },
  { code: 'UYU', name: 'Peso uruguayo' },
  { code: 'MXN', name: 'Peso mexicano' },
  { code: 'COP', name: 'Peso colombiano' },
  { code: 'EUR', name: 'Euro' },
]

/** Estados posibles de una invitación */
export const INVITATION_STATUS = {
  pending: 'Pendiente',
  accepted: 'Aceptada',
  rejected: 'Rechazada',
  expired: 'Vencida',
  cancelled: 'Cancelada',
}

/** Roles predeterminados. system: true = no eliminable */
export const INITIAL_ROLES = [
  { id: 'role_superadmin', code: 'SUPERADMIN', name: 'Superadministrador', description: 'Administración general del sistema (acceso global, independiente de empresa).', order: 1, system: true, enabled: true },
  { id: 'role_admin', code: 'ADMIN', name: 'Administrador', description: 'Administración de una empresa y su organización.', order: 2, system: false, enabled: true },
  { id: 'role_branch_manager', code: 'BRANCH_MANAGER', name: 'Responsable de sucursal', description: 'Gestión operativa de una sucursal.', order: 3, system: false, enabled: true },
  { id: 'role_warehouse_manager', code: 'WAREHOUSE_MANAGER', name: 'Almacenero', description: 'Gestión operativa de un almacén.', order: 4, system: false, enabled: true },
  { id: 'role_seller', code: 'SELLER', name: 'Vendedor', description: 'Operación de ventas.', order: 5, system: false, enabled: true },
  { id: 'role_consult', code: 'CONSULT', name: 'Consulta', description: 'Acceso de solo lectura.', order: 6, system: true, enabled: true },
]

/** Menús principales predeterminados */
export const INITIAL_MENUS = [
  { id: 'menu_inicio', name: 'Inicio', description: 'Panel principal del sistema.', icon: 'layout-dashboard', order: 1, enabled: true },
  { id: 'menu_administracion', name: 'Administración', description: 'Usuarios, asignaciones, invitaciones, menús, roles y permisos.', icon: 'settings', order: 2, enabled: true },
  { id: 'menu_organizacion', name: 'Organización', description: 'Empresas, sucursales y almacenes.', icon: 'building', order: 3, enabled: true },
  { id: 'menu_textil_config', name: 'Textil: Configuración', description: 'Catálogos del sistema de gestión textil (monedas, países, proveedores, telas, colores, unidades, variables).', icon: 'layers', order: 4, enabled: true },
  { id: 'menu_textil_rel', name: 'Textil: Relacionadores', description: 'Relacionadores Proveedor + Tela + Color / Variable.', icon: 'copy', order: 5, enabled: true },
  { id: 'menu_textil_pedido', name: 'Textil: Pedidos', description: 'Flujo textil: presupuestos, pedidos, tránsito, revisión, entrada directa, gastos y stock.', icon: 'boxes', order: 6, enabled: true },
  { id: 'menu_ventas', name: 'Ventas y Cajas', description: 'Bóveda, jornadas, cajas, POS textil, precios por sucursal, rollos y traspasos.', icon: 'coins', order: 7, enabled: true },
  {
    id: 'menu_consultas',
    name: 'Consultas',
    description: 'Reportes de ventas e inventario por sucursal.',
    icon: 'chart-no-axes-combined',
    order: 8,
    enabled: true,
  },
]

/** Submenús predeterminados. key = identificador para el registro de módulos */
export const INITIAL_SUBMENUS = [
  { id: 'sub_panel', menuId: 'menu_inicio', key: 'dashboard', name: 'Panel de control', description: 'Resumen general del sistema.', icon: 'gauge', path: '/inicio/panel', order: 1, enabled: true },
  // --- Administración (global: solo Superadministrador) ---
  { id: 'sub_menus', menuId: 'menu_administracion', key: 'menus', name: 'Menús', description: 'Administración de los menús principales.', icon: 'list', path: '/administracion/menus', order: 1, enabled: true },
  { id: 'sub_submenus', menuId: 'menu_administracion', key: 'submenus', name: 'Submenús', description: 'Administración de submenús y sus funcionalidades.', icon: 'git-branch', path: '/administracion/submenus', order: 2, enabled: true },
  { id: 'sub_roles', menuId: 'menu_administracion', key: 'roles', name: 'Roles', description: 'Administración de roles del sistema.', icon: 'shield', path: '/administracion/roles', order: 3, enabled: true },
  { id: 'sub_permissions', menuId: 'menu_administracion', key: 'permissions', name: 'Permisos', description: 'Asignación de funcionalidades por rol.', icon: 'key', path: '/administracion/permisos', order: 4, enabled: true },
  { id: 'sub_users', menuId: 'menu_administracion', key: 'users', name: 'Usuarios', description: 'Cuentas registradas en el sistema (global).', icon: 'users', path: '/administracion/usuarios', order: 5, enabled: true },
  // --- Administración: asignaciones y membresía ---
  { id: 'sub_assignments', menuId: 'menu_administracion', key: 'user_assignments', name: 'Asignaciones de usuarios', description: 'Empresas, sucursales, roles, órdenes y predeterminados de cada usuario.', icon: 'user-check', path: '/administracion/asignaciones', order: 6, enabled: true },
  { id: 'sub_invitations', menuId: 'menu_administracion', key: 'invitations', name: 'Usuarios invitados', description: 'Invitaciones y acceso de usuarios a la empresa activa.', icon: 'user-plus', path: '/administracion/invitaciones', order: 7, enabled: true },
  // --- Organización ---
  { id: 'sub_mycompany', menuId: 'menu_organizacion', key: 'mycompany', name: 'Empresa', description: 'Datos de la empresa activa.', icon: 'building', path: '/organizacion/empresa', order: 1, enabled: true },
  { id: 'sub_companies', menuId: 'menu_organizacion', key: 'companies', name: 'Empresas', description: 'Listado global de empresas del entorno.', icon: 'globe', path: '/organizacion/empresas', order: 2, enabled: true },
  { id: 'sub_branches', menuId: 'menu_organizacion', key: 'branches', name: 'Sucursales', description: 'Sucursales de la empresa activa o seleccionada.', icon: 'store', path: '/organizacion/sucursales', order: 3, enabled: true },
  { id: 'sub_warehouses', menuId: 'menu_organizacion', key: 'warehouses', name: 'Almacenes', description: 'Almacenes de la empresa activa o seleccionada.', icon: 'warehouse', path: '/organizacion/almacenes', order: 4, enabled: true },
  // --- Gestión Textil: Configuración ---
  { id: 'sub_textil_monedas', menuId: 'menu_textil_config', key: 'textil_monedas', name: 'Monedas', description: 'Monedas del catálogo textil de la empresa.', icon: 'coins', path: '/textil-configuracion/monedas', order: 1, enabled: true },
  { id: 'sub_textil_paises', menuId: 'menu_textil_config', key: 'textil_paises', name: 'Países', description: 'Países con moneda oficial y prefijo telefónico.', icon: 'globe', path: '/textil-configuracion/paises', order: 2, enabled: true },
  { id: 'sub_textil_proveedores', menuId: 'menu_textil_config', key: 'textil_proveedores', name: 'Proveedores', description: 'Proveedores con país y moneda preferida.', icon: 'boxes', path: '/textil-configuracion/proveedores', order: 3, enabled: true },
  { id: 'sub_textil_tipos_tela', menuId: 'menu_textil_config', key: 'textil_tipos_tela', name: 'Tipos de Tela', description: 'Catálogo de tipos de tela (código correlativo TELA-###).', icon: 'layers', path: '/textil-configuracion/tipos-tela', order: 4, enabled: true },
  { id: 'sub_textil_colores', menuId: 'menu_textil_config', key: 'textil_colores', name: 'Colores', description: 'Catálogo de colores con código hexadecimal.', icon: 'circle', path: '/textil-configuracion/colores', order: 5, enabled: true },
  { id: 'sub_textil_unidades', menuId: 'menu_textil_config', key: 'textil_unidades', name: 'Unidades de Medida', description: 'Unidades con conversión a metros (Metraje, Yarda…).', icon: 'filter', path: '/textil-configuracion/unidades', order: 6, enabled: true },
  { id: 'sub_textil_variables', menuId: 'menu_textil_config', key: 'textil_variables', name: 'Variables', description: 'Variables de tela (Altura, Metraje, Modo de Precio…).', icon: 'sparkles', path: '/textil-configuracion/variables', order: 7, enabled: true },
  { id: 'sub_textil_audit', menuId: 'menu_textil_config', key: 'textil_audit', name: 'Auditoría textil', description: 'Registro automático de quién ejecutó cada operación textil (usuario, empresa, fecha, hora y diferencias).', icon: 'history', path: '/textil-configuracion/auditoria', order: 8, enabled: true },
  // --- Gestión Textil: Relacionadores ---
  { id: 'sub_textil_ptc', menuId: 'menu_textil_rel', key: 'textil_prov_tela_color', name: 'Prov + Tela + Color', description: 'Relacionador de códigos de color por proveedor y tela.', icon: 'circle', path: '/textil-relacionadores/prov-tela-color', order: 1, enabled: true },
  { id: 'sub_textil_ptv', menuId: 'menu_textil_rel', key: 'textil_prov_tela_variable', name: 'Prov + Tela + Variable', description: 'Configurador de variables generales/ordenables y matriz de precios por proveedor y tela.', icon: 'boxes', path: '/textil-relacionadores/prov-tela-variable', order: 2, enabled: true },
  // --- Gestión Textil: Pedidos ---
  { id: 'sub_textil_presupuesto', menuId: 'menu_textil_pedido', key: 'textil_presupuestos', name: 'Presupuestos', description: 'Presupuestos por lote con pedidos y avance de estados.', icon: 'list', path: '/textil-pedido/presupuestos', order: 1, enabled: true },
  { id: 'sub_textil_pedido', menuId: 'menu_textil_pedido', key: 'textil_pedidos', name: 'Pedido', description: 'Pedidos (del presupuesto e independientes), historial tipo Git.', icon: 'send', path: '/textil-pedido/pedido', order: 2, enabled: true },
  { id: 'sub_textil_transito', menuId: 'menu_textil_pedido', key: 'textil_transito', name: 'Tránsito', description: 'Pedidos en Compra/Tránsito, envíos y avance parcial.', icon: 'clock', path: '/textil-pedido/transito', order: 3, enabled: true },
  { id: 'sub_textil_revision', menuId: 'menu_textil_pedido', key: 'textil_revision', name: 'Revisión', description: 'Revisión rollo por rollo, pilotero y finalización a stock.', icon: 'eye', path: '/textil-pedido/revision', order: 4, enabled: true },
  { id: 'sub_textil_entrada', menuId: 'menu_textil_pedido', key: 'textil_entrada_directa', name: 'Entrada directa', description: 'Compras directas en Bolivia: de Borrador a Stock actual.', icon: 'store', path: '/textil-pedido/entrada-directa', order: 5, enabled: true },
  { id: 'sub_textil_gastos', menuId: 'menu_textil_pedido', key: 'textil_gastos', name: 'Gastos', description: 'Gastos de viaje/operación enlazados a presupuestos o pedidos.', icon: 'flag', path: '/textil-pedido/gastos', order: 6, enabled: true },
  { id: 'sub_textil_stock', menuId: 'menu_textil_pedido', key: 'textil_stock', name: 'Stock actual', description: 'Rollos finalizados en inventario con costos y gastos prorrateados.', icon: 'warehouse', path: '/textil-pedido/stock-actual', order: 7, enabled: true },
  // --- Ventas y Cajas (jerarquía: Bóveda → Jornada → Cajas → POS) ---
  { id: 'sub_ventas_boveda', menuId: 'menu_ventas', key: 'ventas_boveda', name: 'Bóveda', description: 'Capital central en efectivo (cortes) y saldos de cuentas QR/bancos. Solo Administrador de empresa.', icon: 'lock', path: '/ventas/boveda', order: 1, enabled: true },
  { id: 'sub_ventas_jornada', menuId: 'menu_ventas', key: 'ventas_jornada', name: 'Jornada Diaria', description: 'Una jornada por día y sucursal: apertura/cierre con arqueo, cajas, bloqueos y reapertura excepcional (Admin).', icon: 'clock', path: '/ventas/jornada-diaria', order: 2, enabled: true },
  { id: 'sub_ventas_micaja', menuId: 'menu_ventas', key: 'ventas_micaja', name: 'Mi Caja', description: 'Caja individual del vendedor (múltiples turnos por día), arqueo y ventas del turno.', icon: 'coins', path: '/ventas/mi-caja', order: 3, enabled: true },
  { id: 'sub_ventas_pos', menuId: 'menu_ventas', key: 'ventas_pos', name: 'Punto de Venta', description: 'POS textil: carrito mixto (rollos cerrados + metros), variables en carrito, cobro efectivo/QR y anulación de ventas.', icon: 'store', path: '/ventas/pos', order: 4, enabled: true },
  { id: 'sub_ventas_precios', menuId: 'menu_ventas', key: 'ventas_precios', name: 'Precios por Sucursal', description: 'Precio por metro y por rollo cerrado por Sucursal + Marca + Tela (modo fijo o calculado).', icon: 'coins', path: '/ventas/precios-sucursal', order: 5, enabled: true },
  { id: 'sub_ventas_rollos', menuId: 'menu_ventas', key: 'ventas_rollos', name: 'Gestión de Rollos', description: 'Rollos cerrados vs. abiertos por sucursal: apertura con confirmación y reversión auditada.', icon: 'layers', path: '/ventas/rollos', order: 6, enabled: true },
  { id: 'sub_ventas_traspasos', menuId: 'menu_ventas', key: 'ventas_traspasos', name: 'Traspasos', description: 'Traspasos de rollos entre Almacén Central y sucursales (excepción controlada de rollos abiertos).', icon: 'send', path: '/ventas/traspasos', order: 7, enabled: true },
  // --- Consultas ---
  // --- Consultas: reportes de solo lectura ---
  {
    id: 'sub_consultas_ventas_dia',
    menuId: 'menu_consultas',
    key: 'ventas_reporte_ventas_dia',
    name: 'Ventas del día por usuario',
    description: 'Ventas completadas y anuladas agrupadas por vendedor.',
    icon: 'users',
    path: '/consultas/ventas-dia',
    order: 1,
    enabled: true,
  },
  {
    id: 'sub_consultas_stock_sucursal',
    menuId: 'menu_consultas',
    key: 'ventas_reporte_stock_sucursal',
    name: 'Stock actual por sucursal',
    description: 'Consulta de rollos cerrados y metros disponibles.',
    icon: 'warehouse',
    path: '/consultas/stock-sucursal',
    order: 2,
    enabled: true,
  },
]

const subId = (key) => INITIAL_SUBMENUS.find((s) => s.key === key).id

/** Submenús que reciben el set completo de funcionalidades CRUD */
const FULL_CRUD_SUBMENUS = ['menus', 'submenus', 'roles', 'permissions', 'users', 'companies', 'invitations', 'user_assignments']

/** Submenús de organización con administración de usuarios/roles por ubicación */
const ASSIGNABLE_SUBMENUS = ['branches', 'warehouses']

// Módulo textil: CRUD completo (create/edit/toggle_status/delete) en las
// pantallas de datos; la auditoría es de solo lectura (view).
const TEXTIL_CRUD_SUBMENUS = [
  'textil_monedas', 'textil_paises', 'textil_proveedores', 'textil_tipos_tela',
  'textil_colores', 'textil_unidades', 'textil_variables', 'textil_prov_tela_color',
  'textil_prov_tela_variable', 'textil_presupuestos', 'textil_pedidos', 'textil_transito',
  'textil_revision', 'textil_entrada_directa', 'textil_gastos', 'textil_stock',
]

// ---------------------------------------------------------------------------
// Módulo VENTAS Y CAJAS: funcionalidades por submenú (codes estándar del
// sistema con nombres específicos del dominio de ventas).
// ---------------------------------------------------------------------------
export const VENTAS_FEATURE_SETS = {
  ventas_boveda: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar el capital central y los movimientos de la bóveda.', order: 1 },
    { code: 'edit', name: 'Ajustar bóveda', description: 'Actualizar efectivo (cortes) y cuentas QR/bancos del capital central.', order: 2 },
  ],
  ventas_jornada: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar el estado de la jornada, sus cajas y el historial.', order: 1 },
    { code: 'create', name: 'Abrir jornada/caja', description: 'Abrir la jornada del día y las cajas individuales (arqueo de apertura).', order: 2 },
    { code: 'edit', name: 'Cerrar jornada/caja', description: 'Cerrar cajas y la jornada con arqueo de cierre y cuadre.', order: 3 },
    { code: 'toggle_status', name: 'Reabrir jornada cerrada', description: 'REAPERTURA EXCEPCIONAL (solo Administrador de empresa) con registro de auditoría obligatorio.', order: 4 },
  ],
  ventas_micaja: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar la caja propia y sus ventas del turno.', order: 1 },
    { code: 'create', name: 'Abrir caja/vender', description: 'Abrir caja individual (según vigencia del permiso) y operar en el POS.', order: 2 },
    { code: 'edit', name: 'Cerrar caja/anular venta', description: 'Cerrar la caja con arqueo y anular ventas del turno actual.', order: 3 },
  ],
  ventas_pos: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar el catálogo con stock de la sucursal y el historial de ventas.', order: 1 },
    { code: 'create', name: 'Vender/cobrar', description: 'Agregar al carrito y registrar ventas (rollos cerrados y metros).', order: 2 },
    { code: 'edit', name: 'Anular ventas', description: 'Anular ventas (nunca se eliminan): restaura stock y marca ANULADA con motivo.', order: 3 },
  ],
  ventas_precios: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar los precios configurados por sucursal.', order: 1 },
    { code: 'create', name: 'Nuevo precio', description: 'Configurar precio de un producto en una sucursal (modo fijo o calculado).', order: 2 },
    { code: 'edit', name: 'Editar precio', description: 'Actualizar precios por metro y por rollo cerrado.', order: 3 },
    { code: 'delete', name: 'Eliminar precio', description: 'Eliminar la configuración de precio (eliminación lógica).', order: 4 },
  ],
  ventas_rollos: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar rollos cerrados y abiertos por sucursal con su auditoría.', order: 1 },
    { code: 'edit', name: 'Abrir/cerrar rollos', description: 'Abrir rollos (con confirmación) y revertir aperturas sin ventas (con motivo auditado).', order: 2 },
  ],
  ventas_traspasos: [
    { code: 'view', name: 'Ver/listar', description: 'Consultar traspasos y sus estados.', order: 1 },
    { code: 'create', name: 'Crear traspaso', description: 'Crear traspasos de rollos cerrados (excepción de abiertos con motivo).', order: 2 },
    { code: 'edit', name: 'Enviar/recibir', description: 'Enviar (descuenta origen) y recibir (suma destino, valida metrajes).', order: 3 },
    { code: 'delete', name: 'Rechazar traspaso', description: 'Rechazar con motivo y revertir el stock al origen.', order: 4 },
  ],
}

const VENTAS_SUBMENU_KEYS = Object.keys(VENTAS_FEATURE_SETS)

/** Funcionalidades iniciales por submenú (ids determinísticos) */
export const INITIAL_FEATURES = [
  // El panel de control y "mi empresa" solo requieren consultar/editar
  { id: 'feat_dashboard_view', submenuId: subId('dashboard'), code: 'view', name: 'Ver/listar', description: 'Consultar el panel de control.', order: 1 },
  { id: 'feat_mycompany_view', submenuId: subId('mycompany'), code: 'view', name: 'Ver/listar', description: 'Consultar los datos de la empresa activa.', order: 1 },
  { id: 'feat_mycompany_edit', submenuId: subId('mycompany'), code: 'edit', name: 'Editar', description: 'Modificar los datos de la empresa activa.', order: 2 },

  ...FULL_CRUD_SUBMENUS.flatMap((key) =>
    FEATURE_PRESETS.map((p) => ({
      id: `feat_${key}_${p.code}`,
      submenuId: subId(key),
      code: p.code,
      name: p.name,
      description: p.description,
      order: p.order,
    }))
  ),

  ...ASSIGNABLE_SUBMENUS.flatMap((key) =>
    [...FEATURE_PRESETS, ...ASSIGN_PRESETS].map((p) => ({
      id: `feat_${key}_${p.code}`,
      submenuId: subId(key),
      code: p.code,
      name: p.name,
      description: p.description,
      order: p.order,
    }))
  ),

  ...TEXTIL_CRUD_SUBMENUS.flatMap((key) =>
    FEATURE_PRESETS.map((p) => ({
      id: `feat_${key}_${p.code}`,
      submenuId: subId(key),
      code: p.code,
      name: p.name,
      description: p.description,
      order: p.order,
    }))
  ),

  ...VENTAS_SUBMENU_KEYS.flatMap((key) =>
    VENTAS_FEATURE_SETS[key].map((p) => ({
      id: `feat_${key}_${p.code}`,
      submenuId: subId(key),
      code: p.code,
      name: p.name,
      description: p.description,
      order: p.order,
    }))
  ),

  { id: 'feat_textil_audit_view', submenuId: subId('textil_audit'), code: 'view', name: 'Ver/listar', description: 'Consultar el registro de auditoría del módulo textil.', order: 1 },

  {
    id: 'feat_ventas_reporte_ventas_dia_view',
    submenuId: 'sub_consultas_ventas_dia',
    code: 'view',
    name: 'Consultar ventas del día',
    description: 'Ver y generar el reporte PDF de ventas por usuario.',
    order: 1,
  },
  {
    id: 'feat_ventas_reporte_stock_sucursal_view',
    submenuId: 'sub_consultas_stock_sucursal',
    code: 'view',
    name: 'Consultar stock por sucursal',
    description: 'Ver y generar el reporte PDF del inventario.',
    order: 1,
  },
]

/** Utilidad: ids de features de un submenú (por key) con ciertos códigos */
export function featureIds(submenuKey, codes) {
  const sid = subId(submenuKey)
  return INITIAL_FEATURES.filter((f) => f.submenuId === sid && (!codes || codes.includes(f.code))).map((f) => f.id)
}

const ALL_FEATURE_IDS = INITIAL_FEATURES.map((f) => f.id)

/**
 * Permisos iniciales por rol (modelo v1.3.0).
 * permissions/{roleId} = { roleId, featureIds: [...] }
 *
 * REGLAS DEL MODELO:
 *   - El submenú global "Usuarios" y el listado global de "Empresas" son del
 *     Superadministrador: los roles de empresa NO los reciben.
 *   - Los usuarios de empresa administran asignaciones, invitaciones, su
 *     empresa, sus sucursales y sus almacenes.
 */
export const INITIAL_PERMISSIONS = [
  { roleId: 'role_superadmin', featureIds: ALL_FEATURE_IDS },
  {
    roleId: 'role_admin',
    featureIds: [
      ...featureIds('dashboard'),
      ...featureIds('invitations'),
      ...featureIds('user_assignments'),
      ...featureIds('mycompany'),
      ...featureIds('branches'),
      ...featureIds('warehouses'),
      // Textil: administración completa dentro de su empresa
      ...featureIds('textil_monedas'),
      ...featureIds('textil_paises'),
      ...featureIds('textil_proveedores'),
      ...featureIds('textil_tipos_tela'),
      ...featureIds('textil_colores'),
      ...featureIds('textil_unidades'),
      ...featureIds('textil_variables'),
      ...featureIds('textil_prov_tela_color'),
      ...featureIds('textil_prov_tela_variable'),
      ...featureIds('textil_presupuestos'),
      ...featureIds('textil_pedidos'),
      ...featureIds('textil_transito'),
      ...featureIds('textil_revision'),
      ...featureIds('textil_entrada_directa'),
      ...featureIds('textil_gastos'),
      ...featureIds('textil_stock'),
      ...featureIds('textil_audit'),
      // Ventas y Cajas: administración completa de la empresa
      ...featureIds('ventas_boveda'),
      ...featureIds('ventas_jornada'),
      ...featureIds('ventas_micaja'),
      ...featureIds('ventas_pos'),
      ...featureIds('ventas_precios'),
      ...featureIds('ventas_rollos'),
      ...featureIds('ventas_traspasos'),
    ],
  },
  {
    roleId: 'role_branch_manager',
    featureIds: [
      ...featureIds('dashboard'),
      ...featureIds('mycompany', ['view']),
      ...featureIds('branches', ['view', 'edit', 'assign_users', 'assign_roles']),
      ...featureIds('warehouses', ['view']),
      // Textil: operación (sin eliminar catálogos)
      ...TEXTIL_CRUD_SUBMENUS.flatMap((k) => featureIds(k, ['view', 'create', 'edit', 'toggle_status'])),
      ...featureIds('textil_audit'),
      // Ventas: operación de sucursal (sin bóveda-ajuste ni reapertura)
      ...featureIds('ventas_boveda', ['view']),
      ...featureIds('ventas_jornada', ['view', 'create', 'edit']),
      ...featureIds('ventas_micaja'),
      ...featureIds('ventas_pos'),
      ...featureIds('ventas_precios', ['view']),
      ...featureIds('ventas_rollos'),
      ...featureIds('ventas_traspasos'),
    ],
  },
  {
    roleId: 'role_warehouse_manager',
    featureIds: [
      ...featureIds('dashboard'),
      ...featureIds('mycompany', ['view']),
      ...featureIds('warehouses', ['view', 'edit', 'assign_users', 'assign_roles']),
      // Textil: operación (sin eliminar catálogos)
      ...TEXTIL_CRUD_SUBMENUS.flatMap((k) => featureIds(k, ['view', 'create', 'edit', 'toggle_status'])),
      ...featureIds('textil_audit'),
      // Ventas: inventario y traspasos
      ...featureIds('ventas_rollos'),
      ...featureIds('ventas_traspasos'),
      ...featureIds('ventas_pos', ['view']),
      ...featureIds('ventas_jornada', ['view']),
    ],
  },
  {
    roleId: 'role_seller',
    featureIds: [
      ...featureIds('dashboard'),
      ...featureIds('mycompany', ['view']),
      ...featureIds('branches', ['view']),
      // Textil: consulta
      ...TEXTIL_CRUD_SUBMENUS.flatMap((k) => featureIds(k, ['view'])),
      // Ventas: su caja y el POS
      ...featureIds('ventas_micaja'),
      ...featureIds('ventas_pos'),
      ...featureIds('ventas_rollos', ['view']),
      // Reportes exclusivos del menú Consultas
      ...featureIds('ventas_reporte_ventas_dia', ['view']),
      ...featureIds('ventas_reporte_stock_sucursal', ['view']),
    ],
  },
  {
    roleId: 'role_consult',
    featureIds: [
      ...featureIds('dashboard'),
      ...featureIds('mycompany', ['view']),
      // Textil: consulta
      ...TEXTIL_CRUD_SUBMENUS.flatMap((k) => featureIds(k, ['view'])),
      // Ventas: solo lectura
      ...featureIds('ventas_boveda', ['view']),
      ...featureIds('ventas_jornada', ['view']),
      ...featureIds('ventas_pos', ['view']),
      ...featureIds('ventas_precios', ['view']),
      ...featureIds('ventas_rollos', ['view']),
      ...featureIds('ventas_traspasos', ['view']),
    ],
  },
]

/**
 * Usuarios de DEMOSTRACIÓN (solo para el entorno HELP).
 * Todos con contraseña inicial 123456, creados por el script de instalación.
 * Nunca deben usarse en producción.
 */
export const DEMO_USERS = [
  { username: 'admin', email: 'admin@demo.com', password: '123456', fullName: 'Administrador del Sistema', roleId: 'role_superadmin', roleCode: 'SUPERADMIN' },
  { username: 'gerente', email: 'gerente@demo.com', password: '123456', fullName: 'Gerente de Empresa (Demo)', roleId: 'role_consult', roleCode: 'CONSULT' },
  { username: 'sucursal', email: 'sucursal@demo.com', password: '123456', fullName: 'Responsable de Sucursal (Demo)', roleId: 'role_consult', roleCode: 'CONSULT' },
  { username: 'almacen', email: 'almacen@demo.com', password: '123456', fullName: 'Almacenero (Demo)', roleId: 'role_consult', roleCode: 'CONSULT' },
  { username: 'vendedor', email: 'vendedor@demo.com', password: '123456', fullName: 'Vendedor (Demo)', roleId: 'role_consult', roleCode: 'CONSULT' },
  { username: 'consulta', email: 'consulta@demo.com', password: '123456', fullName: 'Usuario de Consulta (Demo)', roleId: 'role_consult', roleCode: 'CONSULT' },
  { username: 'juan', email: 'juan@demo.com', password: '123456', fullName: 'Juan Pérez', roleId: 'role_consult', roleCode: 'CONSULT' },
  // Distribuidora Andina (caso complejo multi-sucursal / multi-rol)
  { username: 'carla', email: 'carla@demo.com', password: '123456', fullName: 'Carla Rojas Vargas', roleId: 'role_branch_manager', roleCode: 'BRANCH_MANAGER' },
  { username: 'marco', email: 'marco@demo.com', password: '123456', fullName: 'Marco Quispe Flores', roleId: 'role_warehouse_manager', roleCode: 'WAREHOUSE_MANAGER' },
  { username: 'sofia', email: 'sofia@demo.com', password: '123456', fullName: 'Sofía Mamani Cruz', roleId: 'role_seller', roleCode: 'SELLER' },
]

// ---------------------------------------------------------------------------
// ORGANIZACIÓN DE DEMOSTRACIÓN (solo HELP / --demo)
// ---------------------------------------------------------------------------

/** Empresas de demostración */
export const DEMO_COMPANIES = [
  {
    id: 'demo_shing_one',
    code: 'EMP-001',
    name: 'Shing One',
    tradeName: 'Shing One S.R.L.',
    taxId: '1020304050',
    country: 'Bolivia',
    currency: 'BOB',
    address: 'Av. Principal #100',
    phone: '70000001',
    email: 'contacto@shingone.com',
    description: 'Empresa principal de demostración.',
    ownerName: 'Administrador del Sistema',
    enabled: true,
  },
  {
    id: 'demo_empresa_abc',
    code: 'EMP-002',
    name: 'Empresa ABC',
    tradeName: 'Empresa ABC S.A.',
    taxId: '9876543210',
    country: 'Bolivia',
    currency: 'BOB',
    address: 'Zona Sur #350',
    phone: '70000003',
    email: 'info@abc.com',
    description: 'Segunda empresa de demostración (multiempresa).',
    ownerName: 'Administrador del Sistema',
    enabled: true,
  },
  {
    id: 'demo_telas_olimpo',
    code: 'EMP-003',
    name: 'Telas Olimpo',
    tradeName: 'Telas Olimpo S.R.L.',
    taxId: '5566778899',
    country: 'Bolivia',
    currency: 'BOB',
    address: 'Av. Olimpo #45',
    phone: '70000009',
    email: 'contacto@telasolimpo.com',
    description: 'Empresa del ejemplo de la documentación (S1, S2, S3).',
    ownerName: 'Administrador del Sistema',
    enabled: true,
  },
  {
    id: 'demo_andina',
    code: 'EMP-004',
    name: 'Distribuidora Andina',
    tradeName: 'Distribuidora Andina S.R.L.',
    taxId: '4455667788',
    country: 'Bolivia',
    currency: 'BOB',
    address: 'Av. América #1234',
    phone: '70000004',
    email: 'contacto@andina.com',
    description: 'Empresa de demostración con caso complejo multi-sucursal y multi-rol.',
    ownerName: 'Administrador del Sistema',
    enabled: true,
  },
]

/** Sucursales de demostración (código único dentro de su empresa) */
export const DEMO_BRANCHES = [
  { id: 'demo_branch_central', companyId: 'demo_shing_one', code: 'SUC-001', name: 'Sucursal Central', address: 'Av. Principal #100', phone: '70000001', email: 'central@shingone.com', description: 'Sucursal principal.', enabled: true },
  { id: 'demo_branch_norte', companyId: 'demo_shing_one', code: 'SUC-002', name: 'Sucursal Norte', address: 'Zona Norte #200', phone: '70000002', email: 'norte@shingone.com', description: 'Sucursal de la zona norte.', enabled: true },
  { id: 'demo_branch_abc', companyId: 'demo_empresa_abc', code: 'SUC-001', name: 'Sucursal ABC Centro', address: 'Zona Sur #350', phone: '70000003', email: 'centro@abc.com', description: 'Sucursal principal de ABC.', enabled: true },
  // Telas Olimpo: S1, S2, S3 (ejemplo de la documentación unificada)
  { id: 'demo_branch_s1', companyId: 'demo_telas_olimpo', code: 'SUC-001', name: 'S1', address: 'Av. Olimpo #45', phone: '70000010', email: 's1@telasolimpo.com', description: 'Sucursal S1 de Telas Olimpo.', enabled: true },
  { id: 'demo_branch_s2', companyId: 'demo_telas_olimpo', code: 'SUC-002', name: 'S2', address: 'Av. Olimpo #46', phone: '70000011', email: 's2@telasolimpo.com', description: 'Sucursal S2 de Telas Olimpo.', enabled: true },
  { id: 'demo_branch_s3', companyId: 'demo_telas_olimpo', code: 'SUC-003', name: 'S3', address: 'Av. Olimpo #47', phone: '70000012', email: 's3@telasolimpo.com', description: 'Sucursal S3 de Telas Olimpo.', enabled: true },
  // Distribuidora Andina: La Paz, Cochabamba, Santa Cruz
  { id: 'demo_andina_lp', companyId: 'demo_andina', code: 'SUC-001', name: 'Sucursal La Paz', address: 'Av. Arce #1234', phone: '70000021', email: 'lapaz@andina.com', description: 'Sucursal principal de Distribuidora Andina.', enabled: true },
  { id: 'demo_andina_cbba', companyId: 'demo_andina', code: 'SUC-002', name: 'Sucursal Cochabamba', address: 'Av. América #567', phone: '70000022', email: 'cochabamba@andina.com', description: 'Sucursal del eje central.', enabled: true },
  { id: 'demo_andina_sc', companyId: 'demo_andina', code: 'SUC-003', name: 'Sucursal Santa Cruz', address: 'Av. Monseñor Rivero #890', phone: '70000023', email: 'santacruz@andina.com', description: 'Sucursal del oriente.', enabled: true },
]

/** Almacenes de demostración */
export const DEMO_WAREHOUSES = [
  { id: 'demo_wh_central', companyId: 'demo_shing_one', branchId: 'demo_branch_central', code: 'ALM-001', name: 'Almacén Central', address: 'Av. Principal #100', phone: '70000001', email: 'almacen@shingone.com', description: 'Almacén principal.', enabled: true },
  { id: 'demo_wh_norte', companyId: 'demo_shing_one', branchId: 'demo_branch_norte', code: 'ALM-002', name: 'Almacén Secundario', address: 'Zona Norte #200', phone: '70000002', email: 'almacen.norte@shingone.com', description: 'Almacén de la zona norte.', enabled: true },
  { id: 'demo_wh_abc', companyId: 'demo_empresa_abc', branchId: 'demo_branch_abc', code: 'ALM-001', name: 'Almacén ABC', address: 'Zona Sur #350', phone: '70000003', email: 'almacen@abc.com', description: 'Almacén de ABC.', enabled: true },
  { id: 'demo_wh_olimpo', companyId: 'demo_telas_olimpo', branchId: 'demo_branch_s2', code: 'ALM-001', name: 'Almacén Olimpo', address: 'Av. Olimpo #46', phone: '70000011', email: 'almacen@telasolimpo.com', description: 'Almacén de la sucursal S2.', enabled: true },
  { id: 'demo_wh_andina_lp', companyId: 'demo_andina', branchId: 'demo_andina_lp', code: 'ALM-001', name: 'Almacén La Paz', address: 'Av. Arce #1234', phone: '70000021', email: 'almacen.lapaz@andina.com', description: 'Almacén de la sucursal La Paz.', enabled: true },
  { id: 'demo_wh_andina_sc', companyId: 'demo_andina', branchId: 'demo_andina_sc', code: 'ALM-002', name: 'Almacén Santa Cruz', address: 'Av. Monseñor Rivero #890', phone: '70000023', email: 'almacen.santacruz@andina.com', description: 'Almacén de la sucursal Santa Cruz.', enabled: true },
]

/**
 * Membresías de demostración (se resuelven a uid en el script de instalación).
 * username → [{ companyId, roleIds }]
 */
export const DEMO_MEMBERSHIPS = [
  { username: 'gerente', companyId: 'demo_shing_one', roleIds: ['role_admin'] },
  { username: 'sucursal', companyId: 'demo_shing_one', roleIds: ['role_consult'] },
  { username: 'almacen', companyId: 'demo_shing_one', roleIds: ['role_consult'] },
  { username: 'vendedor', companyId: 'demo_shing_one', roleIds: ['role_consult'] },
  { username: 'consulta', companyId: 'demo_shing_one', roleIds: ['role_consult'] },
  { username: 'consulta', companyId: 'demo_empresa_abc', roleIds: ['role_consult'] },
  // Distribuidora Andina
  { username: 'carla', companyId: 'demo_andina', roleIds: ['role_branch_manager', 'role_warehouse_manager', 'role_consult'] },
  { username: 'marco', companyId: 'demo_andina', roleIds: ['role_warehouse_manager', 'role_branch_manager'] },
  { username: 'sofia', companyId: 'demo_andina', roleIds: ['role_seller', 'role_consult'] },
]

/**
 * Asignaciones por ubicación de demostración (rol con alcance de sucursal o
 * almacén). username → [{ companyId, locationType, locationId, roleId }]
 */
export const DEMO_ASSIGNMENTS = [
  { username: 'sucursal', companyId: 'demo_shing_one', locationType: 'branch', locationId: 'demo_branch_central', roleId: 'role_branch_manager' },
  { username: 'almacen', companyId: 'demo_shing_one', locationType: 'warehouse', locationId: 'demo_wh_central', roleId: 'role_warehouse_manager' },
  { username: 'vendedor', companyId: 'demo_shing_one', locationType: 'branch', locationId: 'demo_branch_central', roleId: 'role_seller' },
  { username: 'vendedor', companyId: 'demo_shing_one', locationType: 'branch', locationId: 'demo_branch_norte', roleId: 'role_seller' },
  // Distribuidora Andina (carla: multi-sucursal con varios roles)
  { username: 'carla', companyId: 'demo_andina', locationType: 'branch', locationId: 'demo_andina_lp', roleId: 'role_branch_manager' },
  { username: 'carla', companyId: 'demo_andina', locationType: 'warehouse', locationId: 'demo_wh_andina_lp', roleId: 'role_warehouse_manager' },
  { username: 'carla', companyId: 'demo_andina', locationType: 'branch', locationId: 'demo_andina_cbba', roleId: 'role_consult' },
  { username: 'carla', companyId: 'demo_andina', locationType: 'branch', locationId: 'demo_andina_sc', roleId: 'role_consult' },
  // marco: almacenes de Santa Cruz y La Paz + responsable de sucursal en Santa Cruz
  { username: 'marco', companyId: 'demo_andina', locationType: 'branch', locationId: 'demo_andina_sc', roleId: 'role_branch_manager' },
  { username: 'marco', companyId: 'demo_andina', locationType: 'warehouse', locationId: 'demo_wh_andina_sc', roleId: 'role_warehouse_manager' },
  { username: 'marco', companyId: 'demo_andina', locationType: 'warehouse', locationId: 'demo_wh_andina_lp', roleId: 'role_warehouse_manager' },
  // sofia: vendedora en dos sucursales
  { username: 'sofia', companyId: 'demo_andina', locationType: 'branch', locationId: 'demo_andina_lp', roleId: 'role_seller' },
  { username: 'sofia', companyId: 'demo_andina', locationType: 'branch', locationId: 'demo_andina_sc', roleId: 'role_seller' },
]

/**
 * ASIGNACIONES JERÁRQUICAS de demostración (modelo v1.2.0).
 * username → { companies: [{ companyId, order, isDefault, branches:
 * [{ branchId, order, isDefault, roles: [{ roleId, order, isDefault }] }] }] }
 *
 * CASO COMPLEJO (Distribuidora Andina):
 *   - carla: 3 sucursales. En La Paz es Responsable de sucursal (predeterminado),
 *     Almacenero y Consulta; en Cochabamba y Santa Cruz solo Consulta.
 *   - marco: en Santa Cruz es Almacenero (predeterminado) y Responsable de
 *     sucursal; en La Paz es Almacenero y Consulta.
 *   - sofia: en La Paz es Vendedora (predeterminada) y Consulta; en Santa
 *     Cruz es Vendedora.
 */
export const DEMO_USER_ASSIGNMENTS = [
  // Juan Pérez (ejemplo de la documentación): Telas Olimpo → S2 → Vendedor
  {
    username: 'juan',
    companies: [
      {
        companyId: 'demo_telas_olimpo',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_branch_s2', order: 1, isDefault: true, roles: [
            { roleId: 'role_seller', order: 1, isDefault: true },
            { roleId: 'role_warehouse_manager', order: 2, isDefault: false },
          ] },
          { branchId: 'demo_branch_s1', order: 2, isDefault: false, roles: [
            { roleId: 'role_admin', order: 1, isDefault: true },
            { roleId: 'role_consult', order: 2, isDefault: false },
          ] },
          { branchId: 'demo_branch_s3', order: 3, isDefault: false, roles: [
            { roleId: 'role_consult', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // Gerente: Shing One → Sucursal Central (Administrador de empresa)
  {
    username: 'gerente',
    companies: [
      {
        companyId: 'demo_shing_one',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_branch_central', order: 1, isDefault: true, roles: [
            { roleId: 'role_admin', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // Responsable de sucursal: Shing One → Central (Responsable de sucursal)
  {
    username: 'sucursal',
    companies: [
      {
        companyId: 'demo_shing_one',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_branch_central', order: 1, isDefault: true, roles: [
            { roleId: 'role_branch_manager', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // Almacenero: Shing One → Central (Almacenero)
  {
    username: 'almacen',
    companies: [
      {
        companyId: 'demo_shing_one',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_branch_central', order: 1, isDefault: true, roles: [
            { roleId: 'role_warehouse_manager', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // Vendedor: Shing One → Central + Norte (Vendedor)
  {
    username: 'vendedor',
    companies: [
      {
        companyId: 'demo_shing_one',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_branch_central', order: 1, isDefault: true, roles: [
            { roleId: 'role_seller', order: 1, isDefault: true },
          ] },
          { branchId: 'demo_branch_norte', order: 2, isDefault: false, roles: [
            { roleId: 'role_seller', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // Consulta: multiempresa con rol Consulta
  {
    username: 'consulta',
    companies: [
      {
        companyId: 'demo_shing_one',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_branch_central', order: 1, isDefault: true, roles: [
            { roleId: 'role_consult', order: 1, isDefault: true },
          ] },
        ],
      },
      {
        companyId: 'demo_empresa_abc',
        order: 2,
        isDefault: false,
        branches: [
          { branchId: 'demo_branch_abc', order: 1, isDefault: true, roles: [
            { roleId: 'role_consult', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // carla: Distribuidora Andina → La Paz (3 roles) + Cochabamba + Santa Cruz (solo Consulta)
  {
    username: 'carla',
    companies: [
      {
        companyId: 'demo_andina',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_andina_lp', order: 1, isDefault: true, roles: [
            { roleId: 'role_branch_manager', order: 1, isDefault: true },
            { roleId: 'role_warehouse_manager', order: 2, isDefault: false },
            { roleId: 'role_consult', order: 3, isDefault: false },
          ] },
          { branchId: 'demo_andina_cbba', order: 2, isDefault: false, roles: [
            { roleId: 'role_consult', order: 1, isDefault: true },
          ] },
          { branchId: 'demo_andina_sc', order: 3, isDefault: false, roles: [
            { roleId: 'role_consult', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
  // marco: Distribuidora Andina → Santa Cruz (Almacenero + Resp. sucursal) + La Paz (Almacenero + Consulta)
  {
    username: 'marco',
    companies: [
      {
        companyId: 'demo_andina',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_andina_sc', order: 1, isDefault: true, roles: [
            { roleId: 'role_warehouse_manager', order: 1, isDefault: true },
            { roleId: 'role_branch_manager', order: 2, isDefault: false },
          ] },
          { branchId: 'demo_andina_lp', order: 2, isDefault: false, roles: [
            { roleId: 'role_warehouse_manager', order: 1, isDefault: true },
            { roleId: 'role_consult', order: 2, isDefault: false },
          ] },
        ],
      },
    ],
  },
  // sofia: Distribuidora Andina → La Paz (Vendedora + Consulta) + Santa Cruz (Vendedora)
  {
    username: 'sofia',
    companies: [
      {
        companyId: 'demo_andina',
        order: 1,
        isDefault: true,
        branches: [
          { branchId: 'demo_andina_lp', order: 1, isDefault: true, roles: [
            { roleId: 'role_seller', order: 1, isDefault: true },
            { roleId: 'role_consult', order: 2, isDefault: false },
          ] },
          { branchId: 'demo_andina_sc', order: 2, isDefault: false, roles: [
            { roleId: 'role_seller', order: 1, isDefault: true },
          ] },
        ],
      },
    ],
  },
]

/**
 * Permisos de rol por ubicación de demostración (alcance de sucursal).
 * id determinístico: `lp_{locationType}_{locationId}_{roleCode}`
 *
 * Ejemplo documentado en los requerimientos: el Vendedor tiene permisos
 * distintos según la sucursal. En "Sucursal Central" se le concede además
 * consulta de almacenes.
 */
export const DEMO_LOCATION_PERMISSIONS = [
  {
    id: 'lp_branch_demo_branch_central_SELLER',
    locationType: 'branch',
    locationId: 'demo_branch_central',
    companyId: 'demo_shing_one',
    roleId: 'role_seller',
    featureIds: [
      ...featureIds('dashboard'),
      ...featureIds('mycompany', ['view']),
      ...featureIds('branches', ['view']),
      ...featureIds('warehouses', ['view']),
    ],
  },
]

/** Compatibilidad con versiones anteriores */
export const SYSTEM_VERSION = SCHEMA_VERSION

// ---------------------------------------------------------------------------
// GESTIÓN TEXTIL: catálogo demo (port del `inicial` del sistema vanilla)
// Todos los documentos llevan companyId = demo_shing_one (scope de empresa).
// ---------------------------------------------------------------------------

const TEXTIL_COMPANY = 'demo_shing_one'

/** Monedas del catálogo textil demo */
export const TEXTIL_DEMO_MONEDAS = [
  { id: 'textil_mon_bob', companyId: TEXTIL_COMPANY, nombre: 'Boliviano', codigo: 'BOB (Bs.)', enabled: true },
  { id: 'textil_mon_usd', companyId: TEXTIL_COMPANY, nombre: 'Dólar Estadounidense', codigo: 'USD ($)', enabled: true },
  { id: 'textil_mon_clp', companyId: TEXTIL_COMPANY, nombre: 'Peso Chileno', codigo: 'CLP ($)', enabled: true },
]

/** Países del catálogo textil demo (moneda oficial + prefijo telefónico) */
export const TEXTIL_DEMO_PAISES = [
  { id: 'textil_pais_bo', companyId: TEXTIL_COMPANY, nombre: 'Bolivia', monedaId: 'textil_mon_bob', prefijo: '+591', enabled: true },
  { id: 'textil_pais_cl', companyId: TEXTIL_COMPANY, nombre: 'Chile', monedaId: 'textil_mon_clp', prefijo: '+56', enabled: true },
  { id: 'textil_pais_cn', companyId: TEXTIL_COMPANY, nombre: 'China', monedaId: 'textil_mon_usd', prefijo: '+86', enabled: true },
]

/** Proveedores del catálogo textil demo */
export const TEXTIL_DEMO_PROVEEDORES = [
  { id: 'textil_prov_shing', companyId: TEXTIL_COMPANY, codigo: 'PROV-001', nombre: 'Shing one', paisId: 'textil_pais_cn', monedaId: 'textil_mon_usd', enabled: true },
  { id: 'textil_prov_glotex', companyId: TEXTIL_COMPANY, codigo: 'PROV-002', nombre: 'Glotex', paisId: 'textil_pais_cn', monedaId: 'textil_mon_usd', enabled: true },
]

/** Tipos de tela del catálogo textil demo (código correlativo TELA-###) */
export const TEXTIL_DEMO_TIPOS_TELA = [
  { id: 'textil_tela_sirena', companyId: TEXTIL_COMPANY, codigo: 'TELA-001', nombre: 'Piel de sirena', enabled: true },
  { id: 'textil_tela_magitex', companyId: TEXTIL_COMPANY, codigo: 'TELA-002', nombre: 'Magitex', enabled: true },
]

/** Colores del catálogo textil demo (con código hexadecimal) */
export const TEXTIL_DEMO_COLORES = [
  { id: 'textil_color_rojo', companyId: TEXTIL_COMPANY, hex: '#dc2626', nombre: 'Rojo', enabled: true },
  { id: 'textil_color_amarillo', companyId: TEXTIL_COMPANY, hex: '#facc15', nombre: 'Amarillo', enabled: true },
  { id: 'textil_color_blanco', companyId: TEXTIL_COMPANY, hex: '#ffffff', nombre: 'Blanco', enabled: true },
]

/** Unidades de medida del catálogo textil demo (con conversión a metros) */
export const TEXTIL_DEMO_UNIDADES = [
  { id: 'textil_uni_metraje', companyId: TEXTIL_COMPANY, nombre: 'Metraje', abreviatura: 'm', metrosPorUnidad: 1, fijo: true, enabled: true },
  { id: 'textil_uni_yarda', companyId: TEXTIL_COMPANY, nombre: 'Yarda', abreviatura: 'yd', metrosPorUnidad: 0.9144, fijo: true, enabled: true },
]

/** Variables de tela del catálogo textil demo (fijas y libres) */
export const TEXTIL_DEMO_VARIABLES = [
  { id: 'textil_var_altura', companyId: TEXTIL_COMPANY, nombre: 'Altura', descripcion: 'Altura que tiene la tela (ej. 1.50 m, 1.60 m)', fijo: true, enabled: true },
  { id: 'textil_var_metraje', companyId: TEXTIL_COMPANY, nombre: 'Metraje', descripcion: 'Metraje que tiene el rollo (ej. 50 m, 60 m)', fijo: true, enabled: true },
  { id: 'textil_var_modo_precio', companyId: TEXTIL_COMPANY, nombre: 'Modo de Precio (Metro / Rollo)', descripcion: 'Obligatorio: Precio por metro o por rollo (máx. 5 decimales)', fijo: true, enabled: true },
  { id: 'textil_var_gramaje', companyId: TEXTIL_COMPANY, nombre: 'Gramaje', descripcion: 'Peso de la tela en gr/m²', fijo: false, enabled: true },
  { id: 'textil_var_nro_rollo', companyId: TEXTIL_COMPANY, nombre: 'Número de rollo', descripcion: 'Identificador correlativo o lote del rollo', fijo: false, enabled: true },
]

/** Relacionador Prov + Tela + Color demo (códigos de color del proveedor) */
export const TEXTIL_DEMO_PTC = [
  { id: 'textil_ptc_1', companyId: TEXTIL_COMPANY, proveedorId: 'textil_prov_shing', telaId: 'textil_tela_sirena', colorId: 'textil_color_rojo', codigoProveedor: '5r', enabled: true },
  { id: 'textil_ptc_2', companyId: TEXTIL_COMPANY, proveedorId: 'textil_prov_glotex', telaId: 'textil_tela_sirena', colorId: 'textil_color_rojo', codigoProveedor: 'Ax', enabled: true },
]

/** Relacionador Prov + Tela + Variable demo (port del inicial del vanilla) */
export const TEXTIL_DEMO_PTV = [
  {
    id: 'textil_ptv_1',
    companyId: TEXTIL_COMPANY,
    proveedorId: 'textil_prov_shing',
    telaId: 'textil_tela_sirena',
    metrajeReferencia: 50,
    modalidadPrecio: 'combinacion',
    permitirExcepcionPedido: true,
    precioUnico: { precio: 0.85, monedaId: 'textil_mon_usd', unidadCobro: 'metro' },
    instanciasVariables: [
      {
        instanciaId: 'inst_init_1',
        variableId: 'textil_var_altura',
        nombreBase: 'Altura',
        etiquetaInstancia: 'Altura',
        esGeneral: true,
        esOrdenable: false,
        ordenGeneral: 1,
        orden: null,
        mostrarPresupuesto: true,
        valores: [{ id: 'val_1', valor: '1.50', unidadId: 'textil_uni_metraje', usadoEnHistorial: true }],
      },
      {
        instanciaId: 'inst_init_2',
        variableId: 'textil_var_metraje',
        nombreBase: 'Metraje',
        etiquetaInstancia: 'Metraje',
        esGeneral: false,
        esOrdenable: true,
        ordenGeneral: null,
        orden: 1,
        mostrarPresupuesto: true,
        valores: [],
      },
    ],
    combinacionesPrecios: [
      {
        clave: 'inst_init_1=val_1',
        partes: [
          {
            instanciaId: 'inst_init_1',
            etiquetaInstancia: 'Altura',
            valorId: 'val_1',
            valor: '1.50',
            unidadId: 'textil_uni_metraje',
            texto: 'Altura: 1.50 m',
          },
        ],
        activa: true,
        precio: 0.85,
        monedaId: 'textil_mon_usd',
        unidadCobro: 'metro',
      },
    ],
    enabled: true,
  },
]

/** Presupuesto demo con un pedido en Borrador (responsable manual) */
export const TEXTIL_DEMO_PRESUPUESTOS = [
  {
    id: 'textil_pres_1',
    companyId: TEXTIL_COMPANY,
    codigo: 'PRES-2025-001',
    empresaId: null,
    responsable: { tipo: 'manual', usuarioId: null, nombre: 'Compras Shing One' },
    fechaCreacion: '2025-01-15',
    descripcion: 'Importación de telas — lote de enero',
    estado: 'Borrador',
    pedidos: [
      {
        id: 'textil_ped_demo_1',
        codigo: 'PED-001',
        presupuestoId: 'textil_pres_1',
        origenCompra: 'extranjero',
        proveedorId: 'textil_prov_shing',
        telaId: 'textil_tela_sirena',
        estado: 'Borrador',
        responsable: { tipo: 'manual', usuarioId: null, nombre: 'Compras Shing One' },
        fechaEstado: '2025-01-15',
        configuraciones: [
          {
            id: 'cfg_demo_1',
            clave: 'inst_init_1=val_1',
            etiqueta: 'Altura: 1.50 m',
            precio: 0.85,
            monedaId: 'textil_mon_usd',
            unidadCobro: 'metro',
            valoresGenerales: { inst_init_1: '1.50' },
            permiteExcepcion: true,
            rollos: [
              {
                id: 'rol_demo_1',
                colorId: 'textil_color_rojo',
                cantidad: 2,
                metraje: 50,
                numeroRollo: 'R-01',
                precioPersonalizado: 0.85,
                valoresDinamicos: { inst_init_2: '50' },
                modificadoPor: 'Compras Shing One',
                fechaModificacion: '2025-01-15',
                estadoInicial: null,
              },
            ],
          },
        ],
        historial: [
          {
            fecha: '2025-01-15',
            hora: '10:00:00',
            responsable: 'Compras Shing One',
            responsableTipo: 'manual',
            responsableUsuarioId: null,
            usuarioId: null,
            usuarioNombre: 'Semilla demo',
            de: null,
            a: 'Borrador',
            observacion: 'Pedido creado en el presupuesto demo.',
            cambiosGit: [],
          },
        ],
      },
    ],
    enabled: true,
  },
]

/**
 * Pedido INDEPENDIENTE LEGADO: responsable SOLO TEXTO (string) para probar
 * compatibilidad con datos antiguos (no perder datos, no inventar IDs).
 */
export const TEXTIL_DEMO_PEDIDOS = [
  {
    id: 'textil_ped_legacy_1',
    companyId: TEXTIL_COMPANY,
    codigo: 'PED-002',
    presupuestoId: null,
    origenCompra: 'chile',
    proveedorId: 'textil_prov_glotex',
    telaId: 'textil_tela_magitex',
    estado: 'Borrador',
    responsable: 'Pedro Legajo (solo texto)',
    fechaEstado: '2025-02-02',
    configuraciones: [
      {
        id: 'cfg_legacy_1',
        clave: 'base_unica',
        etiqueta: 'Configuración Estándar',
        precio: 1.2,
        monedaId: 'textil_mon_usd',
        unidadCobro: 'metro',
        valoresGenerales: {},
        permiteExcepcion: true,
        rollos: [
          {
            id: 'rol_legacy_1',
            colorId: 'textil_color_blanco',
            cantidad: 1,
            metraje: 45,
            numeroRollo: '',
            precioPersonalizado: null,
            valoresDinamicos: {},
            modificadoPor: 'Pedro Legajo (solo texto)',
            fechaModificacion: '2025-02-02',
            estadoInicial: null,
          },
        ],
      },
    ],
    historial: [
      {
        fecha: '2025-02-02',
        hora: '09:30:00',
        responsable: 'Pedro Legajo (solo texto)',
        usuarioId: null,
        usuarioNombre: 'Semilla demo',
        de: null,
        a: 'Borrador',
        observacion: 'Pedido independiente legado (responsable solo texto).',
        cambiosGit: [],
      },
    ],
    enabled: true,
  },
]

// ---------------------------------------------------------------------------
// MÓDULO VENTAS: datos de demostración (solo HELP / migración 1.5.0)
// Stock central (textil_stock) + precios por sucursal para que el flujo
// Traspasos → POS sea operable desde la primera ejecución.
// ---------------------------------------------------------------------------

export const VENTAS_DEMO_STOCK_CENTRAL = [
  {
    id: 'ventas_stock_demo_1',
    companyId: TEXTIL_COMPANY,
    pedidoCodigo: 'DIR-001',
    codigoEnvio: '',
    proveedorId: 'textil_prov_glotex',
    proveedorNombre: 'Glotex',
    telaId: 'textil_tela_sirena',
    telaNombre: 'Piel de sirena',
    colorId: 'textil_color_rojo',
    colorNombre: 'Rojo',
    numeroRollo: 'R-101',
    cantidadRollos: 10,
    metrajePorRollo: 50,
    costoTelaBase: 0.85,
    costoPilotero: 0,
    gastosAdicionalesBs: 30,
    costoFinalTotal: 250,
    monedaId: 'textil_mon_usd',
    presupuestoId: null,
    presupuestoCodigo: '',
    responsable: { tipo: 'manual', usuarioId: null, nombre: 'Almacén Central' },
    fechaIngreso: '2025-11-20',
    enabled: true,
  },
  {
    id: 'ventas_stock_demo_2',
    companyId: TEXTIL_COMPANY,
    pedidoCodigo: 'DIR-001',
    codigoEnvio: '',
    proveedorId: 'textil_prov_glotex',
    proveedorNombre: 'Glotex',
    telaId: 'textil_tela_magitex',
    telaNombre: 'Magitex',
    colorId: 'textil_color_amarillo',
    colorNombre: 'Amarillo',
    numeroRollo: 'R-102',
    cantidadRollos: 8,
    metrajePorRollo: 50,
    costoTelaBase: 1.2,
    costoPilotero: 0,
    gastosAdicionalesBs: 20,
    costoFinalTotal: 320,
    monedaId: 'textil_mon_usd',
    presupuestoId: null,
    presupuestoCodigo: '',
    responsable: { tipo: 'manual', usuarioId: null, nombre: 'Almacén Central' },
    fechaIngreso: '2025-11-20',
    enabled: true,
  },
]

export const VENTAS_DEMO_PRECIOS = [
  {
    // Modo B — precio por rollo CALCULADO desde el metro mayorista
    id: 'ventas_precio_demo_1',
    companyId: TEXTIL_COMPANY,
    branchId: 'demo_branch_central',
    branchNombre: 'Sucursal Central',
    proveedorId: 'textil_prov_glotex',
    proveedorNombre: 'Glotex',
    telaId: 'textil_tela_sirena',
    telaNombre: 'Piel de sirena',
    metrajeEstandar: 50,
    modo: 'CALCULADO',
    precioMetroMinorista: 16,
    precioMetroRollo: 12.8,
    precioRolloTotal: 640,
    monedaCodigo: 'Bs',
    enabled: true,
  },
  {
    // Modo A — precio fijo independiente
    id: 'ventas_precio_demo_2',
    companyId: TEXTIL_COMPANY,
    branchId: 'demo_branch_central',
    branchNombre: 'Sucursal Central',
    proveedorId: 'textil_prov_glotex',
    proveedorNombre: 'Glotex',
    telaId: 'textil_tela_magitex',
    telaNombre: 'Magitex',
    metrajeEstandar: 50,
    modo: 'FIJO',
    precioMetroMinorista: 15,
    precioMetroRollo: 13,
    precioRolloTotal: 650,
    monedaCodigo: 'Bs',
    enabled: true,
  },
  {
    // Otra sucursal con precios DIFERENTES (La Paz ≠ El Alto ≠ Santa Cruz)
    id: 'ventas_precio_demo_3',
    companyId: TEXTIL_COMPANY,
    branchId: 'demo_branch_norte',
    branchNombre: 'Sucursal Norte',
    proveedorId: 'textil_prov_glotex',
    proveedorNombre: 'Glotex',
    telaId: 'textil_tela_magitex',
    telaNombre: 'Magitex',
    metrajeEstandar: 50,
    modo: 'FIJO',
    precioMetroMinorista: 17,
    precioMetroRollo: 14,
    precioRolloTotal: 700,
    monedaCodigo: 'Bs',
    enabled: true,
  },
]

/** Variables del catálogo demo que SÍ aparecen en el carrito del POS */
export const VENTAS_DEMO_VARIABLES_CARRITO = ['textil_var_altura', 'textil_var_nro_rollo']
