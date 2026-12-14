
import { listAll } from '../firestoreService'
import {
  listarInventarioSucursal,
  metrosDisponiblesDe,
} from './inventarioService'

import { redondearMetros, redondearBs } from './arqueo'

export const COL_VENTAS = 'ventas'

const numero = (value) => Number(value) || 0

const nombreVendedor = (venta) =>
  venta.vendedor?.usuarioNombre ||
  venta.vendedor?.usuarioUsername ||
  'Usuario sin identificar'

const idVendedor = (venta) =>
  String(venta.vendedor?.usuarioId || 'sin_usuario')

const ventaEsAnulada = (venta) =>
  String(venta.estado || '').toUpperCase() === 'ANULADA'

/**
 * Lista las ventas correspondientes a una fecha operativa.
 *
 * Nunca mezcla empresas ni sucursales.
 * Las anuladas se conservan para mostrarlas separadamente.
 */
export async function listarVentasDelDia(
  envId,
  { companyId, fecha, branchId = null, branchIds = null }
) {
  if (!companyId || !fecha) return []

  const autorizadas = branchIds
    ? new Set(branchIds.map(String))
    : null

  if (autorizadas && autorizadas.size === 0) return []

  const documentos = await listAll(envId, COL_VENTAS)

  return documentos
    .filter((venta) => {
      if (venta.deleted) return false

      if (String(venta.companyId) !== String(companyId)) {
        return false
      }

      if (String(venta.fecha) !== String(fecha)) {
        return false
      }

      if (branchId && String(venta.branchId) !== String(branchId)) {
        return false
      }

      if (
        autorizadas &&
        !autorizadas.has(String(venta.branchId))
      ) {
        return false
      }

      return true
    })
    .sort((a, b) =>
      String(b.hora || '').localeCompare(String(a.hora || ''))
    )
}

/**
 * Agrupa ventas por usuario.
 *
 * Completadas y anuladas se calculan separadamente.
 * Una venta anulada no se suma al total vendido.
 */
export function agruparVentasPorUsuario(
  ventas = [],
  sucursales = []
) {
  const branchMap = new Map(
    sucursales.map((b) => [String(b.id), b.name])
  )

  const usuariosMap = new Map()

  let totalBs = 0
  let anuladasBs = 0
  let cantidadVentas = 0
  let cantidadAnuladas = 0

  for (const venta of ventas) {
    const usuarioId = idVendedor(venta)
    const vendedor = venta.vendedor || {}
    const anulada = ventaEsAnulada(venta)
    const monto = redondearBs(numero(venta.totalBs))

    if (!usuariosMap.has(usuarioId)) {
      usuariosMap.set(usuarioId, {
        usuarioId,
        usuarioNombre: nombreVendedor(venta),
        usuarioUsername: vendedor.usuarioUsername || '',
        sucursales: [],
        cantidadVentas: 0,
        totalBs: 0,
        cantidadAnuladas: 0,
        anuladasBs: 0,
      })
    }

    const usuario = usuariosMap.get(usuarioId)

    const branchId = String(venta.branchId || '')
    const branchNombre =
      branchMap.get(branchId) ||
      venta.branchNombre ||
      'Sucursal desconocida'

    if (!usuario.sucursales.includes(branchNombre)) {
      usuario.sucursales.push(branchNombre)
    }

    if (anulada) {
      usuario.cantidadAnuladas++
      usuario.anuladasBs = redondearBs(
        usuario.anuladasBs + monto
      )

      cantidadAnuladas++
      anuladasBs = redondearBs(anuladasBs + monto)
    } else if (
      String(venta.estado || '').toUpperCase() === 'COMPLETADA'
    ) {
      usuario.cantidadVentas++
      usuario.totalBs = redondearBs(
        usuario.totalBs + monto
      )

      cantidadVentas++
      totalBs = redondearBs(totalBs + monto)
    }
  }

  const usuarios = [...usuariosMap.values()].sort(
    (a, b) =>
      a.usuarioNombre.localeCompare(b.usuarioNombre, 'es')
  )

  return {
    usuarios,
    total: {
      cantidadVentas,
      totalBs,
      cantidadAnuladas,
      anuladasBs,
    },
  }
}

/**
 * Stock actual de las sucursales recibidas.
 *
 * La lista de sucursales debe estar previamente limitada
 * a las sucursales autorizadas por AuthContext.
 */
export async function listarStockActualPorSucursales(
  envId,
  companyId,
  sucursales = []
) {
  if (!companyId || !Array.isArray(sucursales)) {
    return []
  }

  const resultado = await Promise.all(
    sucursales.map(async (branch) => {
      const inventario = await listarInventarioSucursal(
        envId,
        companyId,
        branch.id
      )

      const productos = inventario
        .map((item) => {
          const cerrados = Math.max(
            0,
            numero(item.rollosCerrados)
          )

          const rollosAbiertos = (item.rollosAbiertos || [])
            .filter(
              (rollo) =>
                rollo.estado === 'ABIERTO' &&
                !rollo.deleted
            )
            .map((rollo) => ({
              ...rollo,
              metrosDisponibles: metrosDisponiblesDe(rollo),
            }))
            .filter((rollo) => rollo.metrosDisponibles > 0)

          const metrosAbiertos = redondearMetros(
            rollosAbiertos.reduce(
              (acc, rollo) =>
                acc + rollo.metrosDisponibles,
              0
            )
          )

          return {
            id: item.id,
            proveedorNombre: item.proveedorNombre || '',
            telaNombre: item.telaNombre || '',
            colorNombre: item.colorNombre || '',
            rollosCerrados: cerrados,
            cantidadRollosAbiertos: rollosAbiertos.length,
            metrosAbiertos,
            rollosAbiertos,
          }
        })
        .filter(
          (item) =>
            item.rollosCerrados > 0 ||
            item.metrosAbiertos > 0
        )
        .sort((a, b) =>
          `${a.proveedorNombre} ${a.telaNombre} ${a.colorNombre}`
            .localeCompare(
              `${b.proveedorNombre} ${b.telaNombre} ${b.colorNombre}`,
              'es'
            )
        )

      return {
        branchId: branch.id,
        branchNombre: branch.name || '',
        productos,
        totalRollosCerrados: productos.reduce(
          (acc, item) => acc + item.rollosCerrados,
          0
        ),
        totalRollosAbiertos: productos.reduce(
          (acc, item) => acc + item.cantidadRollosAbiertos,
          0
        ),
        totalMetrosAbiertos: redondearMetros(
          productos.reduce(
            (acc, item) => acc + item.metrosAbiertos,
            0
          )
        ),
      }
    })
  )

  return resultado
}
