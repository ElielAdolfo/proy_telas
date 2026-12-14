// ============================================================================
// REPORTES DE VENTAS DEL DÍA — CLASE NUEVA (por usuario y por sucursal)
// ============================================================================
// Requerimiento del usuario: "debería poder sacar los reportes de las ventas
// del día por usuario y sucursal".
//
// Este servicio NO modifica reportesService.js: trae funciones nuevas que
// alimentan el motor genérico de reportes (reportesGenericos.js):
//
//   const reporte = construirReporteVentasDia({ vista: 'sucursal', ... })
//   reporte.descargarExcel('ventas')        // Excel con colores por celda
//   const { blob, fileName } = reporte.generarPdf('ventas')  // PDF estilizado
// ============================================================================

import { ReporteGenerico } from '../../utils/reportesGenericos'
import { redondearBs, formatBs } from './arqueo'

const numero = (value) => Number(value) || 0

const idVendedor = (venta) => String(venta.vendedor?.usuarioId || 'sin_usuario')

const nombreVendedor = (venta) =>
  venta.vendedor?.usuarioNombre ||
  venta.vendedor?.usuarioUsername ||
  'Usuario sin identificar'

const ventaEsAnulada = (venta) =>
  String(venta.estado || '').toUpperCase() === 'ANULADA'

const ventaEsCompletada = (venta) =>
  String(venta.estado || '').toUpperCase() === 'COMPLETADA'

// ---------------------------------------------------------------------------
// AGRUPAR VENTAS POR SUCURSAL (y por usuario dentro de cada sucursal)
// ---------------------------------------------------------------------------

function nuevoUsuario(usuarioId, venta) {
  return {
    usuarioId,
    usuarioNombre: nombreVendedor(venta),
    usuarioUsername: venta.vendedor?.usuarioUsername || '',
    cantidadVentas: 0,
    totalBs: 0,
    cantidadAnuladas: 0,
    anuladasBs: 0,
  }
}

function acumular(usuario, venta) {
  const monto = redondearBs(numero(venta.totalBs))

  if (ventaEsAnulada(venta)) {
    usuario.cantidadAnuladas += 1
    usuario.anuladasBs = redondearBs(usuario.anuladasBs + monto)
    return { anulada: true, completada: false, monto }
  }
  if (ventaEsCompletada(venta)) {
    usuario.cantidadVentas += 1
    usuario.totalBs = redondearBs(usuario.totalBs + monto)
    return { anulada: false, completada: true, monto }
  }
  return { anulada: false, completada: false, monto }
}

/**
 * Agrupa las ventas de un día por SUCURSAL; dentro de cada sucursal agrupa
 * por vendedor. Las anuladas se calculan separadas (no suman al total).
 *
 * @returns {{ sucursales: Array, total: { cantidadVentas, totalBs, cantidadAnuladas, anuladasBs } }}
 */
export function agruparVentasPorSucursal(ventas = [], sucursales = []) {
  const branchMap = new Map(sucursales.map((b) => [String(b.id), b.name]))

  const sucMap = new Map()

  const total = {
    cantidadVentas: 0,
    totalBs: 0,
    cantidadAnuladas: 0,
    anuladasBs: 0,
  }

  for (const venta of ventas) {
    const branchId = String(venta.branchId || 'sin_sucursal')
    const branchNombre =
      branchMap.get(branchId) || venta.branchNombre || 'Sucursal desconocida'

    if (!sucMap.has(branchId)) {
      sucMap.set(branchId, {
        branchId,
        branchNombre,
        _usuarios: new Map(),
        usuarios: [],
        cantidadVentas: 0,
        totalBs: 0,
        cantidadAnuladas: 0,
        anuladasBs: 0,
      })
    }

    const suc = sucMap.get(branchId)
    const usuarioId = idVendedor(venta)

    if (!suc._usuarios.has(usuarioId)) {
      suc._usuarios.set(usuarioId, nuevoUsuario(usuarioId, venta))
    }

    const usuario = suc._usuarios.get(usuarioId)
    const res = acumular(usuario, venta)

    if (res.anulada) {
      suc.cantidadAnuladas = redondearBs(suc.cantidadAnuladas + 1)
      suc.anuladasBs = redondearBs(suc.anuladasBs + res.monto)
      total.cantidadAnuladas += 1
      total.anuladasBs = redondearBs(total.anuladasBs + res.monto)
    } else if (res.completada) {
      suc.cantidadVentas += 1
      suc.totalBs = redondearBs(suc.totalBs + res.monto)
      total.cantidadVentas += 1
      total.totalBs = redondearBs(total.totalBs + res.monto)
    }
  }

  const sucursalesResultado = [...sucMap.values()]
    .map((suc) => {
      const { _usuarios, ...resto } = suc
      resto.usuarios = [..._usuarios.values()].sort((a, b) =>
        a.usuarioNombre.localeCompare(b.usuarioNombre, 'es')
      )
      return resto
    })
    .sort((a, b) => a.branchNombre.localeCompare(b.branchNombre, 'es'))

  return { sucursales: sucursalesResultado, total }
}

// ---------------------------------------------------------------------------
// CONSTRUCTOR DEL REPORTE (manda los datos DIRECTOS al motor genérico)
// ---------------------------------------------------------------------------

const COLS_VENDEDOR = [
  { key: 'vendedor', label: 'Vendedor', align: 'left' },
  { key: 'sucursal', label: 'Sucursal', align: 'left' },
  { key: 'ventas', label: 'Ventas', align: 'right', tipo: 'numero' },
  { key: 'totalBs', label: 'Total Bs', align: 'right', tipo: 'moneda' },
  { key: 'anuladas', label: 'Anuladas', align: 'right', tipo: 'numero' },
  { key: 'anuladasBs', label: 'Anulado Bs', align: 'right', tipo: 'moneda' },
]

const nombreConUsuario = (usuario) =>
  usuario.usuarioUsername ? `${usuario.usuarioNombre} (@${usuario.usuarioUsername})` : usuario.usuarioNombre

/**
 * Construye el ReporteGenerico de ventas del día, listo para exportar.
 *
 * @param {object} p
 * @param {'usuario'|'sucursal'} p.vista          Agrupación del reporte
 * @param {string} p.empresaNombre
 * @param {string} p.usuarioNombre                Quién saca el reporte
 * @param {string} p.fecha                        Fecha operativa
 * @param {string} p.sucursalLabel                Etiqueta del filtro de sucursal
 * @param {Array}  [p.usuarios]                   Agrupación por usuario (agruparVentasPorUsuario)
 * @param {Array}  [p.sucursalesDetalle]          Agrupación por sucursal (agruparVentasPorSucursal)
 * @param {object} p.total                        Totales generales del día
 * @returns {ReporteGenerico}
 */
export function construirReporteVentasDia({
  vista = 'usuario',
  empresaNombre = '',
  usuarioNombre = '',
  fecha = '',
  sucursalLabel = 'Todas las sucursales autorizadas',
  usuarios = [],
  sucursalesDetalle = [],
  total = {},
}) {
  const esPorSucursal = vista === 'sucursal'

  const reporte = new ReporteGenerico({
    titulo: esPorSucursal ? 'VENTAS DEL DÍA POR SUCURSAL' : 'VENTAS DEL DÍA POR USUARIO',
    empresa: empresaNombre,
    usuario: usuarioNombre,
    fechaOperativa: fecha,
    pie: 'Sistema de gestión textil',
  })

  reporte.agregarDatos([
    { label: 'Sucursal', value: sucursalLabel },
  ])

  reporte.agregarResumen([
    { label: 'Ventas completadas', valor: String(numero(total.cantidadVentas)) },
    { label: 'Total vendido', valor: `${formatBs(total.totalBs)} Bs`, color: '#059669' },
    { label: 'Ventas anuladas', valor: String(numero(total.cantidadAnuladas)), color: '#D97706' },
    { label: 'Monto anulado', valor: `${formatBs(total.anuladasBs)} Bs`, color: '#DC2626' },
  ])

  if (esPorSucursal) {
    // Una tabla por cada sucursal con sus vendedores
    for (const suc of sucursalesDetalle) {
      const filas = suc.usuarios.map((u) => ({
        vendedor: nombreConUsuario(u),
        sucursal: suc.branchNombre,
        ventas: u.cantidadVentas,
        totalBs: u.totalBs,
        anuladas: u.cantidadAnuladas,
        anuladasBs: u.anuladasBs,
      }))

      filas.push({
        esTotal: true,
        vendedor: `TOTAL ${String(suc.branchNombre || '').toUpperCase()}`,
        sucursal: '',
        ventas: suc.cantidadVentas,
        totalBs: suc.totalBs,
        anuladas: numero(suc.cantidadAnuladas),
        anuladasBs: suc.anuladasBs,
      })

      reporte.agregarTabla({
        subtitulo: `SUCURSAL: ${suc.branchNombre}`,
        columnas: COLS_VENDEDOR,
        filas,
      })
    }

    // Resumen general comparativo entre sucursales
    const filasResumen = sucursalesDetalle.map((suc) => ({
      sucursal: suc.branchNombre,
      vendedores: suc.usuarios.length,
      ventas: suc.cantidadVentas,
      totalBs: suc.totalBs,
      anuladas: numero(suc.cantidadAnuladas),
      anuladasBs: suc.anuladasBs,
    }))

    filasResumen.push({
      esTotal: true,
      sucursal: 'TOTAL GENERAL',
      vendedores: usuarios.length || sucursalesDetalle.reduce((a, s) => a + s.usuarios.length, 0),
      ventas: numero(total.cantidadVentas),
      totalBs: total.totalBs,
      anuladas: numero(total.cantidadAnuladas),
      anuladasBs: total.anuladasBs,
    })

    reporte.agregarTabla({
      subtitulo: 'RESUMEN GENERAL POR SUCURSAL',
      columnas: [
        { key: 'sucursal', label: 'Sucursal', align: 'left' },
        { key: 'vendedores', label: 'Vendedores', align: 'right', tipo: 'numero' },
        { key: 'ventas', label: 'Ventas', align: 'right', tipo: 'numero' },
        { key: 'totalBs', label: 'Total Bs', align: 'right', tipo: 'moneda' },
        { key: 'anuladas', label: 'Anuladas', align: 'right', tipo: 'numero' },
        { key: 'anuladasBs', label: 'Anulado Bs', align: 'right', tipo: 'moneda' },
      ],
      filas: filasResumen,
    })
  } else {
    const filas = usuarios.map((u) => ({
      vendedor: nombreConUsuario(u),
      sucursal: (u.sucursales || []).join(', ') || '—',
      ventas: u.cantidadVentas,
      totalBs: u.totalBs,
      anuladas: u.cantidadAnuladas,
      anuladasBs: u.anuladasBs,
    }))

    filas.push({
      esTotal: true,
      vendedor: 'TOTAL GENERAL',
      sucursal: '',
      ventas: numero(total.cantidadVentas),
      totalBs: total.totalBs,
      anuladas: numero(total.cantidadAnuladas),
      anuladasBs: total.anuladasBs,
    })

    reporte.agregarTabla({
      subtitulo: 'DETALLE POR VENDEDOR',
      columnas: COLS_VENDEDOR,
      filas,
    })
  }

  reporte.agregarNota('Las ventas anuladas no se suman al total vendido.')

  return reporte
}
