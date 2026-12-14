// ============================================================================
// SERVICIO DE INVENTARIO POR SUCURSAL — FUENTE ÚNICA: textil_stock
// ============================================================================
// Centraliza rollos cerrados, rollos abiertos, trazabilidad y visibilidad en
// `textil_stock` sin depender de `inventario_sucursal`.
// ============================================================================

import {
  doc,
  collection,
  serverTimestamp,
  runTransaction,
} from 'firebase/firestore'
import { getDbInstance } from '../../../config/firebase'
import { createDoc, listAll } from '../firestoreService'
import { fechaOperativaISO, horaOperativa, redondearMetros } from './arqueo'
import { esStockBloqueadoEnTransito, obtenerUbicacionStockCentral } from './traspasosService'

export const COL_AUDITORIA_ROLLOS = 'auditoria_rollos'
export const COL_TEXTIL_STOCK = 'textil_stock'
// Alias de compatibilidad para módulos que importen COL_INVENTARIO
export const COL_INVENTARIO = COL_TEXTIL_STOCK

export const SUBCOL_ROLLOS_ABIERTOS = 'rollos_abiertos'

const envPath = (envId, name) => `environments/${envId}/${name}`

export const inventarioId = (companyId, branchId, proveedorId, telaId, colorId) =>
  `${companyId}__${branchId}__${proveedorId}__${telaId}__${colorId}`

const normalizarClave = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

function normalizarIdUbicacion(val) {
  const s = String(val ?? '').trim().toLowerCase()
  if (!s || s === 'central' || s === 'almacen_central' || s === 'almacén central') {
    return 'central'
  }
  return s
}

/**
 * Resuelve a qué sucursal/ubicación pertenece un documento de `textil_stock`.
 */
export function resolverUbicacionStock(docStock = {}) {
  const destId =
    docStock?.ubicacionDestinoId ??
    docStock?.destinoUbicacion?.rawId ??
    docStock?.destinoUbicacion?.id
  if (destId) {
    const idNorm = normalizarIdUbicacion(destId)
    return {
      id: idNorm,
      rawId: String(destId),
      nombre:
        docStock?.sucursalDestino ||
        docStock?.destinoUbicacion?.nombre ||
        docStock?.destinoTraspasoNombre ||
        '',
    }
  }

  const ub = obtenerUbicacionStockCentral(docStock)
  return {
    id: normalizarIdUbicacion(ub.id),
    rawId: String(ub.id),
    nombre: ub.nombre || '',
  }
}

export function perteneceASucursalStock(docStock = {}, branchId, branchNombre = '') {
  if (!branchId && !branchNombre) return true
  const ub = resolverUbicacionStock(docStock)
  const targetId = normalizarIdUbicacion(branchId)

  if (
    branchId &&
    (ub.id === targetId ||
      String(ub.rawId).trim().toLowerCase() === String(branchId).trim().toLowerCase())
  ) {
    return true
  }

  const nombreDoc = normalizarClave(
    docStock?.sucursalDestino ||
      docStock?.branchNombre ||
      docStock?.sucursalNombre ||
      ub.nombre
  )
  const nombreTarget = normalizarClave(branchNombre)
  if (nombreTarget && nombreDoc && nombreDoc === nombreTarget) {
    return true
  }

  return false
}

export function esDocumentoRolloAbierto(r = {}) {
  const estado = String(r?.estadoRollo || r?.tipoRollo || r?.estado || '').toUpperCase()
  if (estado === 'REVERTIDO' || estado === 'CERRADO') {
    if (
      r?.esRolloAbierto === true ||
      r?.rolloAbierto === true ||
      estado.includes('ABIERTO')
    ) {
      return estado === 'ABIERTO'
    }
    return false
  }
  if (
    r?.esRolloAbierto === true ||
    r?.rolloAbierto === true ||
    estado.includes('ABIERTO') ||
    estado === 'OPEN'
  ) {
    return true
  }
  const metInicial =
    r?.metrajeInicial != null && r?.metrajeInicial !== '' ? Number(r.metrajeInicial) : null
  const metActual =
    r?.metrajeActual != null && r?.metrajeActual !== ''
      ? Number(r.metrajeActual)
      : r?.metrosRestantes != null && r?.metrosRestantes !== ''
        ? Number(r.metrosRestantes)
        : null
  const metRollo =
    r?.metrajePorRollo != null && r?.metrajePorRollo !== '' ? Number(r.metrajePorRollo) : null

  if (Number.isFinite(metInicial) && Number.isFinite(metActual) && metActual < metInicial - 0.0001) {
    return true
  }
  if (
    Number.isFinite(metActual) &&
    Number.isFinite(metRollo) &&
    metRollo > 0 &&
    metActual < metRollo - 0.0001
  ) {
    return true
  }
  return false
}

/** Metros disponibles de un rollo abierto en `textil_stock` */
export function metrosDisponiblesDe(rollo = {}) {
  const estado = String(rollo?.estado || rollo?.estadoRollo || '').toUpperCase()
  if (estado === 'REVERTIDO' || estado === 'CERRADO' || estado === 'AGOTADO') return 0

  if (rollo?.metrajeActual != null && rollo?.metrajeActual !== '') {
    return redondearMetros(Math.max(0, Number(rollo.metrajeActual) || 0))
  }
  if (rollo?.metrosRestantes != null && rollo?.metrosRestantes !== '') {
    return redondearMetros(Math.max(0, Number(rollo.metrosRestantes) || 0))
  }
  const inicial = Number(rollo?.metrajeInicial ?? rollo?.metrajePorRollo ?? 0) || 0
  const vendidos = Number(rollo?.metrosVendidos || 0) || 0
  return redondearMetros(Math.max(0, inicial - vendidos))
}

function coincideProducto(
  docStock,
  { proveedorId, proveedorNombre, telaId, telaNombre, colorId, colorNombre }
) {
  const mismoProv =
    (proveedorId && String(docStock.proveedorId ?? '') === String(proveedorId)) ||
    (proveedorNombre &&
      normalizarClave(docStock.proveedorNombre) === normalizarClave(proveedorNombre))
  const mismaTela =
    (telaId && String(docStock.telaId ?? '') === String(telaId)) ||
    (telaNombre && normalizarClave(docStock.telaNombre) === normalizarClave(telaNombre))
  const mismoColor =
    (colorId && String(docStock.colorId ?? '') === String(colorId)) ||
    (colorNombre && normalizarClave(docStock.colorNombre) === normalizarClave(colorNombre))

  return Boolean(mismoProv && mismaTela && mismoColor)
}

/**
 * Localiza el documento de rollo abierto dentro de una lista de documentos de `textil_stock`.
 */
export function buscarDocumentoRolloAbiertoStock(stockDocs = [], criterios = {}) {
  const rolloIdBuscado = criterios?.rolloId ? String(criterios.rolloId).trim() : ''
  const candidatos = (stockDocs || []).filter((s) => {
    if (!s || s.deleted || s.enabled === false) return false
    if (criterios.companyId && String(s.companyId) !== String(criterios.companyId)) return false
    if (esStockBloqueadoEnTransito(s)) return false
    if (!esDocumentoRolloAbierto(s)) return false
    if (
      (criterios.branchId || criterios.branchNombre) &&
      !perteneceASucursalStock(s, criterios.branchId, criterios.branchNombre)
    ) {
      return false
    }
    return true
  })

  if (rolloIdBuscado) {
    const porId = candidatos.find(
      (s) =>
        String(s.id) === rolloIdBuscado ||
        String(s.rolloAbiertoId || '') === rolloIdBuscado
    )
    if (porId) return porId
  }

  return (
    candidatos.find((s) => coincideProducto(s, criterios) && metrosDisponiblesDe(s) > 0) ||
    candidatos.find((s) => coincideProducto(s, criterios)) ||
    null
  )
}

export async function asegurarInventario(
  _envId,
  {
    companyId,
    branchId,
    branchNombre,
    proveedorId,
    proveedorNombre,
    telaId,
    telaNombre,
    colorId,
    colorNombre,
    metrajeEstandar = 50,
  }
) {
  const id = inventarioId(companyId, branchId, proveedorId, telaId, colorId)
  return {
    id,
    companyId,
    branchId,
    branchNombre: branchNombre || '',
    proveedorId,
    proveedorNombre: proveedorNombre || '',
    telaId,
    telaNombre: telaNombre || '',
    colorId,
    colorNombre: colorNombre || '',
    metrajeEstandar: Number(metrajeEstandar) > 0 ? Number(metrajeEstandar) : 50,
    rollosCerrados: 0,
    metrosAbiertos: 0,
    rollosAbiertos: [],
    lotesCerrados: [],
    costoFinalPorRollo: 0,
    deleted: false,
    enabled: true,
  }
}

export async function listarInventarioSucursal(envId, companyId, branchId, branchNombre = '') {
  const docs = await listAll(envId, COL_TEXTIL_STOCK)
  const stockSucursal = docs.filter(
    (s) =>
      s &&
      !s.deleted &&
      s.enabled !== false &&
      String(s.companyId) === String(companyId) &&
      !esStockBloqueadoEnTransito(s) &&
      perteneceASucursalStock(s, branchId, branchNombre) &&
      ((Number(s.cantidadRollos) || 0) > 0 ||
        (esDocumentoRolloAbierto(s) && metrosDisponiblesDe(s) > 0))
  )

  const grupos = new Map()

  for (const s of stockSucursal) {
    const provKey = s.proveedorId || normalizarClave(s.proveedorNombre) || 'sin-prov'
    const telaKey = s.telaId || normalizarClave(s.telaNombre) || 'sin-tela'
    const colorKey = s.colorId || normalizarClave(s.colorNombre) || 'sin-color'
    const claveGrupo = `${provKey}__${telaKey}__${colorKey}`

    if (!grupos.has(claveGrupo)) {
      grupos.set(claveGrupo, {
        id: inventarioId(
          companyId,
          branchId,
          s.proveedorId || provKey,
          s.telaId || telaKey,
          s.colorId || colorKey
        ),
        companyId,
        branchId,
        branchNombre: branchNombre || resolverUbicacionStock(s).nombre || '',
        proveedorId: s.proveedorId ?? null,
        proveedorNombre: s.proveedorNombre || '',
        telaId: s.telaId ?? null,
        telaNombre: s.telaNombre || '',
        colorId: s.colorId ?? null,
        colorNombre: s.colorNombre || '',
        colorHex: s.colorHex || '#cbd5e1',
        metrajeEstandar: Number(s.metrajePorRollo) > 0 ? Number(s.metrajePorRollo) : 50,
        rollosCerrados: 0,
        metrosAbiertos: 0,
        costoFinalPorRollo: Number(s.costoFinalTotal ?? s.costoTelaBase ?? 0) || 0,
        lotesCerrados: [],
        rollosAbiertos: [],
        deleted: false,
        enabled: true,
      })
    }

    const g = grupos.get(claveGrupo)
    const esAbierto = esDocumentoRolloAbierto(s)
    const cant = Number(s.cantidadRollos) || 0
    const metEstandarDoc = Number(s.metrajePorRollo) || Number(s.metrajeInicial) || 0
    if (metEstandarDoc > 0 && !(g.metrajeEstandar > 0)) {
      g.metrajeEstandar = metEstandarDoc
    }

    if (esAbierto) {
      const disp = metrosDisponiblesDe(s)
      if (disp > 0) {
        g.rollosAbiertos.push({
          ...s,
          estado: 'ABIERTO',
          metrajeInicial: Number(s.metrajeInicial ?? s.metrajePorRollo ?? disp) || disp,
          metrosVendidos: Number(s.metrosVendidos || 0) || 0,
          metrajeActual: disp,
          metrosRestantes: disp,
          metrosDisponibles: disp,
          origenNumeroRollo: s.numeroRollo || `Rollo abierto (${String(s.id).slice(0, 5)})`,
        })
        g.metrosAbiertos = redondearMetros(g.metrosAbiertos + disp)
      }
    } else if (cant > 0) {
      g.rollosCerrados += cant
      g.lotesCerrados.push({
        ...s,
        estado: 'CERRADO',
        rollosDisponibles: cant,
        metrajePorRollo: Number(s.metrajePorRollo ?? s.metraje) || g.metrajeEstandar || 50,
      })
    }
  }

  return Array.from(grupos.values()).sort(
    (a, b) =>
      String(a.telaNombre || '').localeCompare(String(b.telaNombre || ''), 'es') ||
      String(a.colorNombre || '').localeCompare(String(b.colorNombre || ''), 'es')
  )
}

export async function auditarRollo(envId, entrada) {
  try {
    await createDoc(envId, COL_AUDITORIA_ROLLOS, null, {
      companyId: entrada.companyId,
      branchId: entrada.branchId ?? null,
      branchNombre: entrada.branchNombre ?? '',
      inventarioId: entrada.inventarioId ?? null,
      rolloId: entrada.rolloId ?? null,
      operacion: entrada.operacion,
      producto: {
        proveedorId: entrada.proveedorId ?? null,
        proveedorNombre: entrada.proveedorNombre ?? '',
        telaId: entrada.telaId ?? null,
        telaNombre: entrada.telaNombre ?? '',
        colorId: entrada.colorId ?? null,
        colorNombre: entrada.colorNombre ?? '',
      },
      metraje: Number(entrada.metraje) || 0,
      motivo: entrada.motivo || '',
      abiertoPor: entrada.abiertoPor ?? null,
      usuarioId: entrada.actor?.usuarioId ?? null,
      usuarioNombre: entrada.actor?.usuarioNombre ?? '',
      usuarioUsername: entrada.actor?.usuarioUsername ?? '',
      fecha: fechaOperativaISO(),
      hora: horaOperativa(),
    })
  } catch (e) {
    console.warn('No se pudo registrar auditoría de rollos:', e?.message || e)
  }
}

export async function listarAuditoriaRollos(envId, companyId, invId = null, limite = 100) {
  const docs = await listAll(envId, COL_AUDITORIA_ROLLOS)
  return docs
    .filter(
      (a) =>
        String(a.companyId) === String(companyId) &&
        (invId ? String(a.inventarioId) === String(invId) : true)
    )
    .sort((a, b) => `${b.fecha} ${b.hora}`.localeCompare(`${a.fecha} ${a.hora}`))
    .slice(0, limite)
}

export async function abrirRollo(envId, p) {
  const db = getDbInstance(envId)
  const metraje = redondearMetros(Number(p.metraje) || 0)
  if (metraje <= 0) throw new Error('El metraje del rollo debe ser mayor a 0 metros.')

  const fecha = fechaOperativaISO()
  const hora = horaOperativa()
  const usuarioNombre = p.actor?.usuarioNombre || 'Usuario'
  const abiertoPorObj = {
    usuarioId: p.actor?.usuarioId ?? null,
    usuarioNombre,
  }

  let stockObjetivoId = p.origenStockId ? String(p.origenStockId).trim() : null

  if (!stockObjetivoId) {
    const todosStock = await listAll(envId, COL_TEXTIL_STOCK)
    const candidato = todosStock.find(
      (s) =>
        s &&
        !s.deleted &&
        s.enabled !== false &&
        String(s.companyId) === String(p.companyId) &&
        (Number(s.cantidadRollos) || 0) >= 1 &&
        !esStockBloqueadoEnTransito(s) &&
        !esDocumentoRolloAbierto(s) &&
        perteneceASucursalStock(s, p.branchId, p.branchNombre) &&
        coincideProducto(s, p)
    )
    if (!candidato) {
      throw new Error('No hay rollos CERRADOS disponibles de este producto en la sucursal.')
    }
    stockObjetivoId = candidato.id
  }

  const stockRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), stockObjetivoId)
  const nuevoAbiertoRef = doc(collection(db, envPath(envId, COL_TEXTIL_STOCK)))

  const rolloDocId = await runTransaction(db, async (tx) => {
    const snap = await tx.get(stockRef)
    if (!snap.exists()) {
      throw new Error('El rollo cerrado seleccionado ya no existe en Stock actual.')
    }
    const data = snap.data() || {}
    if (data.deleted || data.enabled === false) {
      throw new Error('El rollo cerrado no está habilitado en Stock actual.')
    }
    if (esStockBloqueadoEnTransito(data)) {
      throw new Error('El rollo está bloqueado en tránsito y no se puede abrir.')
    }
    if (esDocumentoRolloAbierto(data)) {
      throw new Error('El documento seleccionado ya corresponde a un rollo abierto.')
    }

    const cantActual = Number(data.cantidadRollos) || 0
    if (cantActual < 1) {
      throw new Error('No hay rollos cerrados disponibles en este lote.')
    }

    const numeroRolloEtiqueta =
      p.origenNumeroRollo ||
      (cantActual === 1 && data.numeroRollo
        ? data.numeroRollo
        : `Rollo abierto (${nuevoAbiertoRef.id.slice(0, 5)})`)

    const histPrevio = Array.isArray(data.historialTrazabilidad)
      ? data.historialTrazabilidad
      : []

    if (cantActual > 1) {
      tx.update(stockRef, {
        cantidadRollos: cantActual - 1,
        historialTrazabilidad: [
          ...histPrevio,
          {
            tipo: 'ROLLO_ABIERTO',
            rolloAbiertoId: nuevoAbiertoRef.id,
            traspasoId: data.traspasoId || null,
            traspasoCodigo: data.traspasoCodigo || '',
            codigoTrans: data.codigoTrans || data.codigoEnvio || '',
            origenNombre: p.branchNombre || resolverUbicacionStock(data).nombre || '',
            destinoNombre: p.branchNombre || resolverUbicacionStock(data).nombre || '',
            usuarioNombre,
            usuarioId: p.actor?.usuarioId ?? null,
            fecha,
            hora,
            metrajeAbierto: metraje,
            motivo: p.motivo || 'Apertura de rollo para venta por metros',
            detalle: `Se abrió 1 rollo (${metraje} m); quedan ${cantActual - 1} cerrado(s) en este lote.`,
          },
        ],
        updatedAt: serverTimestamp(),
      })

      tx.set(nuevoAbiertoRef, {
        ...data,
        cantidadRollos: 1,
        esRolloAbierto: true,
        rolloAbierto: true,
        estadoRollo: 'ABIERTO',
        estado: 'ABIERTO',
        rolloAbiertoId: nuevoAbiertoRef.id,
        origenStockId: stockObjetivoId,
        numeroRollo: numeroRolloEtiqueta,
        metrajeInicial: metraje,
        metrajePorRollo: metraje,
        metrajeActual: metraje,
        metrosRestantes: metraje,
        metrosVendidos: 0,
        abiertoPor: abiertoPorObj,
        abiertoFecha: fecha,
        abiertoHora: hora,
        responsable: {
          usuarioId: p.actor?.usuarioId ?? null,
          nombre: usuarioNombre,
        },
        historialTrazabilidad: [
          ...histPrevio,
          {
            tipo: 'ROLLO_ABIERTO',
            rolloAbiertoId: nuevoAbiertoRef.id,
            traspasoId: data.traspasoId || null,
            traspasoCodigo: data.traspasoCodigo || '',
            codigoTrans: data.codigoTrans || data.codigoEnvio || '',
            origenNombre: p.branchNombre || resolverUbicacionStock(data).nombre || '',
            destinoNombre: p.branchNombre || resolverUbicacionStock(data).nombre || '',
            usuarioNombre,
            usuarioId: p.actor?.usuarioId ?? null,
            fecha,
            hora,
            metrajeAbierto: metraje,
            motivo: p.motivo || 'Apertura de rollo para venta por metros',
            detalle: `Rollo abierto con ${metraje} m desde lote cerrado.`,
          },
        ],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        deleted: false,
        enabled: true,
      })

      return nuevoAbiertoRef.id
    }

    tx.update(stockRef, {
      cantidadRollos: 1,
      esRolloAbierto: true,
      rolloAbierto: true,
      estadoRollo: 'ABIERTO',
      estado: 'ABIERTO',
      rolloAbiertoId: stockObjetivoId,
      numeroRollo: numeroRolloEtiqueta,
      metrajeInicial: metraje,
      metrajePorRollo: metraje,
      metrajeActual: metraje,
      metrosRestantes: metraje,
      metrosVendidos: 0,
      abiertoPor: abiertoPorObj,
      abiertoFecha: fecha,
      abiertoHora: hora,
      responsable: {
        usuarioId: p.actor?.usuarioId ?? null,
        nombre: usuarioNombre,
      },
      historialTrazabilidad: [
        ...histPrevio,
        {
          tipo: 'ROLLO_ABIERTO',
          rolloAbiertoId: stockObjetivoId,
          traspasoId: data.traspasoId || null,
          traspasoCodigo: data.traspasoCodigo || '',
          codigoTrans: data.codigoTrans || data.codigoEnvio || '',
          origenNombre: p.branchNombre || resolverUbicacionStock(data).nombre || '',
          destinoNombre: p.branchNombre || resolverUbicacionStock(data).nombre || '',
          usuarioNombre,
          usuarioId: p.actor?.usuarioId ?? null,
          fecha,
          hora,
          metrajeAbierto: metraje,
          motivo: p.motivo || 'Apertura de rollo para venta por metros',
          detalle: `Rollo abierto con ${metraje} m.`,
        },
      ],
      updatedAt: serverTimestamp(),
    })

    return stockObjetivoId
  })

  const id = inventarioId(p.companyId, p.branchId, p.proveedorId, p.telaId, p.colorId)
  await auditarRollo(envId, {
    ...p,
    inventarioId: id,
    rolloId: rolloDocId,
    operacion: 'ABRIR_ROLLO',
    metraje,
  })
  return rolloDocId
}

export async function cerrarRolloSinVentas(
  envId,
  { companyId, branchId, branchNombre, inventarioDocId, rolloId, motivo, actor }
) {
  if (!motivo || String(motivo).trim().length < 5) {
    throw new Error(
      'El motivo de la reversión es obligatorio (mínimo 5 caracteres) para el registro de auditoría.'
    )
  }
  const targetId = rolloId || inventarioDocId
  if (!targetId) {
    throw new Error('No se encontró el identificador del rollo abierto en Stock actual.')
  }

  const db = getDbInstance(envId)
  const rolloRef = doc(db, envPath(envId, COL_TEXTIL_STOCK), targetId)
  const fecha = fechaOperativaISO()
  const hora = horaOperativa()
  const usuarioNombre = actor?.usuarioNombre || 'Usuario'
  const motivoLimpio = String(motivo).trim()

  const info = await runTransaction(db, async (tx) => {
    const snap = await tx.get(rolloRef)
    if (!snap.exists()) {
      throw new Error('El rollo abierto no existe en Stock actual.')
    }
    const rollo = snap.data() || {}
    if (Number(rollo.metrosVendidos || 0) > 0) {
      throw new Error('El rollo YA tiene ventas registradas: NO puede revertirse la apertura.')
    }
    if (rollo.estado === 'REVERTIDO' || !esDocumentoRolloAbierto(rollo)) {
      throw new Error('El rollo ya fue cerrado/revertido anteriormente.')
    }

    const metDevuelto = redondearMetros(
      Number(rollo.metrajeActual ?? rollo.metrajeInicial ?? rollo.metrajePorRollo ?? 0) || 0
    )
    const histPrevio = Array.isArray(rollo.historialTrazabilidad)
      ? rollo.historialTrazabilidad
      : []

    tx.update(rolloRef, {
      cantidadRollos: 1,
      esRolloAbierto: false,
      rolloAbierto: false,
      estadoRollo: 'CERRADO',
      estado: 'CERRADO',
      metrajePorRollo: metDevuelto,
      metrajeActual: metDevuelto,
      metrosRestantes: metDevuelto,
      cerradoPor: {
        usuarioId: actor?.usuarioId ?? null,
        usuarioNombre,
      },
      cerradoFecha: fecha,
      cerradoHora: hora,
      motivoCierre: motivoLimpio,
      historialTrazabilidad: [
        ...histPrevio,
        {
          tipo: 'ROLLO_CERRADO_SIN_VENTAS',
          rolloId: targetId,
          usuarioNombre,
          usuarioId: actor?.usuarioId ?? null,
          fecha,
          hora,
          motivo: motivoLimpio,
          detalle: `Apertura revertida sin ventas (${metDevuelto} m).`,
        },
      ],
      updatedAt: serverTimestamp(),
    })

    return { ...rollo, id: targetId, metrajeInicial: metDevuelto }
  })

  await auditarRollo(envId, {
    companyId,
    branchId,
    branchNombre,
    inventarioId: inventarioDocId || targetId,
    rolloId: targetId,
    operacion: 'CERRAR_ROLLO',
    metraje: info.metrajeInicial,
    motivo: motivoLimpio,
    abiertoPor: info.abiertoPor || null,
    actor,
  })
  return info
}

/**
 * Descuenta metros de un rollo abierto en `textil_stock` dentro de una transacción.
 */
export function aplicarVentaMetrosStockEnTx(
  tx,
  envId,
  rolloDocId,
  rolloActualData,
  metrosAVender,
  ventaMeta = {}
) {
  const metros = redondearMetros(Number(metrosAVender) || 0)
  if (metros <= 0) throw new Error('El metraje a vender debe ser mayor a 0.')

  const disponibleActual = metrosDisponiblesDe(rolloActualData)
  if (metros > disponibleActual + 0.0001) {
    throw new Error(
      `Metraje insuficiente en el rollo abierto (disponible: ${disponibleActual} m, solicitado: ${metros} m).`
    )
  }

  const metrajeInicialOriginal = redondearMetros(
    Number(
      rolloActualData?.metrajeInicial ??
        Math.max(disponibleActual + (Number(rolloActualData?.metrosVendidos) || 0), disponibleActual)
    ) || disponibleActual
  )
  const nuevoRestante = redondearMetros(Math.max(0, disponibleActual - metros))
  const nuevosVendidos = redondearMetros((Number(rolloActualData?.metrosVendidos) || 0) + metros)
  const histPrevio = Array.isArray(rolloActualData?.historialTrazabilidad)
    ? rolloActualData.historialTrazabilidad
    : []

  const rolloRef = doc(getDbInstance(envId), envPath(envId, COL_TEXTIL_STOCK), rolloDocId)
  const agotado = nuevoRestante <= 0.0001

  tx.update(rolloRef, {
    metrajeInicial: metrajeInicialOriginal,
    metrosVendidos: nuevosVendidos,
    metrajeActual: nuevoRestante,
    metrosRestantes: nuevoRestante,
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
        ventaId: ventaMeta.ventaId || null,
        codigoVenta: ventaMeta.codigoVenta || '',
        metrosVendidos: metros,
        metrosRestantes: nuevoRestante,
        usuarioNombre: ventaMeta.usuarioNombre || '',
        fecha: ventaMeta.fecha || fechaOperativaISO(),
        hora: ventaMeta.hora || horaOperativa(),
      },
    ],
    updatedAt: serverTimestamp(),
  })

  return {
    metrosVendidos: nuevosVendidos,
    metrajeActual: nuevoRestante,
    metrosRestantes: nuevoRestante,
    agotado,
  }
}

/**
 * Restaura metros vendidos a un rollo abierto en `textil_stock` (por ejemplo, al anular venta).
 */
export function revertirVentaMetrosStockEnTx(
  tx,
  envId,
  rolloDocId,
  rolloActualData,
  metrosADevolver,
  anulacionMeta = {}
) {
  const metros = redondearMetros(Number(metrosADevolver) || 0)
  if (metros <= 0) return null

  const metrajeInicialOriginal = redondearMetros(
    Number(
      rolloActualData?.metrajeInicial ??
        rolloActualData?.metrajePorRollo ??
        (Number(rolloActualData?.metrajeActual) || 0) +
          (Number(rolloActualData?.metrosVendidos) || 0)
    ) || 0
  )
  const vendidosPrevios = redondearMetros(Number(rolloActualData?.metrosVendidos) || 0)
  const nuevosVendidos = redondearMetros(Math.max(0, vendidosPrevios - metros))

  const baseRestante =
    rolloActualData?.metrajeActual != null && rolloActualData?.metrajeActual !== ''
      ? redondearMetros(Number(rolloActualData.metrajeActual) || 0)
      : redondearMetros(Math.max(0, metrajeInicialOriginal - vendidosPrevios))

  const nuevoRestante =
    metrajeInicialOriginal > 0
      ? redondearMetros(Math.min(metrajeInicialOriginal, baseRestante + metros))
      : redondearMetros(baseRestante + metros)

  const histPrevio = Array.isArray(rolloActualData?.historialTrazabilidad)
    ? rolloActualData.historialTrazabilidad
    : []

  const rolloRef = doc(getDbInstance(envId), envPath(envId, COL_TEXTIL_STOCK), rolloDocId)

  tx.update(rolloRef, {
    ...(metrajeInicialOriginal > 0 ? { metrajeInicial: metrajeInicialOriginal } : {}),
    metrosVendidos: nuevosVendidos,
    metrajeActual: nuevoRestante,
    metrosRestantes: nuevoRestante,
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
        ventaId: anulacionMeta.ventaId || null,
        codigoVenta: anulacionMeta.codigoVenta || '',
        metrosDevueltos: metros,
        metrosRestantes: nuevoRestante,
        motivo: anulacionMeta.motivo || '',
        usuarioNombre: anulacionMeta.usuarioNombre || '',
        fecha: anulacionMeta.fecha || fechaOperativaISO(),
        hora: anulacionMeta.hora || horaOperativa(),
      },
    ],
    updatedAt: serverTimestamp(),
  })

  return {
    metrosVendidos: nuevosVendidos,
    metrajeActual: nuevoRestante,
    metrosRestantes: nuevoRestante,
  }
}

export function aplicarVentaRollosCerradosStockEnTx(
  tx,
  envId,
  stockDocId,
  stockActualData,
  rollosAVender,
  ventaMeta = {}
) {
  const cant = Math.max(0, Math.floor(Number(rollosAVender) || 0))
  if (cant <= 0) throw new Error('La cantidad de rollos a vender debe ser mayor a 0.')

  const disponible = Number(stockActualData.cantidadRollos) || 0
  if (cant > disponible) {
    throw new Error(
      `Rollos cerrados insuficientes en Stock actual (disponible: ${disponible}, solicitado: ${cant}).`
    )
  }

  const nuevaCantidad = disponible - cant
  const histPrevio = Array.isArray(stockActualData.historialTrazabilidad)
    ? stockActualData.historialTrazabilidad
    : []
  const stockRef = doc(getDbInstance(envId), envPath(envId, COL_TEXTIL_STOCK), stockDocId)

  tx.update(stockRef, {
    cantidadRollos: nuevaCantidad,
    enabled: nuevaCantidad > 0,
    historialTrazabilidad: [
      ...histPrevio,
      {
        tipo: 'VENTA_ROLLO_CERRADO',
        ventaId: ventaMeta.ventaId || null,
        codigoVenta: ventaMeta.codigoVenta || '',
        rollosVendidos: cant,
        rollosRestantes: nuevaCantidad,
        usuarioNombre: ventaMeta.usuarioNombre || '',
        fecha: ventaMeta.fecha || fechaOperativaISO(),
        hora: ventaMeta.hora || horaOperativa(),
      },
    ],
    updatedAt: serverTimestamp(),
  })
}

export function esProductoVisible(inv) {
  const cerrados = Number(inv?.rollosCerrados) || 0
  const abiertos = (inv?.rollosAbiertos || []).some((r) => metrosDisponiblesDe(r) > 0)
  return cerrados > 0 || abiertos
}

export function metrosDisponiblesProducto(inv) {
  return redondearMetros(
    (inv?.rollosAbiertos || []).reduce((acc, r) => acc + metrosDisponiblesDe(r), 0)
  )
}