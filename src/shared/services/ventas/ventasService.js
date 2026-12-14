// ============================================================================
// SERVICIO DE VENTAS (POS TEXTIL) — transacciones atómicas
// ============================================================================
// VENTA MIXTA ACUMULABLE: el carrito admite ítems heterogéneos
//   · ROLLO_CERRADO : N rollos sellados (precio de rollo completo)
//   · METROS        : corte por metros de UN rollo abierto (precio metro)
//
// Fuente única de stock: `textil_stock` (sincronizada con `inventario` si existe).
// ============================================================================

import {
  doc,
  getDoc,
  serverTimestamp,
  runTransaction,
  increment,
  collection,
  getDocs,
  query,
  where,
} from 'firebase/firestore'
import { getDbInstance } from '../../../config/firebase'
import { listAll } from '../firestoreService'
import { fechaOperativaISO, horaOperativa, redondearMetros, redondearBs } from './arqueo'
import {
  inventarioId,
  COL_INVENTARIO,
  COL_TEXTIL_STOCK,
  SUBCOL_ROLLOS_ABIERTOS,
  auditarRollo,
  metrosDisponiblesDe,
  esDocumentoRolloAbierto,
  perteneceASucursalStock,
} from './inventarioService'
import { getPrecioSucursal } from './preciosService'
import { ESTADO_CAJA } from './tesoreriaService'

export const COL_VENTAS = 'ventas'
export const ESTADO_VENTA = { COMPLETADA: 'COMPLETADA', ANULADA: 'ANULADA' }

const envPath = (envId, name) => `environments/${envId}/${name}`

function normalizarTexto(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function coincideItemConStock(r = {}, item = {}) {
  const sameProv =
    (item.proveedorId && r.proveedorId && String(r.proveedorId) === String(item.proveedorId)) ||
    normalizarTexto(r.proveedorNombre) === normalizarTexto(item.proveedorNombre)
  const sameTela =
    (item.telaId && r.telaId && String(r.telaId) === String(item.telaId)) ||
    normalizarTexto(r.telaNombre) === normalizarTexto(item.telaNombre)
  const sameColor =
    (item.colorId && r.colorId && String(r.colorId) === String(item.colorId)) ||
    normalizarTexto(r.colorNombre) === normalizarTexto(item.colorNombre)
  return sameProv && sameTela && sameColor
}

async function listarStockSucursal(db, envId, companyId, branchId, branchNombre = '') {
  const stockRef = collection(db, envPath(envId, COL_TEXTIL_STOCK))
  const snap = await getDocs(query(stockRef, where('companyId', '==', companyId)))
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => {
      if (!r || r.deleted || r.enabled === false) return false
      if (Boolean(r.bloqueadoEnTransito)) return false
      if (!branchId && !branchNombre) return true
      return perteneceASucursalStock(r, branchId, branchNombre)
    })
}

async function listarRollosCerradosStockSucursal(db, envId, companyId, branchId, branchNombre = '') {
  const docs = await listarStockSucursal(db, envId, companyId, branchId, branchNombre)
  return docs.filter(
    (r) => (Number(r.cantidadRollos) || 0) > 0 && !esDocumentoRolloAbierto(r)
  )
}

function calcularDisponibleRollosCerrados(invData = {}, stockDocsSucursal = [], item = {}) {
  const invCount = Math.max(0, Number(invData?.rollosCerrados) || 0)
  const stockCount = (stockDocsSucursal || [])
    .filter((r) => coincideItemConStock(r, item))
    .reduce((acc, r) => acc + Math.max(0, Number(r.cantidadRollos) || 0), 0)
  return Math.max(invCount, stockCount)
}

function resolverMetrajeInicialRollo(obj = {}, fallbackEstandar = 0) {
  const candidatos = [
    obj?.metrajeInicial,
    obj?.metrajePorRollo,
    obj?.metraje,
    obj?.metrajeEstandar,
    fallbackEstandar,
  ]
  for (const c of candidatos) {
    if (c === null || c === undefined || c === '') continue
    const n = Number(c)
    if (Number.isFinite(n) && n > 0) return redondearMetros(n)
  }
  return 0
}

function resolverMetrosVendidosRollo(obj = {}, metInicial = 0) {
  if (obj?.metrosVendidos != null && obj?.metrosVendidos !== '') {
    return redondearMetros(Math.max(0, Number(obj.metrosVendidos) || 0))
  }
  const actual =
    obj?.metrajeActual != null && obj?.metrajeActual !== ''
      ? Number(obj.metrajeActual)
      : obj?.metrosRestantes != null && obj?.metrosRestantes !== ''
        ? Number(obj.metrosRestantes)
        : null
  if (Number.isFinite(actual) && metInicial > 0) {
    return redondearMetros(Math.max(0, metInicial - actual))
  }
  return 0
}

function buscarCandidatosRolloAbiertoStock(stockDocsSucursal = [], item = {}) {
  const candidatosId = [item?.stockDocId, item?.rolloId]
    .map((x) => String(x || '').trim())
    .filter(Boolean)

  const abiertos = (stockDocsSucursal || []).filter(
    (r) => r && !r.deleted && r.enabled !== false && esDocumentoRolloAbierto(r)
  )

  const porId = abiertos.filter(
    (r) =>
      candidatosId.includes(String(r.id)) ||
      (r.rolloAbiertoId && candidatosId.includes(String(r.rolloAbiertoId)))
  )

  const porProducto = abiertos.filter((r) => coincideItemConStock(r, item))

  const combinados = []
  const vistos = new Set()
  for (const docItem of [...porId, ...porProducto]) {
    if (!vistos.has(String(docItem.id))) {
      vistos.add(String(docItem.id))
      combinados.push(docItem)
    }
  }
  return combinados
}

function resolverRolloAbiertoFallback(invData = {}, stockDocsSucursal = [], item = {}) {
  const abiertosStock = buscarCandidatosRolloAbiertoStock(stockDocsSucursal, item)
  const matchStock =
    abiertosStock.find((r) => metrosDisponiblesDe(r) > 0) || abiertosStock[0] || null

  if (matchStock) {
    const disponible = metrosDisponiblesDe(matchStock)
    const metInicial = Math.max(
      resolverMetrajeInicialRollo(matchStock, invData?.metrajeEstandar),
      disponible
    )
    const metVendidos =
      matchStock?.metrosVendidos != null && matchStock?.metrosVendidos !== ''
        ? redondearMetros(Math.max(0, Number(matchStock.metrosVendidos) || 0))
        : redondearMetros(Math.max(0, metInicial - disponible))

    return {
      existe: disponible > 0,
      fuente: 'textil_stock',
      stockDocId: matchStock.id,
      rolloDocId: String(item?.rolloId || '').trim() || matchStock.id,
      metrajeInicial: metInicial,
      metrosVendidos: metVendidos,
      disponible,
      origenNumeroRollo:
        matchStock.numeroRollo || matchStock.origenNumeroRollo || item.origenNumeroRollo || '',
    }
  }

  const rolloIdBuscado = String(item?.rolloId || '').trim()
  const abiertosArray = Array.isArray(invData?.rollosAbiertos)
    ? invData.rollosAbiertos.filter((r) => r && !r.deleted && r.estado !== 'REVERTIDO')
    : []

  const matchArray =
    abiertosArray.find((r) => rolloIdBuscado && String(r.id) === rolloIdBuscado) ||
    abiertosArray.find((r) => String(r.estado || '').toUpperCase() === 'ABIERTO') ||
    abiertosArray[0] ||
    null

  if (matchArray) {
    const metInicial = resolverMetrajeInicialRollo(matchArray, invData?.metrajeEstandar)
    const metVendidos = resolverMetrosVendidosRollo(matchArray, metInicial)
    const disponible = redondearMetros(Math.max(0, metInicial - metVendidos))
    if (disponible > 0) {
      return {
        existe: true,
        fuente: 'inventario_array',
        stockDocId: null,
        rolloDocId: matchArray.id || rolloIdBuscado || `rollo_${Date.now()}`,
        metrajeInicial: metInicial,
        metrosVendidos: metVendidos,
        disponible,
        origenNumeroRollo:
          matchArray.origenNumeroRollo || matchArray.numeroRollo || item.origenNumeroRollo || '',
      }
    }
  }

  return { existe: false, disponible: 0 }
}

function sincronizarArrayRollosAbiertos(
  invData = {},
  targetRolloId,
  metIni,
  nuevosVendidos,
  nuevoRestante,
  origenNumeroRollo = ''
) {
  const lista = Array.isArray(invData?.rollosAbiertos) ? invData.rollosAbiertos : []
  if (!lista.length && !targetRolloId) return null

  let actualizado = false
  const mapeada = lista.map((r) => {
    if (!r) return r
    const coincideId = targetRolloId && String(r.id) === String(targetRolloId)
    const coincideAbierto =
      !targetRolloId && String(r.estado || '').toUpperCase() === 'ABIERTO' && !actualizado
    if (coincideId || coincideAbierto) {
      actualizado = true
      const ini = resolverMetrajeInicialRollo(r, metIni) || metIni
      return {
        ...r,
        estado: nuevoRestante <= 0.0001 ? 'AGOTADO' : r.estado || 'ABIERTO',
        metrajeInicial: ini,
        metrosVendidos: nuevosVendidos,
        metrajeActual: nuevoRestante,
        metrosRestantes: nuevoRestante,
        origenNumeroRollo: r.origenNumeroRollo || origenNumeroRollo || '',
      }
    }
    return r
  })

  if (!actualizado && targetRolloId) {
    mapeada.push({
      id: targetRolloId,
      estado: nuevoRestante <= 0.0001 ? 'AGOTADO' : 'ABIERTO',
      metrajeInicial: metIni,
      metrosVendidos: nuevosVendidos,
      metrajeActual: nuevoRestante,
      metrosRestantes: nuevoRestante,
      origenNumeroRollo: origenNumeroRollo || '',
    })
  }

  return mapeada
}

/** Código correlativo VTA-YYYY-NNN dentro de la empresa */
export async function siguienteCodigoVenta(envId, companyId) {
  const ventas = await listAll(envId, COL_VENTAS)
  const year = fechaOperativaISO().slice(0, 4)
  const usados = ventas
    .filter((v) => String(v.companyId) === String(companyId))
    .map((v) => String(v.codigo || '').match(/^VTA-(\d{4})-(\d+)$/i))
    .filter((m) => m && Number(m[1]) === Number(year))
    .map((m) => Number(m[2]))
  const sig = (usados.length ? Math.max(...usados) : 0) + 1
  return `VTA-${year}-${String(sig).padStart(3, '0')}`
}

/** Subtotal de un ítem de carrito */
export function subtotalItem(item) {
  if (item.tipo === 'ROLLO_CERRADO') {
    return redondearBs(Number(item.cantidadRollos) * Number(item.precioRolloTotal || 0))
  }
  return redondearBs(Number(item.metros) * Number(item.precioMetro || 0))
}

/** Total del carrito */
export function totalCarrito(items = []) {
  return redondearBs(items.reduce((acc, i) => acc + subtotalItem(i), 0))
}

/**
 * Valida (sin escribir) un carrito completo contra inventario (`textil_stock`) y precios.
 */
export async function validarCarrito(
  envId,
  { companyId, branchId, branchNombre = '', items = [] }
) {
  const errores = []
  const db = getDbInstance(envId)
  const necesitaStock = items.length > 0
  const stockDocsSucursal = necesitaStock
    ? await listarStockSucursal(db, envId, companyId, branchId, branchNombre)
    : []
  const stockCerradosSucursal = stockDocsSucursal.filter(
    (r) => (Number(r.cantidadRollos) || 0) > 0 && !esDocumentoRolloAbierto(r)
  )

  const acumuladoRollosPorProducto = new Map()
  const acumuladoMetrosPorRollo = new Map()

  for (const item of items) {
    const etiqueta = `${item.proveedorNombre || ''} ${item.telaNombre || ''} ${
      item.colorNombre || ''
    }`.trim()
    const precio = await getPrecioSucursal(
      envId,
      companyId,
      branchId,
      item.proveedorId,
      item.telaId
    )
    if (!precio) {
      errores.push(`"${etiqueta}": sin precio asignado en esta sucursal.`)
      continue
    }

    const invDocId =
      item.inventarioDocId ||
      inventarioId(companyId, branchId, item.proveedorId, item.telaId, item.colorId)
    const invSnap = await getDoc(doc(db, envPath(envId, COL_INVENTARIO), invDocId))
    const invData = invSnap.exists() ? invSnap.data() : {}

    if (item.tipo === 'ROLLO_CERRADO') {
      const disponible = calcularDisponibleRollosCerrados(invData, stockCerradosSucursal, item)

      const claveProd = String(invDocId)
      const cantItem = Number(item.cantidadRollos) || 0
      const sumaAcumulada = (acumuladoRollosPorProducto.get(claveProd) || 0) + cantItem
      acumuladoRollosPorProducto.set(claveProd, sumaAcumulada)

      if (cantItem < 1) {
        errores.push(`"${etiqueta}": cantidad de rollos inválida.`)
      } else if (sumaAcumulada > disponible) {
        errores.push(
          `"${etiqueta}": solo hay ${disponible} rollo(s) cerrado(s) disponible(s).`
        )
      }
    } else {
      const abiertosStock = buscarCandidatosRolloAbiertoStock(stockDocsSucursal, item)
      const matchStock =
        abiertosStock.find((r) => metrosDisponiblesDe(r) > 0) || abiertosStock[0] || null

      let disponible = 0
      let encontrado = false
      let claveRollo = `${invDocId}__${matchStock?.id || item.rolloId || 'default'}`

      if (matchStock) {
        encontrado = true
        disponible = metrosDisponiblesDe(matchStock)
      } else if (invDocId && item.rolloId) {
        const rolloSnap = await getDoc(
          doc(
            db,
            envPath(envId, COL_INVENTARIO),
            invDocId,
            SUBCOL_ROLLOS_ABIERTOS,
            item.rolloId
          )
        )
        if (rolloSnap.exists()) {
          encontrado = true
          const rData = rolloSnap.data()
          const metIni = resolverMetrajeInicialRollo(rData, invData?.metrajeEstandar)
          const metVend = redondearMetros(Number(rData?.metrosVendidos || 0))
          disponible = redondearMetros(Math.max(0, metIni - metVend))
        }
      }

      if (!encontrado || disponible <= 0) {
        const fallback = resolverRolloAbiertoFallback(invData, stockDocsSucursal, item)
        if (fallback.existe && fallback.disponible > 0) {
          encontrado = true
          disponible = fallback.disponible
          claveRollo = `${invDocId}__${fallback.stockDocId || fallback.rolloDocId}`
        }
      }

      if (!encontrado) {
        errores.push(`"${etiqueta}": no se encontró un rollo abierto disponible.`)
        continue
      }

      const metrosItem = redondearMetros(item.metros)
      const sumaMetros = redondearMetros(
        (acumuladoMetrosPorRollo.get(claveRollo) || 0) + metrosItem
      )
      acumuladoMetrosPorRollo.set(claveRollo, sumaMetros)

      if (metrosItem <= 0) {
        errores.push(`"${etiqueta}": metros inválidos.`)
      } else if (sumaMetros > disponible + 0.0001) {
        errores.push(
          `"${etiqueta}": solo hay ${disponible.toFixed(2)} m disponibles en el rollo abierto.`
        )
      }
    }
  }
  return { ok: errores.length === 0, errores }
}

/**
 * REGISTRA LA VENTA (transacción atómica) descontando directamente en `textil_stock`.
 */
export async function registrarVenta(envId, p) {
  if (!p.items || p.items.length === 0) throw new Error('El carrito está vacío.')
  const totalBs = totalCarrito(p.items)
  if (totalBs <= 0) throw new Error('El total de la venta debe ser mayor a 0 Bs.')

  const db = getDbInstance(envId)
  const cajaRef = doc(db, envPath(envId, 'cajas'), p.cajaId)
  const hoy = fechaOperativaISO()
  const hora = horaOperativa()

  const check = await validarCarrito(envId, {
    companyId: p.companyId,
    branchId: p.branchId,
    branchNombre: p.branchNombre || '',
    items: p.items,
  })
  if (!check.ok) throw new Error(check.errores.join(' · '))

  const codigo = await siguienteCodigoVenta(envId, p.companyId)
  const itemsMetros = p.items.filter((i) => i.tipo === 'METROS')
  const stockDocsSucursal =
    p.items.length > 0
      ? await listarStockSucursal(
          db,
          envId,
          p.companyId,
          p.branchId,
          p.branchNombre || ''
        )
      : []
  const stockCerradosSucursal = stockDocsSucursal.filter(
    (r) => (Number(r.cantidadRollos) || 0) > 0 && !esDocumentoRolloAbierto(r)
  )

  const ventaId = await runTransaction(db, async (tx) => {
    const cajaSnap = await tx.get(cajaRef)
    if (!cajaSnap.exists()) throw new Error('La caja no existe.')
    const caja = cajaSnap.data()
    if (caja.estado !== ESTADO_CAJA.ABIERTA) {
      throw new Error('La caja NO está abierta: no se puede vender.')
    }
    if (caja.fecha !== hoy) {
      throw new Error(
        'Bloqueo por cambio de día: la caja pertenece a una jornada vencida. La venta fue cancelada.'
      )
    }

    const lecturas = []
    for (const item of p.items) {
      const invDocId =
        item.inventarioDocId ||
        inventarioId(p.companyId, p.branchId, item.proveedorId, item.telaId, item.colorId)
      const invRef = doc(db, envPath(envId, COL_INVENTARIO), invDocId)
      const invSnap = await tx.get(invRef)

      if (item.tipo === 'ROLLO_CERRADO') {
        const docsCoincidentes = stockCerradosSucursal.filter((r) => coincideItemConStock(r, item))
        const stockSnaps = []
        for (const sDoc of docsCoincidentes) {
          const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), sDoc.id)
          const sSnap = await tx.get(sRef)
          if (sSnap.exists()) stockSnaps.push({ ref: sRef, snap: sSnap })
        }
        lecturas.push({ item, invRef, invSnap, rolloSnap: null, stockSnaps })
      } else {
        const invDataActual = invSnap.exists() ? invSnap.data() : {}
        const rollosAbiertosArr = Array.isArray(invDataActual?.rollosAbiertos)
          ? invDataActual.rollosAbiertos.filter((r) => r && !r.deleted && r.estado !== 'REVERTIDO')
          : []
        const rolloCandidatoId =
          String(item.rolloId || '').trim() ||
          String(
            rollosAbiertosArr.find((r) => String(r.estado || '').toUpperCase() === 'ABIERTO')
              ?.id ||
              rollosAbiertosArr[0]?.id ||
              ''
          ).trim()

        const rolloRef = rolloCandidatoId
          ? doc(
              db,
              envPath(envId, COL_INVENTARIO),
              invDocId,
              SUBCOL_ROLLOS_ABIERTOS,
              rolloCandidatoId
            )
          : null
        const rolloSnap = rolloRef ? await tx.get(rolloRef) : null

        const stockAbiertosCoincidentes = buscarCandidatosRolloAbiertoStock(stockDocsSucursal, item)
        const stockSnaps = []
        for (const sDoc of stockAbiertosCoincidentes) {
          const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), sDoc.id)
          const sSnap = await tx.get(sRef)
          if (sSnap.exists()) stockSnaps.push({ ref: sRef, snap: sSnap })
        }

        lecturas.push({
          item,
          invRef,
          invSnap,
          rolloRef,
          rolloCandidatoId,
          rolloSnap,
          stockSnaps,
        })
      }
    }

    const stockRestantePorDoc = new Map()
    const metrosConsumidosPorStockDoc = new Map()
    const metrosConsumidosPorRollo = new Map()
    const invArrayEstadoPorId = new Map()

    for (const lectura of lecturas) {
      const { item, invRef, invSnap, stockSnaps } = lectura
      if (item.tipo === 'ROLLO_CERRADO') {
        const invData = invSnap.exists() ? invSnap.data() : {}
        const invCerrados = Math.max(0, Number(invData?.rollosCerrados) || 0)
        const stockTotal = stockSnaps.reduce((acc, x) => {
          const actual = stockRestantePorDoc.has(x.ref.id)
            ? stockRestantePorDoc.get(x.ref.id)
            : Math.max(0, Number(x.snap.data()?.cantidadRollos) || 0)
          return acc + actual
        }, 0)
        const disponible = Math.max(invCerrados, stockTotal)
        const n = Number(item.cantidadRollos) || 0

        if (n < 1) throw new Error('Cantidad de rollos inválida.')
        if (n > disponible) {
          throw new Error(
            `Stock insuficiente de rollos cerrados (${disponible} disponible(s)).`
          )
        }

        let restantePorDescontar = n
        if (invSnap.exists() && invCerrados > 0) {
          const descInv = Math.min(invCerrados, restantePorDescontar)
          tx.update(invRef, {
            rollosCerrados: increment(-descInv),
            updatedAt: serverTimestamp(),
          })
          restantePorDescontar -= descInv
        }

        for (const { ref: sRef, snap: sSnap } of stockSnaps) {
          if (restantePorDescontar <= 0) break
          const cantDoc = stockRestantePorDoc.has(sRef.id)
            ? stockRestantePorDoc.get(sRef.id)
            : Math.max(0, Number(sSnap.data()?.cantidadRollos) || 0)
          if (cantDoc <= 0) continue
          const descDoc = Math.min(cantDoc, restantePorDescontar)
          const nuevaCant = cantDoc - descDoc
          stockRestantePorDoc.set(sRef.id, nuevaCant)
          tx.update(sRef, {
            cantidadRollos: nuevaCant,
            enabled: nuevaCant > 0,
            updatedAt: serverTimestamp(),
          })
          restantePorDescontar -= descDoc
        }
      } else {
        const { rolloRef, rolloCandidatoId, rolloSnap } = lectura
        const metros = redondearMetros(item.metros)
        if (metros <= 0) throw new Error('Metros inválidos.')

        const invDataBase = invArrayEstadoPorId.has(invRef.id)
          ? invArrayEstadoPorId.get(invRef.id)
          : invSnap.exists()
            ? invSnap.data()
            : {}

        // Seleccionar el documento real en `textil_stock`
        const sElegido =
          stockSnaps.find((x) => {
            const d = x.snap.data() || {}
            const yaDesc = redondearMetros(metrosConsumidosPorStockDoc.get(x.snap.id) || 0)
            const dispActual = redondearMetros(
              Math.max(0, metrosDisponiblesDe(d) - yaDesc)
            )
            return dispActual >= metros - 0.0001
          }) || stockSnaps[0] || null

        let metIni = 0
        let metVendPrev = 0
        let disponibleBase = 0
        let targetRolloId = rolloCandidatoId || sElegido?.snap.id || `rollo_${invRef.id}`
        let origenNumeroRollo = item.origenNumeroRollo || ''

        if (sElegido) {
          const sData = sElegido.snap.data() || {}
          disponibleBase = metrosDisponiblesDe(sData)
          metIni = Math.max(
            resolverMetrajeInicialRollo(sData, invDataBase?.metrajeEstandar),
            disponibleBase
          )
          metVendPrev =
            sData?.metrosVendidos != null && sData?.metrosVendidos !== ''
              ? redondearMetros(Math.max(0, Number(sData.metrosVendidos) || 0))
              : redondearMetros(Math.max(0, metIni - disponibleBase))
          origenNumeroRollo = sData?.numeroRollo || sData?.origenNumeroRollo || origenNumeroRollo
          if (!rolloCandidatoId) {
            targetRolloId = sElegido.snap.id
          }
        } else if (rolloSnap && rolloSnap.exists()) {
          const rData = rolloSnap.data() || {}
          metIni = resolverMetrajeInicialRollo(rData, invDataBase?.metrajeEstandar)
          metVendPrev = redondearMetros(Number(rData?.metrosVendidos || 0))
          disponibleBase = redondearMetros(Math.max(0, metIni - metVendPrev))
          origenNumeroRollo = rData?.origenNumeroRollo || origenNumeroRollo
        } else {
          const stockDocsPlanos = stockSnaps.map((x) => ({ id: x.snap.id, ...x.snap.data() }))
          const fallback = resolverRolloAbiertoFallback(invDataBase, stockDocsPlanos, item)
          if (!fallback.existe || fallback.disponible <= 0) {
            throw new Error('El rollo abierto no tiene metros disponibles.')
          }
          targetRolloId = rolloCandidatoId || fallback.rolloDocId || targetRolloId
          metIni = fallback.metrajeInicial
          metVendPrev = fallback.metrosVendidos
          disponibleBase = fallback.disponible
          origenNumeroRollo = fallback.origenNumeroRollo || origenNumeroRollo
        }

        const claveAcumStock = sElegido ? sElegido.snap.id : `${invRef.id}__${targetRolloId}`
        const yaConsumidoStock = redondearMetros(
          metrosConsumidosPorStockDoc.get(claveAcumStock) || 0
        )
        const disponibleReal = redondearMetros(Math.max(0, disponibleBase - yaConsumidoStock))

        if (metros > disponibleReal + 0.0001) {
          throw new Error(
            `Metros insuficientes (${disponibleReal.toFixed(2)} m disponibles).`
          )
        }

        const nuevoRestante = redondearMetros(Math.max(0, disponibleReal - metros))
        const nuevosVendidos = redondearMetros(metVendPrev + yaConsumidoStock + metros)
        const metIniFinal = Math.max(metIni, nuevoRestante + nuevosVendidos)

        metrosConsumidosPorStockDoc.set(
          claveAcumStock,
          redondearMetros(yaConsumidoStock + metros)
        )
        const claveAcumRollo = `${invRef.id}__${targetRolloId}`
        metrosConsumidosPorRollo.set(
          claveAcumRollo,
          redondearMetros((metrosConsumidosPorRollo.get(claveAcumRollo) || 0) + metros)
        )

        const agotado = nuevoRestante <= 0.0001

        // 1) Actualizar SIEMPRE el documento en `textil_stock` (fuente única)
        if (sElegido) {
          const sData = sElegido.snap.data() || {}
          const histPrevio = Array.isArray(sData.historialTrazabilidad)
            ? sData.historialTrazabilidad
            : []
          tx.update(sElegido.ref, {
            metrajeInicial: metIniFinal,
            metrajeActual: nuevoRestante,
            metrosRestantes: nuevoRestante,
            metrosVendidos: nuevosVendidos,
            cantidadRollos: agotado ? 0 : 1,
            esRolloAbierto: !agotado,
            rolloAbierto: !agotado,
            estadoRollo: agotado ? 'AGOTADO' : 'ABIERTO',
            estado: agotado ? 'AGOTADO' : 'ABIERTO',
            enabled: !agotado,
            historialTrazabilidad: [
              ...histPrevio,
              {
                tipo: 'VENTA_METROS',
                codigoVenta: codigo,
                metrosVendidos: metros,
                metrosRestantes: nuevoRestante,
                usuarioNombre: p.actor?.usuarioNombre || '',
                fecha: hoy,
                hora,
              },
            ],
            updatedAt: serverTimestamp(),
          })
        }

        // 2) Sincronizar subcolección y array de `inventario` si existe el documento
        if (invSnap.exists()) {
          const destinoRolloRef =
            rolloRef ||
            doc(
              db,
              envPath(envId, COL_INVENTARIO),
              invRef.id,
              SUBCOL_ROLLOS_ABIERTOS,
              targetRolloId
            )
          tx.set(
            destinoRolloRef,
            {
              estado: agotado ? 'AGOTADO' : 'ABIERTO',
              metrajeInicial: metIniFinal,
              metrosVendidos: nuevosVendidos,
              metrajeActual: nuevoRestante,
              metrosRestantes: nuevoRestante,
              origenNumeroRollo,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          )

          const arraySincronizado = sincronizarArrayRollosAbiertos(
            invDataBase,
            targetRolloId,
            metIniFinal,
            nuevosVendidos,
            nuevoRestante,
            origenNumeroRollo
          )
          const patchInv = { updatedAt: serverTimestamp() }
          if (arraySincronizado) {
            patchInv.rollosAbiertos = arraySincronizado
            invArrayEstadoPorId.set(invRef.id, {
              ...invDataBase,
              rollosAbiertos: arraySincronizado,
            })
          }
          tx.update(invRef, patchInv)
        }
      }
    }

    const ventaRef = doc(collection(db, envPath(envId, COL_VENTAS)))
    tx.set(ventaRef, {
      codigo,
      companyId: p.companyId,
      branchId: p.branchId,
      branchNombre: p.branchNombre || '',
      jornadaId: p.jornadaId,
      cajaId: p.cajaId,
      fecha: hoy,
      hora,
      vendedor: {
        usuarioId: p.actor?.usuarioId ?? null,
        usuarioNombre: p.actor?.usuarioNombre ?? '',
        usuarioUsername: p.actor?.usuarioUsername ?? '',
      },
      items: p.items.map((i) => ({ ...i, subtotal: subtotalItem(i) })),
      totalBs,
      totales: { totalBs, cantidadItems: p.items.length },
      pagos: {
        modo:
          Number(p.pagos?.efectivoBs) > 0 &&
          (p.pagos?.cuentas || []).some((c) => Number(c.monto) > 0)
            ? 'mixto'
            : Number(p.pagos?.efectivoBs) > 0
              ? 'efectivo'
              : 'qr',
        efectivoBs: redondearBs(Number(p.pagos?.efectivoBs) || 0),
        recibidoBs: redondearBs(Number(p.pagos?.recibidoBs) || 0),
        cambioBs: redondearBs(Number(p.pagos?.cambioBs) || 0),
        cuentas: (p.pagos?.cuentas || [])
          .filter((c) => Number(c.monto) > 0)
          .map((c) => ({ nombre: c.nombre, monto: redondearBs(Number(c.monto) || 0) })),
      },
      estado: ESTADO_VENTA.COMPLETADA,
      anuladaPor: null,
      anuladaAt: null,
      motivoAnulacion: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      deleted: false,
      enabled: true,
    })
    return { ventaId: ventaRef.id, codigo }
  })

  for (const item of itemsMetros) {
    auditarVentaMetros(envId, { ...p, item, metros: item.metros }).catch(() => {})
  }

  return ventaId
}

async function auditarVentaMetros(envId, p) {
  await auditarRollo(envId, {
    companyId: p.companyId,
    branchId: p.branchId,
    branchNombre: p.branchNombre,
    inventarioId: p.item.inventarioDocId,
    rolloId: p.item.stockDocId || p.item.rolloId,
    operacion: 'VENTA_METROS',
    metraje: p.metros,
    proveedorId: p.item.proveedorId,
    proveedorNombre: p.item.proveedorNombre,
    telaId: p.item.telaId,
    telaNombre: p.item.telaNombre,
    colorId: p.item.colorId,
    colorNombre: p.item.colorNombre,
    actor: p.actor,
  })
}

/**
 * ANULA UNA VENTA (NUNCA se elimina de Firestore) y restaura metros en `textil_stock`.
 */
export async function anularVenta(envId, venta, motivo, actor) {
  if (!motivo || String(motivo).trim().length < 5) {
    throw new Error('El motivo de la anulación es obligatorio (mínimo 5 caracteres).')
  }
  if (venta.estado === ESTADO_VENTA.ANULADA) throw new Error('La venta ya está anulada.')

  const db = getDbInstance(envId)
  const ventaRef = doc(db, envPath(envId, COL_VENTAS), venta.id)
  const items = venta.items || []
  const necesitaStock = items.length > 0
  const stockDocsSucursal = necesitaStock
    ? await listarStockSucursal(
        db,
        envId,
        venta.companyId,
        venta.branchId,
        venta.branchNombre || ''
      )
    : []

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ventaRef)
    if (!snap.exists()) throw new Error('La venta no existe.')
    if (snap.data().estado === ESTADO_VENTA.ANULADA) throw new Error('La venta ya está anulada.')

    const lecturasRollos = []
    for (const item of items) {
      const invDocId =
        item.inventarioDocId ||
        inventarioId(venta.companyId, venta.branchId, item.proveedorId, item.telaId, item.colorId)
      const invRef = doc(db, envPath(envId, COL_INVENTARIO), invDocId)
      const invSnap = await tx.get(invRef)

      if (item.tipo === 'ROLLO_CERRADO') {
        const docsCoincidentes = stockDocsSucursal.filter(
          (r) => (Number(r.cantidadRollos) || 0) >= 0 && coincideItemConStock(r, item)
        )
        const stockSnaps = []
        for (const sDoc of docsCoincidentes) {
          const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), sDoc.id)
          const sSnap = await tx.get(sRef)
          if (sSnap.exists()) stockSnaps.push({ ref: sRef, snap: sSnap })
        }
        lecturasRollos.push({ item, invRef, invSnap, stockSnaps })
      } else {
        const dev = redondearMetros(item.metros)
        if (dev <= 0) continue

        const candidatosStock = buscarCandidatosRolloAbiertoStock(stockDocsSucursal, item)
        const stockSnaps = []
        for (const sDoc of candidatosStock) {
          const sRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), sDoc.id)
          const sSnap = await tx.get(sRef)
          if (sSnap.exists()) stockSnaps.push({ ref: sRef, snap: sSnap })
        }

        const sObjetivo = stockSnaps[0] || null
        let metIniFinal = 0
        let nuevoVend = 0
        let nuevoRest = 0
        let targetRolloId = String(item.rolloId || '').trim() || sObjetivo?.snap.id || ''

        if (sObjetivo) {
          const sData = sObjetivo.snap.data() || {}
          const vendPrev = redondearMetros(Number(sData?.metrosVendidos || 0))
          const restPrev = metrosDisponiblesDe(sData)
          metIniFinal = Math.max(
            resolverMetrajeInicialRollo(sData, invSnap.data()?.metrajeEstandar),
            restPrev + vendPrev
          )
          nuevoVend = redondearMetros(Math.max(0, vendPrev - dev))
          nuevoRest = redondearMetros(
            metIniFinal > 0 ? Math.min(metIniFinal, restPrev + dev) : restPrev + dev
          )
          const histPrevio = Array.isArray(sData.historialTrazabilidad)
            ? sData.historialTrazabilidad
            : []

          tx.update(sObjetivo.ref, {
            ...(metIniFinal > 0 ? { metrajeInicial: metIniFinal } : {}),
            metrosVendidos: nuevoVend,
            metrajeActual: nuevoRest,
            metrosRestantes: nuevoRest,
            cantidadRollos: 1,
            esRolloAbierto: true,
            rolloAbierto: true,
            estadoRollo: 'ABIERTO',
            estado: 'ABIERTO',
            enabled: true,
            historialTrazabilidad: [
              ...histPrevio,
              {
                tipo: 'ANULACION_VENTA_METROS',
                ventaId: venta.id,
                codigoVenta: venta.codigo || '',
                metrosDevueltos: dev,
                metrosRestantes: nuevoRest,
                motivo: String(motivo).trim(),
                usuarioNombre: actor?.usuarioNombre || '',
                fecha: fechaOperativaISO(),
                hora: horaOperativa(),
              },
            ],
            updatedAt: serverTimestamp(),
          })
        }

        if (invSnap.exists() && targetRolloId) {
          const rolloRef = doc(
            db,
            envPath(envId, COL_INVENTARIO),
            invDocId,
            SUBCOL_ROLLOS_ABIERTOS,
            targetRolloId
          )
          const rolloSnap = await tx.get(rolloRef)
          if (rolloSnap.exists()) {
            const rData = rolloSnap.data() || {}
            const metIni =
              metIniFinal || resolverMetrajeInicialRollo(rData, invSnap.data()?.metrajeEstandar)
            const nVend =
              sObjetivo
                ? nuevoVend
                : redondearMetros(Math.max(0, Number(rData?.metrosVendidos || 0) - dev))
            const nRest =
              sObjetivo ? nuevoRest : redondearMetros(Math.max(0, metIni - nVend))
            tx.update(rolloRef, {
              estado: 'ABIERTO',
              metrosVendidos: nVend,
              metrajeActual: nRest,
              metrosRestantes: nRest,
              updatedAt: serverTimestamp(),
            })
          }

          const invData = invSnap.data() || {}
          const lista = Array.isArray(invData?.rollosAbiertos) ? invData.rollosAbiertos : []
          if (lista.length > 0) {
            tx.update(invRef, {
              rollosAbiertos: lista.map((r) => {
                if (!r || String(r.id) !== String(targetRolloId)) return r
                const metIni =
                  metIniFinal || resolverMetrajeInicialRollo(r, invData?.metrajeEstandar)
                const nVend =
                  sObjetivo
                    ? nuevoVend
                    : redondearMetros(Math.max(0, Number(r?.metrosVendidos || 0) - dev))
                const nRest =
                  sObjetivo ? nuevoRest : redondearMetros(Math.max(0, metIni - nVend))
                return {
                  ...r,
                  estado: 'ABIERTO',
                  metrosVendidos: nVend,
                  metrajeActual: nRest,
                  metrosRestantes: nRest,
                }
              }),
              updatedAt: serverTimestamp(),
            })
          }
        }
      }
    }

    for (const { item, invRef, invSnap, stockSnaps } of lecturasRollos) {
      const cant = Number(item.cantidadRollos) || 0
      if (cant <= 0) continue

      if (invSnap.exists()) {
        tx.update(invRef, {
          rollosCerrados: increment(cant),
          updatedAt: serverTimestamp(),
        })
      }

      const rollosSel = Array.isArray(item.rollosSeleccionados) ? item.rollosSeleccionados : []
      const stockIdsSel = new Set(
        rollosSel.map((r) => String(r?.stockDocId || '')).filter(Boolean)
      )

      const objetivoStockSnaps =
        stockIdsSel.size > 0
          ? stockSnaps.filter((x) => stockIdsSel.has(String(x.snap.id)))
          : stockSnaps

      if (objetivoStockSnaps.length > 0) {
        const primero = objetivoStockSnaps[0]
        const cantActual = Math.max(0, Number(primero.snap.data()?.cantidadRollos) || 0)
        tx.update(primero.ref, {
          cantidadRollos: cantActual + cant,
          enabled: true,
          updatedAt: serverTimestamp(),
        })
      }
    }

    tx.update(ventaRef, {
      estado: ESTADO_VENTA.ANULADA,
      anuladaPor: {
        usuarioId: actor?.usuarioId ?? null,
        usuarioNombre: actor?.usuarioNombre ?? '',
        usuarioUsername: actor?.usuarioUsername ?? '',
      },
      anuladaAt: serverTimestamp(),
      anuladaFecha: fechaOperativaISO(),
      anuladaHora: horaOperativa(),
      motivoAnulacion: String(motivo).trim(),
      updatedAt: serverTimestamp(),
    })
  })

  for (const item of items) {
    if (item.tipo === 'METROS') {
      await auditarRollo(envId, {
        companyId: venta.companyId,
        branchId: venta.branchId,
        branchNombre: venta.branchNombre,
        inventarioId: item.inventarioDocId,
        rolloId: item.stockDocId || item.rolloId,
        operacion: 'ANULACION_VENTA',
        metraje: item.metros,
        proveedorId: item.proveedorId,
        proveedorNombre: item.proveedorNombre,
        telaId: item.telaId,
        telaNombre: item.telaNombre,
        colorId: item.colorId,
        colorNombre: item.colorNombre,
        motivo: String(motivo).trim(),
        actor,
      }).catch(() => {})
    }
  }
}

export async function listarVentasDeJornada(envId, jornadaId) {
  const ventas = (await listAll(envId, COL_VENTAS)).filter(
    (v) => !v.deleted && String(v.jornadaId) === String(jornadaId)
  )
  return ventas.sort((a, b) => String(b.hora).localeCompare(String(a.hora)))
}

export async function listarVentasDeCaja(envId, cajaId) {
  const ventas = (await listAll(envId, COL_VENTAS)).filter(
    (v) => !v.deleted && String(v.cajaId) === String(cajaId)
  )
  return ventas.sort((a, b) => String(b.hora).localeCompare(String(a.hora)))
}

export function puedeAnularVenta(venta, userId, isSuperAdmin, roleId) {
  if (venta.estado !== ESTADO_VENTA.COMPLETADA) return false
  if (isSuperAdmin || roleId === 'role_admin' || roleId === 'role_branch_manager') return true
  return String(venta.vendedor?.usuarioId) === String(userId)
}