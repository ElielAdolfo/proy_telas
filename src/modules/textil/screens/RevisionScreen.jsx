// ============================================================================
// PANTALLA: GESTIÓN TEXTIL → PEDIDOS → REVISIÓN (MODULE_KEY: textil_revision)
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field, Checkbox } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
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
  actorFromSession,
  registrarHistorial,
  normalizeResponsable,
  responsableNombre,
  obtenerRelacionPTV,
  obtenerColumnasDinamicas,
  formatear5Decimales,
  redondearMax5,
  evaluarEstadoPresupuesto,
  hoyISO,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_revision'

// ---------------------------------------------------------------------------
// HELPERS LOCALES
// ---------------------------------------------------------------------------

const copiar = (x) => JSON.parse(JSON.stringify(x))
const idsIguales = (a, b) => String(a ?? '') === String(b ?? '')

const VACIO = () => ({
  revisiones: [], presupuestos: [], pedidos: [], proveedores: [], telas: [],
  monedas: [], colores: [], relaciones: [], gastos: [], usuarios: [],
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

function tieneVariableNumeroRollo(rev, relaciones) {
  const items = rev?.rollosRevisados || []
  const conValor = items.some((it) => {
    const v = it?.rollo?.numeroRollo ?? it?.rollo?.valoresDinamicos?.numeroRollo
    return v !== undefined && v !== null && String(v).trim() !== ''
  })
  if (conValor) return true
  const rel = obtenerRelacionPTV(relaciones || [], rev?.proveedorId, rev?.telaId)
  const cols = obtenerColumnasDinamicas(rel, false)
  return cols.some((c) => String(c.nombreBase || c.etiquetaInstancia || '').toLowerCase().includes('rollo'))
}

const itemRef = (item, idx) => item?.rollo?.numeroRollo || `Ítem #${idx + 1}`

const PILOTERO_BADGE = { pendiente: 'badge-warning', pagado: 'badge-success' }

function RevisionResponsivoStyles() {
  return (
    <style>{`
      .rev-desktop-only { display: block; }
      .rev-mobile-only { display: none; }

      @media (max-width: 720px) {
        .rev-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .rev-screen .toolbar .search,
        .rev-screen .toolbar .select,
        .rev-screen .toolbar .btn {
          width: 100%;
        }
        .rev-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .rev-desktop-only { display: none; }
        .rev-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      /* Card compacta para cada envío en el listado */
      .rev-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .rev-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .rev-mini-code {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .rev-mini-title {
        font-weight: 600;
        font-size: 0.9rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .rev-mini-sub {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
      }
      .rev-mini-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.8rem;
      }
      .rev-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 5px;
        padding-top: 5px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }

      /* Card compacta para cada rollo en inspección */
      .rev-item-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 8px;
        padding: 9px 11px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .rev-item-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .rev-item-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .rev-item-field {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.72rem;
        color: var(--text-muted, #64748b);
      }
      .rev-item-field .input,
      .rev-item-field .select {
        width: 100%;
        min-width: 0;
        max-width: none;
        padding: 5px 7px;
        font-size: 0.82rem;
      }
      .rev-item-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.78rem;
      }
    `}</style>
  )
}

// ============================================================================
// COMPONENTE PRINCIPAL
// ============================================================================

export default function RevisionScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [view, setView] = useState({ mode: 'list' })
  const [revLocal, setRevLocal] = useState(null)
  const [revGuardada, setRevGuardada] = useState(null)
  const [devolverModal, setDevolverModal] = useState(null)
  const [busy, setBusy] = useState(false)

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
      const [revisiones, presupuestos, pedidos, proveedores, telas, monedas, colores, relaciones, gastos, usuarios] =
        await Promise.all([
          listarTextil(envId, TEXTIL_COLS.revision, companyId),
          listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
          listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
          listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
          listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
          listarTextil(envId, TEXTIL_COLS.monedas, companyId),
          listarTextil(envId, TEXTIL_COLS.colores, companyId),
          listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId),
          listarTextil(envId, TEXTIL_COLS.gastos, companyId),
          listarUsuariosDeEmpresa(envId, companyId),
        ])
      revisiones.sort((a, b) =>
        String(a.codigoEnvio || '').localeCompare(String(b.codigoEnvio || ''), 'es', { numeric: true })
      )
      setData({ revisiones, presupuestos, pedidos, proveedores, telas, monedas, colores, relaciones, gastos, usuarios })
    } catch {
      setData(VACIO())
      toast.error('No se pudo cargar los datos de Revisión.')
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
    if (!data) {
      setView({ mode: 'list' })
      setRevLocal(null)
      setRevGuardada(null)
    }
  }, [data])

  const filtradas = useMemo(() => {
    if (!data) return null
    const q = search.trim().toLowerCase()
    if (!q) return data.revisiones
    return data.revisiones.filter((r) =>
      [
        r.codigoEnvio,
        r.pedidoCodigo,
        r.presupuestoCodigo,
        r.proveedorNombre,
        r.telaNombre,
        r.pilotero,
        responsableNombre(r.responsable),
      ].some((v) => String(v || '').toLowerCase().includes(q))
    )
  }, [data, search])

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

  const guardarRevDoc = async (rev, diferencias, extra = {}) => {
    await editarTextil(
      envId,
      TEXTIL_COLS.revision,
      rev.id,
      { rollosRevisados: rev.rollosRevisados, historial: rev.historial, ...extra },
      { actor, companyId, registroLabel: rev.codigoEnvio, operacion: 'revisar', diferencias }
    )
    setData((prev) =>
      prev ? { ...prev, revisiones: prev.revisiones.map((r) => (idsIguales(r.id, rev.id) ? copiar(rev) : r)) } : prev
    )
    setRevGuardada(copiar(rev))
  }

  const tocarItem = (idx, cambios) => {
    setRevLocal((prev) => {
      if (!prev || !prev.rollosRevisados?.[idx]) return prev
      const r = copiar(prev)
      Object.assign(r.rollosRevisados[idx], cambios)
      return r
    })
  }

  const cambiarCampoItem = async (idx, campo, valor) => {
    if (!revLocal || !data) return
    const r = copiar(revLocal)
    const item = r.rollosRevisados?.[idx]
    if (!item) return
    const guardada = revGuardada?.rollosRevisados?.[idx] || null

    let etiqueta = campo
    let antes = ''
    let despues = ''

    if (campo === 'colorId') {
      const colorIdNuevo = valor === '' ? null : valor
      const idAntes = guardada?.rollo?.colorId ?? item.rollo?.colorId ?? null
      const colAntes = data.colores.find((c) => idsIguales(c.id, idAntes))
      const colNuevo = data.colores.find((c) => idsIguales(c.id, colorIdNuevo))
      antes = colAntes?.nombre ?? '(vacío)'
      despues = colNuevo?.nombre ?? '(vacío)'
      if (idsIguales(idAntes ?? '', colorIdNuevo ?? '')) return
      item.rollo = item.rollo || {}
      item.rollo.colorId = colorIdNuevo
      if (item.rollo.valoresDinamicos && typeof item.rollo.valoresDinamicos === 'object') {
        Object.keys(item.rollo.valoresDinamicos).forEach((k) => {
          if (k.toLowerCase().includes('color')) item.rollo.valoresDinamicos[k] = colorIdNuevo
        })
      }
      etiqueta = 'color'
    } else if (campo === 'precio') {
      const n = redondearMax5(Math.max(0, parseFloat(valor || 0) || 0))
      const previo =
        Number(guardada?.precio ?? guardada?.rollo?.precioPersonalizado ?? item.precio ?? item.rollo?.precioPersonalizado ?? 0) || 0
      antes = formatear5Decimales(previo)
      despues = formatear5Decimales(n)
      if (previo === n) return
      item.precio = n
      item.rollo = item.rollo || {}
      item.rollo.precio = n
      item.rollo.precioPersonalizado = n
    } else if (campo === 'cantidadRecibida') {
      const n = Math.max(0, parseInt(valor || 0, 10) || 0)
      const previo = Number(guardada?.cantidadRecibida ?? item.cantidadRecibida ?? 0) || 0
      antes = String(previo)
      despues = String(n)
      if (previo === n) return
      item.cantidadRecibida = n
    } else if (campo === 'metrajeRecibido') {
      const n = Math.max(0, parseFloat(valor || 0) || 0)
      const previo = Number(guardada?.metrajeRecibido ?? item.metrajeRecibido ?? 0) || 0
      antes = formatear5Decimales(previo)
      despues = formatear5Decimales(n)
      if (previo === n) return
      item.metrajeRecibido = n
    } else if (campo === 'observacionRollo') {
      const previo = guardada?.observacionRollo ?? item.observacionRollo ?? ''
      antes = previo || '(vacío)'
      despues = String(valor || '')
      if (String(previo || '') === String(despues)) return
      item.observacionRollo = despues
    }

    registrarHistorial(r, {
      de: 'Revisión',
      a: 'Revisión',
      responsable: r.responsable,
      observacion: `Ítem ${itemRef(item, idx)} revisado (${etiqueta}).`,
      cambiosGit: [
        {
          tipo: 'modificado',
          rolloRef: itemRef(item, idx),
          configuracion: item.configuracionEtiqueta,
          campo: etiqueta,
          antes: String(antes),
          despues: String(despues),
        },
      ],
      actor,
    })
    await guardarRevDoc(r, [{ campo: etiqueta, antes: String(antes), despues: String(despues) }])
    setRevLocal(r)
  }

  const toggleRevisado = async (idx, revisado) => {
    if (!revLocal || !data) return
    const r = copiar(revLocal)
    const item = r.rollosRevisados?.[idx]
    if (!item) return
    const antes = String(Boolean(item.revisado))
    item.revisado = Boolean(revisado)
    if (revisado) {
      item.revisadoPor = actor.usuarioNombre || actor.usuarioUsername || '—'
      item.fechaRevision = hoyISO()
    } else {
      item.revisadoPor = ''
      item.fechaRevision = ''
    }
    registrarHistorial(r, {
      de: 'Revisión',
      a: 'Revisión',
      responsable: r.responsable,
      observacion: revisado ? `Ítem ${itemRef(item, idx)} revisado.` : `Ítem ${itemRef(item, idx)} marcado como pendiente.`,
      cambiosGit: [
        {
          tipo: 'modificado',
          rolloRef: itemRef(item, idx),
          configuracion: item.configuracionEtiqueta,
          campo: 'revisado',
          antes,
          despues: String(Boolean(revisado)),
        },
      ],
      actor,
    })
    await guardarRevDoc(r, [{ campo: 'revisado', antes, despues: String(Boolean(revisado)) }])
    setRevLocal(r)
  }

  const cambiarEstadoPilotero = async (valor) => {
    if (!revLocal) return
    const r = copiar(revLocal)
    const antes = r.estadoPilotero || 'pendiente'
    r.estadoPilotero = valor
    registrarHistorial(r, {
      de: 'Revisión',
      a: 'Revisión',
      responsable: r.responsable,
      observacion: `Estado del pilotero: ${antes} → ${valor}.`,
      cambiosGit: [
        {
          tipo: 'modificado',
          rolloRef: r.codigoEnvio,
          configuracion: 'Pilotero',
          campo: 'estadoPilotero',
          antes,
          despues: valor,
        },
      ],
      actor,
    })
    await guardarRevDoc(r, [{ campo: 'estadoPilotero', antes, despues: valor }], { estadoPilotero: valor })
    setRevLocal(r)
    toast.success(`Estado del pilotero actualizado (${valor}).`)
  }

  const devolverATransito = async (rev, { responsable, fecha, motivo }) => {
    if (!data) throw new Error('Datos no disponibles.')
    const { ped, pres, origen } = buscarPedido(data.presupuestos, data.pedidos, {
      pedidoId: rev.pedidoId,
      presupuestoId: rev.presupuestoId ?? null,
      origenAlmacenamiento: rev.origenAlmacenamiento,
    })
    const obs = `Devuelto de Revisión a Tránsito.${motivo.trim() ? ` Motivo: ${motivo.trim()}` : ''}`

    await eliminarTextil(envId, TEXTIL_COLS.revision, rev.id, {
      actor,
      companyId,
      registroLabel: rev.codigoEnvio,
      operacion: 'devolver',
      diferencias: [{ campo: 'estado', antes: 'Revisión', despues: 'Tránsito' }],
    })

    const rollosEnvio = (rev.rollosRevisados || []).map((it) => ({
      configuracionEtiqueta: it.configuracionEtiqueta,
      rollo: it.rollo || {},
      cantidadEnviada: Number(it.cantidadRecibida ?? it.rollo?.cantidad ?? 0) || 0,
      metrajeEnviado: Number(it.metrajeRecibido ?? it.rollo?.metraje ?? 0) || 0,
      precio: it.precio ?? null,
      monedaId: it.monedaId ?? null,
      unidadCobro: it.unidadCobro || 'metro',
    }))
    const envios = await listarTextil(envId, TEXTIL_COLS.transito, companyId)
    const existente = envios.find((e) => idsIguales(e.pedidoId, rev.pedidoId)) || null
    if (existente) {
      registrarHistorial(existente, {
        de: 'Revisión',
        a: 'Tránsito',
        responsable,
        fecha,
        observacion: obs,
        cambiosGit: cambioEstadoGit(existente.codigoEnvio, 'Revisión', 'Tránsito'),
        actor,
      })
      await editarTextil(
        envId,
        TEXTIL_COLS.transito,
        existente.id,
        { rollos: rollosEnvio, responsable, fechaLlegada: null, historial: existente.historial },
        {
          actor,
          companyId,
          registroLabel: existente.codigoEnvio,
          operacion: 'devolver',
          diferencias: [{ campo: 'estado', antes: 'Revisión', despues: 'Tránsito' }],
        }
      )
    } else {
      const envio = {
        codigoEnvio: rev.codigoEnvio,
        pedidoId: rev.pedidoId,
        presupuestoId: rev.presupuestoId ?? (pres?.id ?? null),
        origenAlmacenamiento: rev.origenAlmacenamiento || origen || 'independiente',
        pedidoCodigo: rev.pedidoCodigo,
        presupuestoCodigo: rev.presupuestoCodigo || pres?.codigo || 'Sin presupuesto',
        proveedorId: rev.proveedorId,
        telaId: rev.telaId,
        proveedorNombre: rev.proveedorNombre || '',
        telaNombre: rev.telaNombre || '',
        responsable,
        fechaSalida: rev.fechaSalida || fecha,
        fechaLlegada: null,
        pilotero: rev.pilotero || '',
        precioPilotero: rev.precioPilotero ?? 0,
        estadoPilotero: rev.estadoPilotero || 'pendiente',
        rollos: rollosEnvio,
        historial: [],
      }
      registrarHistorial(envio, {
        de: 'Revisión',
        a: 'Tránsito',
        responsable,
        fecha,
        observacion: obs,
        cambiosGit: cambioEstadoGit(envio.codigoEnvio, 'Revisión', 'Tránsito'),
        actor,
      })
      await crearTextil(envId, TEXTIL_COLS.transito, companyId, envio, {
        actor,
        companyId,
        registroLabel: envio.codigoEnvio,
        operacion: 'crear',
      })
    }

    if (ped) {
      const estadoAnterior = ped.estado
      ped.estado = 'Tránsito'
      ped.fechaEstado = fecha
      ped.responsable = responsable
      registrarHistorial(ped, {
        de: 'Revisión',
        a: 'Tránsito',
        responsable,
        fecha,
        observacion: obs,
        cambiosGit: cambioEstadoGit(ped.codigo || `PED-${ped.id}`, estadoAnterior, 'Tránsito'),
        actor,
      })
      await guardarPedidoPadre(ped, pres, origen, 'devolver', [
        { campo: 'estado', antes: estadoAnterior, despues: 'Tránsito' },
      ])
    }

    toast.success(`Envío ${rev.codigoEnvio} devuelto a Tránsito.`)
    setRevLocal(null)
    setRevGuardada(null)
    setView({ mode: 'list' })
    await load()
  }

  const finalizar = async (rev) => {
    if (!rev || !data) return
    const items = rev.rollosRevisados || []
    const pendientes = items.filter((it) => !it.revisado)
    if (pendientes.length > 0) {
      toast.error(
        `Faltan ${pendientes.length} rollo(s) por revisar. Marque todos los ítems como revisados antes de finalizar.`
      )
      return
    }
    const ok = await confirm({
      title: 'Finalizar envío',
      message: `¿Finalizar el envío ${rev.codigoEnvio}? Se crearán los rollos en Stock actual, el pedido pasará a Almacén y el envío saldrá de Revisión.`,
      type: 'success',
      confirmText: 'Finalizar',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setBusy(true)
    try {
      const { ped, pres, origen } = buscarPedido(data.presupuestos, data.pedidos, {
        pedidoId: rev.pedidoId,
        presupuestoId: rev.presupuestoId ?? null,
        origenAlmacenamiento: rev.origenAlmacenamiento,
      })
      if (!ped) throw new Error('No se encontró el pedido asociado al envío.')

      const fecha = hoyISO()
      const totalRollos = items.reduce((s, it) => s + (Number(it.cantidadRecibida) || 0), 0) || 1

      const gastos = (data.gastos || []).filter(
        (g) =>
          (g.enlaceTipo === 'pedido' && idsIguales(g.enlaceId, rev.pedidoId)) ||
          (g.enlaceTipo === 'presupuesto' && rev.presupuestoId && idsIguales(g.enlaceId, rev.presupuestoId))
      )
      const gastosTotal = gastos.reduce((s, g) => s + (Number(g.monto) || 0), 0)

      const prov = data.proveedores.find((p) => idsIguales(p.id, rev.proveedorId))
      const tela = data.telas.find((t) => idsIguales(t.id, rev.telaId))
      const monedaPedido =
        (ped.configuraciones || []).map((c) => c.monedaId).find(Boolean) ?? data.monedas[0]?.id ?? null

      const presEstadoAntes = pres?.estado ?? ''

      let creados = 0
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx]
        const cant = Number(item.cantidadRecibida) || 0
        if (!item.revisado || cant <= 0) continue
        const met = Number(item.metrajeRecibido) || 0
        const precio = redondearMax5(Number(item.precio ?? item.rollo?.precioPersonalizado ?? 0) || 0)
        const unidad = item.unidadCobro || 'metro'
        const costoTela = unidad === 'rollo' ? redondearMax5(cant * precio) : redondearMax5(cant * met * precio)
        const costoPilotero = redondearMax5((Number(rev.precioPilotero || 0) / totalRollos) * cant)
        const gastosShare = redondearMax5((gastosTotal / totalRollos) * cant)
        const colObj = data.colores.find((c) => idsIguales(c.id, item.rollo?.colorId))

        const stockDoc = {
          codigoEnvio: rev.codigoEnvio,
          pedidoCodigo: rev.pedidoCodigo || ped.codigo || `PED-${ped.id}`,
          pedidoId: rev.pedidoId,
          presupuestoId: rev.presupuestoId ?? null,
          presupuestoCodigo: rev.presupuestoCodigo || pres?.codigo || 'Sin presupuesto',
          sucursalDestino: '',
          proveedorId: rev.proveedorId,
          proveedorNombre: rev.proveedorNombre || prov?.nombre || '',
          telaId: rev.telaId,
          telaNombre: rev.telaNombre || tela?.nombre || '',
          configuracion: item.configuracionEtiqueta,
          colorId: item.rollo?.colorId ?? null,
          colorNombre: colObj?.nombre || '',
          numeroRollo: item.rollo?.numeroRollo || `R-${idx + 1}`,
          cantidadRollos: cant,
          metrajePorRollo: met,
          monedaId: item.monedaId ?? monedaPedido,
          costoTelaBase: costoTela,
          costoPilotero,
          gastosAdicionalesBs: gastosShare,
          costoFinalTotal: redondearMax5(costoTela + costoPilotero + gastosShare),
          responsable: rev.responsable,
          fechaIngreso: fecha,
        }
        await crearTextil(envId, TEXTIL_COLS.stock, companyId, stockDoc, {
          actor,
          companyId,
          registroLabel: `${rev.codigoEnvio} — ${item.configuracionEtiqueta} ${
            item.rollo?.numeroRollo || '#' + (idx + 1)
          }`,
          operacion: 'crear',
        })
        creados += 1
      }

      await eliminarTextil(envId, TEXTIL_COLS.revision, rev.id, {
        actor,
        companyId,
        registroLabel: rev.codigoEnvio,
        operacion: 'finalizar',
        diferencias: [{ campo: 'estado', antes: 'Revisión', despues: 'Finalizado (Stock actual)' }],
      })

      const estadoAnterior = ped.estado
      ped.estado = 'Almacén'
      ped.fechaEstado = fecha
      registrarHistorial(ped, {
        de: 'Revisión',
        a: 'Almacén',
        responsable: rev.responsable,
        fecha,
        observacion: 'Finalizado: ingreso a Stock actual.',
        cambiosGit: cambioEstadoGit(ped.codigo || `PED-${ped.id}`, estadoAnterior, 'Almacén'),
        actor,
      })
      await guardarPedidoPadre(ped, pres, origen, 'finalizar', [
        { campo: 'estado', antes: estadoAnterior, despues: 'Almacén' },
      ])

      if (pres && origen === 'presupuesto') {
        const peds = pres.pedidos || []
        const todosListos = peds.length > 0 && peds.every((p) => p.estado === 'Almacén' || p.estado === 'Finalizado')
        if (todosListos) {
          pres.fechaFinalizacion = pres.fechaFinalizacion || fecha
          pres.estado = 'Finalizado'
          await editarTextil(
            envId,
            TEXTIL_COLS.presupuestos,
            pres.id,
            { estado: 'Finalizado', fechaFinalizacion: pres.fechaFinalizacion },
            {
              actor,
              companyId,
              registroLabel: pres.codigo,
              operacion: 'finalizar',
              diferencias: [{ campo: 'estado', antes: String(presEstadoAntes), despues: 'Finalizado' }],
            }
          )
          toast.info(`Presupuesto ${pres.codigo} finalizado: todos sus pedidos llegaron a Almacén/Finalizado.`)
        }
      }

      toast.success(`Envío ${rev.codigoEnvio} finalizado: ${creados} rollo(s) ingresaron a Stock actual.`)
      setRevLocal(null)
      setRevGuardada(null)
      setView({ mode: 'list' })
      await load()
    } catch (e) {
      toast.error(e.message || 'No se pudo finalizar el envío.')
    } finally {
      setBusy(false)
    }
  }

  if (!companyId) {
    return (
      <div className="rev-screen">
        <RevisionResponsivoStyles />
        <PageHeader
          icon="eye"
          title="Revisión (Textil)"
          description="Revisión rollo por rollo, pilotero y finalización a stock."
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
          icon="eye"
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

  if (view.mode === 'inspeccion' && view.revId && revLocal && data) {
    return (
      <div className="rev-screen">
        <RevisionResponsivoStyles />
        <InspeccionRev
          rev={revLocal}
          data={data}
          canEdit={canEdit}
          busy={busy}
          onBack={() => {
            setRevLocal(null)
            setRevGuardada(null)
            setView({ mode: 'list' })
          }}
          onDevolver={(rev) => setDevolverModal({ rev })}
          onFinalizar={finalizar}
          onTocarItem={tocarItem}
          onCambiarCampo={cambiarCampoItem}
          onToggleRevisado={toggleRevisado}
          onCambiarEstadoPilotero={cambiarEstadoPilotero}
        />
        {devolverModal ? (
          <DevolverTransitoModal
            rev={devolverModal.rev}
            users={data?.usuarios || []}
            ejecutar={devolverATransito}
            onClose={() => setDevolverModal(null)}
          />
        ) : null}
      </div>
    )
  }

  return (
    <div className="rev-screen">
      <RevisionResponsivoStyles />
      <PageHeader
        icon="eye"
        title="Revisión (Textil)"
        description="Envíos en revisión: inspección rollo por rollo, pilotero y finalización a Stock actual."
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
            placeholder="Buscar por envío, pedido, presupuesto, proveedor, tela o pilotero…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar envíos en revisión"
          />
        </div>

        <span className="list-count">{filtradas ? `${filtradas.length} envío(s)` : ''}</span>
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap rev-desktop-only">
        <table className="table" aria-label="Envíos en revisión">
          <thead>
            <tr>
              <th>Envío / Pedido</th>
              <th>Presupuesto</th>
              <th>Proveedor / Tela</th>
              <th>Llegada</th>
              <th>Rollos revisados</th>
              <th>Pilotero</th>
              <th>Responsable</th>
              <th className="cell-actions">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {!filtradas ? (
              <tr>
                <td colSpan={8}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtradas.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <EmptyState
                    icon="eye"
                    title={search.trim() ? 'Sin resultados' : 'No hay envíos pendientes en Revisión'}
                    description={
                      search.trim()
                        ? 'Ajuste la búsqueda para encontrar envíos en revisión.'
                        : 'Los envíos aparecerán aquí cuando avanzan desde Tránsito a Revisión.'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtradas.map((rev) => {
                const total = (rev.rollosRevisados || []).length
                const revisados = (rev.rollosRevisados || []).filter((x) => x.revisado).length
                return (
                  <tr key={rev.id}>
                    <td className="cell-main">
                      {rev.codigoEnvio || 'ENV-???'}
                      <span className="cell-sub">{rev.pedidoCodigo || '—'}</span>
                    </td>
                    <td>{rev.presupuestoCodigo || 'Sin presupuesto'}</td>
                    <td>
                      {rev.proveedorNombre || '—'} / {rev.telaNombre || '—'}
                    </td>
                    <td>{rev.fechaLlegada || '—'}</td>
                    <td>
                      <strong>
                        {revisados} / {total}
                      </strong>
                    </td>
                    <td>
                      <span className="cell-sub">
                        <strong>{rev.pilotero || '—'}</strong>
                        {rev.precioPilotero ? (
                          <>
                            {' '}
                            <span className="price-pill">{formatear5Decimales(rev.precioPilotero)} BOB</span>
                          </>
                        ) : null}
                      </span>
                      <span className={`badge ${PILOTERO_BADGE[rev.estadoPilotero] || 'badge-warning'}`}>
                        <span className="dot" /> {rev.estadoPilotero || 'pendiente'}
                      </span>
                    </td>
                    <td>{responsableNombre(rev.responsable)}</td>
                    <td className="cell-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => {
                          setRevLocal(copiar(rev))
                          setRevGuardada(copiar(rev))
                          setView({ mode: 'inspeccion', revId: rev.id })
                        }}
                      >
                        <Icon name="eye" size={14} /> Inspeccionar
                      </button>
                      {canEdit ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-warning-soft"
                          onClick={() => setDevolverModal({ rev })}
                        >
                          <Icon name="arrow-left" size={14} /> Devolver a Tránsito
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

      {/* VISTA CELULAR: CARDS COMPACTAS */}
      <div className="rev-mobile-only" aria-label="Envíos en revisión">
        {!filtradas ? (
          <TableLoading />
        ) : filtradas.length === 0 ? (
          <EmptyState
            icon="eye"
            title={search.trim() ? 'Sin resultados' : 'No hay envíos pendientes en Revisión'}
            description={
              search.trim()
                ? 'Ajuste la búsqueda para encontrar envíos en revisión.'
                : 'Los envíos aparecerán aquí cuando avanzan desde Tránsito a Revisión.'
            }
          />
        ) : (
          filtradas.map((rev) => {
            const total = (rev.rollosRevisados || []).length
            const revisados = (rev.rollosRevisados || []).filter((x) => x.revisado).length
            return (
              <div key={rev.id} className="rev-mini-card">
                <div className="rev-mini-top">
                  <div className="rev-mini-code">
                    <span className="chip">{rev.codigoEnvio || 'ENV-???'}</span>
                    <span className="cell-sub">{rev.pedidoCodigo || '—'}</span>
                    <span className="badge badge-soft">
                      {revisados}/{total} rev.
                    </span>
                  </div>
                  <span className={`badge ${PILOTERO_BADGE[rev.estadoPilotero] || 'badge-warning'}`}>
                    <span className="dot" /> {rev.estadoPilotero || 'pendiente'}
                  </span>
                </div>

                <div className="rev-mini-title">
                  {rev.proveedorNombre || '—'} / {rev.telaNombre || '—'}
                </div>

                <div className="rev-mini-sub">
                  Presup.: <strong>{rev.presupuestoCodigo || 'Sin presupuesto'}</strong> · Llegada:{' '}
                  <strong>{rev.fechaLlegada || '—'}</strong> · Resp.: <strong>{responsableNombre(rev.responsable)}</strong>
                </div>

                <div className="rev-mini-meta">
                  <span>
                    Pilotero: <strong>{rev.pilotero || '—'}</strong>
                  </span>
                  {rev.precioPilotero ? (
                    <span className="price-pill">{formatear5Decimales(rev.precioPilotero)} BOB</span>
                  ) : null}
                </div>

                <div className="rev-mini-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => {
                      setRevLocal(copiar(rev))
                      setRevGuardada(copiar(rev))
                      setView({ mode: 'inspeccion', revId: rev.id })
                    }}
                  >
                    <Icon name="eye" size={14} /> Inspeccionar
                  </button>
                  {canEdit ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-warning-soft"
                      onClick={() => setDevolverModal({ rev })}
                    >
                      <Icon name="arrow-left" size={14} /> Tránsito
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>

      {devolverModal ? (
        <DevolverTransitoModal
          rev={devolverModal.rev}
          users={data?.usuarios || []}
          ejecutar={devolverATransito}
          onClose={() => setDevolverModal(null)}
        />
      ) : null}
    </div>
  )
}

// ============================================================================
// SUBVISTA: INSPECCIÓN
// ============================================================================

function InspeccionRev({
  rev,
  data,
  canEdit,
  busy,
  onBack,
  onDevolver,
  onFinalizar,
  onTocarItem,
  onCambiarCampo,
  onToggleRevisado,
  onCambiarEstadoPilotero,
}) {
  const items = rev.rollosRevisados || []
  const revisados = items.filter((x) => x.revisado).length
  const mostrarNro = tieneVariableNumeroRollo(rev, data.relaciones)
  const nCols = 8 + (mostrarNro ? 1 : 0)

  return (
    <div>
      <nav className="subview-breadcrumb" aria-label="Navegación de Revisión">
        <button type="button" className="crumb-link" onClick={onBack}>
          <Icon name="arrow-left" size={14} /> Revisión
        </button>
        <span className="crumb-sep">
          <Icon name="chevron-right" size={14} />
        </span>
        <span className="crumb-current">{rev.codigoEnvio} — Inspección</span>
      </nav>

      <div className="textil-cards">
        <div className="textil-card">
          <h3>
            <Icon name="eye" size={15} /> Inspección ítem por ítem — {rev.codigoEnvio} ({rev.pedidoCodigo})
          </h3>
          <div className="form-grid">
            <Field label="Envío">
              <span className="chip">{rev.codigoEnvio}</span>
            </Field>
            <Field label="Pedido">
              <span className="chip">{rev.pedidoCodigo || '—'}</span>
            </Field>
            <Field label="Presupuesto">
              <span className="chip">{rev.presupuestoCodigo || 'Sin presupuesto'}</span>
            </Field>
            <Field label="Proveedor / Tela">
              <span>
                {rev.proveedorNombre || '—'} / {rev.telaNombre || '—'}
              </span>
            </Field>
            <Field label="Pilotero">
              <span>
                <strong>{rev.pilotero || '—'}</strong>{' '}
                {rev.precioPilotero ? (
                  <span className="price-pill">{formatear5Decimales(rev.precioPilotero)} BOB</span>
                ) : null}
              </span>
            </Field>
            <Field label="Fechas">
              <span className="cell-sub">
                Salida: {rev.fechaSalida || '—'} · Llegada: {rev.fechaLlegada || '—'}
              </span>
            </Field>
            <Field label="Responsable">
              <span>{responsableNombre(rev.responsable)}</span>
            </Field>
            <Field label="Estado del pilotero">
              <select
                className="select"
                value={rev.estadoPilotero || 'pendiente'}
                onChange={(e) => onCambiarEstadoPilotero(e.target.value)}
                disabled={!canEdit}
                aria-label="Estado de pago del pilotero"
              >
                <option value="pendiente">Pendiente de pago</option>
                <option value="pagado">Pagado</option>
              </select>
            </Field>
          </div>

          <div className="toolbar">
            {canEdit ? (
              <button type="button" className="btn btn-warning-soft" onClick={() => onDevolver(rev)}>
                <Icon name="arrow-left" size={15} /> Devolver a Tránsito
              </button>
            ) : null}
            {canEdit ? (
              <button type="button" className="btn btn-primary" onClick={() => onFinalizar(rev)} disabled={busy}>
                {busy ? <Spinner size={16} /> : <Icon name="warehouse" size={15} />} Finalizar &gt;
              </button>
            ) : null}
          </div>
        </div>

        <div className="textil-card">
          <h3>
            <Icon name="calendar" size={15} /> Rollos en revisión ({revisados}/{items.length} revisados)
          </h3>

          {/* VISTA WEB: TABLA */}
          <div className="table-wrap rev-desktop-only">
            <table className="table" aria-label="Rollos del envío en revisión">
              <thead>
                <tr>
                  <th>#</th>
                  {mostrarNro ? <th>N.º Rollo</th> : null}
                  <th>Configuración</th>
                  <th>Color</th>
                  <th>Precio</th>
                  <th>Cant. recibida</th>
                  <th>Metraje recibido</th>
                  <th>Observación</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={nCols}>
                      <EmptyState
                        icon="eye"
                        title="Sin rollos"
                        description="El envío de revisión no contiene rollos."
                      />
                    </td>
                  </tr>
                ) : (
                  items.map((item, idx) => {
                    const colObj = data.colores.find((c) => idsIguales(c.id, item.rollo?.colorId))
                    const mon = data.monedas.find((m) => idsIguales(m.id, item.monedaId))
                    const precioVal = Number(item.precio ?? item.rollo?.precioPersonalizado ?? 0) || 0
                    const nroRolloVal = item.rollo?.numeroRollo ?? item.rollo?.valoresDinamicos?.numeroRollo
                    return (
                      <tr key={(item.rollo?.id || 'rol') + '-' + idx}>
                        <td className="mono">{idx + 1}</td>
                        {mostrarNro ? (
                          <td>
                            {nroRolloVal ? <strong>{nroRolloVal}</strong> : <em>Ítem #{idx + 1}</em>}
                          </td>
                        ) : null}
                        <td>
                          <span className="var-badge">{item.configuracionEtiqueta || 'Configuración'}</span>
                        </td>
                        <td>
                          {canEdit ? (
                            <span className="cell-main">
                              <span className="color-dot" style={{ background: colObj?.hex || '#cbd5e1' }} />
                              <select
                                className="select"
                                value={item.rollo?.colorId ?? ''}
                                onChange={(e) => onCambiarCampo(idx, 'colorId', e.target.value)}
                                aria-label={`Color del ítem ${idx + 1}`}
                              >
                                <option value="">-- Color --</option>
                                {data.colores.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.nombre}
                                  </option>
                                ))}
                              </select>
                            </span>
                          ) : (
                            <span className="cell-main">
                              <span className="color-dot" style={{ background: colObj?.hex || '#cbd5e1' }} />{' '}
                              {colObj?.nombre || '—'}
                            </span>
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <span className="cell-main">
                              <input
                                type="number"
                                className="input mini-input"
                                min={0}
                                step="any"
                                value={item.precio ?? precioVal}
                                onChange={(e) =>
                                  onTocarItem(idx, { precio: e.target.value === '' ? '' : Number(e.target.value) })
                                }
                                onBlur={(e) => onCambiarCampo(idx, 'precio', e.target.value)}
                                aria-label={`Precio del ítem ${idx + 1}`}
                              />
                              <small className="cell-sub">{mon?.codigo || ''}</small>
                            </span>
                          ) : (
                            <span className="price-pill">
                              {formatear5Decimales(precioVal)} {mon?.codigo || ''}
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="cell-sub">
                            Solicitado: <strong>{item.rollo?.cantidad ?? '—'}</strong>
                          </span>
                          {canEdit ? (
                            <input
                              type="number"
                              className="input mini-input"
                              min={0}
                              step={1}
                              value={item.cantidadRecibida ?? 0}
                              onChange={(e) =>
                                onTocarItem(idx, {
                                  cantidadRecibida: e.target.value === '' ? '' : Number(e.target.value),
                                })
                              }
                              onBlur={(e) => onCambiarCampo(idx, 'cantidadRecibida', e.target.value)}
                              aria-label={`Cantidad recibida del ítem ${idx + 1}`}
                            />
                          ) : (
                            <strong>{item.cantidadRecibida ?? 0}</strong>
                          )}
                        </td>
                        <td>
                          <span className="cell-sub">
                            Solicitado: <strong>{formatear5Decimales(item.rollo?.metraje ?? 0)} m</strong>
                          </span>
                          {canEdit ? (
                            <input
                              type="number"
                              className="input mini-input"
                              min={0}
                              step="any"
                              value={item.metrajeRecibido ?? 0}
                              onChange={(e) =>
                                onTocarItem(idx, {
                                  metrajeRecibido: e.target.value === '' ? '' : Number(e.target.value),
                                })
                              }
                              onBlur={(e) => onCambiarCampo(idx, 'metrajeRecibido', e.target.value)}
                              aria-label={`Metraje recibido del ítem ${idx + 1}`}
                            />
                          ) : (
                            <strong>{formatear5Decimales(item.metrajeRecibido ?? 0)} m</strong>
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="text"
                              className="input"
                              value={item.observacionRollo || ''}
                              onChange={(e) => onTocarItem(idx, { observacionRollo: e.target.value })}
                              onBlur={(e) => onCambiarCampo(idx, 'observacionRollo', e.target.value)}
                              placeholder="Ej: OK / Daño / Falta"
                              aria-label={`Observación del ítem ${idx + 1}`}
                            />
                          ) : (
                            <span className="cell-sub">{item.observacionRollo || '—'}</span>
                          )}
                        </td>
                        <td>
                          <Checkbox
                            checked={Boolean(item.revisado)}
                            onChange={(v) => onToggleRevisado(idx, v)}
                            label={item.revisado ? 'Revisado' : 'Pendiente'}
                            disabled={!canEdit}
                          />
                          {item.revisado && item.revisadoPor ? (
                            <span className="cell-sub">
                              {item.revisadoPor} ({item.fechaRevision || '—'})
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* VISTA CELULAR: CARDS COMPACTAS POR ROLLO */}
          <div className="rev-mobile-only" aria-label="Rollos del envío en revisión">
            {items.length === 0 ? (
              <EmptyState
                icon="eye"
                title="Sin rollos"
                description="El envío de revisión no contiene rollos."
              />
            ) : (
              items.map((item, idx) => {
                const colObj = data.colores.find((c) => idsIguales(c.id, item.rollo?.colorId))
                const mon = data.monedas.find((m) => idsIguales(m.id, item.monedaId))
                const precioVal = Number(item.precio ?? item.rollo?.precioPersonalizado ?? 0) || 0
                const nroRolloVal = item.rollo?.numeroRollo ?? item.rollo?.valoresDinamicos?.numeroRollo
                return (
                  <div key={(item.rollo?.id || 'rol') + '-m-' + idx} className="rev-item-card">
                    <div className="rev-item-head">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="mono">#{idx + 1}</span>
                        {mostrarNro ? (
                          <strong>{nroRolloVal ? `Rollo ${nroRolloVal}` : `Ítem #${idx + 1}`}</strong>
                        ) : null}
                        <span className="var-badge">{item.configuracionEtiqueta || 'Configuración'}</span>
                      </div>
                      <Checkbox
                        checked={Boolean(item.revisado)}
                        onChange={(v) => onToggleRevisado(idx, v)}
                        label={item.revisado ? 'Revisado' : 'Pendiente'}
                        disabled={!canEdit}
                      />
                    </div>

                    <div className="rev-item-field">
                      <span>Color</span>
                      {canEdit ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span
                            className="color-dot"
                            style={{ background: colObj?.hex || '#cbd5e1', flexShrink: 0 }}
                          />
                          <select
                            className="select"
                            value={item.rollo?.colorId ?? ''}
                            onChange={(e) => onCambiarCampo(idx, 'colorId', e.target.value)}
                            aria-label={`Color del ítem ${idx + 1}`}
                          >
                            <option value="">-- Color --</option>
                            {data.colores.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nombre}
                              </option>
                            ))}
                          </select>
                        </span>
                      ) : (
                        <span className="cell-main">
                          <span className="color-dot" style={{ background: colObj?.hex || '#cbd5e1' }} />{' '}
                          {colObj?.nombre || '—'}
                        </span>
                      )}
                    </div>

                    <div className="rev-item-grid">
                      <div className="rev-item-field">
                        <span>Precio {mon?.codigo ? `(${mon.codigo})` : ''}</span>
                        {canEdit ? (
                          <input
                            type="number"
                            className="input"
                            min={0}
                            step="any"
                            value={item.precio ?? precioVal}
                            onChange={(e) =>
                              onTocarItem(idx, { precio: e.target.value === '' ? '' : Number(e.target.value) })
                            }
                            onBlur={(e) => onCambiarCampo(idx, 'precio', e.target.value)}
                            aria-label={`Precio del ítem ${idx + 1}`}
                          />
                        ) : (
                          <strong style={{ color: 'inherit' }}>{formatear5Decimales(precioVal)}</strong>
                        )}
                      </div>

                      <div className="rev-item-field">
                        <span>Cant. (Sol: {item.rollo?.cantidad ?? '—'})</span>
                        {canEdit ? (
                          <input
                            type="number"
                            className="input"
                            min={0}
                            step={1}
                            value={item.cantidadRecibida ?? 0}
                            onChange={(e) =>
                              onTocarItem(idx, {
                                cantidadRecibida: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                            onBlur={(e) => onCambiarCampo(idx, 'cantidadRecibida', e.target.value)}
                            aria-label={`Cantidad recibida del ítem ${idx + 1}`}
                          />
                        ) : (
                          <strong style={{ color: 'inherit' }}>{item.cantidadRecibida ?? 0}</strong>
                        )}
                      </div>

                      <div className="rev-item-field">
                        <span>Metraje (Sol: {formatear5Decimales(item.rollo?.metraje ?? 0)})</span>
                        {canEdit ? (
                          <input
                            type="number"
                            className="input"
                            min={0}
                            step="any"
                            value={item.metrajeRecibido ?? 0}
                            onChange={(e) =>
                              onTocarItem(idx, {
                                metrajeRecibido: e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                            onBlur={(e) => onCambiarCampo(idx, 'metrajeRecibido', e.target.value)}
                            aria-label={`Metraje recibido del ítem ${idx + 1}`}
                          />
                        ) : (
                          <strong style={{ color: 'inherit' }}>{formatear5Decimales(item.metrajeRecibido ?? 0)} m</strong>
                        )}
                      </div>
                    </div>

                    <div className="rev-item-field">
                      <span>Observación</span>
                      {canEdit ? (
                        <input
                          type="text"
                          className="input"
                          value={item.observacionRollo || ''}
                          onChange={(e) => onTocarItem(idx, { observacionRollo: e.target.value })}
                          onBlur={(e) => onCambiarCampo(idx, 'observacionRollo', e.target.value)}
                          placeholder="Ej: OK / Daño / Falta"
                          aria-label={`Observación del ítem ${idx + 1}`}
                        />
                      ) : (
                        <span className="cell-sub">{item.observacionRollo || '—'}</span>
                      )}
                    </div>

                    {item.revisado && item.revisadoPor ? (
                      <div className="rev-item-foot">
                        <span className="cell-sub">
                          Revisado por <strong>{item.revisadoPor}</strong> ({item.fechaRevision || '—'})
                        </span>
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>
        </div>

        <div className="textil-card">
          <h3>
            <Icon name="history" size={15} /> Seguimiento del viaje e historial tipo Git
          </h3>
          {(rev.historial || []).length === 0 ? (
            <p className="cell-sub">Sin registros en el historial del envío.</p>
          ) : (
            [...rev.historial].reverse().map((h, i) => (
              <div className="git-entry" key={i}>
                <div className="cell-sub">
                  <strong>{h.fecha || '—'}</strong> ·{' '}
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
// MODAL: DEVOLVER DE REVISIÓN A TRÁNSITO
// ============================================================================

function DevolverTransitoModal({ rev, users, ejecutar, onClose }) {
  const [form, setForm] = useState({
    responsable: rev.responsable ?? null,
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
    setSaving(true)
    try {
      await ejecutar(rev, { responsable: resp, fecha: form.fecha, motivo: form.motivo })
      onClose()
    } catch (err) {
      setError(err.message || 'No se pudo devolver el envío a Tránsito.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Devolver ${rev.codigoEnvio} a Tránsito`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2">
          <ResponsableField
            required
            users={users}
            value={form.responsable}
            onChange={(v) => setForm({ ...form, responsable: v })}
            idPrefix="revdev-resp"
          />
        </div>
        <Field label="Fecha de devolución" required htmlFor="revdev-fecha">
          <input
            id="revdev-fecha"
            type="date"
            className="input"
            value={form.fecha}
            onChange={(e) => setForm({ ...form, fecha: e.target.value })}
          />
        </Field>
        <Field label="Motivo" htmlFor="revdev-motivo" hint="Ej: reajuste u observación detectada en Revisión.">
          <input
            id="revdev-motivo"
            className="input"
            value={form.motivo}
            onChange={(e) => setForm({ ...form, motivo: e.target.value })}
            placeholder="Ej: reajuste de cantidades"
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
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Devolver a Tránsito
          </button>
        </div>
      </form>
    </Modal>
  )
}