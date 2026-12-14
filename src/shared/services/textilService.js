
// ============================================================================
// SERVICIO DEL MÓDULO TEXTIL (integración del sistema Gestión Textil)
// ============================================================================
// Port del dominio de negocio del sistema HTML/JS original (localStorage
// 'sistema_textil_db') a la arquitectura modular del proyecto:
//
//  - Almacenamiento: colecciones `textil_*` bajo environments/{envId}/...,
//    con `companyId` (empresa activa) + `deleted`/`enabled`/timestamps,
//    igual que el resto del sistema (branches, warehouses, ...).
//  - AUDITORÍA: toda operación de escritura registra en `textil_audit`
//    el usuario de la SESIÓN actual (ID, nombre, username), la empresa
//    activa, fecha, hora, operación, colección/registro afectado y las
//    diferencias anteriores → nuevas. El responsable ASIGNADO del registro
//    se guarda aparte (siempre distinguir ejecutor ≠ responsable).
//  - RESPONSABLE: modelo dual { tipo: 'usuario' | 'manual', usuarioId, nombre }
//    con compatibilidad hacia responsables solo-texto (cadenas legadas).
//  - MOTOR DE VARIABLES: instancias repetibles, generales/ordenables,
//    combinaciones de precios, subtotales y códigos correlativos.
// ============================================================================

import {
  listAll,
  listWhere,
  getById,
  createDoc,
  updateDocById,
  logicalDelete,
  setEnabled,
} from './firestoreService'

// ---------------------------------------------------------------------------
// CONSTANTES DE COLECCIONES DEL DOMINIO TEXTIL
// ---------------------------------------------------------------------------

export const TEXTIL_COLS = {
  monedas: 'textil_monedas',
  paises: 'textil_paises',
  proveedores: 'textil_proveedores',
  tiposTela: 'textil_tipos_tela',
  colores: 'textil_colores',
  unidades: 'textil_unidades',
  variables: 'textil_variables',
  provTelaColor: 'textil_prov_tela_color',
  provTelaVariable: 'textil_prov_tela_variable',
  presupuestos: 'textil_presupuestos',
  pedidos: 'textil_pedidos',
  transito: 'textil_transito_envios',
  revision: 'textil_revision_envios',
  gastos: 'textil_gastos',
  stock: 'textil_stock',
  audit: 'textil_audit',
}

// ---------------------------------------------------------------------------
// UTILIDADES NUMÉRICAS Y DE FECHA (port de app.js)
// ---------------------------------------------------------------------------

export function redondearMax5(num) {
  const n = Number(num)
  if (!isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 100000) / 100000
}

export function formatear5Decimales(num) {
  const n = redondearMax5(num)
  if (!isFinite(n)) return '0'
  return String(n)
}

export function hoyISO() {
  return new Date().toISOString().slice(0, 10)
}

export function horaActual() {
  return new Date().toISOString().slice(11, 19)
}

export function uidAleatorio(prefijo = 'id') {
  return `${prefijo}_${Date.now()}_${Math.floor(Math.random() * 10000)}`
}

const mismoId = (a, b) => String(a ?? '') === String(b ?? '') && String(a ?? '') !== ''

// ---------------------------------------------------------------------------
// RESPONSABLE (modelo dual: usuario de la empresa | manual)
// ---------------------------------------------------------------------------

export function normalizeResponsable(raw) {
  if (raw === null || raw === undefined) {
    return { tipo: 'manual', usuarioId: null, nombre: '' }
  }
  if (typeof raw === 'string') {
    return { tipo: 'manual', usuarioId: null, nombre: raw.trim() }
  }
  if (typeof raw === 'object') {
    const tipo = raw.tipo === 'usuario' ? 'usuario' : 'manual'
    const usuarioId = tipo === 'usuario' && raw.usuarioId ? String(raw.usuarioId) : null
    return { tipo, usuarioId, nombre: String(raw.nombre ?? '').trim() }
  }
  return { tipo: 'manual', usuarioId: null, nombre: String(raw) }
}

export function responsableNombre(raw) {
  return normalizeResponsable(raw).nombre || '—'
}

export function esResponsableUsuario(raw) {
  return normalizeResponsable(raw).tipo === 'usuario' && Boolean(normalizeResponsable(raw).usuarioId)
}

// ---------------------------------------------------------------------------
// CONTEXTO DE AUDITORÍA (usuario de la sesión actual — NUNCA se pregunta)
// ---------------------------------------------------------------------------

export function actorFromSession(user, empresa) {
  const email = user?.email || ''
  return {
    usuarioId: user?.uid || user?.id || null,
    usuarioNombre: user?.fullName || user?.displayName || user?.username || email || null,
    usuarioUsername: user?.username || (email ? email.split('@')[0] : ''),
    empresaId: empresa?.id || null,
    empresaNombre: empresa?.name || null,
  }
}

export async function registrarAuditoria(envId, entrada) {
  try {
    const actor = entrada.actor || {}
    const payload = {
      companyId: entrada.companyId ?? actor.empresaId ?? null,
      operacion: entrada.operacion,
      coleccion: entrada.coleccion,
      registroId: entrada.registroId ?? null,
      registroLabel: entrada.registroLabel ?? '',
      usuarioId: actor.usuarioId ?? null,
      usuarioNombre: actor.usuarioNombre ?? '',
      usuarioUsername: actor.usuarioUsername ?? '',
      empresaId: actor.empresaId ?? null,
      empresaNombre: actor.empresaNombre ?? '',
      fecha: hoyISO(),
      hora: horaActual(),
      responsable: entrada.responsable ? normalizeResponsable(entrada.responsable) : null,
      diferencias: Array.isArray(entrada.diferencias) ? entrada.diferencias : [],
    }
    await createDoc(envId, TEXTIL_COLS.audit, null, payload)
    return true
  } catch (e) {
    console.warn('No se pudo registrar la auditoría textil:', e?.message || e)
    return false
  }
}

// ---------------------------------------------------------------------------
// CRUD GENÉRICO CON SCOPE DE EMPRESA + AUDITORÍA
// ---------------------------------------------------------------------------

export async function listarTextil(envId, col, companyId) {
  const docs = await listAll(envId, col)
  return docs.filter((d) => !d.deleted && String(d.companyId ?? '') === String(companyId ?? ''))
}

export async function listarTextilTodo(envId, col, companyId) {
  const docs = await listAll(envId, col)
  return docs.filter((d) => String(d.companyId ?? '') === String(companyId ?? ''))
}

export async function obtenerTextil(envId, col, id) {
  return getById(envId, col, id)
}

export async function crearTextil(envId, col, companyId, data, ctx = {}) {
  const id = await createDoc(envId, col, null, { ...data, companyId, enabled: data.enabled ?? true })
  await registrarAuditoria(envId, {
    ...ctx,
    companyId,
    operacion: ctx.operacion || 'crear',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || data.nombre || data.codigo || data.concepto || id,
    diferencias: ctx.diferencias || [],
  })
  return id
}

export async function editarTextil(envId, col, id, data, ctx = {}) {
  await updateDocById(envId, col, id, data)
  await registrarAuditoria(envId, {
    ...ctx,
    operacion: ctx.operacion || 'editar',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || '',
    diferencias: ctx.diferencias || [],
  })
}

export async function eliminarTextil(envId, col, id, ctx = {}) {
  await logicalDelete(envId, col, id)
  await registrarAuditoria(envId, {
    ...ctx,
    operacion: ctx.operacion || 'eliminar',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || '',
    diferencias: ctx.diferencias || [],
  })
}

export async function setTextilEnabled(envId, col, id, enabled, ctx = {}) {
  await setEnabled(envId, col, id, enabled)
  await registrarAuditoria(envId, {
    ...ctx,
    operacion: enabled ? 'habilitar' : 'deshabilitar',
    coleccion: col,
    registroId: id,
    registroLabel: ctx.registroLabel || '',
    diferencias: [
      { campo: 'enabled', antes: String(!enabled), despues: String(enabled) },
    ],
  })
}

export async function auditarOperacion(envId, col, id, operacion, ctx = {}) {
  await registrarAuditoria(envId, { ...ctx, operacion, coleccion: col, registroId: id })
}

// ---------------------------------------------------------------------------
// USUARIOS VINCULADOS A UNA EMPRESA (para el select de Responsable)
// ---------------------------------------------------------------------------

export async function listarUsuariosDeEmpresa(envId, companyId) {
  if (!companyId) return []
  const [userCompanies, users] = await Promise.all([
    listAll(envId, 'userCompanies'),
    listAll(envId, 'users'),
  ])
  const activos = userCompanies.filter(
    (uc) =>
      String(uc.companyId ?? '') === String(companyId) &&
      uc.enabled !== false &&
      !uc.deleted
  )
  const vistos = new Set()
  const resultado = []
  for (const uc of activos) {
    const perfil = users.find((u) => String(u.uid ?? u.id) === String(uc.userId))
    if (!perfil || perfil.deleted || perfil.enabled === false) continue
    const uid = String(perfil.uid ?? perfil.id)
    if (vistos.has(uid)) continue
    vistos.add(uid)
    resultado.push({
      id: uid,
      nombre: perfil.fullName || perfil.username || perfil.email,
      username: perfil.username || '',
      email: perfil.email || '',
    })
  }
  resultado.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
  return resultado
}

// ---------------------------------------------------------------------------
// GENERADORES DE CÓDIGO CORRELATIVO (por empresa)
// ---------------------------------------------------------------------------

function maxSufijo(lista, matcher) {
  return lista.reduce((max, item) => {
    const m = matcher(item)
    return m ? Math.max(max, Number(m[1]) || 0) : max
  }, 0)
}

export async function siguienteCodigoCatalogo(envId, col, companyId, prefijo) {
  const lista = await listarTextil(envId, col, companyId)
  const re = new RegExp(`^${prefijo}-(\\d+)$`, 'i')
  const sig = maxSufijo(lista, (x) => String(x.codigo || '').trim().match(re)) + 1
  return `${prefijo}-${String(sig).padStart(3, '0')}`
}

export async function siguienteCodigoPedido(envId, companyId) {
  const [presupuestos, pedidos] = await Promise.all([
    listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
    listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
  ])
  const candidatos = [
    ...pedidos,
    ...presupuestos.flatMap((p) => p.pedidos || []),
  ]
  const sig = maxSufijo(candidatos, (x) => String(x.codigo || '').trim().match(/^PED-(\d+)$/i)) + 1
  return `PED-${String(sig).padStart(3, '0')}`
}

export async function siguienteCodigoEntradaDirecta(envId, companyId) {
  const [presupuestos, pedidos] = await Promise.all([
    listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
    listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
  ])
  const candidatos = [
    ...pedidos,
    ...presupuestos.flatMap((p) => p.pedidos || []),
  ]
  const sig = maxSufijo(candidatos, (x) => String(x.codigo || '').trim().match(/^DIR-(\d+)$/i)) + 1
  return `DIR-${String(sig).padStart(3, '0')}`
}

export async function siguienteCodigoPresupuesto(envId, companyId, anio) {
  const year = Number(anio) || new Date().getFullYear()
  const presupuestos = await listarTextil(envId, TEXTIL_COLS.presupuestos, companyId)
  const usados = presupuestos
    .map((p) => String(p.codigo || '').trim().match(/^PRES-(\d{4})-(\d+)$/i))
    .filter((m) => m && Number(m[1]) === year)
    .map((m) => Number(m[2]))
  const sig = (usados.length ? Math.max(...usados) : 0) + 1
  return `PRES-${year}-${String(sig).padStart(3, '0')}`
}

// ---------------------------------------------------------------------------
// MOTOR DE VARIABLES (port de prov_tela_variable.js / presupuesto.js)
// ---------------------------------------------------------------------------

export function normalizarInstancias(instancias = []) {
  return (instancias || []).map((inst, idx) => {
    const esGen = inst.esGeneral !== undefined ? Boolean(inst.esGeneral) : inst.clasificacion === 'general'
    const esOrd = inst.esOrdenable !== undefined ? Boolean(inst.esOrdenable) : inst.clasificacion === 'ordenable'
    return {
      ...inst,
      esGeneral: esGen,
      esOrdenable: esOrd,
      ordenGeneral: esGen ? Number(inst.ordenGeneral) || idx + 1 : null,
      orden: esOrd ? Number(inst.orden) || idx + 1 : null,
      mostrarPresupuesto: inst.mostrarPresupuesto !== false,
      valores: Array.isArray(inst.valores) ? inst.valores : [],
    }
  })
}

export function obtenerRelacionPTV(relaciones, proveedorId, telaId) {
  return (
    (relaciones || []).find(
      (r) => mismoId(r.proveedorId, proveedorId) && mismoId(r.telaId, telaId)
    ) || null
  )
}

export function obtenerColumnasDinamicas(rel, soloPresupuesto = true) {
  const insts = normalizarInstancias(rel?.instanciasVariables || [])
  return insts
    .filter((x) => x.esOrdenable && (!soloPresupuesto || x.mostrarPresupuesto))
    .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999))
}

export function generarCombinaciones(instanciasGenerales, combinacionesPrevias = [], unidadDefault = null) {
  const activas = instanciasGenerales.filter((inst) =>
    (inst.valores || []).some((v) => String(v.valor).trim() !== '')
  )
  if (activas.length === 0) return []

  let resultado = [{ clave: '', partes: [] }]
  for (const inst of activas) {
    const valsValidos = (inst.valores || []).filter((v) => String(v.valor).trim() !== '')
    const siguiente = []
    for (const base of resultado) {
      for (const val of valsValidos) {
        const sufijo = unidadDefault && val.unidadId ? ` ${unidadDefault}` : ''
        const textoParte = `${inst.etiquetaInstancia}: ${val.valor}${sufijo}`
        const token = `${inst.instanciaId}=${val.id}`
        siguiente.push({
          clave: base.clave ? `${base.clave}|${token}` : token,
          partes: [
            ...base.partes,
            {
              instanciaId: inst.instanciaId,
              etiquetaInstancia: inst.etiquetaInstancia,
              valorId: val.id,
              valor: val.valor,
              unidadId: val.unidadId ?? null,
              texto: textoParte,
            },
          ],
        })
      }
    }
    resultado = siguiente
  }

  return resultado.map((comb) => {
    const previa = (combinacionesPrevias || []).find((p) => p.clave === comb.clave)
    return {
      clave: comb.clave,
      partes: comb.partes,
      activa: previa ? previa.activa : true,
      precio: previa ? previa.precio : 0,
      monedaId: previa ? previa.monedaId : null,
      unidadCobro: previa ? previa.unidadCobro : 'metro',
    }
  })
}

export function obtenerOpcionesGenerales(rel, ctx = {}) {
  if (!rel) return []
  const monedas = ctx.monedas || []
  const monedaDefault = ctx.monedaDefaultId || (monedas[0]?.id ?? null)
  const insts = normalizarInstancias(rel.instanciasVariables || [])
    .filter((x) => x.esGeneral)
    .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999))

  if (rel.modalidadPrecio === 'combinacion' && (rel.combinacionesPrecios || []).length > 0) {
    return (rel.combinacionesPrecios || [])
      .filter((c) => c.activa)
      .map((c) => {
        const porOrden = [...(c.partes || [])].sort((a, b) => {
          const ia = insts.find((x) => x.instanciaId === a.instanciaId)
          const ib = insts.find((x) => x.instanciaId === b.instanciaId)
          return (Number(ia?.ordenGeneral) || 999) - (Number(ib?.ordenGeneral) || 999)
        })
        return {
          clave: c.clave,
          etiqueta: porOrden.map((p) => p.texto).join(' · ') || 'Configuración',
          precio: redondearMax5(c.precio || 0),
          monedaId: c.monedaId || monedaDefault,
          unidadCobro: c.unidadCobro || 'metro',
          valoresGenerales: Object.fromEntries(porOrden.map((p) => [p.instanciaId, p.valor])),
        }
      })
  }

  const pu = rel.precioUnico || { precio: 0, monedaId: monedaDefault, unidadCobro: 'metro' }
  if (insts.length === 0) {
    return [
      {
        clave: 'base_unica',
        etiqueta: 'Configuración Estándar',
        precio: redondearMax5(pu.precio || 0),
        monedaId: pu.monedaId || monedaDefault,
        unidadCobro: pu.unidadCobro || 'metro',
        valoresGenerales: {},
      },
    ]
  }

  let combList = [{ clave: '', partes: [], valoresGenerales: {} }]
  for (const g of insts) {
    const vals = (g.valores || []).filter((v) => String(v.valor).trim() !== '')
    if (vals.length === 0) {
      combList = combList.map((b) => ({
        ...b,
        clave: b.clave ? `${b.clave}|${g.instanciaId}=libre` : `${g.instanciaId}=libre`,
        partes: [...b.partes, `${g.etiquetaInstancia}: General`],
        valoresGenerales: { ...b.valoresGenerales, [g.instanciaId]: '' },
      }))
    } else {
      const next = []
      for (const b of combList) {
        for (const v of vals) {
          const txt = `${g.etiquetaInstancia}: ${v.valor}`
          next.push({
            clave: b.clave ? `${b.clave}|${g.instanciaId}=${v.id}` : `${g.instanciaId}=${v.id}`,
            partes: [...b.partes, txt],
            valoresGenerales: { ...b.valoresGenerales, [g.instanciaId]: v.valor },
          })
        }
      }
      combList = next
    }
  }

  return combList.map((c) => ({
    clave: c.clave,
    etiqueta: c.partes.join(' · ') || 'Configuración Estándar',
    precio: redondearMax5(pu.precio || 0),
    monedaId: pu.monedaId || monedaDefault,
    unidadCobro: pu.unidadCobro || 'metro',
    valoresGenerales: c.valoresGenerales,
  }))
}

export function crearFilaRollo(rel, cfg = null, responsableNombreStr = '', ctx = {}) {
  const insts = normalizarInstancias(rel?.instancancias || rel?.instanciasVariables || [])
  const valoresDinamicos = {}
  const colorInicial = ctx.colorInicial ?? null
  const metrajeRef = Number(rel?.metrajeReferencia || 0)

  insts
    .filter((x) => x.esOrdenable)
    .forEach((col) => {
      const base = String(col.nombreBase || '').toLowerCase()
      if (base.includes('precio') && cfg) {
        valoresDinamicos[col.instanciaId] = cfg.precio ?? 0
      } else if (base.includes('metraje')) {
        valoresDinamicos[col.instanciaId] = (col.valores?.[0]?.valor ?? '') || metrajeRef || ''
      } else if (base === 'color') {
        valoresDinamicos[col.instanciaId] = colorInicial ?? ''
      } else {
        valoresDinamicos[col.instanciaId] = col.valores?.[0]?.valor ?? ''
      }
    })

  const fila = {
    id: uidAleatorio('rol'),
    colorId: colorInicial ?? null,
    cantidad: 1,
    metraje: metrajeRef,
    numeroRollo: '',
    precioPersonalizado: cfg?.precio !== undefined ? redondearMax5(cfg.precio) : null,
    valoresDinamicos,
    modificadoPor: responsableNombreStr || '',
    fechaModificacion: hoyISO(),
    estadoInicial: null,
  }
  fila.estadoInicial = JSON.parse(JSON.stringify(fila))
  return fila
}

export function debeMostrarColumnaMetraje(cfg, columnas = []) {
  if ((cfg?.unidadCobro || 'metro') !== 'metro') return false
  const yaExiste = (columnas || []).some((c) =>
    String(c.nombreBase || c.etiquetaInstancia || '').toLowerCase().includes('metraje')
  )
  return !yaExiste
}

export function obtenerMetrajeRollo(rol, cfg, columnas = []) {
  const colMetraje = (columnas || []).find((c) =>
    String(c.nombreBase || c.etiquetaInstancia || '').toLowerCase().includes('metraje')
  )
  if (
    colMetraje &&
    rol?.valoresDinamicos?.[colMetraje.instanciaId] !== undefined &&
    String(rol.valoresDinamicos[colMetraje.instanciaId]).trim() !== ''
  ) {
    return parseFloat(rol.valoresDinamicos[colMetraje.instanciaId]) || 0
  }
  if (rol?.metraje !== undefined && rol?.metraje !== null && String(rol.metraje).trim() !== '') {
    return parseFloat(rol.metraje) || 0
  }
  return 0
}

export function obtenerPrecioEfectivoRollo(rol, cfg) {
  const raw =
    rol?.precioPersonalizado !== null &&
    rol?.precioPersonalizado !== undefined &&
    String(rol.precioPersonalizado).trim() !== ''
      ? rol.precioPersonalizado
      : cfg?.precio ?? 0
  return redondearMax5(parseFloat(raw || 0) || 0)
}

export function calcularSubtotalRollo(rol, cfg, columnas = []) {
  const colPrecio = (columnas || []).find((c) => String(c.nombreBase || '').toLowerCase().includes('precio'))
  let precio = Number(cfg?.precio || 0)
  if (
    colPrecio &&
    rol?.valoresDinamicos?.[colPrecio.instanciaId] !== undefined &&
    String(rol.valoresDinamicos[colPrecio.instanciaId]).trim() !== ''
  ) {
    precio = Number(rol.valoresDinamicos[colPrecio.instanciaId])
  } else if (
    rol?.precioPersonalizado !== null &&
    rol?.precioPersonalizado !== undefined &&
    String(rol.precioPersonalizado).trim() !== ''
  ) {
    precio = Number(rol.precioPersonalizado)
  }
  precio = redondearMax5(precio)

  const cantidad = Number(rol?.cantidad || 1)
  let metraje = 1
  if ((cfg?.unidadCobro || 'metro') === 'metro') {
    metraje = obtenerMetrajeRollo(rol, cfg, columnas) || 0
  }
  const total = (cfg?.unidadCobro || 'metro') === 'rollo' ? cantidad * precio : cantidad * metraje * precio
  return redondearMax5(total)
}

export function calcularTotalesPedidoPorMoneda(pedido) {
  const totales = {}
  const columnas = pedido?.columnasCache || []
  ;(pedido?.configuraciones || []).forEach((cfg) => {
    const monId = cfg.monedaId ?? null
    const sub = (cfg.rollos || []).reduce((acc, rol) => acc + calcularSubtotalRollo(rol, cfg, columnas), 0)
    const prev = totales[monId] || 0
    totales[monId] = redondearMax5(prev + sub)
  })
  return totales
}

export function formatearMapaMonedas(mapaTotales, monedas = []) {
  const entries = Object.entries(mapaTotales || {}).filter(([, val]) => Number(val) > 0)
  if (entries.length === 0) return '0'
  return entries
    .map(([monId, monto]) => {
      const mon = (monedas || []).find((m) => mismoId(m.id, monId))
      return `${formatear5Decimales(monto)} ${mon?.codigo || ''}`.trim()
    })
    .join(' · ')
}

// ---------------------------------------------------------------------------
// ESTADOS DE PRESUPUESTO / PEDIDO Y HISTORIAL GIT
// ---------------------------------------------------------------------------

export const SECUENCIA_PEDIDO = ['Borrador', 'Presupuesto', 'Compra', 'Tránsito', 'Revisión', 'Almacén', 'Finalizado']
export const SECUENCIA_BOLIVIA = ['Borrador', 'Compra', 'Almacén']

export function evaluarEstadoPresupuesto(pres) {
  const peds = pres?.pedidos || []
  if (peds.length > 0 && peds.every((p) => p.estado === 'Borrador')) return 'Borrador'
  if (peds.length > 0 && peds.every((p) => p.estado === 'Finalizado' || p.estado === 'Almacén')) return 'Finalizado'
  const avanzados = ['Presupuesto', 'Compra', 'Tránsito', 'Revisión', 'Almacén', 'Finalizado']
  if (peds.length > 0 && peds.every((p) => avanzados.includes(p.estado))) return 'Presupuesto'
  return 'Borrador'
}

export function siguienteEstadoPedido(pedido) {
  const secuencia = pedido?.origenCompra === 'bolivia' ? SECUENCIA_BOLIVIA : SECUENCIA_PEDIDO
  const idx = secuencia.indexOf(pedido?.estado)
  if (idx < 0 || idx >= secuencia.length - 1) return null
  return secuencia[idx + 1]
}

export function registrarHistorial(target, entrada) {
  if (!target) return
  target.historial = Array.isArray(target.historial) ? target.historial : []
  const actor = entrada.actor || {}
  const responsable = normalizeResponsable(entrada.responsable)
  target.historial.push({
    fecha: entrada.fecha || hoyISO(),
    hora: horaActual(),
    responsable: responsable.nombre || 'Responsable no especificado',
    responsableTipo: responsable.tipo,
    responsableUsuarioId: responsable.usuarioId ?? null,
    usuarioId: actor.usuarioId ?? null,
    usuarioNombre: actor.usuarioNombre ?? '',
    de: entrada.de ?? null,
    a: entrada.a ?? null,
    observacion: entrada.observacion || '',
    cambiosGit: Array.isArray(entrada.cambiosGit) ? entrada.cambiosGit : [],
  })
}

export function diferenciasEntre(anterior, nuevo, campos = []) {
  const diffs = []
  const claves = campos.length ? campos : Object.keys(nuevo || {})
  for (const campo of claves) {
    const antes = anterior?.[campo]
    const despues = nuevo?.[campo]
    if (JSON.stringify(antes ?? null) !== JSON.stringify(despues ?? null)) {
      diffs.push({
        campo,
        antes: antes === undefined || antes === null ? '(vacío)' : String(antes),
        despues: despues === undefined || despues === null ? '(vacío)' : String(despues),
      })
    }
  }
  return diffs
}
