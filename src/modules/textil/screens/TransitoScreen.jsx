// ============================================================================
// PANTALLA: GESTIÓN TEXTIL → PEDIDOS → TRÁNSITO (MODULE_KEY: textil_transito)
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import ResponsableField from '../../../shared/components/textil/ResponsableField'
import {
  TEXTIL_COLS,
  listarTextil,
  crearTextil,
  editarTextil,
  eliminarTextil,
  listarUsuariosDeEmpresa,
  actorFromSession,
  registrarHistorial,
  normalizeResponsable,
  responsableNombre,
  obtenerRelacionPTV,
  obtenerColumnasDinamicas,
  obtenerMetrajeRollo,
  obtenerPrecioEfectivoRollo,
  calcularTotalesPedidoPorMoneda,
  formatearMapaMonedas,
  formatear5Decimales,
  redondearMax5,
  evaluarEstadoPresupuesto,
  hoyISO,
  uidAleatorio,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_transito'

// ---------------------------------------------------------------------------
// HELPERS LOCALES
// ---------------------------------------------------------------------------

const copiar = (x) => JSON.parse(JSON.stringify(x))
const idsIguales = (a, b) => String(a ?? '') === String(b ?? '')

const VACIO = () => ({
  presupuestos: [], pedidos: [], proveedores: [], telas: [], monedas: [],
  colores: [], relaciones: [], envios: [], revisiones: [], usuarios: [],
})

function buscarPedido(presupuestos, pedidosIndependientes, { pedidoId, presupuestoId = null, origenAlmacenamiento = null }) {
  const pid = String(pedidoId ?? '')
  const vacio = { ped: null, pres: null, origen: null }
  if (!pid) return vacio

  const enPresupuestos = () => {
    for (const pres of presupuestos || []) {
      if (presupuestoId && !idsIguales(pres.id, presupuestoId)) continue
      const ped = (pres.pedidos || []).find((p) => String(p.id) === pid)
      if (ped) return { ped, pres, origen: 'presupuesto' }
    }
    return null
  }
  const independientes = () => {
    const ped = (pedidosIndependientes || []).find((p) => String(p.id) === pid)
    if (!ped) return null
    const pres =
      (presupuestos || []).find((pr) => idsIguales(pr.id, ped.presupuestoId ?? presupuestoId)) || null
    return { ped, pres, origen: 'independiente' }
  }

  if (origenAlmacenamiento === 'presupuesto') return enPresupuestos() || independientes() || vacio
  if (origenAlmacenamiento === 'independiente') return independientes() || enPresupuestos() || vacio
  return independientes() || enPresupuestos() || vacio
}

function metrajeEfectivoRollo(rol, cfg, columnas) {
  if (rol?.metraje !== undefined && rol?.metraje !== null && String(rol.metraje).trim() !== '') {
    return parseFloat(rol.metraje) || 0
  }
  return obtenerMetrajeRollo(rol, cfg, columnas)
}

function colorDeRollo(colores, rol, columnas = []) {
  const colDyn = (columnas || []).find((c) => String(c.nombreBase || '').toLowerCase() === 'color')
  const dynVal = colDyn ? rol?.valoresDinamicos?.[colDyn.instanciaId] : null
  const ref = rol?.colorId ?? dynVal
  return (colores || []).find((c) => idsIguales(c.id, ref)) || null
}

function siguienteCodigoEnvio(envios, revisiones) {
  const re = /^ENV-(\d+)$/i
  const max = [...(envios || []), ...(revisiones || [])].reduce((m, d) => {
    const mm = String(d.codigoEnvio || '').trim().match(re)
    return mm ? Math.max(m, Number(mm[1]) || 0) : m
  }, 0)
  return `ENV-${String(max + 1).padStart(3, '0')}`
}

const cambioEstadoGit = (ref, antes, despues) => [
  {
    tipo: 'modificado',
    rolloRef: ref,
    configuracion: 'Estado',
    campo: 'estado',
    antes: String(antes ?? '(vacío)'),
    despues: String(despues ?? '(vacío)'),
  },
]

const ESTADO_BADGE = {
  Borrador: 'badge-muted',
  Presupuesto: 'badge-muted',
  Compra: 'badge-warning',
  'Tránsito': 'badge-soft',
  'Revisión': 'badge-soft',
  'Almacén': 'badge-success',
  Finalizado: 'badge-success',
}

const EstadoBadge = ({ estado }) => (
  <span className={`badge ${ESTADO_BADGE[estado] || 'badge-soft'}`}>
    <span className="dot" /> {estado}
  </span>
)

function TransitoResponsivoStyles() {
  return (
    <style>{`
      .trn-desktop-only { display: block; }
      .trn-mobile-only { display: none; }

      @media (max-width: 720px) {
        .trn-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .trn-screen .toolbar .search,
        .trn-screen .toolbar .select,
        .trn-screen .toolbar .btn {
          width: 100%;
        }
        .trn-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .trn-desktop-only { display: none; }
        .trn-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      .trn-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .trn-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .trn-mini-code {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .trn-mini-title {
        font-weight: 600;
        font-size: 0.9rem;
      }
      .trn-mini-sub {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
      }
      .trn-mini-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.8rem;
      }
      .trn-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 5px;
        padding-top: 5px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }

      .trn-roll-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 8px;
        padding: 9px 11px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .trn-roll-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .trn-roll-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 6px;
        font-size: 0.78rem;
      }
      .trn-roll-cell {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .trn-roll-label {
        font-size: 0.7rem;
        color: var(--text-muted, #64748b);
      }
    `}</style>
  )
}

// ============================================================================
// COMPONENTE PRINCIPAL
// ============================================================================

export default function TransitoScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [data, setData] = useState(null)
  const [view, setView] = useState({ mode: 'list' })
  const [avanceModal, setAvanceModal] = useState(null)
  const [devolverModal, setDevolverModal] = useState(null)
  const [parcialModal, setParcialModal] = useState(null)

  const canEdit = can(MODULE_KEY, 'edit')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => idsIguales(c.id, selectedCompanyId)) || null
    : activeCompany
  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }
    try {
      const [presupuestos, pedidos, proveedores, telas, monedas, colores, relaciones, envios, revisiones, usuarios] =
        await Promise.all([
          listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
          listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
          listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
          listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
          listarTextil(envId, TEXTIL_COLS.monedas, companyId),
          listarTextil(envId, TEXTIL_COLS.colores, companyId),
          listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId),
          listarTextil(envId, TEXTIL_COLS.transito, companyId),
          listarTextil(envId, TEXTIL_COLS.revision, companyId),
          listarUsuariosDeEmpresa(envId, companyId),
        ])
      setData({ presupuestos, pedidos, proveedores, telas, monedas, colores, relaciones, envios, revisiones, usuarios })
    } catch {
      setData(VACIO())
      toast.error('No se pudo cargar los datos de Tránsito.')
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
    if (!data) setView({ mode: 'list' })
  }, [data])

  const filas = useMemo(() => {
    if (!data) return null
    const lista = []
    data.presupuestos.forEach((pres) => {
      ;(pres.pedidos || []).forEach((ped) => {
        if (ped.estado === 'Compra' || ped.estado === 'Tránsito') {
          lista.push({
            origen: 'presupuesto',
            pres,
            ped,
            envio: data.envios.find((e) => idsIguales(e.pedidoId, ped.id)) || null,
          })
        }
      })
    })
    data.pedidos.forEach((ped) => {
      if (ped.estado === 'Compra' || ped.estado === 'Tránsito') {
        const pres = data.presupuestos.find((pr) => idsIguales(pr.id, ped.presupuestoId)) || null
        lista.push({
          origen: 'independiente',
          pres,
          ped,
          envio: data.envios.find((e) => idsIguales(e.pedidoId, ped.id)) || null,
        })
      }
    })
    lista.sort((a, b) =>
      String(a.ped.codigo || '').localeCompare(String(b.ped.codigo || ''), 'es', { numeric: true })
    )

    let out = lista
    if (statusFilter !== 'all') out = out.filter((f) => f.ped.estado === statusFilter)
    const q = search.trim().toLowerCase()
    if (q) {
      out = out.filter((f) => {
        const prov = data.proveedores.find((p) => idsIguales(p.id, f.ped.proveedorId))
        const tela = data.telas.find((t) => idsIguales(t.id, f.ped.telaId))
        return [
          f.ped.codigo,
          f.pres?.codigo,
          prov?.nombre,
          tela?.nombre,
          responsableNombre(f.ped.responsable),
          f.envio?.codigoEnvio,
        ].some((v) => String(v || '').toLowerCase().includes(q))
      })
    }
    return out
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'

  const guardarPedidoPadre = async (ped, pres, origen, operacion, diferencias) => {
    const registroLabel = ped.codigo || `PED-${ped.id}`
    if (origen === 'presupuesto' && pres) {
      pres.estado = evaluarEstadoPresupuesto(pres)
      await editarTextil(
        envId,
        TEXTIL_COLS.presupuestos,
        pres.id,
        { pedidos: pres.pedidos, estado: pres.estado },
        { actor, companyId, registroLabel, operacion, diferencias }
      )
    } else {
      await editarTextil(envId, TEXTIL_COLS.pedidos, ped.id, { ...ped }, {
        actor,
        companyId,
        registroLabel,
        operacion,
        diferencias,
      })
    }
  }

  const resolverRow = (row) => {
    if (!data) throw new Error('Datos no disponibles.')
    const { ped, pres, origen } = buscarPedido(data.presupuestos, data.pedidos, {
      pedidoId: row.ped.id,
      presupuestoId: row.pres?.id ?? null,
      origenAlmacenamiento: row.origen,
    })
    if (!ped) throw new Error('No se encontró el pedido asociado.')
    return { ped, pres, origen }
  }

  const avanzarCompraATransito = async (row, form) => {
    const { ped, pres, origen } = resolverRow(row)
    if (ped.estado !== 'Compra') throw new Error('Solo se puede avanzar a Tránsito un pedido en estado Compra.')
    const resp = form.responsable
    const fecha = form.fechaSalida || hoyISO()
    const prov = data.proveedores.find((p) => idsIguales(p.id, ped.proveedorId))
    const tela = data.telas.find((t) => idsIguales(t.id, ped.telaId))
    const rel = obtenerRelacionPTV(data.relaciones, ped.proveedorId, ped.telaId)
    const columnas = obtenerColumnasDinamicas(rel, false)

    const rollosEnvio = []
    ;(ped.configuraciones || []).forEach((cfg) => {
      ;(cfg.rollos || []).forEach((rol) => {
        rollosEnvio.push({
          configuracionEtiqueta: cfg.etiqueta,
          rollo: copiar(rol),
          cantidadEnviada: Number(rol.cantidad) || 0,
          metrajeEnviado: metrajeEfectivoRollo(rol, cfg, columnas),
          precio: obtenerPrecioEfectivoRollo(rol, cfg),
          monedaId: cfg.monedaId ?? null,
          unidadCobro: cfg.unidadCobro || 'metro',
        })
      })
    })
    if (rollosEnvio.length === 0) {
      throw new Error('El pedido no tiene rollos/configuraciones para enviar a Tránsito.')
    }

    const codigoEnvio = siguienteCodigoEnvio(data.envios, data.revisiones)
    const envio = {
      codigoEnvio,
      pedidoId: ped.id,
      presupuestoId: pres?.id ?? null,
      origenAlmacenamiento: origen,
      pedidoCodigo: ped.codigo || `PED-${ped.id}`,
      presupuestoCodigo: pres?.codigo || 'Sin presupuesto',
      proveedorId: ped.proveedorId,
      telaId: ped.telaId,
      proveedorNombre: prov?.nombre || '',
      telaNombre: tela?.nombre || '',
      responsable: resp,
      fechaSalida: fecha,
      fechaLlegada: null,
      pilotero: form.pilotero.trim(),
      precioPilotero: null,
      estadoPilotero: 'pendiente',
      rollos: rollosEnvio,
      historial: [],
    }
    registrarHistorial(envio, {
      de: 'Compra',
      a: 'Tránsito',
      responsable: resp,
      fecha,
      observacion: form.observacion.trim() || 'Envío creado y enviado a Tránsito.',
      actor,
    })
    await crearTextil(envId, TEXTIL_COLS.transito, companyId, envio, {
      actor,
      companyId,
      registroLabel: codigoEnvio,
      operacion: 'crear',
    })

    const estadoAnterior = ped.estado
    ped.estado = 'Tránsito'
    ped.fechaEstado = fecha
    ped.responsable = resp
    registrarHistorial(ped, {
      de: estadoAnterior,
      a: 'Tránsito',
      responsable: resp,
      fecha,
      observacion: form.observacion.trim() || `Envío ${codigoEnvio} creado.`,
      cambiosGit: cambioEstadoGit(ped.codigo || `PED-${ped.id}`, estadoAnterior, 'Tránsito'),
      actor,
    })
    await guardarPedidoPadre(ped, pres, origen, 'avanzar', [
      { campo: 'estado', antes: estadoAnterior, despues: 'Tránsito' },
    ])

    toast.success(`Pedido ${envio.pedidoCodigo} avanzado a Tránsito (envío ${codigoEnvio}).`)
    setView({ mode: 'list' })
    await load()
  }

  const avanzarTransitoARevision = async (row, form) => {
    const { ped, pres, origen } = resolverRow(row)
    if (ped.estado !== 'Tránsito') throw new Error('Solo se puede avanzar a Revisión un pedido en estado Tránsito.')
    const envio = row.envio || data.envios.find((e) => idsIguales(e.pedidoId, ped.id)) || null
    if (!envio) throw new Error('El pedido no tiene un envío en Tránsito.')
    const resp = form.responsable
    const fecha = form.fechaLlegada || hoyISO()

    const revDoc = {
      codigoEnvio: envio.codigoEnvio,
      pedidoId: envio.pedidoId ?? ped.id,
      presupuestoId: envio.presupuestoId ?? (pres?.id ?? null),
      origenAlmacenamiento: envio.origenAlmacenamiento || origen,
      pedidoCodigo: envio.pedidoCodigo || ped.codigo || `PED-${ped.id}`,
      presupuestoCodigo: envio.presupuestoCodigo || pres?.codigo || 'Sin presupuesto',
      proveedorId: envio.proveedorId ?? ped.proveedorId,
      telaId: envio.telaId ?? ped.telaId,
      proveedorNombre: envio.proveedorNombre || '',
      telaNombre: envio.telaNombre || '',
      responsable: resp,
      fechaSalida: envio.fechaSalida || null,
      fechaLlegada: fecha,
      pilotero: form.pilotero.trim() || envio.pilotero || '',
      precioPilotero: redondearMax5(Math.max(0, parseFloat(form.precioPilotero || 0) || 0)),
      estadoPilotero: envio.estadoPilotero || 'pendiente',
      rollosRevisados: (envio.rollos || []).map((r, idx) => ({
        indice: idx + 1,
        configuracionEtiqueta: r.configuracionEtiqueta,
        rollo: copiar(r.rollo || {}),
        cantidadRecibida: Number(r.cantidadEnviada) || 0,
        metrajeRecibido: Number(r.metrajeEnviado) || 0,
        observacionRollo: '',
        revisado: false,
        revisadoPor: '',
        fechaRevision: '',
        precio: r.precio ?? null,
        monedaId: r.monedaId ?? null,
        unidadCobro: r.unidadCobro || 'metro',
      })),
      historial: [],
    }
    registrarHistorial(revDoc, {
      de: 'Tránsito',
      a: 'Revisión',
      responsable: resp,
      fecha,
      observacion: 'Envío llegado a Revisión.',
      actor,
    })
    await crearTextil(envId, TEXTIL_COLS.revision, companyId, revDoc, {
      actor,
      companyId,
      registroLabel: revDoc.codigoEnvio,
      operacion: 'crear',
    })

    await eliminarTextil(envId, TEXTIL_COLS.transito, envio.id, {
      actor,
      companyId,
      registroLabel: envio.codigoEnvio,
      operacion: 'avanzar',
      diferencias: [{ campo: 'estado', antes: 'Tránsito', despues: 'Revisión' }],
    })

    const estadoAnterior = ped.estado
    ped.estado = 'Revisión'
    ped.fechaEstado = fecha
    ped.responsable = resp
    registrarHistorial(ped, {
      de: estadoAnterior,
      a: 'Revisión',
      responsable: resp,
      fecha,
      observacion: `Envío ${envio.codigoEnvio} avanzado a Revisión.`,
      cambiosGit: cambioEstadoGit(ped.codigo || `PED-${ped.id}`, estadoAnterior, 'Revisión'),
      actor,
    })
    await guardarPedidoPadre(ped, pres, origen, 'avanzar', [
      { campo: 'estado', antes: estadoAnterior, despues: 'Revisión' },
    ])

    toast.success(`Pedido ${revDoc.pedidoCodigo} avanzado a Revisión (envío ${revDoc.codigoEnvio}).`)
    setView({ mode: 'list' })
    await load()
  }

  const avanceParcial = async (row, cantidades, form) => {
    const { ped, pres, origen } = resolverRow(row)
    if (ped.estado !== 'Tránsito') throw new Error('El pedido no está en Tránsito.')
    const envio = row.envio || data.envios.find((e) => idsIguales(e.pedidoId, ped.id)) || null
    if (!envio) throw new Error('El pedido no tiene un envío en Tránsito.')
    const resp = form.responsable
    const fecha = form.fecha || hoyISO()

    const seleccion = (envio.rollos || []).map((r, idx) => {
      const max = Number(r.cantidadEnviada) || 0
      const cant = Math.max(0, Math.min(parseInt(cantidades[idx] || 0, 10) || 0, max))
      return { item: r, idx, cant }
    })
    const conCantidad = seleccion.filter((s) => s.cant > 0)
    if (conCantidad.length === 0) throw new Error('Seleccione al menos un rollo con cantidad a avanzar.')
    const totalRollos = conCantidad.reduce((s, x) => s + x.cant, 0)

    const codigoEnvio = siguienteCodigoEnvio(data.envios, data.revisiones)
    const revDoc = {
      codigoEnvio,
      pedidoId: envio.pedidoId ?? ped.id,
      presupuestoId: envio.presupuestoId ?? (pres?.id ?? null),
      origenAlmacenamiento: envio.origenAlmacenamiento || origen,
      pedidoCodigo: envio.pedidoCodigo || ped.codigo || `PED-${ped.id}`,
      presupuestoCodigo: envio.presupuestoCodigo || pres?.codigo || 'Sin presupuesto',
      proveedorId: envio.proveedorId ?? ped.proveedorId,
      telaId: envio.telaId ?? ped.telaId,
      proveedorNombre: envio.proveedorNombre || '',
      telaNombre: envio.telaNombre || '',
      responsable: resp,
      fechaSalida: envio.fechaSalida || fecha,
      fechaLlegada: fecha,
      pilotero: form.pilotero.trim() || envio.pilotero || '',
      precioPilotero: envio.precioPilotero ?? 0,
      estadoPilotero: envio.estadoPilotero || 'pendiente',
      rollosRevisados: conCantidad.map((s, i) => ({
        indice: i + 1,
        configuracionEtiqueta: s.item.configuracionEtiqueta,
        rollo: { ...copiar(s.item.rollo || {}), id: uidAleatorio('rol'), cantidad: s.cant },
        cantidadRecibida: s.cant,
        metrajeRecibido: Number(s.item.metrajeEnviado) || 0,
        observacionRollo: '',
        revisado: false,
        revisadoPor: '',
        fechaRevision: '',
        precio: s.item.precio ?? null,
        monedaId: s.item.monedaId ?? null,
        unidadCobro: s.item.unidadCobro || 'metro',
      })),
      historial: [],
    }
    registrarHistorial(revDoc, {
      de: 'Tránsito',
      a: 'Revisión',
      responsable: resp,
      fecha,
      observacion: `Avance parcial: ${totalRollos} rollo(s) a Revisión (envío ${codigoEnvio}).`,
      actor,
    })
    await crearTextil(envId, TEXTIL_COLS.revision, companyId, revDoc, {
      actor,
      companyId,
      registroLabel: codigoEnvio,
      operacion: 'crear',
    })

    const rollosRestantes = (envio.rollos || []).map((r, idx) => {
      const sel = conCantidad.find((s) => s.idx === idx)
      const restante = sel ? Math.max(0, (Number(r.cantidadEnviada) || 0) - sel.cant) : Number(r.cantidadEnviada) || 0
      return { ...r, cantidadEnviada: restante }
    })
    const todoAvanzado = rollosRestantes.every((r) => Number(r.cantidadEnviada) <= 0)

    const estadoAnterior = ped.estado
    if (todoAvanzado) {
      await eliminarTextil(envId, TEXTIL_COLS.transito, envio.id, {
        actor,
        companyId,
        registroLabel: envio.codigoEnvio,
        operacion: 'avanzar',
        diferencias: [{ campo: 'rollos', antes: 'envío completo', despues: 'todo avanzado a Revisión' }],
      })
      ped.estado = 'Revisión'
      ped.fechaEstado = fecha
      ped.responsable = resp
      registrarHistorial(ped, {
        de: estadoAnterior,
        a: 'Revisión',
        responsable: resp,
        fecha,
        observacion: `Avance parcial completado: todo el envío ${envio.codigoEnvio} está en Revisión (${codigoEnvio}).`,
        cambiosGit: cambioEstadoGit(ped.codigo || `PED-${ped.id}`, estadoAnterior, 'Revisión'),
        actor,
      })
    } else {
      const envioActualizado = { ...envio, rollos: rollosRestantes }
      registrarHistorial(envioActualizado, {
        de: 'Tránsito',
        a: 'Tránsito',
        responsable: resp,
        fecha,
        observacion: `Avance parcial: ${totalRollos} rollo(s) a Revisión (${codigoEnvio}); resto en Tránsito.`,
        cambiosGit: [
          {
            tipo: 'modificado',
            rolloRef: envio.codigoEnvio,
            configuracion: 'Envío',
            campo: 'rollosAvanzados',
            antes: '0 en Revisión',
            despues: `${totalRollos} en Revisión`,
          },
        ],
        actor,
      })
      await editarTextil(
        envId,
        TEXTIL_COLS.transito,
        envio.id,
        { rollos: rollosRestantes, historial: envioActualizado.historial },
        {
          actor,
          companyId,
          registroLabel: envio.codigoEnvio,
          operacion: 'avanzar',
          diferencias: conCantidad.map((s) => ({
            campo: `rollo #${s.idx + 1} · cantidadEnviada`,
            antes: String(s.item.cantidadEnviada ?? 0),
            despues: String(Math.max(0, (Number(s.item.cantidadEnviada) || 0) - s.cant)),
          })),
        }
      )
      ped.responsable = resp
      ped.fechaEstado = fecha
      registrarHistorial(ped, {
        de: 'Tránsito',
        a: 'Tránsito',
        responsable: resp,
        fecha,
        observacion: 'Avance parcial a Revisión (resto en Tránsito).',
        cambiosGit: [
          {
            tipo: 'modificado',
            rolloRef: ped.codigo || `PED-${ped.id}`,
            configuracion: 'Avance parcial',
            campo: 'rollosEnRevision',
            antes: '—',
            despues: `${totalRollos} rollo(s) en Revisión`,
          },
        ],
        actor,
      })
    }
    await guardarPedidoPadre(ped, pres, origen, 'avanzar', [
      {
        campo: 'estado',
        antes: estadoAnterior,
        despues: todoAvanzado ? 'Revisión' : `Tránsito (+${totalRollos} en Revisión)`,
      },
    ])

    toast.success(
      todoAvanzado
        ? `Avance parcial completado: el pedido ${revDoc.pedidoCodigo} pasó a Revisión.`
        : `Avance parcial de ${totalRollos} rollo(s) enviado a Revisión; el resto queda en Tránsito.`
    )
    setView({ mode: 'list' })
    await load()
  }

  const devolverCompra = async (row, form) => {
    const { ped, pres, origen } = resolverRow(row)
    if (ped.estado !== 'Compra') throw new Error('Solo se puede devolver un pedido en estado Compra.')
    const resp = form.responsable
    const fecha = form.fecha || hoyISO()
    const motivo = form.motivo.trim()
    if (!motivo) throw new Error('Debe indicar el motivo de la devolución.')

    const estadoAnterior = ped.estado
    const estadoDestino = ped.origenCompra === 'bolivia' ? 'Borrador' : 'Presupuesto'
    ped.estado = estadoDestino
    ped.fechaEstado = fecha
    ped.responsable = resp
    registrarHistorial(ped, {
      de: estadoAnterior,
      a: estadoDestino,
      responsable: resp,
      fecha,
      observacion: `Devuelto de ${estadoAnterior} a ${estadoDestino}. Motivo: ${motivo}`,
      cambiosGit: cambioEstadoGit(ped.codigo || `PED-${ped.id}`, estadoAnterior, estadoDestino),
      actor,
    })
    await guardarPedidoPadre(ped, pres, origen, 'devolver', [
      { campo: 'estado', antes: estadoAnterior, despues: estadoDestino },
    ])

    toast.success(`Pedido ${ped.codigo || ped.id} devuelto a ${estadoDestino}.`)
    setView({ mode: 'list' })
    await load()
  }

  const goList = () => setView({ mode: 'list' })

  if (!companyId) {
    return (
      <div className="trn-screen">
        <TransitoResponsivoStyles />
        <PageHeader
          icon="clock"
          title="Tránsito (Textil)"
          description="Pedidos en Compra/Tránsito, envíos y avance parcial."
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
          icon="clock"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo flujo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar su flujo textil.'
          }
        />
      </div>
    )
  }

  if (view.mode === 'ver' && view.row && data) {
    return (
      <div className="trn-screen">
        <TransitoResponsivoStyles />
        <VerPedido
          row={view.row}
          data={data}
          canEdit={canEdit}
          onBack={goList}
          onAvanzar={(row) => setAvanceModal({ tipo: row.ped.estado === 'Compra' ? 'compra' : 'transito', row })}
          onDevolver={(row) => setDevolverModal({ row })}
          onParcial={(row, cantidades) => setParcialModal({ row, cantidades })}
        />
        {avanceModal ? (
          <AvanceModal
            tipo={avanceModal.tipo}
            row={avanceModal.row}
            users={data?.usuarios || []}
            ejecutar={avanceModal.tipo === 'compra' ? avanzarCompraATransito : avanzarTransitoARevision}
            onClose={() => setAvanceModal(null)}
          />
        ) : null}
        {devolverModal ? (
          <DevolverModal
            row={devolverModal.row}
            users={data?.usuarios || []}
            ejecutar={devolverCompra}
            onClose={() => setDevolverModal(null)}
          />
        ) : null}
        {parcialModal ? (
          <ParcialModal
            row={parcialModal.row}
            cantidades={parcialModal.cantidades}
            users={data?.usuarios || []}
            ejecutar={avanceParcial}
            onClose={() => setParcialModal(null)}
          />
        ) : null}
      </div>
    )
  }

  if (view.mode === 'historial' && view.row && data) {
    return (
      <div className="trn-screen">
        <TransitoResponsivoStyles />
        <HistorialPedido row={view.row} onBack={goList} />
      </div>
    )
  }

  return (
    <div className="trn-screen">
      <TransitoResponsivoStyles />
      <PageHeader
        icon="clock"
        title="Tránsito (Textil)"
        description="Pedidos en Compra y Tránsito: envíos, avance parcial, devoluciones e historial."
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

        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar por código, presupuesto, proveedor, tela o responsable…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar pedidos en tránsito"
          />
        </div>

        <select
          className="select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filtrar por estado"
        >
          <option value="all">Todos (Compra y Tránsito)</option>
          <option value="Compra">Solo estado Compra</option>
          <option value="Tránsito">Solo estado Tránsito</option>
        </select>

        <span className="list-count">{filas ? `${filas.length} pedido(s)` : ''}</span>
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap trn-desktop-only">
        <table className="table" aria-label="Pedidos en Compra o Tránsito">
          <thead>
            <tr>
              <th>Código</th>
              <th>Presupuesto</th>
              <th>Origen</th>
              <th>Proveedor / Tela</th>
              <th>Responsable</th>
              <th>Fecha</th>
              <th>Estado</th>
              <th>Total</th>
              <th className="cell-actions">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {!filas ? (
              <tr>
                <td colSpan={9}>
                  <TableLoading />
                </td>
              </tr>
            ) : filas.length === 0 ? (
              <tr>
                <td colSpan={9}>
                  <EmptyState
                    icon="clock"
                    title={filtersActive ? 'Sin resultados' : 'No hay pedidos en Compra o Tránsito'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o el filtro de estado para encontrar pedidos.'
                        : 'Los pedidos aparecerán aquí cuando se encuentren en estado Compra o Tránsito.'
                    }
                  />
                </td>
              </tr>
            ) : (
              filas.map((f) => {
                const prov = data.proveedores.find((p) => idsIguales(p.id, f.ped.proveedorId))
                const tela = data.telas.find((t) => idsIguales(t.id, f.ped.telaId))
                const origenTxt =
                  f.ped.origenCompra === 'bolivia' ? 'Bolivia' : f.ped.origenCompra === 'chile' ? 'Chile' : 'General'
                return (
                  <tr key={`${f.origen}-${f.ped.id}`}>
                    <td className="cell-main">
                      {f.ped.codigo || `PED-${f.ped.id}`}
                      <span className="cell-sub">
                        {f.origen === 'presupuesto' ? 'En presupuesto' : 'Independiente'}
                        {f.envio ? ` · ${f.envio.codigoEnvio}` : ''}
                      </span>
                    </td>
                    <td>{f.pres?.codigo || 'Sin presupuesto'}</td>
                    <td>
                      <span className="chip">{origenTxt}</span>
                    </td>
                    <td>
                      {prov?.nombre || '—'} / {tela?.nombre || '—'}
                    </td>
                    <td>{responsableNombre(f.ped.responsable)}</td>
                    <td>{f.ped.fechaEstado || '—'}</td>
                    <td>
                      <EstadoBadge estado={f.ped.estado} />
                    </td>
                    <td className="mono">
                      {formatearMapaMonedas(calcularTotalesPedidoPorMoneda(f.ped), data.monedas)}
                    </td>
                    <td className="cell-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setView({ mode: 'ver', row: f })}
                      >
                        <Icon name="eye" size={14} /> Ver
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setView({ mode: 'historial', row: f })}
                      >
                        <Icon name="history" size={14} /> Historial
                      </button>
                      {canEdit && f.ped.estado === 'Compra' ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-warning-soft"
                          onClick={() => setDevolverModal({ row: f })}
                        >
                          <Icon name="arrow-left" size={14} /> Devolver
                        </button>
                      ) : null}
                      {canEdit ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() =>
                            setAvanceModal({ tipo: f.ped.estado === 'Compra' ? 'compra' : 'transito', row: f })
                          }
                        >
                          <Icon name="send" size={14} /> Avanzar{' '}
                          {f.ped.estado === 'Compra' ? 'a Tránsito' : 'a Revisión'} &gt;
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

      {/* VISTA CELULAR / ANDROID: CARDS COMPACTAS */}
      <div className="trn-mobile-only" aria-label="Pedidos en Compra o Tránsito">
        {!filas ? (
          <TableLoading />
        ) : filas.length === 0 ? (
          <EmptyState
            icon="clock"
            title={filtersActive ? 'Sin resultados' : 'No hay pedidos en Compra o Tránsito'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o el filtro de estado para encontrar pedidos.'
                : 'Los pedidos aparecerán aquí cuando se encuentren en estado Compra o Tránsito.'
            }
          />
        ) : (
          filas.map((f) => {
            const prov = data.proveedores.find((p) => idsIguales(p.id, f.ped.proveedorId))
            const tela = data.telas.find((t) => idsIguales(t.id, f.ped.telaId))
            const origenTxt =
              f.ped.origenCompra === 'bolivia' ? 'Bolivia' : f.ped.origenCompra === 'chile' ? 'Chile' : 'General'
            return (
              <div key={`${f.origen}-${f.ped.id}-m`} className="trn-mini-card">
                <div className="trn-mini-top">
                  <div className="trn-mini-code">
                    <span className="chip">{f.ped.codigo || `PED-${f.ped.id}`}</span>
                    {f.envio ? <span className="cell-sub">{f.envio.codigoEnvio}</span> : null}
                    <span className="chip">{origenTxt}</span>
                  </div>
                  <EstadoBadge estado={f.ped.estado} />
                </div>

                <div className="trn-mini-title">
                  {prov?.nombre || '—'} / {tela?.nombre || '—'}
                </div>

                <div className="trn-mini-sub">
                  Presup.: <strong>{f.pres?.codigo || 'Sin presupuesto'}</strong> · Resp.:{' '}
                  <strong>{responsableNombre(f.ped.responsable)}</strong> · Fecha:{' '}
                  <strong>{f.ped.fechaEstado || '—'}</strong>
                </div>

                <div className="trn-mini-meta">
                  <span className="cell-sub">{f.origen === 'presupuesto' ? 'En presupuesto' : 'Independiente'}</span>
                  <span className="price-pill">
                    {formatearMapaMonedas(calcularTotalesPedidoPorMoneda(f.ped), data.monedas)}
                  </span>
                </div>

                <div className="trn-mini-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setView({ mode: 'ver', row: f })}
                  >
                    <Icon name="eye" size={14} /> Ver
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setView({ mode: 'historial', row: f })}
                  >
                    <Icon name="history" size={14} /> Historial
                  </button>
                  {canEdit && f.ped.estado === 'Compra' ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-warning-soft"
                      onClick={() => setDevolverModal({ row: f })}
                    >
                      <Icon name="arrow-left" size={14} /> Devolver
                    </button>
                  ) : null}
                  {canEdit ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        setAvanceModal({ tipo: f.ped.estado === 'Compra' ? 'compra' : 'transito', row: f })
                      }
                    >
                      <Icon name="send" size={14} /> {f.ped.estado === 'Compra' ? 'Tránsito' : 'Revisión'} &gt;
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>

      {avanceModal ? (
        <AvanceModal
          tipo={avanceModal.tipo}
          row={avanceModal.row}
          users={data?.usuarios || []}
          ejecutar={avanceModal.tipo === 'compra' ? avanzarCompraATransito : avanzarTransitoARevision}
          onClose={() => setAvanceModal(null)}
        />
      ) : null}

      {devolverModal ? (
        <DevolverModal
          row={devolverModal.row}
          users={data?.usuarios || []}
          ejecutar={devolverCompra}
          onClose={() => setDevolverModal(null)}
        />
      ) : null}

      {parcialModal ? (
        <ParcialModal
          row={parcialModal.row}
          cantidades={parcialModal.cantidades}
          users={data?.usuarios || []}
          ejecutar={avanceParcial}
          onClose={() => setParcialModal(null)}
        />
      ) : null}
    </div>
  )
}

// ============================================================================
// SUBVISTA: VER PEDIDO / ENVÍO
// ============================================================================

function VerPedido({ row, data, canEdit, onBack, onAvanzar, onDevolver, onParcial }) {
  const toast = useToast()
  const { pres, ped, envio, origen } = row
  const { monedas, colores, relaciones, proveedores, telas } = data
  const [cantidades, setCantidades] = useState({})

  const rel = obtenerRelacionPTV(relaciones, ped.proveedorId, ped.telaId)
  const columnas = obtenerColumnasDinamicas(rel, false)
  const prov = proveedores.find((p) => idsIguales(p.id, ped.proveedorId))
  const tela = telas.find((t) => idsIguales(t.id, ped.telaId))

  const rollosVista = envio
    ? envio.rollos || []
    : (ped.configuraciones || []).flatMap((cfg) =>
        (cfg.rollos || []).map((rol) => ({
          configuracionEtiqueta: cfg.etiqueta,
          rollo: rol,
          cantidadEnviada: Number(rol.cantidad) || 0,
          metrajeEnviado: metrajeEfectivoRollo(rol, cfg, columnas),
          precio: obtenerPrecioEfectivoRollo(rol, cfg),
          monedaId: cfg.monedaId ?? null,
          unidadCobro: cfg.unidadCobro || 'metro',
        }))
      )

  const esTransito = ped.estado === 'Tránsito' && Boolean(envio)
  const nCols = 5 + columnas.length + (esTransito ? 1 : 0)
  const totalParcial = Object.values(cantidades).reduce((s, v) => s + (parseInt(v, 10) || 0), 0)

  const confirmarParcial = () => {
    if (totalParcial <= 0) {
      toast.error('Indique al menos un rollo (cantidad a enviar) para el avance parcial.')
      return
    }
    onParcial(row, cantidades)
  }

  return (
    <div>
      <nav className="subview-breadcrumb" aria-label="Navegación de Tránsito">
        <button type="button" className="crumb-link" onClick={onBack}>
          <Icon name="arrow-left" size={14} /> Tránsito
        </button>
        <span className="crumb-sep">
          <Icon name="chevron-right" size={14} />
        </span>
        <span className="crumb-current">{ped.codigo || `PED-${ped.id}`} — Ver</span>
      </nav>

      <div className="textil-cards">
        <div className="textil-card">
          <h3>
            <Icon name="clock" size={15} /> {esTransito ? `Envío ${envio.codigoEnvio} — ${ped.codigo}` : `Pedido ${ped.codigo}`}
          </h3>
          <div className="form-grid">
            <Field label="Envío">
              {envio ? <span className="chip">{envio.codigoEnvio}</span> : <span className="chip">Sin envío (en Compra)</span>}
            </Field>
            <Field label="Estado">
              <EstadoBadge estado={ped.estado} />
            </Field>
            <Field label="Presupuesto">
              <span className="chip">{pres?.codigo || 'Sin presupuesto'}</span>
              <span className="cell-sub">
                {origen === 'presupuesto' ? 'Pedido embebido en el presupuesto' : 'Pedido independiente'}
              </span>
            </Field>
            <Field label="Proveedor / Tela">
              <span>
                {prov?.nombre || '—'} / {tela?.nombre || '—'}
              </span>
            </Field>
            <Field label="Pilotero">
              <span>{envio?.pilotero || '—'}</span>
            </Field>
            <Field label="Fechas">
              <span className="cell-sub">
                Salida: {envio?.fechaSalida || '—'} · Llegada (revisión): {envio?.fechaLlegada || '—'}
              </span>
            </Field>
            <Field label="Responsable">
              <span>{responsableNombre(envio?.responsable ?? ped.responsable)}</span>
            </Field>
            <Field label="Total del pedido">
              <span className="price-pill">{formatearMapaMonedas(calcularTotalesPedidoPorMoneda(ped), monedas)}</span>
            </Field>
          </div>

          <div className="toolbar">
            {canEdit && ped.estado === 'Compra' ? (
              <button type="button" className="btn btn-warning-soft" onClick={() => onDevolver(row)}>
                <Icon name="arrow-left" size={15} /> Devolver a{' '}
                {ped.origenCompra === 'bolivia' ? 'Borrador' : 'Presupuesto'}
              </button>
            ) : null}
            {canEdit && esTransito ? (
              <button type="button" className="btn btn-outline" onClick={confirmarParcial}>
                <Icon name="send" size={15} /> Confirmar Avance Parcial{totalParcial > 0 ? ` (${totalParcial})` : ''}
              </button>
            ) : null}
            {canEdit ? (
              <button type="button" className="btn btn-primary" onClick={() => onAvanzar(row)}>
                <Icon name="send" size={15} /> {esTransito ? 'Avanzar todo a Revisión' : 'Avanzar a Tránsito'} &gt;
              </button>
            ) : null}
          </div>
        </div>

        <div className="textil-card">
          <h3>
            <Icon name="eye" size={15} /> Rollos del {esTransito ? 'envío' : 'pedido'} ({rollosVista.length})
          </h3>

          {/* VISTA WEB: TABLA */}
          <div className="table-wrap trn-desktop-only">
            <table className="table" aria-label="Rollos del envío o pedido">
              <thead>
                <tr>
                  <th>Color</th>
                  <th>Precio</th>
                  {columnas.map((c) => (
                    <th key={c.instanciaId}>{c.etiquetaInstancia}</th>
                  ))}
                  <th>Metraje</th>
                  <th>Cant. enviada</th>
                  {esTransito ? <th>Cant. a enviar (parcial)</th> : null}
                  <th>Configuración</th>
                </tr>
              </thead>
              <tbody>
                {rollosVista.length === 0 ? (
                  <tr>
                    <td colSpan={nCols}>
                      <EmptyState
                        icon="clock"
                        title="Sin rollos"
                        description="El pedido no tiene rollos configurados para mostrar."
                      />
                    </td>
                  </tr>
                ) : (
                  rollosVista.map((it, idx) => {
                    const colObj = colorDeRollo(colores, it.rollo, columnas)
                    const mon = monedas.find((m) => idsIguales(m.id, it.monedaId))
                    const precio =
                      Number(it.precio ?? obtenerPrecioEfectivoRollo(it.rollo, { precio: it.precio ?? 0 }) ?? 0) || 0
                    const max = Number(it.cantidadEnviada) || 0
                    return (
                      <tr key={(it.rollo?.id || 'rol') + '-' + idx}>
                        <td>
                          <span className="color-dot" style={{ background: colObj?.hex || '#cbd5e1' }} />{' '}
                          {colObj?.nombre || '—'}
                        </td>
                        <td>
                          <span className="price-pill">
                            {formatear5Decimales(precio)} {mon?.codigo || ''}
                          </span>
                        </td>
                        {columnas.map((c) => (
                          <td key={c.instanciaId} className="cell-sub">
                            {String(it.rollo?.valoresDinamicos?.[c.instanciaId] ?? '—')}
                          </td>
                        ))}
                        <td className="mono">{formatear5Decimales(it.metrajeEnviado)}</td>
                        <td>
                          <strong>{it.cantidadEnviada}</strong>
                        </td>
                        {esTransito ? (
                          <td>
                            <input
                              type="number"
                              className="input mini-input"
                              min={0}
                              max={max}
                              step={1}
                              value={cantidades[idx] ?? 0}
                              onChange={(e) => setCantidades({ ...cantidades, [idx]: e.target.value })}
                              aria-label={`Cantidad a enviar del rollo ${idx + 1}`}
                            />
                            <span className="cell-sub">de {max}</span>
                          </td>
                        ) : null}
                        <td>
                          <span className="var-badge">{it.configuracionEtiqueta || 'Configuración'}</span>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* VISTA CELULAR / ANDROID: CARDS COMPACTAS */}
          <div className="trn-mobile-only" aria-label="Rollos del envío o pedido">
            {rollosVista.length === 0 ? (
              <EmptyState
                icon="clock"
                title="Sin rollos"
                description="El pedido no tiene rollos configurados para mostrar."
              />
            ) : (
              rollosVista.map((it, idx) => {
                const colObj = colorDeRollo(colores, it.rollo, columnas)
                const mon = monedas.find((m) => idsIguales(m.id, it.monedaId))
                const precio =
                  Number(it.precio ?? obtenerPrecioEfectivoRollo(it.rollo, { precio: it.precio ?? 0 }) ?? 0) || 0
                const max = Number(it.cantidadEnviada) || 0
                return (
                  <div key={(it.rollo?.id || 'rol') + '-m-' + idx} className="trn-roll-card">
                    <div className="trn-roll-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                        <span className="color-dot" style={{ background: colObj?.hex || '#cbd5e1', flexShrink: 0 }} />
                        <strong>{colObj?.nombre || '—'}</strong>
                      </span>
                      <span className="var-badge">{it.configuracionEtiqueta || 'Configuración'}</span>
                    </div>

                    <div className="trn-roll-grid">
                      <div className="trn-roll-cell">
                        <span className="trn-roll-label">Precio</span>
                        <span className="price-pill">
                          {formatear5Decimales(precio)} {mon?.codigo || ''}
                        </span>
                      </div>
                      <div className="trn-roll-cell">
                        <span className="trn-roll-label">Cant. enviada / Metraje</span>
                        <span>
                          <strong>{it.cantidadEnviada}</strong> · {formatear5Decimales(it.metrajeEnviado)} m
                        </span>
                      </div>
                      {columnas.map((c) => (
                        <div key={c.instanciaId} className="trn-roll-cell">
                          <span className="trn-roll-label">{c.etiquetaInstancia}</span>
                          <span>{String(it.rollo?.valoresDinamicos?.[c.instanciaId] ?? '—')}</span>
                        </div>
                      ))}
                    </div>

                    {esTransito ? (
                      <div className="trn-roll-head" style={{ paddingTop: 4, borderTop: '1px solid var(--border-subtle, #f1f5f9)' }}>
                        <span className="trn-roll-label">Cant. a enviar (parcial · máx. {max})</span>
                        <input
                          type="number"
                          className="input mini-input"
                          min={0}
                          max={max}
                          step={1}
                          value={cantidades[idx] ?? 0}
                          onChange={(e) => setCantidades({ ...cantidades, [idx]: e.target.value })}
                          aria-label={`Cantidad a enviar del rollo ${idx + 1}`}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>

          {esTransito ? (
            <p className="field-hint">
              El avance parcial crea un envío de Revisión solo con las cantidades seleccionadas; el resto del envío
              permanece en Tránsito.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// SUBVISTA: HISTORIAL TIPO GIT DEL PEDIDO
// ============================================================================

function HistorialPedido({ row, onBack }) {
  const { ped } = row
  const total = (ped.historial || []).length
  const entradas = [...(ped.historial || [])].reverse()

  return (
    <div>
      <nav className="subview-breadcrumb" aria-label="Navegación de Tránsito">
        <button type="button" className="crumb-link" onClick={onBack}>
          <Icon name="arrow-left" size={14} /> Tránsito
        </button>
        <span className="crumb-sep">
          <Icon name="chevron-right" size={14} />
        </span>
        <span className="crumb-current">{ped.codigo || `PED-${ped.id}`} — Historial</span>
      </nav>

      <div className="textil-cards">
        <div className="textil-card">
          <h3>
            <Icon name="history" size={15} /> Historial tipo Git — {ped.codigo || `PED-${ped.id}`}
          </h3>
          {entradas.length === 0 ? (
            <p className="cell-sub">Sin registros en el historial del pedido.</p>
          ) : (
            entradas.map((h, i) => (
              <div className="git-entry" key={i}>
                <div className="cell-sub">
                  <code>commit #{total - i}</code> · <strong>{h.fecha || '—'}</strong> ·{' '}
                  <strong>
                    {h.de || 'Inicio'} → {h.a || ''}
                  </strong>
                </div>
                <div className="cell-sub">
                  Autor (responsable): <strong>{h.responsable || '—'}</strong> · Ejecutó:{' '}
                  <strong>{h.usuarioNombre || '—'}</strong>
                </div>
                {h.observacion ? <p className="cell-sub">{h.observacion}</p> : null}
                {(h.cambiosGit || []).map((c, j) => (
                  <div className="git-diff" key={j}>
                    <strong>{c.campo || 'cambio'}</strong>
                    <br />
                    <span>- antes: {c.antes ?? '(vacío)'}</span>
                    <br />
                    <span>+ después: {c.despues ?? '(vacío)'}</span>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// MODAL: AVANCE (Compra→Tránsito | Tránsito→Revisión)
// ============================================================================

function AvanceModal({ tipo, row, users, ejecutar, onClose }) {
  const { ped, envio } = row
  const esCompra = tipo === 'compra'
  const [form, setForm] = useState({
    responsable: ped.responsable ?? null,
    fecha: hoyISO(),
    pilotero: envio?.pilotero || '',
    precioPilotero: envio?.precioPilotero ?? 0,
    observacion: '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const resp = normalizeResponsable(form.responsable)
    if (!resp.nombre.trim()) {
      setError('Debe indicar el responsable del avance.')
      return
    }
    if (!form.fecha) {
      setError('Debe indicar la fecha.')
      return
    }
    setSaving(true)
    try {
      if (esCompra) {
        await ejecutar(row, {
          responsable: resp,
          fechaSalida: form.fecha,
          pilotero: form.pilotero,
          observacion: form.observacion,
        })
      } else {
        await ejecutar(row, {
          responsable: resp,
          fechaLlegada: form.fecha,
          pilotero: form.pilotero,
          precioPilotero: form.precioPilotero,
        })
      }
      onClose()
    } catch (err) {
      setError(err.message || 'No se pudo avanzar el pedido.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={esCompra ? `Avanzar ${ped.codigo || 'pedido'} a Tránsito` : `Avanzar ${envio?.codigoEnvio || ped.codigo} a Revisión`}
      onClose={onClose}
    >
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2">
          <ResponsableField
            required
            users={users}
            value={form.responsable}
            onChange={(v) => setForm({ ...form, responsable: v })}
            idPrefix="av-resp"
          />
        </div>
        <Field label={esCompra ? 'Fecha de salida' : 'Fecha de llegada a Revisión'} required htmlFor="av-fecha">
          <input
            id="av-fecha"
            type="date"
            className="input"
            value={form.fecha}
            onChange={(e) => setForm({ ...form, fecha: e.target.value })}
          />
        </Field>
        <Field label="Pilotero" htmlFor="av-pilotero" hint="Nombre de quien transporta el envío.">
          <input
            id="av-pilotero"
            className="input"
            value={form.pilotero}
            onChange={(e) => setForm({ ...form, pilotero: e.target.value })}
            placeholder="Ej: Ramírez Transporte"
          />
        </Field>
        {esCompra ? (
          <Field label="Observación" htmlFor="av-obs" hint="Opcional.">
            <textarea
              id="av-obs"
              className="input"
              rows={2}
              value={form.observacion}
              onChange={(e) => setForm({ ...form, observacion: e.target.value })}
              placeholder="Ej: despacho desde fábrica"
            />
          </Field>
        ) : (
          <Field label="Precio del pilotero" htmlFor="av-precio" hint="Monto total pagado al pilotero (moneda BOB).">
            <input
              id="av-precio"
              type="number"
              min={0}
              step="any"
              className="input"
              value={form.precioPilotero}
              onChange={(e) => setForm({ ...form, precioPilotero: e.target.value })}
            />
          </Field>
        )}
        {error ? (
          <div className="span-2">
            <span className="field-error">
              <Icon name="alert" size={13} /> {error}
            </span>
          </div>
        ) : null}
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="send" size={16} />}{' '}
            {esCompra ? 'Avanzar a Tránsito' : 'Avanzar a Revisión'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ============================================================================
// MODAL: DEVOLVER COMPRA → PRESUPUESTO / BORRADOR
// ============================================================================

function DevolverModal({ row, users, ejecutar, onClose }) {
  const { ped } = row
  const destino = ped.origenCompra === 'bolivia' ? 'Borrador' : 'Presupuesto'
  const [form, setForm] = useState({
    responsable: ped.responsable ?? null,
    fecha: hoyISO(),
    motivo: '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const resp = normalizeResponsable(form.responsable)
    if (!resp.nombre.trim()) {
      setError('Debe indicar el responsable de la devolución.')
      return
    }
    if (!form.fecha) {
      setError('Debe indicar la fecha de devolución.')
      return
    }
    if (!form.motivo.trim()) {
      setError('Debe indicar el motivo de la devolución.')
      return
    }
    setSaving(true)
    try {
      await ejecutar(row, { responsable: resp, fecha: form.fecha, motivo: form.motivo })
      onClose()
    } catch (err) {
      setError(err.message || 'No se pudo devolver el pedido.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Devolver ${ped.codigo || 'pedido'} a ${destino}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2">
          <ResponsableField
            required
            users={users}
            value={form.responsable}
            onChange={(v) => setForm({ ...form, responsable: v })}
            idPrefix="dev-resp"
          />
        </div>
        <Field label="Fecha de devolución" required htmlFor="dev-fecha">
          <input
            id="dev-fecha"
            type="date"
            className="input"
            value={form.fecha}
            onChange={(e) => setForm({ ...form, fecha: e.target.value })}
          />
        </Field>
        <Field label="Motivo" htmlFor="dev-motivo" hint="Obligatorio: por qué se devuelve al estado anterior.">
          <input
            id="dev-motivo"
            className="input"
            value={form.motivo}
            onChange={(e) => setForm({ ...form, motivo: e.target.value })}
            placeholder="Ej: corrección del proveedor"
          />
        </Field>
        {error ? (
          <div className="span-2">
            <span className="field-error">
              <Icon name="alert" size={13} /> {error}
            </span>
          </div>
        ) : null}
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Devolver a {destino}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ============================================================================
// MODAL: CONFIRMAR AVANCE PARCIAL A REVISIÓN
// ============================================================================

function ParcialModal({ row, cantidades, users, ejecutar, onClose }) {
  const { ped, envio } = row
  const total = Object.values(cantidades).reduce((s, v) => s + (parseInt(v, 10) || 0), 0)
  const [form, setForm] = useState({
    responsable: ped.responsable ?? envio?.responsable ?? null,
    fecha: hoyISO(),
    pilotero: envio?.pilotero || '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const resp = normalizeResponsable(form.responsable)
    if (!resp.nombre.trim()) {
      setError('Debe indicar el responsable del avance parcial.')
      return
    }
    if (!form.fecha) {
      setError('Debe indicar la fecha del avance.')
      return
    }
    setSaving(true)
    try {
      await ejecutar(row, cantidades, { responsable: resp, fecha: form.fecha, pilotero: form.pilotero })
      onClose()
    } catch (err) {
      setError(err.message || 'No se pudo realizar el avance parcial.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={`Avance parcial a Revisión (${total} rollo/s) — ${envio?.codigoEnvio || ped.codigo}`}
      onClose={onClose}
    >
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2">
          <ResponsableField
            required
            users={users}
            value={form.responsable}
            onChange={(v) => setForm({ ...form, responsable: v })}
            idPrefix="par-resp"
          />
        </div>
        <Field label="Fecha del avance a Revisión" required htmlFor="par-fecha">
          <input
            id="par-fecha"
            type="date"
            className="input"
            value={form.fecha}
            onChange={(e) => setForm({ ...form, fecha: e.target.value })}
          />
        </Field>
        <Field label="Pilotero" htmlFor="par-pilotero" hint="Quien transporta los rollos avanzados.">
          <input
            id="par-pilotero"
            className="input"
            value={form.pilotero}
            onChange={(e) => setForm({ ...form, pilotero: e.target.value })}
            placeholder="Ej: Ramírez Transporte"
          />
        </Field>
        {error ? (
          <div className="span-2">
            <span className="field-error">
              <Icon name="alert" size={13} /> {error}
            </span>
          </div>
        ) : null}
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="send" size={16} />} Confirmar Avance Parcial
          </button>
        </div>
      </form>
    </Modal>
  )
}