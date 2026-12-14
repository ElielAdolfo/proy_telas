// ============================================================================
// SERVICIO DE ASIGNACIÓN DE PRECIOS POR SUCURSAL — Módulo Ventas
// ============================================================================
// Configura el precio de venta por (Sucursal + Marca/Proveedor + Tipo de Tela)
// con DOS modos de cálculo flexibles:
//
//   Modo A — PRECIO INDEPENDIENTE (fijo):
//     precioMetroMinorista (corte por metro) y precioRolloTotal (rollo cerrado
//     completo) ingresados de forma independiente.
//     Ej.: Piel de Sirena en La Paz → Metro 15.00 Bs · Rollo completo 650.00 Bs
//
//   Modo B — PRECIO POR ROLLO CALCULADO DESDE EL METRO MAYORISTA:
//     precioMetroMinorista (corte) y precioMetroRollo (tarifa mayorista por
//     metro). El total del rollo se CALCULA: precioMetroRollo × metrajeEstandar.
//     Ej.: Metro minorista 16.00 Bs · Metro rollo 12.80 Bs · rollo 50 m →
//          12.80 × 50 = 640.00 Bs
//
//   Venta por mayor en corte (opcional):
//     metrosMinMayorista (desde 1 m hasta n) y precioMetroMayoristaCorte.
//
// En Firestore se guardan SIEMPRE ambos valores (por metro de rollo y total
// del rollo) para que el POS cobre con exactitud con cualquier modo.
// ============================================================================

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { getDbInstance } from '../../../config/firebase'
import { listAll, logicalDelete } from '../firestoreService'
import { redondearMax5 } from '../textilService'

export const COL_PRECIOS = 'precios_sucursal'

export const MODO_PRECIO = { FIJO: 'FIJO', CALCULADO: 'CALCULADO' }

const precioId = (companyId, branchId, proveedorId, telaId) =>
  `${companyId}__${branchId}__${proveedorId}__${telaId}`

/**
 * Calcula el precio del rollo cerrado según el modo:
 * - FIJO      → usa precioRolloTotal directo.
 * - CALCULADO → precioMetroRollo × metrajeEstandar.
 * Devuelve { precioRolloTotal, precioMetroRollo } garantizados.
 */
export function calcularPrecioRollo({ modo, precioRolloTotal = 0, precioMetroRollo = 0, metrajeEstandar = 50 }) {
  const metraje = Number(metrajeEstandar) > 0 ? Number(metrajeEstandar) : 50
  if (modo === MODO_PRECIO.CALCULADO) {
    const porMetro = redondearMax5(Number(precioMetroRollo) || 0)
    return { precioMetroRollo: porMetro, precioRolloTotal: redondearMax5(porMetro * metraje) }
  }
  const total = redondearMax5(Number(precioRolloTotal) || 0)
  return { precioRolloTotal: total, precioMetroRollo: metraje > 0 ? redondearMax5(total / metraje) : 0 }
}

/** Lista los precios de una empresa (opcionalmente de una sucursal) */
export async function listarPreciosSucursal(envId, companyId, branchId = null) {
  const docs = await listAll(envId, COL_PRECIOS)
  return docs
    .filter(
      (p) =>
        !p.deleted &&
        String(p.companyId) === String(companyId) &&
        (branchId ? String(p.branchId) === String(branchId) : true)
    )
    .sort(
      (a, b) =>
        String(a.branchNombre).localeCompare(String(b.branchNombre), 'es') ||
        String(a.proveedorNombre).localeCompare(String(b.proveedorNombre), 'es') ||
        String(a.telaNombre).localeCompare(String(b.telaNombre), 'es')
    )
}

/** Obtiene el precio vigente para un producto en una sucursal (o null) */
export async function getPrecioSucursal(envId, companyId, branchId, proveedorId, telaId) {
  const snap = await getDoc(
    doc(getDbInstance(envId), `environments/${envId}/${COL_PRECIOS}`, precioId(companyId, branchId, proveedorId, telaId))
  )
  if (!snap.exists()) return null
  const data = snap.data()
  if (data.deleted) return null
  return { id: snap.id, ...data }
}

/**
 * Crea o actualiza el precio de (sucursal, marca, tela).
 * @param {object} p { companyId, branchId, branchNombre, proveedorId, proveedorNombre,
 *                     telaId, telaNombre, metrajeEstandar, modo, precioMetroMinorista,
 *                     metrosMinMayorista, precioMetroMayoristaCorte,
 *                     precioMetroRollo, precioRolloTotal, monedaCodigo }
 */
export async function guardarPrecioSucursal(envId, p) {
  const metraje = Number(p.metrajeEstandar) > 0 ? Number(p.metrajeEstandar) : 50
  const modo = p.modo === MODO_PRECIO.CALCULADO ? MODO_PRECIO.CALCULADO : MODO_PRECIO.FIJO
  const minorista = redondearMax5(Number(p.precioMetroMinorista) || 0)
  const { precioRolloTotal, precioMetroRollo } = calcularPrecioRollo({
    modo,
    precioRolloTotal: p.precioRolloTotal,
    precioMetroRollo: p.precioMetroRollo,
    metrajeEstandar: metraje,
  })
  if (minorista <= 0) throw new Error('El precio por metro (minorista / corte) es obligatorio.')
  if ((modo === MODO_PRECIO.FIJO ? precioRolloTotal : precioMetroRollo) <= 0) {
    throw new Error('El precio del rollo cerrado es obligatorio (modo A: total fijo · modo B: precio por metro de rollo).')
  }

  const tieneMin = p.metrosMinMayorista !== '' && p.metrosMinMayorista != null && Number(p.metrosMinMayorista) > 0
  const tienePrecioMay =
    p.precioMetroMayoristaCorte !== '' &&
    p.precioMetroMayoristaCorte != null &&
    Number(p.precioMetroMayoristaCorte) > 0

  let metrosMinMayorista = 0
  let precioMetroMayoristaCorte = 0

  if (tieneMin || tienePrecioMay) {
    const minNum = redondearMax5(Number(p.metrosMinMayorista) || 0)
    const mayNum = redondearMax5(Number(p.precioMetroMayoristaCorte) || 0)
    if (!(minNum >= 1)) {
      throw new Error('La cantidad mínima de metros para precio mayorista debe ser desde 1 m en adelante.')
    }
    if (!(mayNum > 0)) {
      throw new Error('Ingrese el precio por metro mayorista en corte (Bs/m) o deje ambos campos vacíos.')
    }
    metrosMinMayorista = minNum
    precioMetroMayoristaCorte = mayNum
  }

  const id = precioId(p.companyId, p.branchId, p.proveedorId, p.telaId)
  const payload = {
    id,
    companyId: p.companyId,
    branchId: p.branchId,
    branchNombre: p.branchNombre || '',
    proveedorId: p.proveedorId,
    proveedorNombre: p.proveedorNombre || '',
    telaId: p.telaId,
    telaNombre: p.telaNombre || '',
    metrajeEstandar: metraje,
    modo,
    precioMetroMinorista: minorista,
    metrosMinMayorista,
    precioMetroMayoristaCorte,
    precioMetroRollo,
    precioRolloTotal,
    monedaCodigo: p.monedaCodigo || 'Bs',
    deleted: false,
    enabled: true,
    updatedAt: serverTimestamp(),
  }
  await setPrecioDoc(envId, id, payload)
  return id
}

async function setPrecioDoc(envId, id, payload) {
  await setDoc(doc(getDbInstance(envId), `environments/${envId}/${COL_PRECIOS}`, id), payload, { merge: true })
}

/** Eliminación lógica de un precio de sucursal */
export const eliminarPrecioSucursal = (envId, id) => logicalDelete(envId, COL_PRECIOS, id)

/**
 * Mapa de precios por clave proveedorId|telaId de una sucursal,
 * para consultas rápidas del POS sin lecturas extra.
 */
export function mapaPrecios(precios) { 
  const map = new Map()
  for (const p of precios || []) {
    map.set(`${p.proveedorId}|${p.telaId}`, p)
  }
  return map
}