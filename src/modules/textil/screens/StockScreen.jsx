import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState } from '../../../shared/components/Common'
import { AbrirRolloModal } from '../../../shared/components/ventas/AbrirRolloModal'
import { PonerPrefijosModal } from '../../../shared/components/textil/PonerPrefijosModal'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listWhere } from '../../../shared/services/firestoreService'
import {
  TEXTIL_COLS,
  actorFromSession,
  listarTextil,
  responsableNombre,
  formatear5Decimales,
  redondearMax5,
} from '../../../shared/services/textilService'
import {
  COL_TRASPASOS,
  ETIQUETA_ESTADO_TRASPASO,
} from '../../../shared/services/ventas/traspasosService'
import { listarInventarioSucursal, metrosDisponiblesDe } from '../../../shared/services/ventas/inventarioService'

const MODULE_KEY = 'textil_stock'
const ETIQUETA_ALMACEN_CENTRAL = 'Almacén Central'

const buscarPorId = (lista, id) => {
  const target = String(id ?? '').trim()
  if (!target || !Array.isArray(lista)) return null
  return lista.find((item) => String(item.id ?? '') === target) || null
}

const normalizarTexto = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase()

const numeroSeguro = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const resolverCodigoColorProveedor = (relaciones = [], proveedorId, telaId, colorId) => {
  const pId = String(proveedorId ?? '').trim()
  const tId = String(telaId ?? '').trim()
  const cId = String(colorId ?? '').trim()
  if (!pId || !tId || !cId || !Array.isArray(relaciones)) return ''

  const match = relaciones.find(
    (rel) =>
      rel &&
      !rel.deleted &&
      rel.enabled !== false &&
      String(rel.proveedorId ?? '').trim() === pId &&
      String(rel.telaId ?? '').trim() === tId &&
      String(rel.colorId ?? '').trim() === cId
  )
  return String(match?.codigoProveedor ?? '').trim()
}

const cargarSucursalesActivas = async (envId, companyId) => {
  try {
    const docs = await listWhere(envId, 'branches', [['companyId', '=', companyId]])
    return (docs || [])
      .filter((b) => !b.deleted && b.enabled !== false)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'))
  } catch {
    return []
  }
}

const cargarTraspasosEmpresa = async (envId, companyId) => {
  try {
    const docs = await listWhere(envId, COL_TRASPASOS, [['companyId', '=', companyId]])
    return (docs || []).filter((t) => !t.deleted)
  } catch {
    return []
  }
}

function esRolloAbiertoDoc(r = {}) {
  const estado = String(r?.estadoRollo || r?.tipoRollo || r?.estado || '').toUpperCase()
  if (
    r?.esRolloAbierto === true ||
    r?.rolloAbierto === true ||
    estado.includes('ABIERTO') ||
    estado === 'OPEN'
  ) {
    return true
  }
  const metInicial = numeroSeguro(r?.metrajeInicial)
  const metActual = numeroSeguro(r?.metrajeActual ?? r?.metrosRestantes ?? r?.metrajeDisponible)
  const metRollo = numeroSeguro(r?.metrajePorRollo)
  if (metInicial !== null && metActual !== null && metActual < metInicial - 0.0001) {
    return true
  }
  if (metActual !== null && metRollo !== null && metRollo > 0 && metActual < metRollo - 0.0001) {
    return true
  }
  return false
}

function resolverMetrajeRolloDoc(r = {}) {
  const candidatos = [
    r?.metrajeActual,
    r?.metrosRestantes,
    r?.metrajeDisponible,
    r?.metrajePorRollo,
    r?.metrajeInicial,
    r?.metraje,
  ]
  for (const c of candidatos) {
    const num = numeroSeguro(c)
    if (num !== null && num > 0) return redondearMax5(num)
  }
  return null
}

function resolverUbicacionStock(r, sucursales = []) {
  const destinoObj =
    r?.destinoUbicacion && typeof r.destinoUbicacion === 'object' ? r.destinoUbicacion : null

  const rawId = String(
    destinoObj?.rawId ??
      destinoObj?.id ??
      r?.ubicacionDestinoId ??
      r?.sucursalId ??
      r?.branchId ??
      r?.ubicacionId ??
      r?.almacenId ??
      r?.destinoId ??
      ''
  ).trim()

  const nombreRaw = String(
    destinoObj?.nombre ??
      destinoObj?.etiqueta ??
      r?.sucursalDestino ??
      r?.branchNombre ??
      r?.sucursalNombre ??
      ''
  ).trim()

  if (rawId && rawId !== 'central' && rawId !== 'almacen_central') {
    const branch = buscarPorId(sucursales, rawId)
    if (branch) {
      return {
        id: String(branch.id),
        nombre: branch.name || nombreRaw || 'Sucursal',
        tipo: 'sucursal',
      }
    }
    return {
      id: rawId,
      nombre: nombreRaw || `Sucursal ${rawId.slice(0, 6)}`,
      tipo: 'sucursal',
    }
  }

  if (nombreRaw && !nombreRaw.toLowerCase().includes('central')) {
    const branchPorNombre = (sucursales || []).find(
      (b) => normalizarTexto(b.name) === normalizarTexto(nombreRaw)
    )
    return {
      id: branchPorNombre ? String(branchPorNombre.id) : `nombre:${normalizarTexto(nombreRaw)}`,
      nombre: branchPorNombre?.name || nombreRaw,
      tipo: 'sucursal',
    }
  }

  return {
    id: 'central',
    nombre: nombreRaw || ETIQUETA_ALMACEN_CENTRAL,
    tipo: 'almacen',
  }
}

function mostrarMonto(valor, moneda = '') {
  const num = numeroSeguro(valor)
  if (num === null) return '—'
  return `${formatear5Decimales(num)}${moneda ? ` ${moneda}` : ''}`
}

function formatearFechaHoraHHMM(fechaRaw, horaRaw, timestampRaw) {
  const ahora = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const hoyIso = `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`

  let fechaStr = String(fechaRaw || '').trim()
  let horaStr = String(horaRaw || '').trim()

  let fechaObj = null
  if (timestampRaw) {
    if (typeof timestampRaw?.toDate === 'function') {
      fechaObj = timestampRaw.toDate()
    } else if (typeof timestampRaw?.seconds === 'number') {
      fechaObj = new Date(timestampRaw.seconds * 1000)
    } else {
      const parsed = new Date(timestampRaw)
      if (!Number.isNaN(parsed.getTime())) fechaObj = parsed
    }
  }

  if (!fechaStr && fechaObj) {
    fechaStr = `${fechaObj.getFullYear()}-${pad(fechaObj.getMonth() + 1)}-${pad(fechaObj.getDate())}`
  }
  if (!horaStr && fechaObj) {
    horaStr = `${pad(fechaObj.getHours())}:${pad(fechaObj.getMinutes())}`
  }

  if (fechaStr && !horaStr) {
    const matchHora = fechaStr.match(/(\d{1,2}):(\d{2})/)
    if (matchHora) {
      horaStr = `${pad(Number(matchHora[1]))}:${matchHora[2]}`
    }
  }

  const hhmm = horaStr
    ? (() => {
        const m = horaStr.match(/(\d{1,2}):(\d{2})/)
        return m ? `${pad(Number(m[1]))}:${m[2]}` : horaStr.slice(0, 5)
      })()
    : '00:00'

  if (!fechaStr) {
    return horaStr ? hhmm : '—'
  }

  let isoComparacion = fechaStr.slice(0, 10)
  const dmY = fechaStr.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (dmY) {
    isoComparacion = `${dmY[3]}-${pad(Number(dmY[2]))}-${pad(Number(dmY[1]))}`
  }

  if (isoComparacion === hoyIso) {
    return `Hoy · ${hhmm}`
  }

  return `${fechaStr.slice(0, 10)} · ${hhmm}`
}

function extraerCostoBaseRegistro(obj) {
  if (!obj || typeof obj !== 'object') return null
  const candidatos = [
    obj.costoTelaBase,
    obj.costoUnitario,
    obj.costoPorRollo,
    obj.costoRollo,
    obj.precioRollo,
    obj.costoBase,
    obj.costoFinalTotal,
    obj.costoTotal,
    obj.costo,
  ]
  for (const c of candidatos) {
    const num = numeroSeguro(c)
    if (num !== null) return num
  }
  return null
}

function construirRecorridoIndividualRollo(docItem = {}, traspasos = [], todosStockDocs = []) {
  const idDoc = String(docItem?.id || '').trim()
  const traspasoIdDirecto = String(docItem?.traspasoId || '').trim()
  const traspasoCodigoDirecto = String(docItem?.traspasoCodigo || '').trim()
  const codigoTransDirecto = String(docItem?.codigoTrans || docItem?.codigoEnvio || '').trim()

  const histStock = Array.isArray(docItem?.historialTrazabilidad)
    ? docItem.historialTrazabilidad
    : []

  const idsRelacionados = new Set(
    [traspasoIdDirecto, ...histStock.map((h) => String(h?.traspasoId || '').trim())].filter(Boolean)
  )

  const codigosRelacionados = new Set(
    [
      traspasoCodigoDirecto.toUpperCase(),
      codigoTransDirecto.toUpperCase(),
      ...histStock.map((h) => String(h?.traspasoCodigo || '').trim().toUpperCase()),
      ...histStock.map((h) => String(h?.codigoTrans || '').trim().toUpperCase()),
    ].filter(Boolean)
  )

  const traspasosPorOrigen = (traspasos || []).filter((t) =>
    (t?.items || []).some(
      (it) =>
        (idDoc && String(it?.origenStockId || '') === idDoc) ||
        (docItem?.origenTraspasoId &&
          String(it?.origenStockId || '') === String(docItem.origenTraspasoId))
    )
  )

  for (const t of traspasosPorOrigen) {
    if (t?.id) idsRelacionados.add(String(t.id))
    if (t?.codigo) codigosRelacionados.add(String(t.codigo).trim().toUpperCase())
    if (t?.codigoTrans) codigosRelacionados.add(String(t.codigoTrans).trim().toUpperCase())
  }

  const docOrigenRelacionado =
    (docItem?.origenTraspasoId
      ? (todosStockDocs || []).find((s) => String(s?.id) === String(docItem.origenTraspasoId))
      : null) || null

  const histOrigen = Array.isArray(docOrigenRelacionado?.historialTrazabilidad)
    ? docOrigenRelacionado.historialTrazabilidad
    : []

  for (const h of histOrigen) {
    if (h?.traspasoId) idsRelacionados.add(String(h.traspasoId))
    if (h?.traspasoCodigo) codigosRelacionados.add(String(h.traspasoCodigo).trim().toUpperCase())
    if (h?.codigoTrans) codigosRelacionados.add(String(h.codigoTrans).trim().toUpperCase())
  }

  const traspasosCoincidentes = (traspasos || []).filter((t) => {
    if (!t || t.deleted) return false
    if (t.id && idsRelacionados.has(String(t.id))) return true
    if (t.codigo && codigosRelacionados.has(String(t.codigo).trim().toUpperCase())) return true
    if (t.codigoTrans && codigosRelacionados.has(String(t.codigoTrans).trim().toUpperCase())) {
      return true
    }
    return false
  })

  const tieneTraspasos =
    traspasosCoincidentes.length > 0 ||
    Boolean(traspasoIdDirecto) ||
    Boolean(traspasoCodigoDirecto) ||
    Boolean(codigoTransDirecto && codigoTransDirecto.toUpperCase() !== 'DIRECTO-BOLIVIA') ||
    histStock.length > 0

  if (!tieneTraspasos) {
    const encargadoSinTraspaso = responsableNombre(docItem?.responsable) || '—'
    const ingresoSinTraspaso = formatearFechaHoraHHMM(
      docItem?.fechaIngreso,
      docItem?.horaIngreso,
      docItem?.fechaIngresoTimestamp || docItem?.createdAt || docItem?.updatedAt
    )
    return {
      tieneTraspasos: false,
      encargadoActual: encargadoSinTraspaso,
      ingresoActual: ingresoSinTraspaso,
      pasos: [],
      traspasosVinculados: [],
    }
  }

  const traspasoPrincipal = traspasosCoincidentes[0] || null
  const recepcionObj = docItem?.recepcionTraspaso || traspasoPrincipal?.recepcion || null
  const encargadoRecepcion =
    String(recepcionObj?.usuarioNombre || '').trim() ||
    responsableNombre(docItem?.responsable) ||
    '—'

  const fechaIngresoTraspaso =
    recepcionObj?.fecha || docItem?.fechaIngreso || traspasoPrincipal?.envio?.fecha || ''
  const horaIngresoTraspaso =
    recepcionObj?.hora || docItem?.horaIngreso || traspasoPrincipal?.envio?.hora || ''

  const ingresoTraspasoTexto = formatearFechaHoraHHMM(
    fechaIngresoTraspaso,
    horaIngresoTraspaso,
    docItem?.fechaIngresoTimestamp || docItem?.createdAt || docItem?.updatedAt
  )

  const pasos = []
  const agregarPaso = (paso) => {
    const clave = `${paso.titulo}|${paso.fechaHora}|${paso.responsable}|${paso.ubicacion}|${paso.detalle}`
    if (!pasos.some((x) => x._clave === clave)) {
      pasos.push({ ...paso, _clave: clave })
    }
  }

  if (docOrigenRelacionado) {
    agregarPaso({
      titulo: 'Ingreso inicial del rollo',
      estado: 'ORIGEN',
      ubicacion: docOrigenRelacionado.ubicacionNombre || ETIQUETA_ALMACEN_CENTRAL,
      responsable: responsableNombre(docOrigenRelacionado.responsable) || '—',
      fechaHora: formatearFechaHoraHHMM(
        docOrigenRelacionado.fechaIngreso,
        docOrigenRelacionado.horaIngreso,
        docOrigenRelacionado.createdAt
      ),
      detalle:
        docOrigenRelacionado.presupuestoCodigo ||
        docOrigenRelacionado.codigoEnvio ||
        'Registro inicial en Stock actual',
    })
  }

  for (const h of histOrigen) {
    agregarPaso({
      titulo:
        h?.tipo === 'TRASPASO_EN_TRANSITO'
          ? `Salida a tránsito (${h?.traspasoCodigo || h?.codigoTrans || 'Traspaso'})`
          : h?.tipo === 'TRASPASO_DEVUELTO'
            ? `Devolución en tránsito (${h?.traspasoCodigo || ''})`
            : h?.tipo === 'ROLLO_ABIERTO'
              ? `Apertura de rollo (${h?.metrajeAbierto || ''} m)`
              : h?.tipo || 'Movimiento en origen',
      estado: h?.tipo || 'MOVIMIENTO',
      ubicacion:
        h?.origenNombre && h?.destinoNombre
          ? `${h.origenNombre} → ${h.destinoNombre}`
          : h?.origenNombre || '—',
      responsable: h?.usuarioNombre || '—',
      fechaHora: formatearFechaHoraHHMM(h?.fecha, h?.hora, null),
      detalle:
        h?.detalle ||
        (h?.cantidadMovida !== undefined
          ? `Cantidad movida: ${h.cantidadMovida} rollo(s)`
          : h?.motivo || ''),
    })
  }

  for (const t of traspasosCoincidentes) {
    const codLabel = [t.codigo, t.codigoTrans].filter(Boolean).join(' · ')
    if (t.envio) {
      agregarPaso({
        titulo: `Enviado a tránsito (${codLabel || 'Traspaso'})`,
        estado: 'EN_TRANSITO',
        ubicacion: `${t.origenNombre || '—'} → ${t.destinoNombre || '—'}`,
        responsable: t.envio.usuarioNombre || responsableNombre(t.responsable) || '—',
        fechaHora: formatearFechaHoraHHMM(t.envio.fecha, t.envio.hora, null),
        detalle: `Envío registrado desde ${t.origenNombre || 'origen'} hacia ${
          t.destinoNombre || 'destino'
        }`,
      })
    }

    if (t.recepcion) {
      agregarPaso({
        titulo: `Recepcionado en destino (${codLabel || 'Traspaso'})`,
        estado: 'RECIBIDO',
        ubicacion: t.destinoNombre || docItem?.ubicacionNombre || '—',
        responsable: t.recepcion.usuarioNombre || encargadoRecepcion,
        fechaHora: formatearFechaHoraHHMM(t.recepcion.fecha, t.recepcion.hora, null),
        detalle:
          t.recepcion.observacion ||
          `Ingresado a Stock actual en ${t.destinoNombre || 'destino'}`,
      })
    }

    if (t.devolucion) {
      agregarPaso({
        titulo: `Devuelto a origen (${codLabel || 'Traspaso'})`,
        estado: 'DEVUELTO',
        ubicacion: `${t.destinoNombre || '—'} → ${t.origenNombre || '—'}`,
        responsable: t.devolucion.usuarioNombre || '—',
        fechaHora: formatearFechaHoraHHMM(t.devolucion.fecha, t.devolucion.hora, null),
        detalle: t.devolucion.motivo ? `Motivo: ${t.devolucion.motivo}` : '',
      })
    }

    for (const h of t.historial || []) {
      const yaCubierto =
        (h?.a === 'EN_TRANSITO' && t.envio) ||
        (h?.a === 'RECIBIDO' && t.recepcion) ||
        (h?.a === 'DEVUELTO' && t.devolucion)
      if (yaCubierto) continue
      agregarPaso({
        titulo: h.de
          ? `${ETIQUETA_ESTADO_TRASPASO[h.de] || h.de} → ${
              ETIQUETA_ESTADO_TRASPASO[h.a] || h.a
            } (${codLabel})`
          : `${ETIQUETA_ESTADO_TRASPASO[h.a] || h.a || 'Evento'} (${codLabel})`,
        estado: h.a || 'HISTORIAL',
        ubicacion: `${t.origenNombre || '—'} → ${t.destinoNombre || '—'}`,
        responsable: h.usuarioNombre || responsableNombre(h.responsable) || '—',
        fechaHora: formatearFechaHoraHHMM(h.fecha, h.hora, null),
        detalle: h.observacion || '',
      })
    }
  }

  for (const h of histStock) {
    agregarPaso({
      titulo:
        h?.tipo === 'TRASPASO_RECIBIDO'
          ? `Recepción registrada en Stock actual (${h?.traspasoCodigo || h?.codigoTrans || ''})`
          : h?.tipo === 'ROLLO_ABIERTO'
            ? `Apertura de rollo (${h?.metrajeAbierto || ''} m)`
            : h?.tipo || 'Registro de trazabilidad',
      estado: h?.tipo || 'TRAZABILIDAD',
      ubicacion:
        h?.origenNombre && h?.destinoNombre
          ? `${h.origenNombre} → ${h.destinoNombre}`
          : docItem?.ubicacionNombre || '—',
      responsable: h?.usuarioNombre || encargadoRecepcion,
      fechaHora: formatearFechaHoraHHMM(h?.fecha, h?.hora, null),
      detalle:
        h?.detalle ||
        h?.motivo ||
        (h?.codigoTrans ? `Código stock: ${h.codigoTrans}` : ''),
    })
  }

  if (pasos.length === 0) {
    agregarPaso({
      titulo: `Traspaso ${
        [traspasoCodigoDirecto, codigoTransDirecto].filter(Boolean).join(' · ') || 'registrado'
      }`,
      estado: 'RECIBIDO',
      ubicacion:
        docItem?.origenTraspasoNombre && docItem?.destinoTraspasoNombre
          ? `${docItem.origenTraspasoNombre} → ${docItem.destinoTraspasoNombre}`
          : docItem?.ubicacionNombre || '—',
      responsable: encargadoRecepcion,
      fechaHora: ingresoTraspasoTexto,
      detalle: docItem?.observacion || 'Rollo ingresado mediante traspaso',
    })
  }

  return {
    tieneTraspasos: true,
    encargadoActual: encargadoRecepcion,
    ingresoActual: ingresoTraspasoTexto,
    pasos,
    traspasosVinculados: traspasosCoincidentes,
  }
}

function agruparStockSucursal(
  docs = [],
  sucursales = [],
  branchId = '',
  branchName = '',
  inventarioSucursalDocs = [],
  provTelaColorDocs = []
) {
  const grupos = new Map()
  const bIdTarget = String(branchId || '').trim()
  const bNameTarget = normalizarTexto(branchName)

  for (const r of docs || []) {
    if (!r || r.deleted || r.enabled === false) continue
    const cantDoc = Number(r.cantidadRollos) || 0
    if (cantDoc <= 0) continue

    const ubicacion = resolverUbicacionStock(r, sucursales)
    if (ubicacion.tipo !== 'sucursal') continue

    const coincideId = bIdTarget && String(ubicacion.id) === bIdTarget
    const coincideNombre = bNameTarget && normalizarTexto(ubicacion.nombre) === bNameTarget
    if (!coincideId && !coincideNombre) continue

    const esAbierto = esRolloAbiertoDoc(r)
    const metrajeDoc = resolverMetrajeRolloDoc(r)

    const provClave =
      String(r.proveedorId ?? '').trim() || normalizarTexto(r.proveedorNombre) || 'sin_prov'
    const telaClave = String(r.telaId ?? '').trim() || normalizarTexto(r.telaNombre) || 'sin_tela'
    const colorClave =
      String(r.colorId ?? '').trim() || normalizarTexto(r.colorNombre) || 'sin_color'
    const claveGrupo = `${provClave}|${telaClave}|${colorClave}`

    if (!grupos.has(claveGrupo)) {
      const codigoColorProveedor = resolverCodigoColorProveedor(
        provTelaColorDocs,
        r.proveedorId,
        r.telaId,
        r.colorId
      )

      grupos.set(claveGrupo, {
        id: claveGrupo,
        ubicacionId: ubicacion.id,
        ubicacionNombre: ubicacion.nombre || branchName || 'Sucursal',
        ubicacionTipo: 'sucursal',
        proveedorId: r.proveedorId ?? null,
        proveedorNombre: r.proveedorNombre || '',
        telaId: r.telaId ?? null,
        telaNombre: r.telaNombre || '',
        colorId: r.colorId ?? null,
        colorNombre: r.colorNombre || '',
        colorHex: r.colorHex || '#cbd5e1',
        codigoColorProveedor,
        monedaId: r.monedaId ?? null,
        totalRollos: 0,
        rollosCerradosCount: 0,
        rollosAbiertosCount: 0,
        rollosSinPrefijoCount: 0,
        metrosAbiertosTotal: 0,
        rollosAbiertosInv: [],
        fechaIngreso: r.fechaIngreso || '',
        origenes: new Set(),
        presupuestoIds: new Set(),
        documentos: [],
      })
    }

    const g = grupos.get(claveGrupo)
    if (!g.codigoColorProveedor) {
      g.codigoColorProveedor = resolverCodigoColorProveedor(
        provTelaColorDocs,
        r.proveedorId ?? g.proveedorId,
        r.telaId ?? g.telaId,
        r.colorId ?? g.colorId
      )
    }

    g.totalRollos += cantDoc
    if (esAbierto) {
      g.rollosAbiertosCount += cantDoc
      if (metrajeDoc !== null) {
        g.metrosAbiertosTotal = redondearMax5(g.metrosAbiertosTotal + metrajeDoc * cantDoc)
      }
    } else {
      g.rollosCerradosCount += cantDoc
      const tieneCodigoTienda = Boolean(String(r.codigoTienda || '').trim())
      if (!tieneCodigoTienda) {
        g.rollosSinPrefijoCount += cantDoc
      }
    }

    if (!g.colorHex && r.colorHex) g.colorHex = r.colorHex
    if (!g.monedaId && r.monedaId) g.monedaId = r.monedaId
    if (String(r.fechaIngreso || '') > String(g.fechaIngreso || '')) {
      g.fechaIngreso = r.fechaIngreso || g.fechaIngreso
    }
    if (r.presupuestoId) {
      g.presupuestoIds.add(String(r.presupuestoId))
    }

    const etiquetaOrigen = [
      r.presupuestoCodigo ||
        (r.codigoEnvio === 'DIRECTO-BOLIVIA'
          ? 'Entrada directa (Bolivia)'
          : r.codigoEnvio || 'Stock'),
      r.pedidoCodigo,
    ]
      .filter(Boolean)
      .join(' · ')
    if (etiquetaOrigen) g.origenes.add(etiquetaOrigen)

    g.documentos.push({
      ...r,
      cantidadRollos: cantDoc,
      esRolloAbierto: esAbierto,
      metrajeResuelto: metrajeDoc,
      ubicacionId: ubicacion.id,
      ubicacionNombre: ubicacion.nombre || branchName || 'Sucursal',
      ubicacionTipo: 'sucursal',
    })
  }

  for (const inv of inventarioSucursalDocs || []) {
    const abiertosInv = (inv.rollosAbiertos || []).filter((ra) => metrosDisponiblesDe(ra) > 0)
    if (!abiertosInv.length) continue

    const provClave =
      String(inv.proveedorId ?? '').trim() || normalizarTexto(inv.proveedorNombre) || 'sin_prov'
    const telaClave =
      String(inv.telaId ?? '').trim() || normalizarTexto(inv.telaNombre) || 'sin_tela'
    const colorClave =
      String(inv.colorId ?? '').trim() || normalizarTexto(inv.colorNombre) || 'sin_color'
    const claveGrupo = `${provClave}|${telaClave}|${colorClave}`

    const g = grupos.get(claveGrupo)
    if (!g) continue

    g.rollosAbiertosInv = abiertosInv
    const yaCubiertosPorOrigenId = new Set(
      g.documentos.map((d) => String(d.rolloAbiertoId || '')).filter(Boolean)
    )
    const faltantes = abiertosInv.filter((ra) => !yaCubiertosPorOrigenId.has(String(ra.id)))
    if (faltantes.length > 0 && g.rollosAbiertosCount === 0) {
      g.rollosAbiertosCount += faltantes.length
      g.totalRollos += faltantes.length
      g.metrosAbiertosTotal = redondearMax5(
        g.metrosAbiertosTotal +
          faltantes.reduce((acc, ra) => acc + metrosDisponiblesDe(ra), 0)
      )
    }
  }

  return Array.from(grupos.values()).map((g) => ({
    ...g,
    origenesTexto: Array.from(g.origenes).join(' · ') || '—',
  }))
}

function construirDetalleGrupoModal(
  grupo,
  monCodigo = '',
  traspasos = [],
  todosStockDocs = []
) {
  const rollos = []
  let idxGlobal = 0

  for (const docItem of grupo?.documentos || []) {
    const cantRollos = Math.max(1, Number(docItem.cantidadRollos) || 1)
    const esAbierto = Boolean(docItem.esRolloAbierto)
    const costoBaseTotal =
      extraerCostoBaseRegistro(docItem) ??
      (numeroSeguro(docItem?.costoFinalTotal) !== null ? Number(docItem.costoFinalTotal) : 0)
    const piloteroUnit = numeroSeguro(docItem?.costoPilotero) ?? 0
    const gastosUnit = numeroSeguro(docItem?.gastosAdicionalesBs) ?? 0
    const basePorRollo = redondearMax5(costoBaseTotal / cantRollos)
    const metraje =
      docItem?.metrajeResuelto !== null && docItem?.metrajeResuelto > 0
        ? Number(docItem.metrajeResuelto)
        : Number(docItem?.metrajePorRollo) > 0
          ? Number(docItem.metrajePorRollo)
          : null

    const recorridoInfo = construirRecorridoIndividualRollo(
      docItem,
      traspasos,
      todosStockDocs
    )

    const refCodigo = [
      docItem?.pedidoCodigo,
      docItem?.presupuestoCodigo,
      docItem?.configuracion,
    ]
      .filter(Boolean)
      .join(' · ')

    for (let u = 0; u < cantRollos; u += 1) {
      idxGlobal += 1
      const costoFinal = redondearMax5(basePorRollo + piloteroUnit + gastosUnit)
      const labelRollo =
        cantRollos === 1 && docItem?.numeroRollo
          ? `${docItem.numeroRollo}${docItem?.pedidoCodigo ? ` (${docItem.pedidoCodigo})` : ''}`
          : `Rollo #${idxGlobal}${docItem?.pedidoCodigo ? ` (${docItem.pedidoCodigo})` : ''}`

      rollos.push({
        indice: idxGlobal,
        id: `${docItem?.id || 'rollo'}-${u + 1}`,
        stockDocId: docItem?.id || null,
        etiqueta: labelRollo,
        codigoTienda: docItem?.codigoTienda || '',
        tipoRollo: esAbierto ? 'ABIERTO' : 'CERRADO',
        referencia: refCodigo,
        metraje,
        costoBase: basePorRollo,
        costoPilotero: redondearMax5(piloteroUnit),
        gastosAdicionalesBs: redondearMax5(gastosUnit),
        costoFinal,
        responsable: recorridoInfo.encargadoActual,
        fechaHora: recorridoInfo.ingresoActual,
        tieneTraspasos: recorridoInfo.tieneTraspasos,
        recorridoPasos: recorridoInfo.pasos,
        ubicacionActual: docItem?.ubicacionNombre || grupo?.ubicacionNombre || '—',
        telaNombre: docItem?.telaNombre || grupo?.telaNombre || '—',
        colorNombre: docItem?.colorNombre || grupo?.colorNombre || '—',
        codigoColorProveedor: grupo?.codigoColorProveedor || '',
      })
    }
  }

  return {
    cantidadRollos: rollos.length,
    rollosCerrados: rollos.filter((r) => r.tipoRollo === 'CERRADO').length,
    rollosAbiertos: rollos.filter((r) => r.tipoRollo === 'ABIERTO').length,
    monCodigo,
    costoBaseTotal: redondearMax5(rollos.reduce((a, b) => a + b.costoBase, 0)),
    costoFinalTotal: redondearMax5(rollos.reduce((a, b) => a + b.costoFinal, 0)),
    rollos,
  }
}

function ColorConCodigoDebajo({ nombre, codigo, hex }) {
  return (
    <span className="stk-color-celda">
      <span className="stk-color-linea">
        <span
          className="color-dot"
          style={{
            background: hex || 'transparent',
            flexShrink: 0,
          }}
          aria-hidden="true"
        />
        <span>{nombre || '—'}</span>
      </span>
      {codigo ? <span className="stk-color-codigo">({codigo})</span> : null}
    </span>
  )
}

function ModalRecorridoRollo({ rollo, grupo, onClose }) {
  useEffect(() => {
    if (!rollo) return undefined
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onEsc)
    return () => document.removeEventListener('keydown', onEsc)
  }, [rollo, onClose])

  if (!rollo || !rollo.tieneTraspasos || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="stk-modal-backdrop stk-modal-backdrop-top"
      role="dialog"
      aria-modal="true"
      aria-label={`Seguimiento del recorrido de ${rollo.etiqueta}`}
      onClick={onClose}
    >
      <div className="stk-modal-card stk-recorrido-card" onClick={(e) => e.stopPropagation()}>
        <div className="stk-modal-header">
          <div>
            <h3 className="stk-modal-title">Seguimiento del recorrido · {rollo.etiqueta}</h3>
            <div className="stk-modal-sub">
              {rollo.ubicacionActual || grupo?.ubicacionNombre || '—'} ·{' '}
              {rollo.telaNombre || grupo?.telaNombre || 'Tela'} ·{' '}
              {rollo.colorNombre || grupo?.colorNombre || 'Color'}
              {rollo.codigoColorProveedor || grupo?.codigoColorProveedor
                ? ` (${rollo.codigoColorProveedor || grupo?.codigoColorProveedor})`
                : ''}
            </div>
            <div className="stk-modal-sub">
              Encargado actual (recepción): <strong>{rollo.responsable}</strong> · Ingreso:{' '}
              <strong>{rollo.fechaHora}</strong>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={onClose}
            aria-label="Cerrar seguimiento del recorrido"
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="stk-modal-body">
          <div className="stk-recorrido-lista">
            {(rollo.recorridoPasos || []).map((paso, idx) => (
              <div key={idx} className="stk-recorrido-paso">
                <div className="stk-recorrido-paso-top">
                  <strong>
                    {idx + 1}. {paso.titulo}
                  </strong>
                  <span className="stk-recorrido-fecha">{paso.fechaHora || '—'}</span>
                </div>
                <div className="stk-recorrido-meta">
                  <span>
                    Ruta / Ubicación: <strong>{paso.ubicacion || '—'}</strong>
                  </span>
                  <span>
                    Responsable: <strong>{paso.responsable || '—'}</strong>
                  </span>
                </div>
                {paso.detalle ? <div className="stk-recorrido-detalle">{paso.detalle}</div> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="stk-modal-footer">
          <span>Pasos registrados: {rollo.recorridoPasos?.length || 0}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

function ModalDetalleRollos({ detalle, grupo, onClose }) {
  const [rolloRecorrido, setRolloRecorrido] = useState(null)

  useEffect(() => {
    setRolloRecorrido(null)
  }, [detalle, grupo])

  useEffect(() => {
    if (!detalle || rolloRecorrido) return undefined
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onEsc)
    return () => document.removeEventListener('keydown', onEsc)
  }, [detalle, rolloRecorrido, onClose])

  if (!detalle || typeof document === 'undefined') return null

  return createPortal(
    <>
      <div
        className="stk-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Detalle de rollos"
        onClick={onClose}
      >
        <div className="stk-modal-card stk-detalle-modal-card" onClick={(e) => e.stopPropagation()}>
          <div className="stk-modal-header">
            <div>
              <h3 className="stk-modal-title">
                Detalle de rollos ({detalle.cantidadRollos}) · {detalle.rollosCerrados} cerrado(s) ·{' '}
                {detalle.rollosAbiertos} abierto(s)
              </h3>
              <div className="stk-modal-sub">
                {grupo?.ubicacionNombre || '—'} · {grupo?.telaNombre || 'Tela'} ·{' '}
                {grupo?.colorNombre || 'Color'}
                {grupo?.codigoColorProveedor ? ` (${grupo.codigoColorProveedor})` : ''}
              </div>
              {grupo?.origenesTexto ? (
                <div className="stk-modal-sub">Origen: {grupo.origenesTexto}</div>
              ) : null}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={onClose}
              aria-label="Cerrar detalle de rollos"
            >
              <Icon name="x" size={14} />
            </button>
          </div>

          <div className="stk-modal-body">
            <div className="stk-modal-desktop-table">
              <div className="table-scroll">
                <table className="table stk-detalle-table" aria-label="Tabla de detalle de rollos">
                  <thead>
                    <tr>
                      <th>Código tienda</th>
                      <th>Rollo / Referencia</th>
                      <th>Tipo</th>
                      <th>Metraje</th>
                      <th>Costo base</th>
                      <th>Pilotero</th>
                      <th>Gastos</th>
                      <th>Costo final</th>
                      <th>Responsable</th>
                      <th>Ingreso</th>
                      <th>Recorrido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.rollos.map((rl) => (
                      <tr key={rl.id || rl.indice} className={rl.codigoTienda ? '' : 'rollo-sin-codigo'}>
                        <td>
                          {rl.codigoTienda ? (
                            <span className="chip">{rl.codigoTienda}</span>
                          ) : (
                            <span className="cell-sub">Sin código</span>
                          )}
                        </td>
                        <td>
                          <div className="cell-main">{rl.etiqueta}</div>
                          {rl.referencia ? <div className="cell-sub">{rl.referencia}</div> : null}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              rl.tipoRollo === 'ABIERTO' ? 'badge-warning' : 'badge-soft'
                            }`}
                          >
                            {rl.tipoRollo === 'ABIERTO' ? 'Abierto' : 'Cerrado'}
                          </span>
                        </td>
                        <td>
                          {rl.metraje !== null && rl.metraje > 0
                            ? `${formatear5Decimales(rl.metraje)} m`
                            : '—'}
                        </td>
                        <td>{mostrarMonto(rl.costoBase, detalle.monCodigo)}</td>
                        <td>{mostrarMonto(rl.costoPilotero)}</td>
                        <td>{mostrarMonto(rl.gastosAdicionalesBs, 'Bs')}</td>
                        <td>
                          <strong>{mostrarMonto(rl.costoFinal, detalle.monCodigo)}</strong>
                        </td>
                        <td>{rl.responsable}</td>
                        <td>{rl.fechaHora}</td>
                        <td>
                          {rl.tieneTraspasos ? (
                            <button
                              type="button"
                              className="stk-btn-recorrido"
                              onClick={() => setRolloRecorrido(rl)}
                              title={`Ver seguimiento del recorrido de ${rl.etiqueta}`}
                            >
                              <Icon name="route" size={13} />
                              <span>Recorrido</span>
                            </button>
                          ) : (
                            <span className="cell-sub">Sin traspasos</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="stk-modal-mobile-cards">
              {detalle.rollos.map((rl) => (
                <div key={rl.id || rl.indice} className={`stk-rollo-item ${rl.codigoTienda ? '' : 'rollo-sin-codigo'}`}>
                  <div className="stk-rollo-item-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {rl.codigoTienda ? <span className="chip">{rl.codigoTienda}</span> : null}
                      <strong>{rl.etiqueta}</strong>
                      <span
                        className={`badge ${
                          rl.tipoRollo === 'ABIERTO' ? 'badge-warning' : 'badge-soft'
                        }`}
                      >
                        {rl.tipoRollo === 'ABIERTO' ? 'Rollo abierto' : 'Rollo cerrado'}
                      </span>
                    </div>
                    <span className="cell-sub">
                      Metraje:{' '}
                      <strong>
                        {rl.metraje !== null && rl.metraje > 0
                          ? `${formatear5Decimales(rl.metraje)} m`
                          : '—'}
                      </strong>
                    </span>
                  </div>

                  {rl.referencia ? <div className="stk-rollo-item-ref">{rl.referencia}</div> : null}

                  <div className="stk-rollo-item-grid">
                    <div>
                      <span className="stk-mini-label">Costo base</span>
                      <div>{mostrarMonto(rl.costoBase, detalle.monCodigo)}</div>
                    </div>
                    <div>
                      <span className="stk-mini-label">Pilotero</span>
                      <div>{mostrarMonto(rl.costoPilotero)}</div>
                    </div>
                    <div>
                      <span className="stk-mini-label">Gastos</span>
                      <div>{mostrarMonto(rl.gastosAdicionalesBs, 'Bs')}</div>
                    </div>
                    <div>
                      <span className="stk-mini-label">Costo final</span>
                      <div>
                        <strong>{mostrarMonto(rl.costoFinal, detalle.monCodigo)}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="stk-rollo-item-meta">
                    <span>
                      Responsable: <strong>{rl.responsable}</strong>
                    </span>
                    <span>
                      Ingreso: <strong>{rl.fechaHora}</strong>
                    </span>
                  </div>

                  {rl.tieneTraspasos ? (
                    <div className="stk-rollo-item-acciones">
                      <button
                        type="button"
                        className="stk-btn-recorrido"
                        onClick={() => setRolloRecorrido(rl)}
                      >
                        <Icon name="route" size={13} />
                        <span>Ver recorrido</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div className="stk-modal-footer">
            <span>Total costo final ({detalle.cantidadRollos} rollo(s))</span>
            <strong>{mostrarMonto(detalle.costoFinalTotal, detalle.monCodigo)}</strong>
          </div>
        </div>
      </div>

      {rolloRecorrido ? (
        <ModalRecorridoRollo
          rollo={rolloRecorrido}
          grupo={grupo}
          onClose={() => setRolloRecorrido(null)}
        />
      ) : null}
    </>,
    document.body
  )
}

function FiltroBuscableSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Seleccionar…',
  searchPlaceholder = 'Buscar…',
  ariaLabel,
  showAllOption = true,
  allOptionLabel = 'Todos',
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 240 })

  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const searchInputRef = useRef(null)

  const selectedOption = useMemo(
    () => options.find((o) => String(o.value) === String(value)) || null,
    [options, value]
  )

  const listaVisible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = !q
      ? options
      : options.filter((o) =>
          [o.label, o.sublabel].some((txt) => String(txt || '').toLowerCase().includes(q))
        )
    if (showAllOption && !q) {
      return [{ value: '', label: allOptionLabel, hex: '', isAll: true }, ...base]
    }
    return base
  }, [options, query, showAllOption, allOptionLabel])

  const posicionar = () => {
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = Math.min(Math.max(rect.width, 230), Math.max(180, vw - 16))
    let left = rect.left
    if (left + width > vw - 8) {
      left = Math.max(8, vw - width - 8)
    }
    const popH = 272
    const espacioAbajo = vh - rect.bottom - 8
    const top =
      espacioAbajo < popH && rect.top > popH + 8
        ? Math.max(8, rect.top - popH - 4)
        : Math.min(vh - 8, rect.bottom + 4)

    setCoords({ top, left, width })
  }

  useEffect(() => {
    if (!open) return undefined
    posicionar()
    setActiveIdx(0)

    const onOutside = (e) => {
      const target = e.target
      const enTrigger = triggerRef.current && triggerRef.current.contains(target)
      const enPop = popoverRef.current && popoverRef.current.contains(target)
      if (!enTrigger && !enPop) {
        setOpen(false)
        setQuery('')
      }
    }
    const onEsc = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        setQuery('')
      }
    }
    const onSync = () => posicionar()

    document.addEventListener('mousedown', onOutside)
    document.addEventListener('touchstart', onOutside)
    document.addEventListener('keydown', onEsc)
    window.addEventListener('scroll', onSync, true)
    window.addEventListener('resize', onSync)

    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('touchstart', onOutside)
      document.removeEventListener('keydown', onEsc)
      window.removeEventListener('scroll', onSync, true)
      window.removeEventListener('resize', onSync)
    }
  }, [open])

  useEffect(() => {
    if (open && searchInputRef.current) {
      searchInputRef.current.focus()
    }
  }, [open])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  const seleccionar = (val) => {
    onChange(String(val ?? ''))
    setOpen(false)
    setQuery('')
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((prev) => (listaVisible.length ? (prev + 1) % listaVisible.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((prev) =>
        listaVisible.length ? (prev - 1 + listaVisible.length) % listaVisible.length : 0
      )
    } else if (e.key === 'Enter' && listaVisible[activeIdx]) {
      e.preventDefault()
      seleccionar(listaVisible[activeIdx].value)
    }
  }

  return (
    <div className="stk-filter-select">
      <button
        ref={triggerRef}
        type="button"
        className={`stk-filter-trigger${value ? ' is-filtered' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
      >
        <span className="stk-filter-trigger-text">
          {selectedOption?.hex ? (
            <span
              className="color-dot"
              style={{ backgroundColor: selectedOption.hex, flexShrink: 0 }}
              aria-hidden="true"
            />
          ) : null}
          <span>{selectedOption ? selectedOption.label : placeholder}</span>
        </span>
        <span className="stk-filter-caret" aria-hidden="true">▼</span>
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              className="stk-filter-popover"
              style={{ top: coords.top, left: coords.left, width: coords.width }}
              role="listbox"
              aria-label={ariaLabel || placeholder}
            >
              <input
                ref={searchInputRef}
                type="text"
                className="stk-filter-search"
                placeholder={searchPlaceholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                aria-label={`Buscar en ${ariaLabel || placeholder}`}
              />
              <div className="stk-filter-options">
                {listaVisible.length === 0 ? (
                  <div className="stk-filter-empty">Sin coincidencias</div>
                ) : (
                  listaVisible.map((opt, idx) => {
                    const isSelected = !opt.isAll && String(opt.value) === String(value)
                    const isActive = idx === activeIdx
                    return (
                      <button
                        key={opt.isAll ? '__all__' : opt.value}
                        type="button"
                        className={`stk-filter-option${isSelected ? ' is-selected' : ''}${
                          isActive ? ' is-active' : ''
                        }`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => seleccionar(opt.value)}
                        role="option"
                        aria-selected={isSelected}
                      >
                        {opt.hex ? (
                          <span
                            className="color-dot"
                            style={{ backgroundColor: opt.hex, flexShrink: 0 }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {opt.label}
                          {opt.sublabel ? (
                            <span className="cell-sub"> · {opt.sublabel}</span>
                          ) : null}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}

function StockResponsivoStyles() {
  return (
    <style>{`
      .stk-desktop-only { display: block; }
      .stk-mobile-only { display: none; }

      .stk-row-sin-prefijo td {
        background: #fef2f2 !important;
      }
      .stk-row-sin-prefijo:hover td {
        background: #fee2e2 !important;
      }
      .stk-mini-card.stk-card-sin-prefijo {
        background: #fef2f2;
        border-color: #fca5a5;
      }
      .stk-sin-prefijo-aviso {
        font-size: 0.78rem;
        font-weight: 700;
        color: #b91c1c;
        line-height: 1.25;
      }

      .stk-btn-prefijos {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        border-radius: 8px;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        white-space: nowrap;
        transition: background-color 0.14s ease, transform 0.12s ease;
      }
      .stk-btn-prefijos.is-ok {
        border: 1px solid #0284c7;
        background: #e0f2fe;
        color: #0369a1;
      }
      .stk-btn-prefijos.is-ok:hover {
        background: #bae6fd;
        transform: translateY(-1px);
      }
      .stk-btn-prefijos.is-alerta {
        border: 1px solid #dc2626;
        background: #fee2e2;
        color: #b91c1c;
      }
      .stk-btn-prefijos.is-alerta:hover {
        background: #fecaca;
        transform: translateY(-1px);
      }

      .stk-color-celda {
        display: inline-flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        line-height: 1.25;
      }
      .stk-color-linea {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .stk-color-codigo {
        padding-left: 16px;
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--text-muted, #64748b);
      }

      .stk-btn-detalle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        border-radius: 8px;
        border: 1px solid var(--primary, #059669);
        background: var(--primary-soft, #ecfdf5);
        color: #065f46;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 0.14s ease, transform 0.12s ease;
        white-space: nowrap;
      }
      .stk-btn-detalle:hover {
        background: #d1fae5;
        transform: translateY(-1px);
      }

      .stk-btn-abrir {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        border-radius: 8px;
        border: 1px solid var(--border-color, #cbd5e1);
        background: var(--surface-card, #ffffff);
        color: var(--text, #0f172a);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        white-space: nowrap;
      }
      .stk-btn-abrir:hover {
        background: var(--surface-2, #f8fafc);
      }

      .stk-acciones-celda {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }

      .stk-btn-recorrido {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 9px;
        border-radius: 7px;
        border: 1px solid #2563eb;
        background: #eff6ff;
        color: #1d4ed8;
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
        white-space: nowrap;
        transition: background-color 0.14s ease;
      }
      .stk-btn-recorrido:hover {
        background: #dbeafe;
      }

      .stk-rollos-resumen {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .stk-rollos-badges {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }

      .stk-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 10000;
        background: rgba(15, 23, 42, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .stk-modal-backdrop-top {
        z-index: 10020;
        background: rgba(15, 23, 42, 0.58);
      }
      .stk-modal-card {
        width: 100%;
        max-width: 780px;
        background: var(--surface-card, #ffffff);
        color: var(--text, #0f172a);
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 12px;
        box-shadow: 0 20px 44px rgba(15, 23, 42, 0.25);
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .stk-detalle-modal-card {
        max-width: 960px;
      }
      .stk-recorrido-card {
        max-width: 600px;
      }
      .stk-modal-header {
        padding: 12px 16px;
        border-bottom: 1px solid var(--border-color, #e2e8f0);
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .stk-modal-title {
        margin: 0;
        font-size: 0.98rem;
        font-weight: 700;
      }
      .stk-modal-sub {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
        margin-top: 2px;
      }
      .stk-modal-body {
        padding: 12px 16px;
        max-height: 400px;
        overflow-y: auto;
      }
      .stk-modal-desktop-table {
        display: block;
      }
      .stk-modal-mobile-cards {
        display: none;
      }
      .stk-detalle-table th,
      .stk-detalle-table td {
        white-space: nowrap;
        font-size: 0.82rem;
      }
      .stk-rollo-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px 12px;
        border-radius: 8px;
        background: var(--surface-2, #f8fafc);
        border: 1px solid var(--border-subtle, #e2e8f0);
        font-size: 0.84rem;
      }
      .stk-rollo-item-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .stk-rollo-item-ref {
        font-size: 0.75rem;
        color: var(--text-muted, #475569);
      }
      .stk-rollo-item-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px 10px;
        padding-top: 4px;
        border-top: 1px dashed var(--border-color, #e2e8f0);
        font-size: 0.8rem;
      }
      .stk-rollo-item-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.76rem;
        color: var(--text-muted, #64748b);
      }
      .stk-rollo-item-acciones {
        display: flex;
        justify-content: flex-end;
        padding-top: 4px;
      }
      .stk-recorrido-lista {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .stk-recorrido-paso {
        padding: 10px 12px;
        border-radius: 9px;
        background: var(--surface-2, #f8fafc);
        border: 1px solid var(--border-color, #e2e8f0);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .stk-recorrido-paso-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 0.86rem;
      }
      .stk-recorrido-fecha {
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--text-muted, #475569);
      }
      .stk-recorrido-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 0.78rem;
        color: var(--text-muted, #475569);
      }
      .stk-recorrido-detalle {
        font-size: 0.78rem;
        color: var(--text, #0f172a);
        margin-top: 2px;
      }
      .stk-modal-footer {
        padding: 10px 16px;
        border-top: 1px solid var(--border-color, #e2e8f0);
        background: var(--surface-2, #f8fafc);
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.88rem;
      }

      .stk-filtros-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 12px;
        align-items: center;
      }

      .stk-filter-select {
        position: relative;
        width: 100%;
        min-width: 0;
      }
      .stk-filter-trigger {
        width: 100%;
        min-height: 36px;
        padding: 6px 10px;
        border: 1px solid var(--border-color, #cbd5e1);
        border-radius: 8px;
        background: var(--surface-card, #ffffff);
        color: var(--text, #0f172a);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        font-size: 0.85rem;
        text-align: left;
      }
      .stk-filter-trigger:hover {
        border-color: var(--primary, #059669);
      }
      .stk-filter-trigger.is-filtered {
        border-color: var(--primary, #059669);
        background: var(--primary-soft, #ecfdf5);
        font-weight: 600;
      }
      .stk-filter-trigger-text {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .stk-filter-caret {
        font-size: 0.68rem;
        color: var(--text-muted, #64748b);
        flex-shrink: 0;
      }
      .stk-filter-popover {
        position: fixed;
        z-index: 9999;
        background: var(--surface-card, #ffffff);
        border: 1px solid var(--border-color, #cbd5e1);
        border-radius: 10px;
        box-shadow: 0 14px 32px rgba(15, 23, 42, 0.18);
        padding: 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .stk-filter-search {
        width: 100%;
        padding: 7px 10px;
        border: 1.5px solid var(--primary, #059669);
        border-radius: 8px;
        font-size: 0.85rem;
        outline: none;
        background: var(--surface-card, #ffffff);
        color: var(--text, #0f172a);
        box-sizing: border-box;
      }
      .stk-filter-options {
        max-height: 220px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .stk-filter-option {
        width: 100%;
        border: none;
        background: transparent;
        padding: 7px 9px;
        border-radius: 7px;
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
        text-align: left;
        font-size: 0.85rem;
        color: var(--text, #0f172a);
        box-sizing: border-box;
      }
      .stk-filter-option:hover,
      .stk-filter-option.is-active {
        background: var(--surface-2, #f1f5f9);
      }
      .stk-filter-option.is-selected {
        background: var(--primary-soft, #ecfdf5);
        font-weight: 700;
      }
      .stk-filter-empty {
        padding: 8px;
        font-size: 0.8rem;
        color: var(--text-muted, #64748b);
        text-align: center;
      }

      @media (max-width: 860px) {
        .stk-filtros-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 720px) {
        .stk-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .stk-screen .toolbar .search,
        .stk-screen .toolbar .select,
        .stk-screen .toolbar .btn {
          width: 100%;
        }
        .stk-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .stk-filtros-grid {
          grid-template-columns: 1fr;
        }
        .stk-desktop-only { display: none; }
        .stk-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .stk-modal-card {
          max-width: 460px;
        }
        .stk-modal-desktop-table {
          display: none;
        }
        .stk-modal-mobile-cards {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
      }

      .stk-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .stk-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .stk-mini-title {
        font-weight: 600;
        font-size: 0.9rem;
      }
      .stk-mini-label {
        font-size: 0.7rem;
        color: var(--text-muted, #64748b);
      }
    `}</style>
  )
}

export default function StockScreen() {
  const { envId } = useEnvironment()
  const {
    user,
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    activeBranch,
    branchOptions = [],
    can,
  } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [sucursalesUsuario, setSucursalesUsuario] = useState([])
  const [search, setSearch] = useState('')
  const [presupuestoFilter, setPresupuestoFilter] = useState('all')
  const [tipoRolloFilter, setTipoRolloFilter] = useState('')
  const [telaFilter, setTelaFilter] = useState('')
  const [colorFilter, setColorFilter] = useState('')
  const [proveedorFilter, setProveedorFilter] = useState('')
  const [data, setData] = useState(null)
  const [detalleModal, setDetalleModal] = useState(null)
  const [abrirModalGrupo, setAbrirModalGrupo] = useState(null)
  const [prefijosModal, setPrefijosModal] = useState(null)

  const canView = can(MODULE_KEY, 'view')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null

  const branch = isSuperAdmin
    ? sucursalesUsuario.find((b) => String(b.id) === String(selectedBranchId)) || null
    : activeBranch || (branchOptions.length === 1 ? branchOptions[0] : null)
  const branchId = branch?.id ? String(branch.id) : ''
  const branchName = branch?.name || ''
  const actor = actorFromSession(user, company)

  const limpiarFiltrosExtra = () => {
    setSearch('')
    setPresupuestoFilter('all')
    setTipoRolloFilter('')
    setTelaFilter('')
    setColorFilter('')
    setProveedorFilter('')
  }

  const resolverMonedaCodigo = (grupo) => {
    const moneda = buscarPorId(data?.monedas || [], grupo?.monedaId)
    return moneda?.codigo || 'BOB'
  }

  const abrirDetalleGrupo = (grupo) => {
    const monCodigo = resolverMonedaCodigo(grupo)
    setDetalleModal({
      grupo,
      detalle: construirDetalleGrupoModal(
        grupo,
        monCodigo,
        data?.traspasos || [],
        data?.todosStockDocs || []
      ),
    })
  }

  const abrirPonerPrefijos = (grupo) => {
    const tipoTela = buscarPorId(data?.telas || [], grupo?.telaId)
    const color = buscarPorId(data?.colores || [], grupo?.colorId)
    setPrefijosModal({
      grupo: {
        ...grupo,
        colorHex: color?.hex || grupo?.colorHex || '#cbd5e1',
        codigoColorProveedor: grupo?.codigoColorProveedor || '',
      },
      tipoTela,
    })
  }

  const prepararAbrirRolloDesdeStock = (grupo) => {
    const cerradosDocs = (grupo?.documentos || []).filter(
      (d) => !d.esRolloAbierto && (Number(d.cantidadRollos) || 0) > 0
    )
    const abiertosDocs = (grupo?.documentos || []).filter((d) => d.esRolloAbierto)
    const rollosCerradosLista = []
    let idx = 0

    for (const docItem of cerradosDocs) {
      const cant = Math.max(1, Number(docItem.cantidadRollos) || 1)
      const met = resolverMetrajeRolloDoc(docItem) || 0
      const ref = [
        docItem.numeroRollo,
        docItem.pedidoCodigo,
        docItem.presupuestoCodigo || docItem.codigoEnvio,
      ]
        .filter(Boolean)
        .join(' · ')
      for (let u = 0; u < cant; u += 1) {
        idx += 1
        rollosCerradosLista.push({
          id: `${docItem.id}__${u + 1}`,
          stockDocId: docItem.id,
          indice: idx,
          etiqueta:
            cant === 1 && docItem.numeroRollo
              ? `${docItem.numeroRollo}${docItem.pedidoCodigo ? ` (${docItem.pedidoCodigo})` : ''}`
              : `Rollo #${idx}${docItem.pedidoCodigo ? ` (${docItem.pedidoCodigo})` : ''}`,
          referencia: ref || grupo.proveedorNombre || '',
          numeroRollo: docItem.numeroRollo || `Rollo #${idx}`,
          metraje: met,
          costoBase: extraerCostoBaseRegistro(docItem) ?? 0,
        })
      }
    }

    setAbrirModalGrupo({
      companyId,
      branchId,
      branchNombre: branchName,
      proveedorId: grupo.proveedorId,
      proveedorNombre: grupo.proveedorNombre,
      telaId: grupo.telaId,
      telaNombre: grupo.telaNombre,
      colorId: grupo.colorId,
      colorNombre: grupo.colorNombre,
      codigoColorProveedor: grupo.codigoColorProveedor || '',
      metraje: rollosCerradosLista[0]?.metraje || 50,
      rollosCerradosCount: grupo.rollosCerradosCount,
      rollosCerrados: rollosCerradosLista,
      rollosAbiertos: grupo.rollosAbiertosInv || [],
      rollosAbiertosStock: abiertosDocs,
    })
  }

  useEffect(() => {
    setSelectedBranchId('')
    limpiarFiltrosExtra()
    if (!companyId) {
      setSucursalesUsuario([])
      return
    }
    cargarSucursalesActivas(envId, companyId)
      .then((rows) => setSucursalesUsuario(rows))
      .catch(() => setSucursalesUsuario([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    limpiarFiltrosExtra()
  }, [branchId])

  useEffect(() => {
    setSelectedCompanyId('')
    setSelectedBranchId('')
    limpiarFiltrosExtra()
  }, [envId])

  const load = async () => {
    if (!companyId || !branchId) {
      setData(null)
      return
    }
    try {
      const [
        stockDocs,
        proveedores,
        telas,
        colores,
        monedas,
        presupuestos,
        sucursales,
        traspasos,
        inventarioSucursalDocs,
        provTelaColorDocs,
      ] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.stock, companyId),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
        listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
        cargarSucursalesActivas(envId, companyId),
        cargarTraspasosEmpresa(envId, companyId),
        listarInventarioSucursal(envId, companyId, branchId).catch(() => []),
        listarTextil(envId, TEXTIL_COLS.provTelaColor, companyId).catch(() => []),
      ])

      const todosStockDocs = (stockDocs || [])
        .filter((r) => r && !r.deleted && r.enabled !== false)
        .map((r) => {
          const ub = resolverUbicacionStock(r, sucursales)
          return {
            ...r,
            ubicacionId: ub.id,
            ubicacionNombre: ub.nombre,
            ubicacionTipo: ub.tipo,
          }
        })

      const grupos = agruparStockSucursal(
        stockDocs || [],
        sucursales,
        branchId,
        branchName,
        inventarioSucursalDocs,
        provTelaColorDocs
      )

      setData({
        grupos,
        proveedores,
        telas,
        colores,
        monedas,
        presupuestos,
        sucursales,
        traspasos,
        todosStockDocs,
        provTelaColor: provTelaColorDocs,
      })
    } catch {
      setData({
        grupos: [],
        proveedores: [],
        telas: [],
        colores: [],
        monedas: [],
        presupuestos: [],
        sucursales: [],
        traspasos: [],
        todosStockDocs: [],
        provTelaColor: [],
      })
      toast.error('No se pudo cargar el stock actual de la sucursal.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId, branchName])

  const opcionesTipoRollo = useMemo(
    () => [
      { value: 'cerrado', label: 'Rollos cerrados', sublabel: 'Sellados' },
      { value: 'abierto', label: 'Rollos abiertos', sublabel: 'Por metrear' },
    ],
    []
  )

  const opcionesTelas = useMemo(() => {
    const mapa = new Map()
    for (const t of data?.telas || []) {
      if (t?.id != null && t?.nombre) {
        mapa.set(String(t.id), { value: String(t.id), label: t.nombre, sublabel: t.codigo || '' })
      }
    }
    for (const g of data?.grupos || []) {
      const id = String(g?.telaId ?? '').trim()
      const nombre = String(g?.telaNombre ?? '').trim()
      if (id && nombre && !mapa.has(id)) {
        mapa.set(id, { value: id, label: nombre, sublabel: '' })
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.label.localeCompare(b.label, 'es'))
  }, [data])

  const opcionesColores = useMemo(() => {
    const mapa = new Map()
    for (const c of data?.colores || []) {
      if (c?.id != null && c?.nombre) {
        mapa.set(String(c.id), {
          value: String(c.id),
          label: c.nombre,
          sublabel: c.codigo || '',
          hex: c.hex || '#cbd5e1',
        })
      }
    }
    for (const g of data?.grupos || []) {
      const id = String(g?.colorId ?? '').trim()
      const nombre = String(g?.colorNombre ?? '').trim()
      if (id && nombre && !mapa.has(id)) {
        mapa.set(id, { value: id, label: nombre, sublabel: '', hex: g?.colorHex || '#cbd5e1' })
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.label.localeCompare(b.label, 'es'))
  }, [data])

  const opcionesProveedores = useMemo(() => {
    const mapa = new Map()
    for (const p of data?.proveedores || []) {
      if (p?.id != null && p?.nombre) {
        mapa.set(String(p.id), { value: String(p.id), label: p.nombre, sublabel: p.codigo || '' })
      }
    }
    for (const g of data?.grupos || []) {
      const id = String(g?.proveedorId ?? '').trim()
      const nombre = String(g?.proveedorNombre ?? '').trim()
      if (id && nombre && !mapa.has(id)) {
        mapa.set(id, { value: id, label: nombre, sublabel: '' })
      }
    }
    return Array.from(mapa.values()).sort((a, b) => a.label.localeCompare(b.label, 'es'))
  }, [data])

  const filtered = useMemo(() => {
    if (!data) return null
    let list = [...data.grupos]
    const q = search.trim().toLowerCase()

    if (tipoRolloFilter === 'cerrado') {
      list = list.filter((g) => g.rollosCerradosCount > 0)
    } else if (tipoRolloFilter === 'abierto') {
      list = list.filter((g) => g.rollosAbiertosCount > 0)
    }

    if (q) {
      list = list.filter((g) => {
        const camposGrupo = [
          g.ubicacionNombre,
          g.proveedorNombre,
          g.telaNombre,
          g.colorNombre,
          g.codigoColorProveedor,
          g.origenesTexto,
        ].some((v) => String(v || '').toLowerCase().includes(q))
        if (camposGrupo) return true
        return (g.documentos || []).some((d) =>
          String(d?.codigoTienda || '')
            .toLowerCase()
            .includes(q)
        )
      })
    }

    if (presupuestoFilter === 'none') {
      list = list.filter((g) => g.documentos.some((d) => !d.presupuestoId))
    } else if (presupuestoFilter !== 'all') {
      list = list.filter((g) => g.presupuestoIds.has(String(presupuestoFilter)))
    }

    if (telaFilter) {
      const telaObj = buscarPorId(data.telas, telaFilter)
      list = list.filter(
        (g) =>
          String(g?.telaId ?? '') === String(telaFilter) ||
          (telaObj?.nombre && normalizarTexto(g?.telaNombre) === normalizarTexto(telaObj.nombre))
      )
    }

    if (colorFilter) {
      const colorObj = buscarPorId(data.colores, colorFilter)
      list = list.filter(
        (g) =>
          String(g?.colorId ?? '') === String(colorFilter) ||
          (colorObj?.nombre && normalizarTexto(g?.colorNombre) === normalizarTexto(colorObj.nombre))
      )
    }

    if (proveedorFilter) {
      const provObj = buscarPorId(data.proveedores, proveedorFilter)
      list = list.filter(
        (g) =>
          String(g?.proveedorId ?? '') === String(proveedorFilter) ||
          (provObj?.nombre && normalizarTexto(g?.proveedorNombre) === normalizarTexto(provObj.nombre))
      )
    }

    list.sort(
      (a, b) =>
        String(a.telaNombre || '').localeCompare(String(b.telaNombre || ''), 'es') ||
        String(a.colorNombre || '').localeCompare(String(b.colorNombre || ''), 'es')
    )
    return list
  }, [data, search, presupuestoFilter, tipoRolloFilter, telaFilter, colorFilter, proveedorFilter])

  const filtersActive = Boolean(
    search.trim() ||
      presupuestoFilter !== 'all' ||
      tipoRolloFilter ||
      telaFilter ||
      colorFilter ||
      proveedorFilter
  )

  if (!companyId) {
    return (
      <div className="stk-screen">
        <StockResponsivoStyles />
        <PageHeader
          icon="warehouse"
          title="Stock actual"
          description="Rollos en inventario de la sucursal."
        />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <EmptyState
          icon="warehouse"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo stock actual desea consultar.'
              : 'Active una empresa en la barra de contexto para consultar su stock actual.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="stk-screen">
        <StockResponsivoStyles />
        <PageHeader
          icon="warehouse"
          title="Stock actual"
          description="Rollos en inventario de la sucursal."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar el stock actual del módulo textil. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  if (!branchId) {
    return (
      <div className="stk-screen">
        <StockResponsivoStyles />
        <PageHeader
          icon="warehouse"
          title="Stock actual"
          description="Rollos en inventario de la sucursal."
        />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              aria-label="Seleccionar sucursal"
            >
              <option value="">Seleccione una sucursal…</option>
              {sucursalesUsuario.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <EmptyState
          icon="store"
          title={isSuperAdmin ? 'Seleccione una sucursal' : 'Sin sucursal activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la sucursal cuyo stock actual desea consultar.'
              : 'Active una sucursal en la barra de contexto para ver el stock actual de su sucursal.'
          }
        />
      </div>
    )
  }

  return (
    <div className="stk-screen">
      <StockResponsivoStyles />
      <ModalDetalleRollos
        detalle={detalleModal?.detalle || null}
        grupo={detalleModal?.grupo || null}
        onClose={() => setDetalleModal(null)}
      />

      {abrirModalGrupo ? (
        <AbrirRolloModal
          open
          envId={envId}
          modo="abrir"
          producto={abrirModalGrupo}
          actor={actor}
          onClose={() => setAbrirModalGrupo(null)}
          onDone={() => {
            setAbrirModalGrupo(null)
            load()
          }}
        />
      ) : null}

      {prefijosModal ? (
        <PonerPrefijosModal
          open
          envId={envId}
          companyId={companyId}
          grupo={prefijosModal.grupo}
          tipoTela={prefijosModal.tipoTela}
          actor={actor}
          onClose={() => setPrefijosModal(null)}
          onDone={() => {
            setPrefijosModal(null)
            load()
          }}
        />
      ) : null}

      <PageHeader
        icon="warehouse"
        title={`Stock actual · ${branchName}`}
        description={`Stock de ${branchName} desde Stock actual (rollos cerrados y rollos abiertos).`}
      />

      <div className="toolbar">
        {isSuperAdmin ? (
          <select
            className="select"
            value={selectedCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            aria-label="Seleccionar empresa"
          >
            <option value="">Seleccione una empresa…</option>
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}

        {isSuperAdmin ? (
          <select
            className="select"
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Seleccionar sucursal"
          >
            <option value="">Seleccione una sucursal…</option>
            {sucursalesUsuario.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : null}

        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar por proveedor, tela, color o código…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar en stock actual"
          />
        </div>

        <select
          className="select"
          value={presupuestoFilter}
          onChange={(e) => setPresupuestoFilter(e.target.value)}
          aria-label="Filtrar por presupuesto"
        >
          <option value="all">Todos los presupuestos</option>
          <option value="none">Sin presupuesto (entrada directa / traspaso)</option>
          {(data?.presupuestos || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.codigo || p.id}
            </option>
          ))}
        </select>

        <span className="list-count">{filtered ? `${filtered.length} registro(s)` : ''}</span>
      </div>

      <div className="stk-filtros-grid" aria-label="Filtros buscables de stock actual">
        <FiltroBuscableSelect
          value={tipoRolloFilter}
          onChange={setTipoRolloFilter}
          options={opcionesTipoRollo}
          placeholder="Tipo de rollo (Cerrado / Abierto)"
          searchPlaceholder="Buscar tipo de rollo…"
          ariaLabel="Filtrar por tipo de rollo"
          allOptionLabel="Todos los rollos (cerrados y abiertos)"
        />

        <FiltroBuscableSelect
          value={telaFilter}
          onChange={setTelaFilter}
          options={opcionesTelas}
          placeholder="Tipo de tela"
          searchPlaceholder="Buscar tipo de tela…"
          ariaLabel="Filtrar por tipo de tela"
          allOptionLabel="Todos los tipos de tela"
        />

        <FiltroBuscableSelect
          value={colorFilter}
          onChange={setColorFilter}
          options={opcionesColores}
          placeholder="Color"
          searchPlaceholder="Buscar color…"
          ariaLabel="Filtrar por color"
          allOptionLabel="Todos los colores"
        />

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <FiltroBuscableSelect
              value={proveedorFilter}
              onChange={setProveedorFilter}
              options={opcionesProveedores}
              placeholder="Empresa proveedora"
              searchPlaceholder="Buscar empresa proveedora…"
              ariaLabel="Filtrar por empresa proveedora"
              allOptionLabel="Todas las proveedoras"
            />
          </div>
          {filtersActive ? (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={limpiarFiltrosExtra}
              title="Limpiar filtros"
              aria-label="Limpiar filtros"
            >
              <Icon name="x" size={14} />
            </button>
          ) : null}
        </div>
      </div>

      {/* VISTA WEB: TABLA AGRUPADA POR SUCURSAL ACTIVA */}
      <div className="table-wrap stk-desktop-only">
        <div className="table-scroll">
          <table className="table" aria-label="Stock actual">
            <thead>
              <tr>
                <th>Sucursal</th>
                <th>Proveedor / Tela</th>
                <th>Color</th>
                <th>Rollos (Cerrados / Abiertos)</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {!filtered ? (
                <tr>
                  <td colSpan={5}>
                    <TableLoading />
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon="warehouse"
                      title={
                        filtersActive
                          ? 'Sin resultados en esta sucursal'
                          : `Sin rollos en Stock actual para ${branchName}`
                      }
                      description={
                        filtersActive
                          ? 'Ajuste la búsqueda o los filtros de tipo de rollo, tela, color o empresa proveedora.'
                          : `Los rollos de ${branchName} ingresan a Stock actual al recibir un traspaso o registrar entrada.`
                      }
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((g) => {
                  const color = buscarPorId(data.colores, g.colorId)
                  const sinPrefijoCount = Number(g.rollosSinPrefijoCount) || 0
                  const tieneSinPrefijo = sinPrefijoCount > 0
                  return (
                    <tr
                      key={g.id}
                      className={tieneSinPrefijo ? 'stk-row-sin-prefijo' : undefined}
                    >
                      <td>
                        <span className="cell-main">
                          <Icon
                            name="store"
                            size={13}
                            style={{ marginRight: 4, verticalAlign: '-2px' }}
                          />
                          {g.ubicacionNombre}
                        </span>
                      </td>
                      <td>
                        <div className="cell-main">{g.telaNombre || '—'}</div>
                        <div className="cell-sub">{g.proveedorNombre || '—'}</div>
                      </td>
                      <td>
                        <ColorConCodigoDebajo
                          nombre={g.colorNombre}
                          codigo={g.codigoColorProveedor}
                          hex={color?.hex || g.colorHex || 'transparent'}
                        />
                      </td>
                      <td>
                        <div className="stk-rollos-resumen">
                          <strong>{g.totalRollos} rollo(s) total</strong>
                          <div className="stk-rollos-badges">
                            <span className="badge badge-soft">
                              {g.rollosCerradosCount} cerrado(s)
                            </span>
                            <span className="badge badge-warning">
                              {g.rollosAbiertosCount} abierto(s)
                              {g.metrosAbiertosTotal > 0
                                ? ` · ${formatear5Decimales(g.metrosAbiertosTotal)} m`
                                : ''}
                            </span>
                          </div>
                          {tieneSinPrefijo ? (
                            <span className="stk-sin-prefijo-aviso">
                              {sinPrefijoCount} rollo(s) sin prefijo
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <div className="stk-acciones-celda">
                          {g.rollosCerradosCount > 0 ? (
                            <button
                              type="button"
                              className={`stk-btn-prefijos ${tieneSinPrefijo ? 'is-alerta' : 'is-ok'}`}
                              onClick={() => abrirPonerPrefijos(g)}
                              title="Asignar / corregir códigos únicos de tienda de los rollos"
                            >
                              <Icon name="tag" size={13} />
                              <span>Poner prefijos</span>
                            </button>
                          ) : null}
                          {g.rollosCerradosCount > 0 ? (
                            <button
                              type="button"
                              className="stk-btn-abrir"
                              onClick={() => prepararAbrirRolloDesdeStock(g)}
                            >
                              <Icon name="layers" size={13} />
                              <span>Abrir rollo</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="stk-btn-detalle"
                            onClick={() => abrirDetalleGrupo(g)}
                          >
                            <Icon name="eye" size={13} />
                            <span>Detalle</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* VISTA CELULAR / ANDROID: CARDS AGRUPADAS */}
      <div className="stk-mobile-only" aria-label="Stock actual">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="warehouse"
            title={
              filtersActive
                ? 'Sin resultados en esta sucursal'
                : `Sin rollos en Stock actual para ${branchName}`
            }
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros de tipo de rollo, tela, color o empresa proveedora.'
                : `Los rollos de ${branchName} ingresan a Stock actual al recibir un traspaso o registrar entrada.`
            }
          />
        ) : (
          filtered.map((g) => {
            const color = buscarPorId(data.colores, g.colorId)
            const sinPrefijoCount = Number(g.rollosSinPrefijoCount) || 0
            const tieneSinPrefijo = sinPrefijoCount > 0
            return (
              <div
                key={g.id}
                className={`stk-mini-card${tieneSinPrefijo ? ' stk-card-sin-prefijo' : ''}`}
              >
                <div className="stk-mini-top">
                  <span className="badge badge-soft">
                    <Icon name="store" size={12} style={{ marginRight: 3 }} />
                    {g.ubicacionNombre}
                  </span>
                  <div className="stk-acciones-celda">
                    {g.rollosCerradosCount > 0 ? (
                      <button
                        type="button"
                        className={`stk-btn-prefijos ${tieneSinPrefijo ? 'is-alerta' : 'is-ok'}`}
                        onClick={() => abrirPonerPrefijos(g)}
                        title="Asignar / corregir códigos únicos de tienda"
                      >
                        <Icon name="tag" size={13} />
                        <span>Prefijos</span>
                      </button>
                    ) : null}
                    {g.rollosCerradosCount > 0 ? (
                      <button
                        type="button"
                        className="stk-btn-abrir"
                        onClick={() => prepararAbrirRolloDesdeStock(g)}
                      >
                        <Icon name="layers" size={13} />
                        <span>Abrir</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="stk-btn-detalle"
                      onClick={() => abrirDetalleGrupo(g)}
                    >
                      <Icon name="eye" size={13} />
                      <span>Detalle</span>
                    </button>
                  </div>
                </div>

                <div className="stk-mini-title">
                  {g.telaNombre || '—'} · {g.proveedorNombre || '—'}
                </div>

                <div className="stk-mini-top">
                  <ColorConCodigoDebajo
                    nombre={g.colorNombre}
                    codigo={g.codigoColorProveedor}
                    hex={color?.hex || g.colorHex || 'transparent'}
                  />
                  <strong style={{ fontSize: '0.82rem' }}>{g.totalRollos} rollo(s)</strong>
                </div>

                <div className="stk-rollos-badges">
                  <span className="badge badge-soft">{g.rollosCerradosCount} cerrado(s)</span>
                  <span className="badge badge-warning">
                    {g.rollosAbiertosCount} abierto(s)
                    {g.metrosAbiertosTotal > 0
                      ? ` · ${formatear5Decimales(g.metrosAbiertosTotal)} m`
                      : ''}
                  </span>
                </div>

                {tieneSinPrefijo ? (
                  <span className="stk-sin-prefijo-aviso">
                    {sinPrefijoCount} rollo(s) sin prefijo
                  </span>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}