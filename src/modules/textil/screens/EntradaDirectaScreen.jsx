// ============================================================================
// PANTALLA: TEXTIL → PEDIDO → ENTRADA DIRECTA (Bolivia)
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import ResponsableField from '../../../shared/components/textil/ResponsableField'
import {
  TEXTIL_COLS,
  listarTextil,
  crearTextil,
  editarTextil,
  eliminarTextil,
  listarUsuariosDeEmpresa,
  siguienteCodigoEntradaDirecta,
  obtenerRelacionPTV,
  normalizarInstancias,
  obtenerColumnasDinamicas,
  registrarHistorial,
  actorFromSession,
  normalizeResponsable,
  responsableNombre,
  redondearMax5,
  formatear5Decimales,
  hoyISO,
  uidAleatorio,
  diferenciasEntre,
  normalizarPrefijoTela,
  numerosUsadosCodigoTienda,
  analizarNumeroCodigoTienda,
} from '../../../shared/services/textilService'
import { createDoc, listWhere } from '../../../shared/services/firestoreService'
import {
  inventarioId,
  asegurarInventario,
  auditarRollo,
} from '../../../shared/services/ventas/inventarioService'

const MODULE_KEY = 'textil_entrada_directa'
const TITULO_GRUPO_DEFAULT = 'Detalle de rollos / colores'
const CAMPOS_AUDITABLES = [
  'proveedorId',
  'telaId',
  'responsable',
  'sucursalDestino',
  'destinoUbicacion',
  'fechaEstado',
  'monedaId',
  'estado',
  'gruposDirectos',
]

const clonar = (obj) => JSON.parse(JSON.stringify(obj))

const buscarPorId = (lista, id) => {
  const target = String(id ?? '').trim()
  if (!target || !Array.isArray(lista)) return null
  return lista.find((item) => String(item.id ?? '') === target) || null
}

function normalizarTexto(val) {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function obtenerTextoRolActivo(activeRoleRef) {
  if (!activeRoleRef) return ''
  if (typeof activeRoleRef === 'string') return normalizarTexto(activeRoleRef)
  return [
    activeRoleRef.code,
    activeRoleRef.key,
    activeRoleRef.id,
    activeRoleRef.label,
    activeRoleRef.name,
    activeRoleRef.roleName,
    activeRoleRef.roleCode,
  ]
    .map(normalizarTexto)
    .filter(Boolean)
    .join(' ')
}

function obtenerTextoRolSecundario(role) {
  if (!role) return ''
  if (typeof role === 'string') return normalizarTexto(role)
  return [role.code, role.key, role.id, role.name, role.label, role.roleName]
    .map(normalizarTexto)
    .filter(Boolean)
    .join(' ')
}

function esAdminOSuperadmin({ isSuperAdmin, role, activeRoleRef }) {
  if (isSuperAdmin) return true
  const textoActivo = obtenerTextoRolActivo(activeRoleRef)
  const textoSec = obtenerTextoRolSecundario(role)
  const combinado = `${textoActivo} ${textoSec}`.trim()
  if (!combinado) return false

  const adminEnActivo =
    combinado.includes('superadmin') ||
    combinado.includes('role_superadmin') ||
    combinado.includes('superadministrador') ||
    combinado.includes('role_admin') ||
    /\badmin\b/.test(combinado) ||
    combinado.includes('administrador')

  if (textoActivo) {
    return (
      textoActivo.includes('superadmin') ||
      textoActivo.includes('role_superadmin') ||
      textoActivo.includes('superadministrador') ||
      textoActivo.includes('role_admin') ||
      /\badmin\b/.test(textoActivo) ||
      textoActivo.includes('administrador')
    )
  }

  return adminEnActivo
}

function esRolConsulta({ isSuperAdmin, role, activeRoleRef }) {
  if (isSuperAdmin) return false

  const textoActivo = obtenerTextoRolActivo(activeRoleRef)
  if (textoActivo) {
    if (
      textoActivo.includes('superadmin') ||
      textoActivo.includes('role_superadmin') ||
      textoActivo.includes('superadministrador') ||
      textoActivo.includes('role_admin') ||
      /\badmin\b/.test(textoActivo) ||
      textoActivo.includes('administrador')
    ) {
      return false
    }
    return (
      textoActivo.includes('consulta') ||
      textoActivo.includes('consult') ||
      textoActivo.includes('role_consult') ||
      textoActivo.includes('readonly') ||
      textoActivo.includes('solo lectura')
    )
  }

  const textoSec = obtenerTextoRolSecundario(role)
  if (!textoSec) return false
  return (
    textoSec.includes('consulta') ||
    textoSec.includes('consult') ||
    textoSec.includes('role_consult') ||
    textoSec.includes('readonly') ||
    textoSec.includes('solo lectura')
  )
}

function esRolResponsableSucursal({ isSuperAdmin, role, activeRoleRef }) {
  if (esAdminOSuperadmin({ isSuperAdmin, role, activeRoleRef })) return false
  if (esRolConsulta({ isSuperAdmin, role, activeRoleRef })) return false

  const textoActivo = obtenerTextoRolActivo(activeRoleRef)
  if (textoActivo) {
    return (
      textoActivo.includes('branch_manager') ||
      textoActivo.includes('role_branch_manager') ||
      textoActivo.includes('responsable de sucursal') ||
      textoActivo.includes('encargado de sucursal') ||
      textoActivo.includes('jefe de sucursal') ||
      textoActivo.includes('responsable')
    )
  }

  const textoSec = obtenerTextoRolSecundario(role)
  if (!textoSec) return false
  return (
    textoSec.includes('branch_manager') ||
    textoSec.includes('role_branch_manager') ||
    textoSec.includes('responsable de sucursal') ||
    textoSec.includes('encargado de sucursal') ||
    textoSec.includes('jefe de sucursal')
  )
}

function puedeEditarOProcesarEntrada(
  ped,
  { isSuperAdmin, role, activeRoleRef, canEditPerm, esResponsableSucursal }
) {
  if (String(ped?.estado || '').trim() === 'Finalizado') return false
  if (esAdminOSuperadmin({ isSuperAdmin, role, activeRoleRef })) return true
  if (esRolConsulta({ isSuperAdmin, role, activeRoleRef })) return false
  const estadoActual = String(ped?.estado || 'Borrador').trim()
  if (esResponsableSucursal && estadoActual === 'Borrador') {
    return true
  }
  return Boolean(canEditPerm)
}

function esCreadorEntrada(ped, user, actor) {
  const creador = ped?.creadoPor || {}
  const creadorIds = [creador.usuarioId, creador.uid, creador.id]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)

  const idsSesion = [
    user?.uid,
    user?.id,
    user?.userId,
    user?.idUsuario,
    actor?.usuarioId,
    actor?.uid,
    actor?.id,
    actor?.userId,
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)

  if (creadorIds.length > 0 && idsSesion.length > 0) {
    if (creadorIds.some((cid) => idsSesion.includes(cid))) {
      return true
    }
  }

  const creadorEmail = normalizarTexto(creador.email)
  const emailsSesion = [user?.email, actor?.email].map(normalizarTexto).filter(Boolean)
  if (creadorEmail && emailsSesion.includes(creadorEmail)) {
    return true
  }

  const creadorNombre = normalizarTexto(creador.nombre)
  const nombresSesion = [
    user?.fullName,
    user?.displayName,
    user?.username,
    user?.name,
    user?.nombre,
    user?.email,
    actor?.nombre,
    actor?.usuarioNombre,
    actor?.usuarioUsername,
  ]
    .map(normalizarTexto)
    .filter(Boolean)

  return Boolean(creadorNombre && nombresSesion.includes(creadorNombre))
}

function puedeEliminarEntrada(ped, { isSuperAdmin, role, activeRoleRef, user, actor }) {
  if (!ped) return false
  const estadoActual = String(ped.estado || 'Borrador').trim()
  if (estadoActual !== 'Borrador') return false

  if (esAdminOSuperadmin({ isSuperAdmin, role, activeRoleRef })) {
    return true
  }

  if (esRolConsulta({ isSuperAdmin, role, activeRoleRef })) {
    return false
  }

  return esCreadorEntrada(ped, user, actor)
}

function obtenerSucursalSeleccionada(activeBranch, branchOptions) {
  if (
    activeBranch &&
    (activeBranch.id || activeBranch.branchId || activeBranch.name || activeBranch.nombre)
  ) {
    return activeBranch
  }
  if (Array.isArray(branchOptions) && branchOptions.length === 1) {
    return branchOptions[0]
  }
  return null
}

function coincideSucursalDestino(registro, sucursalSeleccionada, catalogos = {}) {
  if (!sucursalSeleccionada) return true

  const selId = String(sucursalSeleccionada.id ?? sucursalSeleccionada.branchId ?? '').trim()
  const selNombre = normalizarTexto(sucursalSeleccionada.name ?? sucursalSeleccionada.nombre)

  const sucursalResuelta = resolverSucursalDestino(registro, catalogos)
  const regId = String(
    sucursalResuelta?.id ??
      registro?.destinoUbicacion?.rawId ??
      registro?.destinoUbicacion?.id ??
      registro?.destinoUbicacionId ??
      registro?.destinoId ??
      ''
  ).trim()

  const regNombre = normalizarTexto(
    sucursalResuelta?.nombre ??
      registro?.destinoUbicacion?.nombre ??
      registro?.sucursalDestino ??
      registro?.destinoNombre ??
      ''
  )

  if (selId && regId && selId === regId) return true
  if (selNombre && regNombre && selNombre === regNombre) return true

  return false
}

function filtrarSucursalesPorSucursalSeleccionada(
  ubicaciones = [],
  { activeBranch, branchOptions, initialSucursalId = '', initialSucursalNombre = '' }
) {
  const lista = Array.isArray(ubicaciones) ? ubicaciones : []
  const hab = obtenerSucursalSeleccionada(activeBranch, branchOptions)

  if (!hab) {
    return lista
  }

  const habId = String(hab?.id ?? hab?.branchId ?? '').trim()
  const habNombre = normalizarTexto(hab?.name ?? hab?.nombre)

  const initId = String(initialSucursalId || '').trim()
  const initNombre = normalizarTexto(initialSucursalNombre)

  const permitidas = lista.filter((s) => {
    const sId = String(s.id ?? '').trim()
    const sNombre = normalizarTexto(s.nombre ?? s.name)

    const coincideHabilitada =
      (habId && sId === habId) || (habNombre && sNombre === habNombre)

    const coincideInicial =
      (initId && sId === initId) || (initNombre && sNombre === initNombre)

    return coincideHabilitada || coincideInicial
  })

  if (permitidas.length > 0) {
    return permitidas
  }

  if (hab && (hab.name || hab.nombre)) {
    const nombre = String(hab.name || hab.nombre).trim()
    const id = String(hab.id ?? hab.branchId ?? nombre).trim()
    return [
      {
        ...hab,
        id,
        rawId: id,
        col: 'branches',
        tipo: 'branch',
        tipoLabel: 'Sucursal',
        nombre,
        etiqueta: nombre,
      },
    ]
  }

  return []
}

function obtenerColoresHabilitadosParaTela(
  coloresCatalogo,
  relacionesColor,
  proveedorId,
  telaId
) {
  const baseHabilitados = (coloresCatalogo || []).filter(
    (c) => c && !c.deleted && c.enabled !== false
  )
  const provClean = String(proveedorId ?? '').trim()
  const telaClean = String(telaId ?? '').trim()

  if (!provClean || !telaClean) {
    return baseHabilitados
  }

  const relsFiltradas = (relacionesColor || []).filter(
    (r) =>
      r &&
      !r.deleted &&
      r.enabled !== false &&
      String(r.proveedorId ?? '').trim() === provClean &&
      String(r.telaId ?? '').trim() === telaClean
  )

  if (relsFiltradas.length === 0) {
    return []
  }

  const codigoPorColorId = new Map()
  for (const rel of relsFiltradas) {
    const cid = String(rel.colorId ?? '').trim()
    if (cid && !codigoPorColorId.has(cid)) {
      codigoPorColorId.set(cid, rel.codigoProveedor || '')
    }
  }

  return baseHabilitados
    .filter((c) => codigoPorColorId.has(String(c.id)))
    .map((c) => ({
      ...c,
      codigoProveedor: codigoPorColorId.get(String(c.id)) || '',
    }))
    .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'))
}

function construirLineasResumenRollos(grupos, coloresCatalogo) {
  const mapa = new Map()
  for (const grp of grupos || []) {
    for (const rol of grp.rollos || []) {
      const cant = Number(rol.cantidad || 0)
      if (cant <= 0) continue
      const met = redondearMax5(Number(rol.metraje || 0))
      const colorId = String(rol.colorId ?? '').trim()
      const col = buscarPorId(coloresCatalogo, colorId)
      const colorNombre = col?.nombre || (colorId ? colorId : 'Sin color')
      const key = `${colorId}__${met}`
      if (!mapa.has(key)) {
        mapa.set(key, {
          key,
          colorNombre,
          metraje: met,
          cantidad: 0,
        })
      }
      mapa.get(key).cantidad += cant
    }
  }

  return Array.from(mapa.values()).map((item) => {
    const labelRollo = item.cantidad === 1 ? 'rollo' : 'rollos'
    const labelMetro = item.metraje === 1 ? 'metro' : 'metros'
    const metTexto = formatear5Decimales(item.metraje)
    return `${item.cantidad} ${labelRollo} color ${item.colorNombre.toLowerCase()} de ${metTexto} ${labelMetro}`
  })
}

function resolverUsuarioGerente(usuarios, user, actor) {
  const lista = Array.isArray(usuarios) ? usuarios : []

  const uidSesion = String(
    user?.id ??
      user?.uid ??
      user?.userId ??
      user?.idUsuario ??
      actor?.usuarioId ??
      actor?.uid ??
      actor?.id ??
      ''
  ).trim()
  const emailSesion = normalizarTexto(user?.email ?? actor?.email)

  const usuarioEnLista = lista.find((u) => {
    const uId = String(u?.id ?? u?.usuarioId ?? u?.uid ?? '').trim()
    const uEmail = normalizarTexto(u?.email)
    if (uidSesion && uId && uidSesion === uId) return true
    if (emailSesion && uEmail && emailSesion === uEmail) return true
    return false
  })

  const candidatosNombre = [
    usuarioEnLista?.nombre,
    usuarioEnLista?.name,
    usuarioEnLista?.displayName,
    user?.nombre,
    user?.name,
    user?.displayName,
    actor?.nombre,
    actor?.usuarioNombre,
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v && !v.toLowerCase().startsWith('usuario actual'))

  const nombreReal = candidatosNombre[0] || user?.email || 'Usuario'
  const idReal = usuarioEnLista?.id ?? usuarioEnLista?.usuarioId ?? (uidSesion || null)

  return {
    usuarioId: idReal,
    nombre: nombreReal,
    email: user?.email || actor?.email || '',
  }
}

async function listarSucursalesDisponibles(envId, companyId) {
  const docs = await listWhere(envId, 'branches', [['companyId', '=', companyId]])
  return (docs || [])
    .filter((b) => !b.deleted && b.enabled !== false)
    .map((b) => {
      const nombre = String(b.name || b.nombre || '').trim()
      return {
        ...b,
        id: String(b.id),
        rawId: String(b.id),
        col: 'branches',
        tipo: 'branch',
        tipoLabel: 'Sucursal',
        nombre,
        etiqueta: nombre,
      }
    })
    .filter((b) => Boolean(b.nombre))
    .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
}

function esMonedaBolivianos(monedaId, monedas) {
  const mon = buscarPorId(monedas, monedaId)
  if (!mon) return true
  const txt = `${mon.codigo || ''} ${mon.nombre || ''}`.toLowerCase()
  return txt.includes('bob') || txt.includes('bs') || txt.includes('boliviano')
}

function obtenerMonedaBobId(monedas) {
  const lista = Array.isArray(monedas) ? monedas : []
  const bob = lista.find(
    (m) =>
      String(m.codigo || '').toUpperCase().includes('BOB') ||
      String(m.codigo || '').toUpperCase().includes('BS') ||
      String(m.nombre || '').toLowerCase().includes('boliviano')
  )
  return bob?.id ?? lista[0]?.id ?? null
}

function obtenerGeneralesRelacion(rel) {
  return normalizarInstancias(rel?.instanciasVariables || [])
    .filter((i) => i.esGeneral)
    .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999))
}

function obtenerOrdenablesRelacion(rel) {
  return obtenerColumnasDinamicas(rel || {}, false)
}

function obtenerPrecioMetroSugeridoRelacion(rel, variablesGenerales = {}) {
  if (!rel) return null
  if (rel.modalidadPrecio === 'unico') {
    const pu = rel.precioUnico || {}
    return Number(pu.precio) || 0
  }
  const generales = obtenerGeneralesRelacion(rel)
  const combinacionesActivas = (rel.combinacionesPrecios || []).filter((c) => c.activa !== false)

  if (generales.length > 0) {
    const clave = generales
      .map((g) => `${g.instanciaId}:${String(variablesGenerales[g.instanciaId] ?? '').trim()}`)
      .join('|')
    const match = combinacionesActivas.find((c) => String(c.clave) === clave)
    if (match && Number(match.precio) > 0) {
      return Number(match.precio) || 0
    }
  }

  if (combinacionesActivas.length > 0) {
    const primeraConPrecio =
      combinacionesActivas.find((c) => Number(c.precio) > 0) || combinacionesActivas[0]
    if (primeraConPrecio && Number(primeraConPrecio.precio) > 0) {
      return Number(primeraConPrecio.precio) || 0
    }
  }

  if (rel.precioUnico && Number(rel.precioUnico.precio) > 0) {
    return Number(rel.precioUnico.precio) || 0
  }

  return null
}

function calcularPrecioRolloDesdeMetro(
  precioMetroSugerido,
  unidadCobro,
  metrajeRollo,
  metrajeReferencia
) {
  const baseMetro = Number(precioMetroSugerido)
  if (!Number.isFinite(baseMetro) || baseMetro <= 0) return 0
  if (unidadCobro === 'rollo') {
    const metrosBase =
      Number(metrajeRollo) > 0 ? Number(metrajeRollo) : Number(metrajeReferencia) || 0
    return metrosBase > 0 ? redondearMax5(baseMetro * metrosBase) : redondearMax5(baseMetro)
  }
  return redondearMax5(baseMetro)
}

function calcularPrecioMetroEquivalente(rol, unidadCobro = 'metro') {
  if (unidadCobro !== 'rollo') return null
  const precioRollo = Number(rol?.precio || 0)
  const metraje = Number(rol?.metraje || 0)
  if (
    !Number.isFinite(precioRollo) ||
    precioRollo <= 0 ||
    !Number.isFinite(metraje) ||
    metraje <= 0
  ) {
    return null
  }
  return redondearMax5(precioRollo / metraje)
}

function subtotalRollo(rol, unidadCobro = 'metro') {
  const cant = Number(rol.cantidad || 0)
  const met = Number(rol.metraje || 0)
  const prec = Number(rol.precio || 0)
  return redondearMax5(unidadCobro === 'rollo' ? cant * prec : cant * met * prec)
}

function totalEntrada(ped) {
  return redondearMax5(
    (ped.gruposDirectos || []).reduce(
      (acc, g) =>
        acc +
        (g.rollos || []).reduce((a, r) => a + subtotalRollo(r, g.unidadCobro || 'metro'), 0),
      0
    )
  )
}

function resumenCantidadesEntrada(ped) {
  const rollos = (ped.gruposDirectos || []).flatMap((g) => g.rollos || [])
  const totalRollos = rollos.reduce((acc, r) => acc + Number(r.cantidad || 0), 0)
  const totalMetros = redondearMax5(
    rollos.reduce((acc, r) => acc + Number(r.cantidad || 0) * Number(r.metraje || 0), 0)
  )
  return { totalRollos, totalMetros }
}

function crearRolloBase(colorId = '', metrajeDefault = 0, precioDefault = 0, ordenables = []) {
  const varsObj = {}
  for (const o of ordenables) {
    const primero = (o.valores || []).find((v) => String(v.valor || '').trim() !== '')
    varsObj[o.instanciaId] = primero ? String(primero.valor) : ''
  }
  return {
    id: uidAleatorio('rol'),
    colorId: colorId || '',
    cantidad: 1,
    metraje: Number(metrajeDefault) || 0,
    precio: Number(precioDefault) || 0,
    observacion: '',
    codigoTienda: '',
    variablesOrdenables: varsObj,
  }
}

function crearGrupoBase(colores, titulo = TITULO_GRUPO_DEFAULT, rel = null) {
  const generales = obtenerGeneralesRelacion(rel)
  const ordenables = obtenerOrdenablesRelacion(rel)
  const varsGen = {}
  for (const g of generales) {
    const primero = (g.valores || []).find((v) => String(v.valor || '').trim() !== '')
    varsGen[g.instanciaId] = primero ? String(primero.valor) : ''
  }
  const precioMetroSug = obtenerPrecioMetroSugeridoRelacion(rel, varsGen)
  const metrajeRef = Number(rel?.metrajeReferencia) || 0
  const unidadCobro = 'metro'
  const precioInicial = calcularPrecioRolloDesdeMetro(
    precioMetroSug,
    unidadCobro,
    metrajeRef,
    metrajeRef
  )

  return {
    id: uidAleatorio('grp'),
    titulo,
    unidadCobro,
    variablesGenerales: varsGen,
    rollos: [crearRolloBase(colores?.[0]?.id, metrajeRef, precioInicial, ordenables)],
  }
}

function convertirConfiguracionesAGrupos(configs) {
  if (!Array.isArray(configs) || configs.length === 0) return []
  return configs.map((cfg, i) => ({
    id: cfg.id || uidAleatorio('grp'),
    titulo: cfg.etiqueta || `Grupo ${i + 1}`,
    unidadCobro: cfg.unidadCobro || 'metro',
    variablesGenerales: cfg.variablesGenerales || {},
    rollos: (cfg.rollos || []).map((r) => ({
      id: r.id || uidAleatorio('rol'),
      colorId: String(r.colorId || ''),
      cantidad: Number(r.cantidad || 1),
      metraje: Number(r.metraje || 0),
      precio: Number(r.precioPersonalizado ?? cfg.precio ?? 0),
      observacion: r.observacion || '',
      variablesOrdenables: r.variablesOrdenables || {},
    })),
  }))
}

function etiquetasRelacionPTV(rel) {
  return normalizarInstancias(rel?.instanciasVariables || [])
    .map((i) => i.etiquetaInstancia || i.nombreBase)
    .filter(Boolean)
}

function descripcionRelacionPTV(rel, unidades) {
  const partes = normalizarInstancias(rel?.instanciasVariables || []).map((inst) => {
    const etiqueta = inst.etiquetaInstancia || inst.nombreBase || 'Variable'
    const valor = (inst.valores || []).find((v) => String(v.valor || '').trim() !== '')
    if (!valor) return etiqueta
    const unidad = valor.unidadId ? buscarPorId(unidades, valor.unidadId) : null
    return `${etiqueta}: ${valor.valor}${unidad?.abreviatura ? ` ${unidad.abreviatura}` : ''}`.trim()
  })
  return partes.filter(Boolean).join(' · ')
}

function formatearValorConUnidad(instancia, valorRaw, unidades) {
  const valStr = String(valorRaw ?? '').trim()
  if (!valStr) return ''
  const matchValor = (instancia?.valores || []).find(
    (v) => String(v.valor ?? '').trim() === valStr
  )
  const unidad = matchValor?.unidadId ? buscarPorId(unidades, matchValor.unidadId) : null
  return `${valStr}${unidad?.abreviatura ? ` ${unidad.abreviatura}` : ''}`.trim()
}

function formatearConfiguracionStock(grp, rel, unidades, rol = null) {
  const partes = []
  const generales = obtenerGeneralesRelacion(rel)
  const ordenables = obtenerOrdenablesRelacion(rel)
  const varsGen = grp?.variablesGenerales || {}

  for (const g of generales) {
    const etiqueta = g.etiquetaInstancia || g.nombreBase || 'Variable'
    const valFormateado = formatearValorConUnidad(g, varsGen[g.instanciaId], unidades)
    if (valFormateado) {
      partes.push(`${etiqueta}: ${valFormateado}`)
    }
  }

  const varsOrd = rol?.variablesOrdenables || {}
  for (const o of ordenables) {
    const etiqueta = o.etiquetaInstancia || o.nombreBase || 'Variable'
    const valFormateado = formatearValorConUnidad(o, varsOrd[o.instanciaId], unidades)
    if (valFormateado) {
      partes.push(`${etiqueta}: ${valFormateado}`)
    }
  }

  if (partes.length > 0) {
    return partes.join(' · ')
  }

  if (grp?.titulo && grp.titulo !== TITULO_GRUPO_DEFAULT) {
    return grp.titulo
  }

  const descRel = descripcionRelacionPTV(rel, unidades)
  return descRel || grp?.titulo || 'Compra Directa'
}

function formatearVariablesRollo(rol, ordenables, unidades = []) {
  if (!Array.isArray(ordenables) || ordenables.length === 0) return ''
  const vars = rol?.variablesOrdenables || {}
  return ordenables
    .map((o) => {
      const val = formatearValorConUnidad(o, vars[o.instanciaId], unidades)
      if (!val) return null
      return `${o.etiquetaInstancia || o.nombreBase}: ${val}`
    })
    .filter(Boolean)
    .join(' · ')
}

function resolverSucursalDestino(ped, catalogos) {
  const sucursales = catalogos?.ubicaciones || []
  const destinoMeta = ped?.destinoUbicacion || null
  const rawId = String(
    destinoMeta?.rawId || destinoMeta?.id || ped?.destinoUbicacionId || ''
  ).trim()
  const nombreBuscado = normalizarTexto(destinoMeta?.nombre || ped?.sucursalDestino)

  if (rawId) {
    const porId = sucursales.find((s) => String(s.id) === rawId)
    if (porId) return porId
  }
  if (nombreBuscado) {
    const porNombre = sucursales.find((s) => normalizarTexto(s.nombre) === nombreBuscado)
    if (porNombre) return porNombre
  }
  return null
}

async function ingresarAStockActual(envId, companyId, ped, catalogos, actorSession = null) {
  const prov = buscarPorId(catalogos.proveedores, ped.proveedorId)
  const tela = buscarPorId(catalogos.telas, ped.telaId)
  const monedas = catalogos.monedas || []
  const unidades = catalogos.unidades || []
  const monedaBob = obtenerMonedaBobId(monedas)
  const responsable = normalizeResponsable(ped.responsable)
  const fechaIngreso = ped.fechaEstado || hoyISO()
  const rel = obtenerRelacionPTV(catalogos.relaciones || [], ped.proveedorId, ped.telaId)
  const generales = obtenerGeneralesRelacion(rel)
  const ordenables = obtenerOrdenablesRelacion(rel)
  const sucursalDestino = resolverSucursalDestino(ped, catalogos)
  const destinoMeta = sucursalDestino
    ? {
        id: sucursalDestino.id,
        rawId: sucursalDestino.rawId,
        col: 'branches',
        tipo: 'branch',
        tipoLabel: 'Sucursal',
        nombre: sucursalDestino.nombre,
        etiqueta: sucursalDestino.nombre,
      }
    : ped.destinoUbicacion || null
  const sucursalDestinoNombre = sucursalDestino?.nombre || ped.sucursalDestino || ''

  const actorRegistro = {
    usuarioId:
      actorSession?.usuarioId ??
      actorSession?.id ??
      ped.creadoPor?.usuarioId ??
      responsable?.usuarioId ??
      null,
    usuarioNombre:
      actorSession?.nombre ||
      actorSession?.usuarioNombre ||
      responsable?.nombre ||
      ped.creadoPor?.nombre ||
      'Entrada Directa',
  }

  let creados = 0
  let correlativoRollo = 0
  let stockSucursalCreado = false

  for (const grp of ped.gruposDirectos || []) {
    const rollos = grp.rollos || []
    const genTexto = generales
      .map((g) => {
        const val = formatearValorConUnidad(g, grp.variablesGenerales?.[g.instanciaId], unidades)
        return val ? `${g.etiquetaInstancia || g.nombreBase}: ${val}` : null
      })
      .filter(Boolean)
      .join(' · ')

    for (let rIdx = 0; rIdx < rollos.length; rIdx += 1) {
      const rol = rollos[rIdx]
      const cantRollos = Math.max(0, parseInt(rol.cantidad || 0, 10) || 0)
      const metPorRollo = Number(rol.metraje || 0)
      if (cantRollos <= 0) continue

      const col = buscarPorId(catalogos.colores, rol.colorId)
      const subTotalFila = subtotalRollo(rol, grp.unidadCobro || 'metro')
      const costoUnitarioPorRollo = redondearMax5(subTotalFila / cantRollos)
      const ordTexto = formatearVariablesRollo(rol, ordenables, unidades)
      const obsCombinada = [rol.observacion, genTexto, ordTexto].filter(Boolean).join(' | ')
      const configuracionStock = formatearConfiguracionStock(grp, rel, unidades, rol)

      for (let unidadIdx = 0; unidadIdx < cantRollos; unidadIdx += 1) {
        correlativoRollo += 1
        const numeroRollo = `R-${correlativoRollo}`

        // Código único de tienda: solo cuando la fila representa EXACTAMENTE
        // 1 rollo y la fila tiene número asignado. El prefijo viene del tipo
        // de tela; el número se valida al guardar (guardarCodigosTienda...).
        const codigoTiendaNum =
          cantRollos === 1 ? Math.floor(Number(rol.codigoTienda) || 0) : 0
        const prefijoTelaDoc = normalizarPrefijoTela(tela?.prefijo || '')
        const conCodigo = codigoTiendaNum > 0 && Boolean(prefijoTelaDoc)

        await createDoc(envId, TEXTIL_COLS.stock, null, {
          companyId,
          codigoEnvio: 'DIRECTO-BOLIVIA',
          pedidoCodigo: ped.codigo || '',
          pedidoId: ped.id ?? null,
          presupuestoId: null,
          presupuestoCodigo: 'Entrada directa (Bolivia)',
          sucursalDestino: sucursalDestinoNombre,
          destinoUbicacion: destinoMeta,
          warehouseId: destinoMeta?.rawId || null,
          ubicacionDestinoId: destinoMeta?.rawId || null,
          ubicacionDestinoTipo: destinoMeta?.tipo || 'branch',
          proveedorId: ped.proveedorId ?? null,
          proveedorNombre: prov?.nombre || '',
          telaId: ped.telaId ?? null,
          telaNombre: tela?.nombre || '',
          configuracion: configuracionStock,
          variablesGenerales: grp.variablesGenerales || {},
          variablesOrdenables: rol.variablesOrdenables || {},
          colorId: rol.colorId ?? null,
          colorNombre: col?.nombre || '',
          colorHex: col?.hex || '#cbd5e1',
          numeroRollo,
          codigoTienda: conCodigo ? `${prefijoTelaDoc}${codigoTiendaNum}` : null,
          codigoTiendaNumero: conCodigo ? codigoTiendaNum : null,
          codigoTiendaActualizadoPor: conCodigo ? actorRegistro?.usuarioNombre || '' : '',
          cantidadRollos: 1,
          metrajePorRollo: metPorRollo,
          monedaId: ped.monedaId || monedaBob,
          costoTelaBase: costoUnitarioPorRollo,
          costoPilotero: 0,
          gastosAdicionalesBs: 0,
          costoFinalTotal: costoUnitarioPorRollo,
          observacion: obsCombinada,
          responsable,
          fechaIngreso,
          deleted: false,
          enabled: true,
        })

        creados += 1

        if (sucursalDestino) {
          await asegurarInventario(envId, {
            companyId,
            branchId: sucursalDestino.id,
            branchNombre: sucursalDestino.nombre,
            proveedorId: ped.proveedorId ?? null,
            proveedorNombre: prov?.nombre || '',
            telaId: ped.telaId ?? null,
            telaNombre: tela?.nombre || '',
            colorId: rol.colorId ?? null,
            colorNombre: col?.nombre || '',
            metrajeEstandar: metPorRollo || 50,
          })

          const invDocId = inventarioId(
            companyId,
            sucursalDestino.id,
            ped.proveedorId ?? '',
            ped.telaId ?? '',
            rol.colorId ?? ''
          )

          await auditarRollo(envId, {
            companyId,
            branchId: sucursalDestino.id,
            branchNombre: sucursalDestino.nombre,
            inventarioId: invDocId,
            operacion: 'ENTRADA_DIRECTA',
            metraje: metPorRollo,
            proveedorId: ped.proveedorId ?? null,
            proveedorNombre: prov?.nombre || '',
            telaId: ped.telaId ?? null,
            telaNombre: tela?.nombre || '',
            colorId: rol.colorId ?? null,
            colorNombre: col?.nombre || '',
            motivo: `Entrada directa ${ped.codigo || ''} (${numeroRollo})`.trim(),
            actor: actorRegistro,
          }).catch(() => {})

          stockSucursalCreado = true
        }
      }
    }
  }

  return {
    creados,
    stockSucursalCreado,
    sucursalNombre: sucursalDestinoNombre,
  }
}

function ColorSelectBuscador({ colores, value, onChange, compact = false, disabled = false }) {
  const [open, setOpen] = useState(false)
  const [filtro, setFiltro] = useState('')
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 220 })
  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const inputRef = useRef(null)

  const colorSel = buscarPorId(colores, value)

  const actualizarPosicion = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const width = Math.max(rect.width, 220)
    const maxLeft = Math.max(8, window.innerWidth - width - 8)
    const left = Math.min(Math.max(8, rect.left), maxLeft)
    const popoverAlturaEst = 260
    const espacioAbajo = window.innerHeight - rect.bottom - 8
    const abrirArriba = espacioAbajo < popoverAlturaEst && rect.top > popoverAlturaEst
    const top = abrirArriba
      ? Math.max(8, rect.top - popoverAlturaEst - 4)
      : Math.min(window.innerHeight - 120, rect.bottom + 4)

    setCoords({ top, left, width })
  }, [])

  useEffect(() => {
    if (!open || disabled) return
    actualizarPosicion()
    const handleOutside = (e) => {
      const clickedTrigger = triggerRef.current?.contains(e.target)
      const clickedPopover = popoverRef.current?.contains(e.target)
      if (!clickedTrigger && !clickedPopover) {
        setOpen(false)
        setFiltro('')
      }
    }
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        setFiltro('')
      }
    }
    const handleReposition = () => actualizarPosicion()

    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    window.addEventListener('scroll', handleReposition, true)
    window.addEventListener('resize', handleReposition)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
      window.removeEventListener('scroll', handleReposition, true)
      window.removeEventListener('resize', handleReposition)
    }
  }, [open, disabled, actualizarPosicion])

  useEffect(() => {
    if (open && !disabled) {
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open, disabled])

  const opcionesFiltradas = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    const base = colores || []
    if (!q) return base
    return base.filter((c) =>
      [c.nombre, c.codigo, c.codigoProveedor].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    )
  }, [colores, filtro])

  const seleccionar = (id) => {
    if (disabled) return
    onChange(id)
    setOpen(false)
    setFiltro('')
  }

  if (disabled) {
    return (
      <span className="ed-readonly-pill" style={{ minWidth: compact ? 120 : 145 }}>
        <span
          className="color-dd-dot"
          style={{ background: colorSel?.hex || '#e2e8f0' }}
          aria-hidden="true"
        />
        <span className="color-dd-text">
          {colorSel
            ? `${colorSel.nombre}${colorSel.codigoProveedor ? ` (${colorSel.codigoProveedor})` : ''}`
            : 'Sin color'}
        </span>
      </span>
    )
  }

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      className="color-dd-popover color-dd-popover-floating"
      role="listbox"
      aria-label="Lista de colores"
      style={{
        position: 'fixed',
        top: coords.top,
        left: coords.left,
        width: coords.width,
        zIndex: 9999,
      }}
    >
      <div className="color-dd-search-box">
        <input
          ref={inputRef}
          type="text"
          className="color-dd-search-input"
          placeholder="Buscar color..."
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          aria-label="Buscar color"
        />
      </div>
      <div className="color-dd-list">
        <button
          type="button"
          className={`color-dd-option ${!value ? 'is-selected' : ''}`}
          onClick={() => seleccionar('')}
        >
          <span className="color-dd-dot" style={{ background: '#e2e8f0' }} aria-hidden="true" />
          <span>-- Color --</span>
        </button>
        {opcionesFiltradas.length === 0 ? (
          <div className="color-dd-empty">Sin colores habilitados</div>
        ) : (
          opcionesFiltradas.map((c) => {
            const isSelected = String(c.id) === String(value)
            return (
              <button
                key={c.id}
                type="button"
                className={`color-dd-option ${isSelected ? 'is-selected' : ''}`}
                onClick={() => seleccionar(c.id)}
              >
                <span
                  className="color-dd-dot"
                  style={{ background: c.hex || '#e2e8f0' }}
                  aria-hidden="true"
                />
                <span className="color-dd-option-name">
                  {c.nombre}
                  {c.codigoProveedor ? ` (${c.codigoProveedor})` : ''}
                </span>
              </button>
            )
          })
        )}
      </div>
    </div>
  ) : null

  return (
    <div className="color-dd-wrap" style={{ minWidth: compact ? 130 : 155 }}>
      <button
        ref={triggerRef}
        type="button"
        className={`color-dd-trigger ${open ? 'is-open' : ''} ${compact ? 'is-compact' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Seleccionar color del rollo"
      >
        <span className="color-dd-label">
          <span
            className="color-dd-dot"
            style={{ background: colorSel?.hex || '#e2e8f0' }}
            aria-hidden="true"
          />
          <span className="color-dd-text">
            {colorSel
              ? `${colorSel.nombre}${colorSel.codigoProveedor ? ` (${colorSel.codigoProveedor})` : ''}`
              : '-- Color --'}
          </span>
        </span>
        <span className="color-dd-caret" aria-hidden="true">
          {open ? '▲' : '▼'}
        </span>
      </button>

      {popoverNode && typeof document !== 'undefined'
        ? createPortal(popoverNode, document.body)
        : null}
    </div>
  )
}

function EntradaResponsivoStyles() {
  return (
    <style>{`
      .ed-desktop-only { display: block; }
      .ed-mobile-only { display: none; }

      .ed-readonly-label {
        display: inline-flex;
        align-items: center;
        min-height: 36px;
        padding: 7px 10px;
        border-radius: 7px;
        background: var(--surface-2, #f8fafc);
        border: 1px solid var(--border-color, #e2e8f0);
        color: var(--text, #0f172a);
        font-size: 0.86rem;
        font-weight: 500;
        width: 100%;
      }
      .ed-readonly-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 8px;
        border-radius: 7px;
        background: var(--surface-2, #f8fafc);
        border: 1px solid var(--border-color, #e2e8f0);
        color: var(--text, #0f172a);
        font-size: 0.82rem;
      }

      .color-dd-wrap {
        position: relative;
        display: inline-block;
        width: 100%;
      }
      .color-dd-trigger {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 7px 9px;
        border-radius: 7px;
        border: 1px solid var(--border-color, #cbd5e1);
        background: var(--surface-card, #ffffff);
        color: var(--text, #0f172a);
        font-size: 0.84rem;
        cursor: pointer;
        text-align: left;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      .color-dd-trigger.is-compact {
        padding: 5px 8px;
        font-size: 0.8rem;
      }
      .color-dd-trigger:hover,
      .color-dd-trigger.is-open {
        border-color: #10b981;
      }
      .color-dd-trigger.is-open {
        box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.18);
      }
      .color-dd-label {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex: 1;
      }
      .color-dd-text {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .color-dd-dot {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        display: inline-block;
        flex-shrink: 0;
        border: 1px solid rgba(15, 23, 42, 0.22);
      }
      .color-dd-caret {
        font-size: 0.65rem;
        color: var(--text-muted, #64748b);
        flex-shrink: 0;
      }
      .color-dd-popover {
        border-radius: 10px;
        border: 1px solid var(--border-color, #cbd5e1);
        background: var(--surface-card, #ffffff);
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
        padding: 7px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .color-dd-search-box {
        display: flex;
      }
      .color-dd-search-input {
        width: 100%;
        padding: 6px 8px;
        border-radius: 6px;
        border: 1.5px solid #10b981;
        background: var(--surface-card, #ffffff);
        color: var(--text, #0f172a);
        font-size: 0.82rem;
        outline: none;
      }
      .color-dd-list {
        max-height: 200px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .color-dd-option {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 8px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--text, #0f172a);
        font-size: 0.82rem;
        text-align: left;
        cursor: pointer;
      }
      .color-dd-option:hover {
        background: var(--surface-2, #f1f5f9);
      }
      .color-dd-option.is-selected {
        background: rgba(16, 185, 129, 0.12);
        font-weight: 600;
      }
      .color-dd-option-name {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .color-dd-empty {
        padding: 8px;
        text-align: center;
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
      }

      @media (max-width: 720px) {
        .ed-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .ed-screen .toolbar .select,
        .ed-screen .toolbar .btn {
          width: 100%;
        }
        .ed-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .ed-desktop-only { display: none; }
        .ed-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      .ed-vars-bar {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
        gap: 8px;
        padding: 10px;
        margin-bottom: 10px;
        border-radius: 8px;
        background: var(--surface-2, #f8fafc);
        border: 1px solid var(--border-color, #e2e8f0);
      }
      .ed-var-box {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--text-muted, #475569);
      }
      .ed-var-box .input,
      .ed-var-box .select {
        width: 100%;
        padding: 5px 8px;
        font-size: 0.84rem;
        font-weight: 400;
      }

      .ed-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ed-mini-card.is-finalizado {
        background: var(--surface-2, #f8fafc);
      }
      .ed-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ed-mini-code {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .ed-mini-title {
        font-weight: 600;
        font-size: 0.9rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ed-mini-sub {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ed-mini-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.8rem;
      }
      .ed-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 6px;
        padding-top: 4px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }

      .ed-historial-section {
        margin-top: 24px;
        padding-top: 18px;
        border-top: 1px solid var(--border-color, #e2e8f0);
      }
      .ed-historial-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 10px;
      }
      .ed-historial-title {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        color: var(--text, #0f172a);
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .rollo-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 8px;
        padding: 8px 10px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .rollo-mini-row {
        display: flex;
        align-items: flex-start;
        gap: 6px;
      }
      .rollo-mini-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .rollo-mini-field {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.72rem;
        color: var(--text-muted, #64748b);
      }
      .rollo-mini-field .input {
        width: 100%;
        min-width: 0;
        padding: 5px 7px;
        font-size: 0.84rem;
      }
      .rollo-mini-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 0.82rem;
      }

      .ed-resumen-detalle {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px dashed var(--border-color, #cbd5e1);
        font-size: 0.86rem;
      }
      .ed-resumen-detalle-head {
        margin-bottom: 5px;
        color: var(--text, #0f172a);
      }
      .ed-resumen-lista {
        margin: 0;
        padding-left: 18px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        color: var(--text, #1e293b);
      }
    `}</style>
  )
}

export default function EntradaDirectaScreen() {
  const { envId } = useEnvironment()
  const {
    user,
    role,
    activeRoleRef,
    activeBranch,
    branchOptions,
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    can,
  } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [data, setData] = useState(null)
  const [editor, setEditor] = useState(null)
  const [abriendo, setAbriendo] = useState(false)
  const [busyId, setBusyId] = useState(null)

  const sucursalActiva = useMemo(
    () => obtenerSucursalSeleccionada(activeBranch, branchOptions),
    [activeBranch, branchOptions]
  )

  const esConsulta = useMemo(
    () => esRolConsulta({ isSuperAdmin, role, activeRoleRef }),
    [isSuperAdmin, role, activeRoleRef]
  )

  const esResponsable = useMemo(
    () =>
      !esConsulta && esRolResponsableSucursal({ isSuperAdmin, role, activeRoleRef }),
    [esConsulta, isSuperAdmin, role, activeRoleRef]
  )

  const canCreate = Boolean(
    !esConsulta &&
      (esAdminOSuperadmin({ isSuperAdmin, role, activeRoleRef }) ||
        esResponsable ||
        can(MODULE_KEY, 'create'))
  )
  const canEditBase = Boolean(
    !esConsulta &&
      (esAdminOSuperadmin({ isSuperAdmin, role, activeRoleRef }) ||
        esResponsable ||
        can(MODULE_KEY, 'edit'))
  )

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }
    try {
      const [
        pedidos,
        presupuestos,
        proveedores,
        telas,
        monedas,
        colores,
        relacionesColor,
        relaciones,
        unidades,
        usuarios,
        ubicaciones,
      ] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
        listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
        listarTextil(envId, TEXTIL_COLS.provTelaColor, companyId),
        listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId),
        listarTextil(envId, TEXTIL_COLS.unidades, companyId),
        listarUsuariosDeEmpresa(envId, companyId),
        listarSucursalesDisponibles(envId, companyId),
      ])
      setData({
        pedidos,
        presupuestos,
        proveedores,
        telas,
        monedas,
        colores,
        relacionesColor,
        relaciones,
        unidades,
        usuarios,
        ubicaciones,
      })
    } catch {
      setData({
        pedidos: [],
        presupuestos: [],
        proveedores: [],
        telas: [],
        monedas: [],
        colores: [],
        relacionesColor: [],
        relaciones: [],
        unidades: [],
        usuarios: [],
        ubicaciones: [],
      })
      toast.error('No se pudo cargar las entradas directas.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  useEffect(() => {
    setEditor(null)
  }, [envId, companyId, sucursalActiva?.id])

  const entradas = useMemo(() => {
    if (!data) return null
    const lista = data.pedidos.filter(
      (p) =>
        p.esEntradaDirecta &&
        p.estado !== 'Finalizado' &&
        coincideSucursalDestino(p, sucursalActiva, data)
    )
    lista.sort(
      (a, b) =>
        String(b.fechaEstado || '').localeCompare(String(a.fechaEstado || '')) ||
        String(a.codigo || '').localeCompare(String(b.codigo || ''), 'es', { numeric: true })
    )
    return lista
  }, [data, sucursalActiva])

  const ingresosFinalizados = useMemo(() => {
    if (!data) return null
    const lista = data.pedidos.filter(
      (p) =>
        p.esEntradaDirecta &&
        p.estado === 'Finalizado' &&
        coincideSucursalDestino(p, sucursalActiva, data)
    )
    lista.sort(
      (a, b) =>
        String(b.fechaEstado || '').localeCompare(String(a.fechaEstado || '')) ||
        String(a.codigo || '').localeCompare(String(b.codigo || ''), 'es', { numeric: true })
    )
    return lista
  }, [data, sucursalActiva])

  const abrirConstructor = async (ped, forzarSoloLectura = false) => {
    if (ped) {
      const esFinalizado = String(ped?.estado || '').trim() === 'Finalizado'
      const puedeEditarEste =
        !esConsulta &&
        !esFinalizado &&
        puedeEditarOProcesarEntrada(ped, {
          isSuperAdmin,
          role,
          activeRoleRef,
          canEditPerm: canEditBase,
          esResponsableSucursal: esResponsable,
        })
      const soloLectura = Boolean(
        forzarSoloLectura || esFinalizado || esConsulta || !puedeEditarEste
      )
      setEditor({ initial: ped, codigo: ped.codigo || '', soloLectura })
      return
    }
    if (!canCreate || esConsulta) return
    setAbriendo(true)
    try {
      const codigo = await siguienteCodigoEntradaDirecta(envId, companyId)
      setEditor({ initial: null, codigo, soloLectura: false })
    } catch (e) {
      toast.error(e?.message || 'No se pudo generar el código de entrada directa.')
    } finally {
      setAbriendo(false)
    }
  }

  const handleEliminarEntrada = async (ped) => {
    const autorizado = puedeEliminarEntrada(ped, {
      isSuperAdmin,
      role,
      activeRoleRef,
      user,
      actor,
    })

    if (!autorizado) {
      toast.error('No tiene permiso para eliminar esta entrada directa.')
      return
    }

    const ok = await confirm({
      title: 'Eliminar entrada directa',
      message: `¿Está seguro de eliminar el borrador ${ped.codigo || ped.id}? Esta acción quitará la entrada directa del listado.`,
      type: 'warning',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setBusyId(ped.id)
    try {
      await eliminarTextil(envId, TEXTIL_COLS.pedidos, ped.id, {
        actor,
        companyId,
        registroLabel: ped.codigo || ped.id,
        responsable: ped.responsable,
        operacion: 'eliminar',
      })
      toast.success(`Entrada directa ${ped.codigo || ''} eliminada.`)
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo eliminar la entrada directa.')
    } finally {
      setBusyId(null)
    }
  }

  const handleEnviarAStock = async (ped) => {
    const autorizado = puedeEditarOProcesarEntrada(ped, {
      isSuperAdmin,
      role,
      activeRoleRef,
      canEditPerm: canEditBase,
      esResponsableSucursal: esResponsable,
    })
    if (!autorizado) return

    const monedas = data?.monedas || []
    const sucursalMatch = resolverSucursalDestino(ped, data)
    const destinoLabel = sucursalMatch?.nombre || ped.sucursalDestino || 'Stock actual'
    const noBob = ped.monedaId && !esMonedaBolivianos(ped.monedaId, monedas)
    let message = sucursalMatch
      ? `¿Pasar la entrada directa ${ped.codigo} directo al stock de la sucursal «${destinoLabel}»? El pedido quedará Finalizado (historial Borrador → Finalizado).`
      : `¿Pasar la entrada directa ${ped.codigo} a Stock actual (${destinoLabel})? El pedido quedará Finalizado (historial Borrador → Finalizado).`
    if (noBob) {
      const mon = buscarPorId(monedas, ped.monedaId)
      const nombreMon = mon ? `${mon.nombre} (${mon.codigo})` : 'otra moneda'
      message = `Advertencia: esta entrada directa está en ${nombreMon}. Generalmente en Bolivia las compras directas se registran en Bolivianos (BOB). ${message}`
    }
    const ok = await confirm({
      title: 'A Stock actual',
      message,
      type: noBob ? 'warning' : 'info',
      confirmText: 'A Stock actual >',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setBusyId(ped.id)
    try {
      const actualizado = {
        ...ped,
        sucursalDestino: destinoLabel,
        destinoUbicacionId: sucursalMatch ? sucursalMatch.id : ped.destinoUbicacionId || '',
        destinoUbicacion: sucursalMatch
          ? {
              id: sucursalMatch.id,
              rawId: sucursalMatch.rawId,
              col: 'branches',
              tipo: 'branch',
              tipoLabel: 'Sucursal',
              nombre: sucursalMatch.nombre,
              etiqueta: sucursalMatch.nombre,
            }
          : ped.destinoUbicacion || null,
      }
      actualizado.estado = 'Finalizado'
      registrarHistorial(actualizado, {
        fecha: ped.fechaEstado || hoyISO(),
        responsable: ped.responsable,
        de: 'Borrador',
        a: 'Finalizado',
        observacion: sucursalMatch
          ? `Entrada directa ingresada directamente al stock de ${destinoLabel}`
          : `Entrada directa pasada a Stock actual (${destinoLabel})`,
        actor,
      })
      await editarTextil(
        envId,
        TEXTIL_COLS.pedidos,
        ped.id,
        {
          sucursalDestino: actualizado.sucursalDestino,
          destinoUbicacionId: actualizado.destinoUbicacionId,
          destinoUbicacion: actualizado.destinoUbicacion,
          estado: 'Finalizado',
          historial: actualizado.historial,
          responsable: normalizeResponsable(ped.responsable),
        },
        {
          actor,
          companyId,
          registroLabel: ped.codigo || ped.id,
          diferencias: [
            { campo: 'estado', antes: ped.estado || 'Borrador', despues: 'Finalizado' },
          ],
          operacion: 'finalizar',
        }
      )
      const res = await ingresarAStockActual(envId, companyId, actualizado, data, actor)
      toast.success(
        res.stockSucursalCreado
          ? `Entrada directa ${ped.codigo} ingresada directo al stock de ${res.sucursalNombre} (${res.creados} lote${res.creados === 1 ? '' : 's'}).`
          : `Entrada directa ${ped.codigo} pasada a Stock actual (${res.creados} registro${res.creados === 1 ? '' : 's'}).`
      )
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo pasar la entrada a Stock actual.')
    } finally {
      setBusyId(null)
    }
  }

  if (!companyId) {
    return (
      <div className="ed-screen">
        <EntradaResponsivoStyles />
        <PageHeader
          icon="store"
          title="Entrada directa (Bolivia)"
          description="Compras directas en Bolivia: ingresa directamente al stock de la sucursal seleccionada."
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
          icon="store"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuya entrada directa desea administrar.'
              : 'Active una empresa en la barra de contexto para registrar entradas directas.'
          }
        />
      </div>
    )
  }

  if (editor) {
    const sucursalesParaEditor = filtrarSucursalesPorSucursalSeleccionada(
      data?.ubicaciones || [],
      {
        activeBranch,
        branchOptions,
        initialSucursalId: editor.initial?.destinoUbicacionId || '',
        initialSucursalNombre: editor.initial?.sucursalDestino || '',
      }
    )

    const esFinalizadoEditor = String(editor.initial?.estado || '').trim() === 'Finalizado'
    const puedeEscribirEditor =
      !esConsulta &&
      !esFinalizadoEditor &&
      (editor.initial
        ? puedeEditarOProcesarEntrada(editor.initial, {
            isSuperAdmin,
            role,
            activeRoleRef,
            canEditPerm: canEditBase,
            esResponsableSucursal: esResponsable,
          })
        : canCreate)

    const soloLecturaEditor = Boolean(
      editor.soloLectura || esFinalizadoEditor || esConsulta || !puedeEscribirEditor
    )

    return (
      <EntradaDirectaEditor
        initial={editor.initial}
        codigo={editor.codigo}
        catalogos={data}
        sucursalesDisponibles={sucursalesParaEditor}
        esResponsableSucursal={esResponsable}
        soloLectura={soloLecturaEditor}
        usuarios={data?.usuarios || []}
        user={user}
        actor={actor}
        companyId={companyId}
        envId={envId}
        canWrite={!soloLecturaEditor && puedeEscribirEditor}
        onBack={() => setEditor(null)}
        onSaved={() => {
          setEditor(null)
          load()
        }}
      />
    )
  }

  const nombreSucursalActiva = sucursalActiva?.name || sucursalActiva?.nombre || ''

  return (
    <div className="ed-screen">
      <EntradaResponsivoStyles />
      <PageHeader
        icon="store"
        title="Entrada directa (Bolivia)"
        description={
          esConsulta
            ? nombreSucursalActiva
              ? `Rol Consulta (solo lectura) · Sucursal «${nombreSucursalActiva}»: solo puede ver registros.`
              : 'Rol Consulta (solo lectura): solo puede ver entradas directas.'
            : nombreSucursalActiva
              ? `Mostrando exclusivamente registros de la sucursal «${nombreSucursalActiva}» · Ingreso directo al stock de la sucursal.`
              : 'Compra directa en tienda física en Bolivia: ingresa directamente al stock de la sucursal seleccionada.'
        }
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

        <span className="list-count">{entradas ? `${entradas.length} en borrador` : ''}</span>

        {canCreate ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => abrirConstructor(null)}
            disabled={abriendo}
          >
            {abriendo ? <Spinner size={16} /> : <Icon name="plus" size={16} />} Nueva Entrada Directa
          </button>
        ) : null}
      </div>

      <div className="table-wrap ed-desktop-only">
        <div className="table-scroll">
          <table className="table" aria-label="Entradas directas en borrador">
            <thead>
              <tr>
                <th>Código</th>
                <th>Proveedor / Tela</th>
                <th>Encargado</th>
                <th>Sucursal / Almacén</th>
                <th>Fecha</th>
                <th>Moneda / Total</th>
                <th>Estado</th>
                <th className="cell-actions">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <tr>
                  <td colSpan={8}>
                    <TableLoading />
                  </td>
                </tr>
              ) : entradas.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon="store"
                      title={
                        nombreSucursalActiva
                          ? `Sin entradas directas en borrador en ${nombreSucursalActiva}`
                          : 'Aún no hay entradas directas en borrador'
                      }
                      description={
                        canCreate
                          ? nombreSucursalActiva
                            ? `Cree una entrada directa para «${nombreSucursalActiva}» con el botón «Nueva Entrada Directa».`
                            : 'Cree la primera entrada directa (compra en Bolivia) con el botón «Nueva Entrada Directa».'
                          : 'No hay entradas directas en borrador para esta sucursal.'
                      }
                    />
                  </td>
                </tr>
              ) : (
                entradas.map((ped) => {
                  const prov = buscarPorId(data.proveedores, ped.proveedorId)
                  const tela = buscarPorId(data.telas, ped.telaId)
                  const mon = buscarPorId(data.monedas, ped.monedaId)
                  const total = totalEntrada(ped)
                  const noBob = ped.monedaId && !esMonedaBolivianos(ped.monedaId, data.monedas)
                  const puedeEditarFila =
                    !esConsulta &&
                    puedeEditarOProcesarEntrada(ped, {
                      isSuperAdmin,
                      role,
                      activeRoleRef,
                      canEditPerm: canEditBase,
                      esResponsableSucursal: esResponsable,
                    })
                  const showDelete = puedeEliminarEntrada(ped, {
                    isSuperAdmin,
                    role,
                    activeRoleRef,
                    user,
                    actor,
                  })

                  return (
                    <tr key={ped.id}>
                      <td>
                        <span className="chip">{ped.codigo || ped.id}</span>
                        <span className="cell-sub">Bolivia</span>
                      </td>
                      <td>
                        <span className="cell-main">{prov?.nombre || '—'}</span>
                        <span className="cell-sub">{tela?.nombre || '—'}</span>
                      </td>
                      <td>{responsableNombre(ped.responsable)}</td>
                      <td>
                        {ped.sucursalDestino ? (
                          <span className="cell-main">{ped.sucursalDestino}</span>
                        ) : (
                          <span className="cell-sub">Sin definir</span>
                        )}
                      </td>
                      <td>{ped.fechaEstado || '—'}</td>
                      <td>
                        <strong>{formatear5Decimales(total)}</strong>{' '}
                        <span className="cell-sub">{mon?.codigo || ''}</span>
                        {noBob ? (
                          <div style={{ fontSize: '0.75rem', color: '#b45309', marginTop: 2 }}>
                            ⚠ Moneda distinta a BOB
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <EstadoPedidoBadge estado={ped.estado || 'Borrador'} />
                      </td>
                      <td className="cell-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => abrirConstructor(ped, !puedeEditarFila)}
                          disabled={busyId === ped.id}
                        >
                          <Icon name={puedeEditarFila ? 'pencil' : 'eye'} size={14} />{' '}
                          {puedeEditarFila ? 'Editar / Ver' : 'Ver'}
                        </button>
                        {showDelete ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-soft"
                            onClick={() => handleEliminarEntrada(ped)}
                            disabled={busyId === ped.id}
                          >
                            {busyId === ped.id ? (
                              <Spinner size={14} />
                            ) : (
                              <Icon name="trash" size={14} />
                            )}{' '}
                            Eliminar
                          </button>
                        ) : null}
                        {puedeEditarFila ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => handleEnviarAStock(ped)}
                            disabled={busyId === ped.id}
                          >
                            {busyId === ped.id ? (
                              <Spinner size={14} />
                            ) : (
                              <Icon name="warehouse" size={14} />
                            )}{' '}
                            A Stock actual &gt;
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ed-mobile-only" aria-label="Entradas directas en borrador">
        {!data ? (
          <TableLoading />
        ) : entradas.length === 0 ? (
          <EmptyState
            icon="store"
            title={
              nombreSucursalActiva
                ? `Sin entradas directas en borrador en ${nombreSucursalActiva}`
                : 'Aún no hay entradas directas en borrador'
            }
            description={
              canCreate
                ? nombreSucursalActiva
                  ? `Cree una entrada directa para «${nombreSucursalActiva}» con el botón «Nueva Entrada Directa».`
                  : 'Cree la primera entrada directa (compra en Bolivia) con el botón «Nueva Entrada Directa».'
                : 'No hay entradas directas en borrador para esta sucursal.'
            }
          />
        ) : (
          entradas.map((ped) => {
            const prov = buscarPorId(data.proveedores, ped.proveedorId)
            const tela = buscarPorId(data.telas, ped.telaId)
            const mon = buscarPorId(data.monedas, ped.monedaId)
            const total = totalEntrada(ped)
            const noBob = ped.monedaId && !esMonedaBolivianos(ped.monedaId, data.monedas)
            const puedeEditarFila =
              !esConsulta &&
              puedeEditarOProcesarEntrada(ped, {
                isSuperAdmin,
                role,
                activeRoleRef,
                canEditPerm: canEditBase,
                esResponsableSucursal: esResponsable,
              })
            const showDelete = puedeEliminarEntrada(ped, {
              isSuperAdmin,
              role,
              activeRoleRef,
              user,
              actor,
            })

            return (
              <div key={ped.id} className="ed-mini-card">
                <div className="ed-mini-top">
                  <div className="ed-mini-code">
                    <span className="chip">{ped.codigo || ped.id}</span>
                    <span className="ed-mini-title">{prov?.nombre || '—'}</span>
                  </div>
                  <EstadoPedidoBadge estado={ped.estado || 'Borrador'} />
                </div>

                <div className="ed-mini-sub">
                  Tela: <strong>{tela?.nombre || '—'}</strong> · Encargado:{' '}
                  {responsableNombre(ped.responsable)}
                </div>

                <div className="ed-mini-meta">
                  <span>
                    <strong>{formatear5Decimales(total)}</strong> {mon?.codigo || ''}
                    {noBob ? (
                      <span style={{ color: '#b45309', marginLeft: 4 }}>⚠ ≠ BOB</span>
                    ) : null}
                  </span>
                  <span className="cell-sub">
                    {ped.fechaEstado || '—'}
                    {ped.sucursalDestino ? ` · ${ped.sucursalDestino}` : ''}
                  </span>
                </div>

                <div className="ed-mini-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => abrirConstructor(ped, !puedeEditarFila)}
                    disabled={busyId === ped.id}
                  >
                    <Icon name={puedeEditarFila ? 'pencil' : 'eye'} size={14} />{' '}
                    {puedeEditarFila ? 'Editar' : 'Ver'}
                  </button>
                  {showDelete ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft"
                      onClick={() => handleEliminarEntrada(ped)}
                      disabled={busyId === ped.id}
                    >
                      {busyId === ped.id ? (
                        <Spinner size={14} />
                      ) : (
                        <Icon name="trash" size={14} />
                      )}{' '}
                      Eliminar
                    </button>
                  ) : null}
                  {puedeEditarFila ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => handleEnviarAStock(ped)}
                      disabled={busyId === ped.id}
                    >
                      {busyId === ped.id ? (
                        <Spinner size={14} />
                      ) : (
                        <Icon name="warehouse" size={14} />
                      )}{' '}
                      A Stock actual &gt;
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>

      <section className="ed-historial-section" aria-label="Ingresos directos finalizados">
        <div className="ed-historial-header">
          <div>
            <h2 className="ed-historial-title">
              <Icon name="warehouse" size={16} /> Ingresos directos finalizados
            </h2>
            <p className="cell-sub" style={{ marginTop: 2 }}>
              Registros que ya ingresaron al stock (solo lectura: no se pueden editar).
            </p>
          </div>
          <span className="list-count">
            {ingresosFinalizados ? `${ingresosFinalizados.length} finalizado(s)` : ''}
          </span>
        </div>

        <div className="table-wrap ed-desktop-only">
          <div className="table-scroll">
            <table className="table" aria-label="Ingresos directos finalizados">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Proveedor / Tela</th>
                  <th>Encargado</th>
                  <th>Sucursal / Almacén</th>
                  <th>Rollos / Metros</th>
                  <th>Fecha</th>
                  <th>Moneda / Total</th>
                  <th>Estado</th>
                  <th className="cell-actions">Contenido</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr>
                    <td colSpan={9}>
                      <TableLoading />
                    </td>
                  </tr>
                ) : ingresosFinalizados.length === 0 ? (
                  <tr>
                    <td colSpan={9}>
                      <EmptyState
                        icon="warehouse"
                        title={
                          nombreSucursalActiva
                            ? `Sin ingresos directos finalizados en ${nombreSucursalActiva}`
                            : 'Aún no hay ingresos directos finalizados'
                        }
                        description="Cuando pase una entrada directa a Stock actual, aparecerá aquí para consulta."
                      />
                    </td>
                  </tr>
                ) : (
                  ingresosFinalizados.map((ped) => {
                    const prov = buscarPorId(data.proveedores, ped.proveedorId)
                    const tela = buscarPorId(data.telas, ped.telaId)
                    const mon = buscarPorId(data.monedas, ped.monedaId)
                    const total = totalEntrada(ped)
                    const { totalRollos, totalMetros } = resumenCantidadesEntrada(ped)

                    return (
                      <tr key={ped.id}>
                        <td>
                          <span className="chip">{ped.codigo || ped.id}</span>
                          <span className="cell-sub">Bolivia</span>
                        </td>
                        <td>
                          <span className="cell-main">{prov?.nombre || '—'}</span>
                          <span className="cell-sub">{tela?.nombre || '—'}</span>
                        </td>
                        <td>{responsableNombre(ped.responsable)}</td>
                        <td>
                          {ped.sucursalDestino ? (
                            <span className="cell-main">{ped.sucursalDestino}</span>
                          ) : (
                            <span className="cell-sub">Sin definir</span>
                          )}
                        </td>
                        <td>
                          <strong>{totalRollos}</strong>{' '}
                          <span className="cell-sub">
                            {totalRollos === 1 ? 'rollo' : 'rollos'} ·{' '}
                            {formatear5Decimales(totalMetros)} m
                          </span>
                        </td>
                        <td>{ped.fechaEstado || '—'}</td>
                        <td>
                          <strong>{formatear5Decimales(total)}</strong>{' '}
                          <span className="cell-sub">{mon?.codigo || ''}</span>
                        </td>
                        <td>
                          <EstadoPedidoBadge estado="Finalizado" />
                        </td>
                        <td className="cell-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => abrirConstructor(ped, true)}
                          >
                            <Icon name="eye" size={14} /> Ver
                          </button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ed-mobile-only" aria-label="Ingresos directos finalizados">
          {!data ? (
            <TableLoading />
          ) : ingresosFinalizados.length === 0 ? (
            <EmptyState
              icon="warehouse"
              title={
                nombreSucursalActiva
                  ? `Sin ingresos directos finalizados en ${nombreSucursalActiva}`
                  : 'Aún no hay ingresos directos finalizados'
              }
              description="Cuando pase una entrada directa a Stock actual, aparecerá aquí para consulta."
            />
          ) : (
            ingresosFinalizados.map((ped) => {
              const prov = buscarPorId(data.proveedores, ped.proveedorId)
              const tela = buscarPorId(data.telas, ped.telaId)
              const mon = buscarPorId(data.monedas, ped.monedaId)
              const total = totalEntrada(ped)
              const { totalRollos, totalMetros } = resumenCantidadesEntrada(ped)

              return (
                <div key={ped.id} className="ed-mini-card is-finalizado">
                  <div className="ed-mini-top">
                    <div className="ed-mini-code">
                      <span className="chip">{ped.codigo || ped.id}</span>
                      <span className="ed-mini-title">{prov?.nombre || '—'}</span>
                    </div>
                    <EstadoPedidoBadge estado="Finalizado" />
                  </div>

                  <div className="ed-mini-sub">
                    Tela: <strong>{tela?.nombre || '—'}</strong> · {totalRollos}{' '}
                    {totalRollos === 1 ? 'rollo' : 'rollos'} ({formatear5Decimales(totalMetros)} m)
                  </div>

                  <div className="ed-mini-meta">
                    <span>
                      <strong>{formatear5Decimales(total)}</strong> {mon?.codigo || ''}
                    </span>
                    <span className="cell-sub">
                      {ped.fechaEstado || '—'}
                      {ped.sucursalDestino ? ` · ${ped.sucursalDestino}` : ''}
                    </span>
                  </div>

                  <div className="ed-mini-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => abrirConstructor(ped, true)}
                    >
                      <Icon name="eye" size={14} /> Ver
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </section>
    </div>
  )
}

function EstadoPedidoBadge({ estado }) {
  const cls =
    estado === 'Finalizado'
      ? 'badge-success'
      : estado === 'Borrador'
        ? 'badge-muted'
        : 'badge-warning'
  return (
    <span className={`badge ${cls}`}>
      <span className="dot" />
      {estado}
    </span>
  )
}

function EntradaDirectaEditor({
  initial,
  codigo,
  catalogos,
  sucursalesDisponibles,
  esResponsableSucursal,
  soloLectura = false,
  usuarios,
  user,
  actor,
  companyId,
  envId,
  canWrite,
  onBack,
  onSaved,
}) {
  const confirm = useConfirm()
  const toast = useToast()
  const sucursales = sucursalesDisponibles || []

  const [form, setForm] = useState(() =>
    construirBorrador(initial, codigo, catalogos, actor, usuarios, user, {
      sucursalesDisponibles: sucursales,
      esResponsableSucursal,
    })
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(null)

  const monedas = catalogos?.monedas || []
  const colores = useMemo(
    () =>
      obtenerColoresHabilitadosParaTela(
        catalogos?.colores || [],
        catalogos?.relacionesColor || [],
        form.proveedorId,
        form.telaId
      ),
    [catalogos?.colores, catalogos?.relacionesColor, form.proveedorId, form.telaId]
  )
  const relaciones = catalogos?.relaciones || []
  const unidades = catalogos?.unidades || []
  const monActual = buscarPorId(monedas, form.monedaId) || { codigo: 'BOB' }
  const monCodigo = monActual?.codigo || 'BOB'
  const avisoMoneda = form.monedaId && !esMonedaBolivianos(form.monedaId, monedas)
  const relacion =
    form.proveedorId && form.telaId
      ? obtenerRelacionPTV(relaciones, form.proveedorId, form.telaId)
      : null

  const provSeleccionado = useMemo(
    () => buscarPorId(catalogos?.proveedores || [], form.proveedorId),
    [catalogos?.proveedores, form.proveedorId]
  )
  const telaSeleccionada = useMemo(
    () => buscarPorId(catalogos?.telas || [], form.telaId),
    [catalogos?.telas, form.telaId]
  )
  // Prefijo del tipo de tela seleccionado: alimenta la columna "Código tienda"
  const prefijoTelaEdicion = normalizarPrefijoTela(telaSeleccionada?.prefijo || '')
  const lineasResumenRollos = useMemo(
    () => construirLineasResumenRollos(form.grupos, catalogos?.colores || []),
    [form.grupos, catalogos?.colores]
  )

  const generales = useMemo(() => obtenerGeneralesRelacion(relacion), [relacion])
  const ordenables = useMemo(() => obtenerOrdenablesRelacion(relacion), [relacion])

  const todosRollos = form.grupos.flatMap((g) => g.rollos)
  const totalRollos = todosRollos.reduce((acc, r) => acc + Number(r.cantidad || 0), 0)
  const totalMetros = redondearMax5(
    todosRollos.reduce((acc, r) => acc + Number(r.cantidad || 0) * Number(r.metraje || 0), 0)
  )
  const totalMonto = redondearMax5(
    form.grupos.reduce(
      (acc, g) => acc + g.rollos.reduce((a, r) => a + subtotalRollo(r, g.unidadCobro), 0),
      0
    )
  )
  const respNombre = responsableNombre(form.responsable)
  const creadorResuelto = useMemo(
    () => resolverUsuarioGerente(usuarios, user, actor),
    [usuarios, user, actor]
  )
  const creadorNombre = form.creadoPor?.nombre || creadorResuelto.nombre || 'Gerente'

  const encargadoEsDistintoCreador = useMemo(() => {
    const actual = String(respNombre || '').trim().toLowerCase()
    const creador = String(creadorNombre || '').trim().toLowerCase()
    if (!actual || !creador || actual === creador) return false
    if (creador.startsWith('usuario actual') && actual.includes('gerente')) return false
    return true
  }, [respNombre, creadorNombre])

  const cambiarCampo = (campo, valor) => {
    if (soloLectura) return
    setForm((f) => ({ ...f, [campo]: valor }))
  }

  const cambiarUbicacionDestino = (sucursalId) => {
    if (soloLectura) return
    const s = sucursales.find((item) => String(item.id) === String(sucursalId)) || null
    setForm((f) => ({
      ...f,
      destinoUbicacionId: s ? String(s.id) : '',
      sucursalDestino: s ? s.nombre : '',
      destinoUbicacion: s
        ? {
            id: String(s.id),
            rawId: String(s.rawId ?? s.id),
            col: 'branches',
            tipo: 'branch',
            tipoLabel: 'Sucursal',
            nombre: s.nombre,
            etiqueta: s.nombre,
          }
        : null,
    }))
  }

  const aplicarSugerenciaAGrupo = (grp, rel, varsGen, unidadCobro) => {
    const precioMetroSug = obtenerPrecioMetroSugeridoRelacion(rel, varsGen)
    const metrajeRef = Number(rel?.metrajeReferencia) || 0
    const rollosActualizados = (grp.rollos || []).map((r) => {
      const metRollo = Number(r.metraje) > 0 ? Number(r.metraje) : metrajeRef
      const precioCalculado =
        precioMetroSug != null && precioMetroSug > 0
          ? calcularPrecioRolloDesdeMetro(precioMetroSug, unidadCobro, metRollo, metrajeRef)
          : r.precio
      return {
        ...r,
        metraje: Number(r.metraje) > 0 ? r.metraje : metrajeRef || Number(r.metraje) || 0,
        precio: precioCalculado,
      }
    })
    return {
      ...grp,
      unidadCobro,
      variablesGenerales: varsGen,
      rollos: rollosActualizados,
    }
  }

  const cambiarProvOTela = (campo, valor) => {
    if (soloLectura) return
    setForm((f) => {
      if (f[campo] === valor) return f
      const next = { ...f, [campo]: valor }
      const rel = obtenerRelacionPTV(relaciones, next.proveedorId, next.telaId)
      const coloresHabilitados = obtenerColoresHabilitadosParaTela(
        catalogos?.colores || [],
        catalogos?.relacionesColor || [],
        next.proveedorId,
        next.telaId
      )
      const setColoresValidos = new Set(coloresHabilitados.map((c) => String(c.id)))
      const colorDefault = coloresHabilitados[0]?.id ? String(coloresHabilitados[0].id) : ''

      const nombres = etiquetasRelacionPTV(rel)
      const gens = obtenerGeneralesRelacion(rel)
      const ords = obtenerOrdenablesRelacion(rel)

      const varsGenDefault = {}
      for (const g of gens) {
        const primero = (g.valores || []).find((v) => String(v.valor || '').trim() !== '')
        varsGenDefault[g.instanciaId] = primero ? String(primero.valor) : ''
      }

      next.grupos = next.grupos.map((grp, idx) => {
        const titulo =
          rel && nombres.length > 0 && idx === 0 && grp.titulo === TITULO_GRUPO_DEFAULT
            ? nombres.join(' · ')
            : grp.titulo
        const varsGen =
          Object.keys(grp.variablesGenerales || {}).length > 0
            ? grp.variablesGenerales
            : varsGenDefault
        const rollosConVars = (grp.rollos || []).map((rol) => {
          const ordDefault = {}
          for (const o of ords) {
            const primero = (o.valores || []).find((v) => String(v.valor || '').trim() !== '')
            ordDefault[o.instanciaId] =
              rol.variablesOrdenables?.[o.instanciaId] ?? (primero ? String(primero.valor) : '')
          }
          const colorActual = String(rol.colorId || '')
          const colorValido =
            next.proveedorId && next.telaId
              ? setColoresValidos.has(colorActual)
                ? colorActual
                : colorDefault
              : colorActual
          return {
            ...rol,
            colorId: colorValido,
            variablesOrdenables: ordDefault,
          }
        })
        return aplicarSugerenciaAGrupo(
          { ...grp, titulo: titulo || grp.titulo, rollos: rollosConVars },
          rel,
          varsGen,
          grp.unidadCobro || 'metro'
        )
      })

      if (rel?.precioUnico?.monedaId && !f.monedaId) {
        next.monedaId = String(rel.precioUnico.monedaId)
      }
      return next
    })
  }

  const cambiarVariableGeneralGrupo = (grupoId, instanciaId, valor) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => {
        if (g.id !== grupoId) return g
        const nextVars = { ...(g.variablesGenerales || {}), [instanciaId]: valor }
        return aplicarSugerenciaAGrupo(g, relacion, nextVars, g.unidadCobro || 'metro')
      }),
    }))
  }

  const cambiarTituloGrupo = (grupoId, titulo) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => (g.id !== grupoId ? g : { ...g, titulo })),
    }))
  }

  const cambiarUnidadGrupo = (grupoId, unidad) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => {
        if (g.id !== grupoId) return g
        const precioMetroSug = obtenerPrecioMetroSugeridoRelacion(
          relacion,
          g.variablesGenerales || {}
        )
        const metrajeRef = Number(relacion?.metrajeReferencia) || 0
        if (precioMetroSug == null || precioMetroSug <= 0) {
          return { ...g, unidadCobro: unidad }
        }
        const rollosActualizados = (g.rollos || []).map((r) => {
          const metRollo = Number(r.metraje) > 0 ? Number(r.metraje) : metrajeRef
          return {
            ...r,
            precio: calcularPrecioRolloDesdeMetro(precioMetroSug, unidad, metRollo, metrajeRef),
          }
        })
        return { ...g, unidadCobro: unidad, rollos: rollosActualizados }
      }),
    }))
  }

  const agregarGrupo = () => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: [
        ...f.grupos,
        crearGrupoBase(colores, `Subgrupo / Variante ${f.grupos.length + 1}`, relacion),
      ],
    }))
  }

  const quitarGrupo = (grupoId) => {
    if (soloLectura) return
    setForm((f) =>
      f.grupos.length <= 1 ? f : { ...f, grupos: f.grupos.filter((g) => g.id !== grupoId) }
    )
  }

  const agregarRollo = (grupoId) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => {
        if (g.id !== grupoId) return g
        const ultimo = g.rollos[g.rollos.length - 1]
        const colorValido =
          ultimo?.colorId && colores.some((c) => String(c.id) === String(ultimo.colorId))
            ? ultimo.colorId
            : colores[0]?.id || ''
        const metrajeRef = Number(relacion?.metrajeReferencia) || 0
        const metrajeNuevo = Number(ultimo?.metraje) > 0 ? Number(ultimo.metraje) : metrajeRef
        const precioMetroSug = obtenerPrecioMetroSugeridoRelacion(
          relacion,
          g.variablesGenerales || {}
        )
        const precioCalculado =
          precioMetroSug != null && precioMetroSug > 0
            ? calcularPrecioRolloDesdeMetro(
                precioMetroSug,
                g.unidadCobro || 'metro',
                metrajeNuevo,
                metrajeRef
              )
            : Number(ultimo?.precio) || 0
        const nueva = crearRolloBase(colorValido, metrajeNuevo, precioCalculado, ordenables)
        if (ultimo?.variablesOrdenables) {
          nueva.variablesOrdenables = { ...ultimo.variablesOrdenables }
        }
        return { ...g, rollos: [...g.rollos, nueva] }
      }),
    }))
  }

  const quitarRollo = (grupoId, rolloId) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => {
        if (g.id !== grupoId || g.rollos.length <= 1) return g
        return { ...g, rollos: g.rollos.filter((r) => r.id !== rolloId) }
      }),
    }))
  }

  const actualizarCampoRollo = (grupoId, rolloId, campo, valor) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => {
        if (g.id !== grupoId) return g
        const precioMetroSug = obtenerPrecioMetroSugeridoRelacion(
          relacion,
          g.variablesGenerales || {}
        )
        const metrajeRef = Number(relacion?.metrajeReferencia) || 0
        return {
          ...g,
          rollos: g.rollos.map((r) => {
            if (r.id !== rolloId) return r
            if (campo === 'colorId') return { ...r, colorId: String(valor || '') }
            if (campo === 'cantidad') {
              const nuevaCantidad = Math.max(1, parseInt(valor || 1, 10) || 1)
              // Regla: solo las filas de 1 rollo admiten código de tienda.
              // Si la cantidad pasa a > 1, el código se limpia (se codifica
              // después desde Stock actual → Poner prefijos).
              return {
                ...r,
                cantidad: nuevaCantidad,
                codigoTienda: nuevaCantidad === 1 ? r.codigoTienda || '' : '',
              }
            }
            if (campo === 'codigoTienda') {
              const soloNumeros = String(valor || '').replace(/[^0-9]/g, '').slice(0, 6)
              return { ...r, codigoTienda: soloNumeros }
            }
            if (campo === 'metraje') {
              const nuevoMet = Math.max(0, parseFloat(valor || 0) || 0)
              const nextPrecio =
                (g.unidadCobro || 'metro') === 'rollo' &&
                precioMetroSug != null &&
                precioMetroSug > 0
                  ? calcularPrecioRolloDesdeMetro(precioMetroSug, 'rollo', nuevoMet, metrajeRef)
                  : r.precio
              return { ...r, metraje: nuevoMet, precio: nextPrecio }
            }
            if (campo === 'precio') return { ...r, precio: Math.max(0, parseFloat(valor || 0) || 0) }
            return { ...r, [campo]: valor }
          }),
        }
      }),
    }))
  }

  const actualizarVariableRollo = (grupoId, rolloId, instanciaId, valor) => {
    if (soloLectura) return
    setForm((f) => ({
      ...f,
      grupos: f.grupos.map((g) => {
        if (g.id !== grupoId) return g
        return {
          ...g,
          rollos: g.rollos.map((r) => {
            if (r.id !== rolloId) return r
            return {
              ...r,
              variablesOrdenables: {
                ...(r.variablesOrdenables || {}),
                [instanciaId]: valor,
              },
            }
          }),
        }
      }),
    }))
  }

  const validar = () => {
    if (!form.proveedorId) return 'Selecciona un Proveedor.'
    if (!form.telaId) return 'Selecciona un Tipo de Tela.'
    if (!form.sucursalDestino || !form.destinoUbicacion) {
      return 'Selecciona la Sucursal / Almacén destino registrada en la empresa.'
    }
    const resp = normalizeResponsable(form.responsable)
    if (!resp.nombre.trim()) return 'Indica el encargado que realiza la compra / entrada directa.'
    const todos = form.grupos.flatMap((g) => g.rollos)
    const cant = todos.reduce((acc, r) => acc + Number(r.cantidad || 0), 0)
    if (todos.length === 0 || cant <= 0)
      return 'Agrega al menos un rollo/color con cantidad mayor a 0.'

    // Códigos de tienda: solo filas con cantidad = 1; el prefijo viene del
    // tipo de tela seleccionado; sin prefijo no se puede codificar aquí.
    const prefijoTela = normalizarPrefijoTela(telaSeleccionada?.prefijo || '')
    const numerosVistos = new Map()
    for (const r of todos) {
      const n = Math.floor(Number(r.codigoTienda) || 0)
      if (!n) continue
      if (Number(r.cantidad || 1) !== 1) {
        return 'Solo las filas de 1 rollo pueden llevar código de tienda. Quite el código de las filas con cantidad mayor.'
      }
      if (!prefijoTela) {
        return `El tipo de tela "${telaSeleccionada?.nombre || '—'}" no tiene prefijo definido. Defínalo en Tipos de Tela o quite los códigos.`
      }
      if (numerosVistos.has(n)) {
        return `El código ${prefijoTela}${n} está asignado a dos filas distintas de esta entrada. Cada rollo necesita un número propio.`
      }
      numerosVistos.set(n, r)
    }
    return ''
  }

  const construirPayload = (estado) => {
    const suc = (form.sucursalDestino || '').trim()
    const destinoMeta = form.destinoUbicacion || null
    const fecha = form.fechaEstado || hoyISO()
    const responsable = normalizeResponsable(form.responsable)
    const creadoPor = {
      usuarioId: form.creadoPor?.usuarioId ?? creadorResuelto.usuarioId,
      uid: form.creadoPor?.uid ?? user?.uid ?? actor?.uid ?? null,
      id: form.creadoPor?.id ?? user?.id ?? actor?.id ?? null,
      email: form.creadoPor?.email ?? creadorResuelto.email ?? '',
      nombre: creadorNombre,
    }

    const base = { historial: form.historial.length > 0 ? clonar(form.historial) : [] }
    if (base.historial.length === 0) {
      registrarHistorial(base, {
        fecha,
        responsable,
        de: null,
        a: 'Borrador',
        observacion: `Entrada directa creada por ${creadoPor.nombre} · Destino: ${suc}.`,
        actor,
      })
    }
    if (estado === 'Finalizado') {
      registrarHistorial(base, {
        fecha,
        responsable,
        de: 'Borrador',
        a: 'Finalizado',
        observacion: `Entrada directa ingresada directamente al stock de ${suc}.`,
        actor,
      })
    }

    return {
      esEntradaDirecta: true,
      presupuestoId: null,
      origenCompra: 'bolivia',
      codigo: form.codigo,
      proveedorId: form.proveedorId,
      telaId: form.telaId,
      monedaId: form.monedaId,
      creadoPor,
      responsable,
      sucursalDestino: suc,
      destinoUbicacionId: form.destinoUbicacionId || '',
      destinoUbicacion: destinoMeta,
      fechaEstado: fecha,
      estado,
      gruposDirectos: clonar(form.grupos),
      historial: base.historial,
    }
  }

  const guardarBorrador = async () => {
    if (soloLectura || !canWrite) return
    const err = validar()
    if (err) {
      setError(err)
      return
    }
    setError('')
    setSaving('borrador')
    try {
      const payload = construirPayload('Borrador')
      if (form.id) {
        const diferencias = diferenciasEntre(initial, payload, CAMPOS_AUDITABLES).map((d) => ({
          campo: d.campo,
          antes: d.antes,
          despues: d.despues,
        }))
        await editarTextil(envId, TEXTIL_COLS.pedidos, form.id, payload, {
          actor,
          companyId,
          registroLabel: form.codigo,
          diferencias,
          operacion: 'editar',
        })
        toast.success(`Borrador ${form.codigo} actualizado.`)
      } else {
        await crearTextil(envId, TEXTIL_COLS.pedidos, companyId, payload, {
          actor,
          companyId,
          registroLabel: form.codigo,
          diferencias: [],
          operacion: 'crear',
        })
        toast.success(`Borrador ${form.codigo} guardado.`)
      }
      onSaved()
    } catch (e) {
      setError(e?.message || 'No se pudo guardar el borrador.')
    } finally {
      setSaving(null)
    }
  }

  const pasarDirectoAStock = async () => {
    if (soloLectura || !canWrite) return
    const err = validar()
    if (err) {
      setError(err)
      return
    }
    // Códigos de tienda: verifica contra TODO el sistema antes de crear los
    // rollos (un número ya ocupado bloquea; un salto pide confirmación).
    const prefijoTela = normalizarPrefijoTela(telaSeleccionada?.prefijo || '')
    const numerosPedidos = form.grupos
      .flatMap((g) => g.rollos)
      .filter(
        (r) =>
          Number(r.cantidad || 1) === 1 && Math.floor(Number(r.codigoTienda) || 0) > 0
      )
      .map((r) => Math.floor(Number(r.codigoTienda)))
    if (numerosPedidos.length > 0 && prefijoTela) {
      try {
        const usados = await numerosUsadosCodigoTienda(envId)
        for (const n of numerosPedidos) {
          const an = analizarNumeroCodigoTienda(n, usados)
          if (!an.ok) {
            setError(an.error)
            return
          }
          if (an.salto) {
            const listaSalto = an.faltantes.map((f) => `${prefijoTela}${f}`).join(', ')
            const ok = await confirm({
              title: 'Salto en la numeración',
              message: `El número ${prefijoTela}${n} deja vacíos los códigos ${listaSalto} (el correlativo global del sistema va por el máximo usado). ¿Desea mantener ${prefijoTela}${n} de todas formas?`,
              type: 'warning',
              confirmText: `Mantener ${prefijoTela}${n}`,
              cancelText: 'Cancelar',
            })
            if (!ok) return
          }
        }
      } catch {
        // Si la verificación previa falla por conexión, el guardado continúa;
        // los rollos se crean sin bloquear por un error de lectura.
      }
    }
    if (form.monedaId && !esMonedaBolivianos(form.monedaId, monedas)) {
      const mon = buscarPorId(monedas, form.monedaId)
      const nombreMon = mon ? `${mon.nombre} (${mon.codigo})` : 'otra moneda'
      const ok = await confirm({
        title: 'Moneda distinta a Bolivianos',
        message: `Advertencia: la moneda seleccionada es ${nombreMon}, cuando en compras directas de Bolivia generalmente se usa Bolivianos (BOB). ¿Desea continuar con esta moneda e ingresar directo al stock de ${form.sucursalDestino}?`,
        type: 'warning',
        confirmText: 'Pasar directo a Stock actual >',
        cancelText: 'Cancelar',
      })
      if (!ok) return
    }
    setError('')
    setSaving('stock')
    try {
      const payload = construirPayload('Finalizado')
      let pedidoId = form.id
      if (form.id) {
        const diferencias = diferenciasEntre(initial, payload, CAMPOS_AUDITABLES).map((d) => ({
          campo: d.campo,
          antes: d.antes,
          despues: d.despues,
        }))
        await editarTextil(envId, TEXTIL_COLS.pedidos, form.id, payload, {
          actor,
          companyId,
          registroLabel: form.codigo,
          diferencias,
          operacion: 'finalizar',
        })
      } else {
        pedidoId = await crearTextil(envId, TEXTIL_COLS.pedidos, companyId, payload, {
          actor,
          companyId,
          registroLabel: form.codigo,
          diferencias: [],
          operacion: 'finalizar',
        })
      }
      const docPedido = { ...payload, id: pedidoId }
      const res = await ingresarAStockActual(envId, companyId, docPedido, catalogos, actor)
      toast.success(
        res.stockSucursalCreado
          ? `Entrada directa ${form.codigo} ingresada directo al stock de ${res.sucursalNombre} (${res.creados} lote${res.creados === 1 ? '' : 's'}).`
          : `Entrada directa ${form.codigo} pasada a Stock actual (${res.creados} registro${res.creados === 1 ? '' : 's'}).`
      )
      onSaved()
    } catch (e) {
      setError(e?.message || 'No se pudo pasar la entrada a Stock actual.')
    } finally {
      setSaving(null)
    }
  }

  const esFinalizado = String(initial?.estado || '').trim() === 'Finalizado'

  return (
    <div className="ed-screen">
      <EntradaResponsivoStyles />

      <nav className="subview-breadcrumb" aria-label="Ubicación actual">
        <button type="button" className="crumb-link" onClick={onBack}>
          <Icon name="store" size={14} /> Entrada directa
        </button>
        <span className="crumb-sep">
          <Icon name="chevron-right" size={14} />
        </span>
        <span className="crumb-current">{form.codigo}</span>
      </nav>

      <PageHeader
        icon="store"
        title={
          soloLectura
            ? esFinalizado
              ? `Ingreso Directo Finalizado (${form.codigo})`
              : `Ver Entrada Directa (${form.codigo})`
            : form.id
              ? `Editar Entrada Directa (${form.codigo})`
              : `Nueva Entrada Directa (${form.codigo})`
        }
        description={
          soloLectura
            ? esFinalizado
              ? 'Ingreso finalizado (solo lectura): este registro ya pasó a stock y no se puede editar.'
              : 'Vista de Ver (bloqueada / solo lectura): los campos no se pueden editar.'
            : 'Compra en Bolivia · Al pasar a Stock actual ingresa directo al stock de la sucursal seleccionada.'
        }
      />

      <form className="form-grid" onSubmit={(e) => e.preventDefault()} noValidate>
        <Field label="Proveedor (Bolivia)" required={!soloLectura} htmlFor="ed-prov">
          {soloLectura ? (
            <span className="ed-readonly-label">
              {provSeleccionado
                ? `${provSeleccionado.codigo ? `${provSeleccionado.codigo} - ` : ''}${provSeleccionado.nombre}`
                : '—'}
            </span>
          ) : (
            <select
              id="ed-prov"
              className="select"
              value={form.proveedorId}
              onChange={(e) => cambiarProvOTela('proveedorId', e.target.value)}
            >
              <option value="">-- Seleccione Proveedor --</option>
              {(catalogos?.proveedores || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo ? `${p.codigo} - ` : ''}
                  {p.nombre}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Tipo de Tela" required={!soloLectura} htmlFor="ed-tela">
          {soloLectura ? (
            <span className="ed-readonly-label">
              {telaSeleccionada
                ? `${telaSeleccionada.codigo ? `${telaSeleccionada.codigo} - ` : ''}${telaSeleccionada.nombre}`
                : '—'}
            </span>
          ) : (
            <select
              id="ed-tela"
              className="select"
              value={form.telaId}
              onChange={(e) => cambiarProvOTela('telaId', e.target.value)}
            >
              <option value="">-- Seleccione Tela --</option>
              {(catalogos?.telas || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.codigo ? `${t.codigo} - ` : ''}
                  {t.nombre}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field
          label="Sucursal / Almacén destino"
          required={!soloLectura}
          htmlFor="ed-sucursal"
          hint={
            soloLectura
              ? 'Campo bloqueado en vista de solo lectura.'
              : esResponsableSucursal
                ? sucursales.length > 0
                  ? 'Sucursal activa seleccionada en la cabecera.'
                  : 'No tiene una sucursal habilitada asignada en este momento.'
                : sucursales.length > 0
                  ? 'Ingresa directo al inventario/stock de la sucursal elegida.'
                  : 'No hay sucursales activas registradas en esta empresa.'
          }
        >
          {soloLectura ? (
            <span className="ed-readonly-label">{form.sucursalDestino || 'Sin definir'}</span>
          ) : (
            <select
              id="ed-sucursal"
              className="select"
              value={form.destinoUbicacionId || ''}
              onChange={(e) => cambiarUbicacionDestino(e.target.value)}
            >
              <option value="">Seleccione la sucursal de destino…</option>
              {sucursales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Fecha" required={!soloLectura} htmlFor="ed-fecha">
          {soloLectura ? (
            <span className="ed-readonly-label">{form.fechaEstado || '—'}</span>
          ) : (
            <input
              id="ed-fecha"
              className="input"
              type="date"
              value={form.fechaEstado}
              onChange={(e) => cambiarCampo('fechaEstado', e.target.value)}
            />
          )}
        </Field>

        <Field label="Moneda (Generalmente BOB)" htmlFor="ed-moneda">
          {soloLectura ? (
            <span className="ed-readonly-label">
              {monActual?.nombre ? `${monActual.nombre} (${monCodigo})` : monCodigo}
            </span>
          ) : (
            <select
              id="ed-moneda"
              className="select"
              value={form.monedaId || ''}
              onChange={(e) => cambiarCampo('monedaId', e.target.value)}
            >
              {monedas.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre} ({m.codigo})
                </option>
              ))}
            </select>
          )}
        </Field>

        <div className="span-2">
          {soloLectura ? (
            <Field label="Encargado que pide / compra">
              <span className="ed-readonly-label">{respNombre || '—'}</span>
            </Field>
          ) : (
            <>
              <ResponsableField
                label="Encargado que pide / compra *"
                required
                users={usuarios}
                value={form.responsable}
                onChange={(resp) => cambiarCampo('responsable', resp)}
                idPrefix="ed-resp"
              />
              {encargadoEsDistintoCreador ? (
                <div
                  style={{
                    marginTop: 6,
                    padding: '8px 12px',
                    borderRadius: 6,
                    background: '#fffbeb',
                    border: '1px solid #f59e0b',
                    borderLeft: '4px solid #d97706',
                    color: '#92400e',
                    fontSize: '0.82rem',
                  }}
                  role="note"
                >
                  <strong>Aviso:</strong> Como creador aparecerá <strong>{creadorNombre}</strong>,
                  pero el encargado asignado será <strong>{respNombre}</strong>.
                </div>
              ) : null}
            </>
          )}
        </div>

        {avisoMoneda ? (
          <div
            className="span-2"
            style={{
              marginTop: 4,
              padding: '10px 14px',
              borderRadius: 6,
              background: '#fffbeb',
              border: '1px solid #f59e0b',
              borderLeft: '4px solid #d97706',
              color: '#92400e',
              fontSize: '0.88rem',
            }}
            role="alert"
          >
            <strong>Advertencia de moneda:</strong> Estás registrando esta entrada directa en{' '}
            <strong>
              {monActual?.nombre} ({monCodigo})
            </strong>
            . Generalmente las compras directas en Bolivia se registran en{' '}
            <strong>Bolivianos (BOB)</strong>.
          </div>
        ) : null}

        {!soloLectura && relacion ? (
          <div
            className="span-2"
            style={{
              marginTop: 4,
              padding: '10px 14px',
              borderRadius: 6,
              background: '#f0f9ff',
              border: '1px solid #a7f3d0',
              borderLeft: '4px solid #0d9488',
              color: '#0f766e',
              fontSize: '0.85rem',
            }}
          >
            <Icon name="info" size={14} /> Configuración encontrada para este proveedor y tela en
            variables
            {descripcionRelacionPTV(relacion, unidades)
              ? ` (${descripcionRelacionPTV(relacion, unidades)})`
              : ''}
            .
            {relacion.metrajeReferencia
              ? ` Metraje ref.: ${formatear5Decimales(relacion.metrajeReferencia)} m.`
              : ''}{' '}
            El precio sugerido por metro se autocompleta y se adapta si eliges cobro por rollo.
          </div>
        ) : null}
      </form>

      <div className="textil-cards">
        {form.grupos.map((grp, gIdx) => {
          const precioMetroSug = obtenerPrecioMetroSugeridoRelacion(
            relacion,
            grp.variablesGenerales || {}
          )
          return (
            <div className="textil-card" key={grp.id}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    flex: 1,
                  }}
                >
                  {soloLectura ? (
                    <span className="ed-readonly-label" style={{ fontWeight: 600 }}>
                      {grp.titulo || TITULO_GRUPO_DEFAULT} ·{' '}
                      {grp.unidadCobro === 'rollo' ? 'Cobro por rollo' : 'Cobro por metro'}
                    </span>
                  ) : (
                    <>
                      <input
                        className="input"
                        style={{ minWidth: 180, flex: 1, fontWeight: 600 }}
                        value={grp.titulo}
                        onChange={(e) => cambiarTituloGrupo(grp.id, e.target.value)}
                        placeholder="Descripción / variante"
                        aria-label={`Título del bloque ${gIdx + 1}`}
                      />
                      <select
                        className="select"
                        value={grp.unidadCobro}
                        onChange={(e) => cambiarUnidadGrupo(grp.id, e.target.value)}
                        aria-label={`Unidad de cobro del bloque ${gIdx + 1}`}
                      >
                        <option value="metro">Cobro por metro (Cant × Metraje × Precio)</option>
                        <option value="rollo">Cobro por rollo (Cant × Precio)</option>
                      </select>
                    </>
                  )}
                </div>
                {!soloLectura ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => agregarRollo(grp.id)}
                    >
                      <Icon name="plus" size={14} /> Agregar fila / rollo
                    </button>
                    {form.grupos.length > 1 ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-soft"
                        onClick={() => quitarGrupo(grp.id)}
                      >
                        <Icon name="trash" size={14} /> Quitar bloque
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {!soloLectura && precioMetroSug != null && precioMetroSug > 0 ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 8 }}>
                  Precio sugerido base (por metro):{' '}
                  <strong>
                    {formatear5Decimales(precioMetroSug)} {monCodigo}
                  </strong>
                  {grp.unidadCobro === 'rollo'
                    ? ' · Calculado automáticamente por rollo según el metraje.'
                    : ' · Aplicado por metro.'}
                </div>
              ) : null}

              {generales.length > 0 ? (
                <div
                  className="ed-vars-bar"
                  aria-label={`Variables generales del bloque ${gIdx + 1}`}
                >
                  {generales.map((g) => {
                    const opciones = (g.valores || []).filter(
                      (v) => String(v.valor || '').trim() !== ''
                    )
                    const valorActual = grp.variablesGenerales?.[g.instanciaId] ?? ''
                    return (
                      <div key={g.instanciaId} className="ed-var-box">
                        <span>{g.etiquetaInstancia || g.nombreBase}</span>
                        {soloLectura ? (
                          <span
                            className="ed-readonly-label"
                            style={{ minHeight: 30, padding: '4px 8px' }}
                          >
                            {formatearValorConUnidad(g, valorActual, unidades) || '—'}
                          </span>
                        ) : opciones.length > 0 ? (
                          <select
                            className="select"
                            value={valorActual}
                            onChange={(e) =>
                              cambiarVariableGeneralGrupo(grp.id, g.instanciaId, e.target.value)
                            }
                          >
                            <option value="">-- Seleccione --</option>
                            {opciones.map((v) => {
                              const u = v.unidadId ? buscarPorId(unidades, v.unidadId) : null
                              const txt = `${v.valor}${u?.abreviatura ? ` ${u.abreviatura}` : ''}`
                              return (
                                <option key={v.id} value={String(v.valor)}>
                                  {txt}
                                </option>
                              )
                            })}
                          </select>
                        ) : (
                          <input
                            className="input"
                            placeholder={`Valor de ${g.etiquetaInstancia || g.nombreBase}`}
                            value={valorActual}
                            onChange={(e) =>
                              cambiarVariableGeneralGrupo(grp.id, g.instanciaId, e.target.value)
                            }
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : null}

              <div className="table-wrap ed-desktop-only">
                <div className="table-scroll">
                  <table className="table" aria-label={`Rollos del bloque ${gIdx + 1}`}>
                    <thead>
                      <tr>
                        <th>Color</th>
                        <th>Cant. Rollos</th>
                        <th>Metraje (m)</th>
                        <th>Código tienda</th>
                        {ordenables.map((o) => (
                          <th key={o.instanciaId}>{o.etiquetaInstancia || o.nombreBase}</th>
                        ))}
                        <th>
                          Precio ({grp.unidadCobro === 'rollo' ? 'rollo' : 'metro'} · {monCodigo})
                        </th>
                        <th>Subtotal</th>
                        <th>Observación</th>
                        {!soloLectura ? <th className="cell-actions">Quitar</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {grp.rollos.map((rol) => {
                        const sub = subtotalRollo(rol, grp.unidadCobro)
                        const precioMetroEq = calcularPrecioMetroEquivalente(rol, grp.unidadCobro)
                        return (
                          <tr key={rol.id}>
                            <td>
                              <ColorSelectBuscador
                                colores={colores}
                                value={rol.colorId || ''}
                                onChange={(val) =>
                                  actualizarCampoRollo(grp.id, rol.id, 'colorId', val)
                                }
                                disabled={soloLectura}
                              />
                            </td>
                            <td>
                              {soloLectura ? (
                                <span className="ed-readonly-pill">{rol.cantidad}</span>
                              ) : (
                                <input
                                  className="input mini-input"
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={rol.cantidad}
                                  onChange={(e) =>
                                    actualizarCampoRollo(grp.id, rol.id, 'cantidad', e.target.value)
                                  }
                                  aria-label="Cantidad de rollos"
                                />
                              )}
                            </td>
                            <td>
                              {soloLectura ? (
                                <span className="ed-readonly-pill">
                                  {formatear5Decimales(Number(rol.metraje || 0))}
                                </span>
                              ) : (
                                <input
                                  className="input mini-input"
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={rol.metraje}
                                  onChange={(e) =>
                                    actualizarCampoRollo(grp.id, rol.id, 'metraje', e.target.value)
                                  }
                                  aria-label="Metraje por rollo"
                                />
                              )}
                            </td>
                            <td>
                              {Number(rol.cantidad || 1) !== 1 ? (
                                <span
                                  className="cell-sub"
                                  title="Solo las filas de 1 rollo admiten código aquí; los lotes se codifican en Stock actual → Poner prefijos"
                                  style={{ maxWidth: 130, display: 'inline-block' }}
                                >
                                  Se codifica en Stock
                                </span>
                              ) : soloLectura ? (
                                <span className="ed-readonly-pill">
                                  {rol.codigoTienda ? `${prefijoTelaEdicion}${rol.codigoTienda}` : '—'}
                                </span>
                              ) : prefijoTelaEdicion ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                  <span style={{ fontWeight: 800, color: '#15803d' }}>{prefijoTelaEdicion}</span>
                                  <input
                                    className="input mini-input"
                                    inputMode="numeric"
                                    placeholder="Nº"
                                    value={rol.codigoTienda || ''}
                                    onChange={(e) =>
                                      actualizarCampoRollo(grp.id, rol.id, 'codigoTienda', e.target.value)
                                    }
                                    aria-label="Número de código de tienda"
                                    style={{ maxWidth: 92 }}
                                  />
                                </div>
                              ) : (
                                <span
                                  className="cell-sub"
                                  title="Defina un prefijo en Tipos de Tela para poder codificar"
                                  style={{ maxWidth: 150, display: 'inline-block' }}
                                >
                                  Define un prefijo en Tipos de Tela
                                </span>
                              )}
                            </td>
                            {ordenables.map((o) => {
                              const opciones = (o.valores || []).filter(
                                (v) => String(v.valor || '').trim() !== ''
                              )
                              const valActual = rol.variablesOrdenables?.[o.instanciaId] ?? ''
                              return (
                                <td key={o.instanciaId}>
                                  {soloLectura ? (
                                    <span className="ed-readonly-pill">
                                      {formatearValorConUnidad(o, valActual, unidades) || '—'}
                                    </span>
                                  ) : opciones.length > 0 ? (
                                    <select
                                      className="select"
                                      style={{ minWidth: 110 }}
                                      value={valActual}
                                      onChange={(e) =>
                                        actualizarVariableRollo(
                                          grp.id,
                                          rol.id,
                                          o.instanciaId,
                                          e.target.value
                                        )
                                      }
                                      aria-label={o.etiquetaInstancia || o.nombreBase}
                                    >
                                      <option value="">--</option>
                                      {opciones.map((v) => (
                                        <option key={v.id} value={String(v.valor)}>
                                          {v.valor}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      className="input"
                                      style={{ width: 105 }}
                                      placeholder={o.etiquetaInstancia || o.nombreBase}
                                      value={valActual}
                                      onChange={(e) =>
                                        actualizarVariableRollo(
                                          grp.id,
                                          rol.id,
                                          o.instanciaId,
                                          e.target.value
                                        )
                                      }
                                      aria-label={o.etiquetaInstancia || o.nombreBase}
                                    />
                                  )}
                                </td>
                              )
                            })}
                            <td>
                              {soloLectura ? (
                                <span className="ed-readonly-pill">
                                  <strong>{formatear5Decimales(Number(rol.precio || 0))}</strong>{' '}
                                  {monCodigo}
                                </span>
                              ) : (
                                <input
                                  className="input mini-input"
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={rol.precio}
                                  onChange={(e) =>
                                    actualizarCampoRollo(grp.id, rol.id, 'precio', e.target.value)
                                  }
                                  aria-label="Precio"
                                  style={{
                                    width: 95,
                                    fontWeight: 700,
                                    background: 'var(--primary-soft)',
                                    borderColor: 'var(--primary-border)',
                                    color: '#065f46',
                                  }}
                                />
                              )}
                              {precioMetroEq != null ? (
                                <div
                                  style={{
                                    fontSize: '0.73rem',
                                    color: 'var(--text-muted)',
                                    marginTop: 3,
                                  }}
                                >
                                  <strong>{formatear5Decimales(precioMetroEq)}</strong> {monCodigo}
                                  /m
                                </div>
                              ) : null}
                            </td>
                            <td>
                              <strong>{formatear5Decimales(sub)}</strong>{' '}
                              <span className="cell-sub">{monCodigo}</span>
                            </td>
                            <td>
                              {soloLectura ? (
                                <span className="ed-readonly-pill">{rol.observacion || '—'}</span>
                              ) : (
                                <input
                                  className="input"
                                  style={{ width: 140 }}
                                  placeholder="Nota / variante"
                                  value={rol.observacion}
                                  onChange={(e) =>
                                    actualizarCampoRollo(
                                      grp.id,
                                      rol.id,
                                      'observacion',
                                      e.target.value
                                    )
                                  }
                                  aria-label="Observación del rollo"
                                />
                              )}
                            </td>
                            {!soloLectura ? (
                              <td className="cell-actions">
                                {grp.rollos.length > 1 ? (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger-soft"
                                    onClick={() => quitarRollo(grp.id, rol.id)}
                                    aria-label="Quitar fila"
                                  >
                                    <Icon name="x" size={14} />
                                  </button>
                                ) : (
                                  <span className="cell-sub">—</span>
                                )}
                              </td>
                            ) : null}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="ed-mobile-only">
                {grp.rollos.map((rol) => {
                  const sub = subtotalRollo(rol, grp.unidadCobro)
                  const precioMetroEq = calcularPrecioMetroEquivalente(rol, grp.unidadCobro)
                  return (
                    <div key={rol.id} className="rollo-mini-card">
                      <div className="rollo-mini-row">
                        <div style={{ flex: 1 }}>
                          <ColorSelectBuscador
                            colores={colores}
                            value={rol.colorId || ''}
                            onChange={(val) =>
                              actualizarCampoRollo(grp.id, rol.id, 'colorId', val)
                            }
                            compact
                            disabled={soloLectura}
                          />
                        </div>
                        {!soloLectura && grp.rollos.length > 1 ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-soft"
                            onClick={() => quitarRollo(grp.id, rol.id)}
                            aria-label="Quitar fila"
                          >
                            <Icon name="x" size={14} />
                          </button>
                        ) : null}
                      </div>

                      {ordenables.length > 0 ? (
                        <div
                          className="rollo-mini-grid"
                          style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}
                        >
                          {ordenables.map((o) => {
                            const opciones = (o.valores || []).filter(
                              (v) => String(v.valor || '').trim() !== ''
                            )
                            const valActual = rol.variablesOrdenables?.[o.instanciaId] ?? ''
                            return (
                              <div key={o.instanciaId} className="rollo-mini-field">
                                <span>{o.etiquetaInstancia || o.nombreBase}</span>
                                {soloLectura ? (
                                  <span className="ed-readonly-pill">
                                    {formatearValorConUnidad(o, valActual, unidades) || '—'}
                                  </span>
                                ) : opciones.length > 0 ? (
                                  <select
                                    className="select"
                                    value={valActual}
                                    onChange={(e) =>
                                      actualizarVariableRollo(
                                        grp.id,
                                        rol.id,
                                        o.instanciaId,
                                        e.target.value
                                      )
                                    }
                                  >
                                    <option value="">--</option>
                                    {opciones.map((v) => (
                                      <option key={v.id} value={String(v.valor)}>
                                        {v.valor}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    className="input"
                                    value={valActual}
                                    onChange={(e) =>
                                      actualizarVariableRollo(
                                        grp.id,
                                        rol.id,
                                        o.instanciaId,
                                        e.target.value
                                      )
                                    }
                                  />
                                )}
                              </div>
                            )
                          })}
                        </div>
                      ) : null}

                      <div className="rollo-mini-grid">
                        <div className="rollo-mini-field">
                          <span>Rollos</span>
                          {soloLectura ? (
                            <span className="ed-readonly-pill">{rol.cantidad}</span>
                          ) : (
                            <input
                              className="input"
                              type="number"
                              min="1"
                              step="1"
                              value={rol.cantidad}
                              onChange={(e) =>
                                actualizarCampoRollo(grp.id, rol.id, 'cantidad', e.target.value)
                              }
                            />
                          )}
                        </div>
                        <div className="rollo-mini-field">
                          <span>Metraje (m)</span>
                          {soloLectura ? (
                            <span className="ed-readonly-pill">
                              {formatear5Decimales(Number(rol.metraje || 0))}
                            </span>
                          ) : (
                            <input
                              className="input"
                              type="number"
                              min="0"
                              step="any"
                              value={rol.metraje}
                              onChange={(e) =>
                                actualizarCampoRollo(grp.id, rol.id, 'metraje', e.target.value)
                              }
                            />
                          )}
                        </div>
                        <div className="rollo-mini-field">
                          <span>Código tienda ({prefijoTelaEdicion || 'sin prefijo'})</span>
                          {Number(rol.cantidad || 1) !== 1 ? (
                            <span className="ed-readonly-pill">Se codifica en Stock</span>
                          ) : soloLectura ? (
                            <span className="ed-readonly-pill">
                              {rol.codigoTienda ? `${prefijoTelaEdicion}${rol.codigoTienda}` : '—'}
                            </span>
                          ) : prefijoTelaEdicion ? (
                            <input
                              className="input"
                              inputMode="numeric"
                              placeholder="Nº"
                              value={rol.codigoTienda || ''}
                              onChange={(e) =>
                                actualizarCampoRollo(grp.id, rol.id, 'codigoTienda', e.target.value)
                              }
                            />
                          ) : (
                            <span className="ed-readonly-pill">Define un prefijo en Tipos de Tela</span>
                          )}
                        </div>
                        <div className="rollo-mini-field">
                          <span>
                            Precio ({grp.unidadCobro === 'rollo' ? 'rollo' : 'm'} · {monCodigo})
                          </span>
                          {soloLectura ? (
                            <span className="ed-readonly-pill">
                              <strong>{formatear5Decimales(Number(rol.precio || 0))}</strong>
                            </span>
                          ) : (
                            <input
                              className="input"
                              type="number"
                              min="0"
                              step="any"
                              value={rol.precio}
                              onChange={(e) =>
                                actualizarCampoRollo(grp.id, rol.id, 'precio', e.target.value)
                              }
                              style={{ fontWeight: 700 }}
                            />
                          )}
                          {precioMetroEq != null ? (
                            <span style={{ fontSize: '0.7rem', color: '#065f46', marginTop: 2 }}>
                              ≈ {formatear5Decimales(precioMetroEq)} {monCodigo}/m
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="rollo-mini-footer">
                        {soloLectura ? (
                          <span className="ed-readonly-pill" style={{ flex: 1 }}>
                            {rol.observacion || 'Sin observación'}
                          </span>
                        ) : (
                          <input
                            className="input"
                            style={{ flex: 1, minWidth: 0, padding: '4px 8px', fontSize: '0.8rem' }}
                            placeholder="Observación / nota"
                            value={rol.observacion}
                            onChange={(e) =>
                              actualizarCampoRollo(grp.id, rol.id, 'observacion', e.target.value)
                            }
                            aria-label="Observación del rollo"
                          />
                        )}
                        <span>
                          Sub: <strong>{formatear5Decimales(sub)}</strong> {monCodigo}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {!soloLectura ? (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-outline" onClick={agregarGrupo}>
            <Icon name="plus" size={16} /> Agregar otro bloque / variante
          </button>
        </div>
      ) : null}

      {form.historial.length > 0 ? (
        <div className="textil-card" style={{ marginTop: 14 }}>
          <h3>Historial del pedido</h3>
          {form.historial.map((h, i) => (
            <div className="git-entry" key={i}>
              <div style={{ fontSize: 12.5 }}>
                <strong>
                  {h.fecha || '—'} {h.hora || ''}
                </strong>{' '}
                · {h.responsable || '—'}
                {h.de || h.a ? ` · ${h.de || '(inicio)'} → ${h.a}` : ''}
              </div>
              {h.observacion ? <div className="cell-sub">{h.observacion}</div> : null}
              {Array.isArray(h.cambiosGit) && h.cambiosGit.length > 0 ? (
                <div className="git-diff">
                  {h.cambiosGit.map((c, j) => (
                    <div key={j}>{typeof c === 'string' ? c : JSON.stringify(c)}</div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="textil-card" style={{ marginTop: 14, borderLeft: '4px solid #16a34a' }}>
        <h3>
          {esFinalizado
            ? 'Resumen del Ingreso Directo Finalizado (Solo lectura)'
            : 'Resumen del Pedido Directo (Borrador → Stock de Sucursal)'}
        </h3>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: '0.9rem' }}>
          <div>
            Creador: <strong>{creadorNombre}</strong>
          </div>
          <div>
            Encargado: <strong>{respNombre}</strong>
          </div>
          <div>
            Sucursal destino: <strong>{form.sucursalDestino || 'Por definir'}</strong>
          </div>
          <div>
            Total rollos: <strong>{totalRollos}</strong>
          </div>
          <div>
            Metraje total aprox.: <strong>{formatear5Decimales(totalMetros)} m</strong>
          </div>
          <div>
            Total:{' '}
            <strong>
              {formatear5Decimales(totalMonto)} {monCodigo}
            </strong>
          </div>
        </div>

        <div className="ed-resumen-detalle">
          <div className="ed-resumen-detalle-head">
            Tipo de tela: <strong>{telaSeleccionada?.nombre || 'Sin seleccionar'}</strong> · Proveedor:{' '}
            <strong>{provSeleccionado?.nombre || 'Sin seleccionar'}</strong>
          </div>
          {lineasResumenRollos.length > 0 ? (
            <ul className="ed-resumen-lista">
              {lineasResumenRollos.map((linea) => (
                <li key={linea}>{linea}</li>
              ))}
            </ul>
          ) : (
            <div className="cell-sub">Sin rollos registrados aún.</div>
          )}
        </div>

        {error ? (
          <div className="resp-warn" role="alert" style={{ marginTop: 10 }}>
            <Icon name="alert" size={13} /> {error}
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onBack}
            disabled={Boolean(saving)}
          >
            ← Volver
          </button>
          {!soloLectura && canWrite ? (
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={guardarBorrador}
                disabled={Boolean(saving)}
              >
                {saving === 'borrador' ? (
                  <Spinner size={16} />
                ) : (
                  <Icon name="save" size={16} />
                )}{' '}
                Guardar Borrador
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={pasarDirectoAStock}
                disabled={Boolean(saving)}
              >
                {saving === 'stock' ? (
                  <Spinner size={16} />
                ) : (
                  <Icon name="warehouse" size={16} />
                )}{' '}
                Pasar directo a Stock actual &gt;
              </button>
            </>
          ) : (
            <span className="cell-sub">
              {esFinalizado
                ? 'Registro finalizado: solo consulta del contenido.'
                : 'Solo lectura: vista bloqueada para ver únicamente.'}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

function construirBorrador(
  initial,
  codigo,
  catalogos,
  actor,
  usuarios = [],
  user = null,
  { sucursalesDisponibles = [], esResponsableSucursal = false } = {}
) {
  const monedas = catalogos?.monedas || []
  const sucursales =
    sucursalesDisponibles.length > 0 ? sucursalesDisponibles : catalogos?.ubicaciones || []
  const resuelto = resolverUsuarioGerente(usuarios, user, actor)
  const nombreCreador = resuelto.nombre
  const idCreador = resuelto.usuarioId

  if (initial) {
    const coloresIniciales = obtenerColoresHabilitadosParaTela(
      catalogos?.colores || [],
      catalogos?.relacionesColor || [],
      initial.proveedorId,
      initial.telaId
    )
    const grupos =
      Array.isArray(initial.gruposDirectos) && initial.gruposDirectos.length > 0
        ? clonar(initial.gruposDirectos)
        : convertirConfiguracionesAGrupos(initial.configuraciones)
    const creadoInicialNombre = String(initial.creadoPor?.nombre || '').trim()
    const creadoFinal =
      creadoInicialNombre && !creadoInicialNombre.toLowerCase().startsWith('usuario actual')
        ? initial.creadoPor
        : { usuarioId: idCreador, email: resuelto.email, nombre: nombreCreador }
    const nombreInicial = initial.sucursalDestino || initial.direccionDestino || ''
    const matchSuc =
      sucursales.find((s) => String(s.id) === String(initial.destinoUbicacionId || '')) ||
      sucursales.find((s) => normalizarTexto(s.nombre) === normalizarTexto(nombreInicial)) ||
      null
    return {
      id: initial.id,
      codigo: initial.codigo || codigo,
      proveedorId: String(initial.proveedorId || ''),
      telaId: String(initial.telaId || ''),
      creadoPor: creadoFinal,
      responsable: normalizeResponsable(initial.responsable),
      destinoUbicacionId: matchSuc ? String(matchSuc.id) : '',
      sucursalDestino: matchSuc ? matchSuc.nombre : nombreInicial,
      destinoUbicacion: matchSuc
        ? {
            id: String(matchSuc.id),
            rawId: String(matchSuc.rawId ?? matchSuc.id),
            col: 'branches',
            tipo: 'branch',
            tipoLabel: 'Sucursal',
            nombre: matchSuc.nombre,
            etiqueta: matchSuc.nombre,
          }
        : null,
      fechaEstado: initial.fechaEstado || hoyISO(),
      monedaId: initial.monedaId || obtenerMonedaBobId(monedas),
      grupos: grupos.length > 0 ? grupos : [crearGrupoBase(coloresIniciales)],
      historial: Array.isArray(initial.historial) ? clonar(initial.historial) : [],
    }
  }

  const coloresGenerales = (catalogos?.colores || []).filter(
    (c) => c && !c.deleted && c.enabled !== false
  )

  const preseleccionarUnica =
    esResponsableSucursal && sucursales.length === 1 ? sucursales[0] : null

  return {
    id: null,
    codigo: codigo || '',
    proveedorId: '',
    telaId: '',
    creadoPor: {
      usuarioId: idCreador,
      uid: user?.uid ?? actor?.uid ?? null,
      id: user?.id ?? actor?.id ?? null,
      email: resuelto.email,
      nombre: nombreCreador,
    },
    responsable: nombreCreador
      ? { tipo: 'usuario', usuarioId: idCreador, nombre: nombreCreador }
      : { tipo: 'manual', usuarioId: null, nombre: '' },
    destinoUbicacionId: preseleccionarUnica ? String(preseleccionarUnica.id) : '',
    sucursalDestino: preseleccionarUnica ? preseleccionarUnica.nombre : '',
    destinoUbicacion: preseleccionarUnica
      ? {
          id: String(preseleccionarUnica.id),
          rawId: String(preseleccionarUnica.rawId ?? preseleccionarUnica.id),
          col: 'branches',
          tipo: 'branch',
          tipoLabel: 'Sucursal',
          nombre: preseleccionarUnica.nombre,
          etiqueta: preseleccionarUnica.nombre,
        }
      : null,
    fechaEstado: hoyISO(),
    monedaId: obtenerMonedaBobId(monedas),
    grupos: [crearGrupoBase(coloresGenerales)],
    historial: [],
  }
}