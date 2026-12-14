// ============================================================================
// PANTALLA: TEXTIL → PEDIDO → GASTOS (Viaje / Operación)
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  TEXTIL_COLS,
  listarTextil,
  crearTextil,
  editarTextil,
  eliminarTextil,
  actorFromSession,
  diferenciasEntre,
  hoyISO,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_gastos'

const ESTADOS_GASTO = [
  { value: 'pendiente', label: 'Pendiente', badge: 'badge-warning' },
  { value: 'aprobado', label: 'Aprobado', badge: 'badge-soft' },
  { value: 'pagado', label: 'Pagado', badge: 'badge-success' },
  { value: 'rechazado', label: 'Rechazado', badge: 'badge-danger' },
]

const CAMPOS_AUDITABLES = ['fecha', 'concepto', 'enlaceTipo', 'enlaceId', 'monto', 'monedaId', 'estado', 'observacion']

const buscarPorId = (lista, id) => {
  const target = String(id ?? '').trim()
  if (!target || !Array.isArray(lista)) return null
  return lista.find((item) => String(item.id ?? '') === target) || null
}

function formatearMonto(monto) {
  return Number(monto || 0).toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function GastosResponsivoStyles() {
  return (
    <style>{`
      .gastos-desktop-table { display: block; }
      .gastos-mobile-list { display: none; }

      @media (max-width: 680px) {
        .gastos-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .gastos-screen .toolbar .search,
        .gastos-screen .toolbar .select,
        .gastos-screen .toolbar .btn {
          width: 100%;
        }
        .gastos-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .gastos-desktop-table { display: none; }
        .gastos-mobile-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      /* Tarjeta compacta para gasto en celular */
      .gasto-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .gasto-mini-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }
      .gasto-mini-title {
        font-weight: 600;
        font-size: 0.92rem;
        line-height: 1.25;
        word-break: break-word;
      }
      .gasto-mini-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.8rem;
      }
      .gasto-mini-sub {
        font-size: 0.77rem;
        color: var(--text-muted, #64748b);
        word-break: break-word;
      }
      .gasto-mini-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 4px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }
      .gasto-mini-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        margin-left: auto;
      }
      .gasto-mini-actions .btn-icon-sm {
        padding: 6px;
        min-width: 30px;
        height: 30px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
    `}</style>
  )
}

// ---------------------------------------------------------------------------
// PANTALLA PRINCIPAL — LISTADO DE GASTOS
// ---------------------------------------------------------------------------

export default function GastosScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [estadoFilter, setEstadoFilter] = useState('all')
  const [data, setData] = useState(null)
  const [formModal, setFormModal] = useState(null)

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canDelete = can(MODULE_KEY, 'delete')
  const hasActions = canEdit || canDelete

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
      const [gastos, presupuestos, pedidos, monedas] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.gastos, companyId),
        listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
        listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
      ])
      setData({ gastos, presupuestos, pedidos, monedas })
    } catch {
      setData({ gastos: [], presupuestos: [], pedidos: [], monedas: [] })
      toast.error('No se pudo cargar los gastos.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  const allPedidos = useMemo(() => {
    if (!data) return []
    return [...data.pedidos, ...data.presupuestos.flatMap((p) => p.pedidos || [])]
  }, [data])

  const filtered = useMemo(() => {
    if (!data) return null
    let list = [...data.gastos]
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((g) => String(g.concepto || '').toLowerCase().includes(q))
    }
    if (estadoFilter !== 'all') {
      list = list.filter((g) => (g.estado || 'pendiente') === estadoFilter)
    }
    list.sort(
      (a, b) =>
        String(b.fecha || '').localeCompare(String(a.fecha || '')) ||
        String(a.concepto || '').localeCompare(String(b.concepto || ''), 'es')
    )
    return list
  }, [data, search, estadoFilter])

  const filtersActive = Boolean(search.trim()) || estadoFilter !== 'all'

  const enlaceInfo = (g) => {
    if (g.enlaceTipo === 'presupuesto') {
      const p = data ? buscarPorId(data.presupuestos, g.enlaceId) : null
      return {
        tipo: 'Presupuesto',
        principal: p ? `${p.codigo}${p.descripcion ? ` — ${p.descripcion}` : ''}` : `Presupuesto #${g.enlaceId}`,
      }
    }
    if (g.enlaceTipo === 'pedido') {
      const ped = buscarPorId(allPedidos, g.enlaceId)
      return {
        tipo: 'Pedido',
        principal: ped ? String(ped.codigo || ped.id) : `Pedido #${g.enlaceId}`,
      }
    }
    return { tipo: null, principal: '—' }
  }

  const handleDelete = async (g) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar el gasto "${g.concepto}" del ${g.fecha || '—'}? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.gastos, g.id, {
        actor,
        companyId,
        registroLabel: `${g.concepto} — ${g.fecha || 'sin fecha'}`,
        diferencias: [],
        operacion: 'eliminar',
      })
      toast.success('Gasto eliminado (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo eliminar el gasto.')
    }
  }

  if (!companyId) {
    return (
      <div className="gastos-screen">
        <GastosResponsivoStyles />
        <PageHeader icon="flag" title="Gastos (Viaje / Operación)" description="Gastos enlazados a presupuestos o pedidos." />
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
          icon="flag"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyos gastos desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar sus gastos.'
          }
        />
      </div>
    )
  }

  return (
    <div className="gastos-screen">
      <GastosResponsivoStyles />
      <PageHeader
        icon="flag"
        title="Gastos (Viaje / Operación)"
        description="Registra gastos en CLP o en Bs, enlázalos a presupuestos o pedidos y controla su estado (pendiente, aprobado, pagado o rechazado)."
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
            placeholder="Buscar por concepto…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar gastos"
          />
        </div>

        <select
          className="select"
          value={estadoFilter}
          onChange={(e) => setEstadoFilter(e.target.value)}
          aria-label="Filtrar por estado"
        >
          <option value="all">Todos los estados</option>
          {ESTADOS_GASTO.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
        </select>

        <span className="list-count">{filtered ? `${filtered.length} gasto(s)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nuevo Gasto
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap gastos-desktop-table">
        <div className="table-scroll">
          <table className="table" aria-label="Gastos de viaje y operación">
            <thead>
              <tr>
                <th>ID / Fecha</th>
                <th>Concepto</th>
                <th>Enlazado a</th>
                <th>Monto</th>
                <th>Estado</th>
                <th>Observación</th>
                {hasActions ? <th className="cell-actions">Acciones</th> : null}
              </tr>
            </thead>
            <tbody>
              {!filtered ? (
                <tr>
                  <td colSpan={hasActions ? 7 : 6}>
                    <TableLoading />
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={hasActions ? 7 : 6}>
                    <EmptyState
                      icon="flag"
                      title={filtersActive ? 'Sin resultados' : 'Aún no hay gastos'}
                      description={
                        filtersActive
                          ? 'Ajuste la búsqueda o el filtro de estado para encontrar gastos.'
                          : canCreate
                            ? 'Registre el primer gasto de viaje / operación con el botón «Nuevo Gasto».'
                            : 'Todavía no se registraron gastos para esta empresa.'
                      }
                    />
                  </td>
                </tr>
              ) : (
                filtered.map((g) => {
                  const moneda = data ? buscarPorId(data.monedas, g.monedaId) : null
                  const estado = ESTADOS_GASTO.find((e) => e.value === (g.estado || 'pendiente')) || ESTADOS_GASTO[0]
                  const enlace = enlaceInfo(g)
                  return (
                    <tr key={g.id}>
                      <td>
                        <span className="cell-main">{g.fecha || '—'}</span>
                        <span className="cell-sub" title={g.id}>
                          ID {String(g.id).slice(0, 10)}
                        </span>
                      </td>
                      <td className="cell-main">{g.concepto || '—'}</td>
                      <td>
                        {enlace.tipo ? (
                          <>
                            <span className="cell-sub">{enlace.tipo}</span>
                            <span className="cell-main">{enlace.principal}</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <strong>{formatearMonto(g.monto)}</strong>{' '}
                        <span className="cell-sub">{moneda?.codigo || '—'}</span>
                      </td>
                      <td>
                        <span className={`badge ${estado.badge}`}>
                          <span className="dot" />
                          {estado.label}
                        </span>
                      </td>
                      <td>
                        {g.observacion ? <span className="cell-sub">{g.observacion}</span> : '—'}
                      </td>
                      {hasActions ? (
                        <td className="cell-actions">
                          {canEdit ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => setFormModal({ initial: g })}
                            >
                              <Icon name="pencil" size={14} /> Editar
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger-soft"
                              onClick={() => handleDelete(g)}
                            >
                              <Icon name="trash" size={14} /> Eliminar
                            </button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* VISTA CELULAR: CARDS COMPACTAS */}
      <div className="gastos-mobile-list" aria-label="Gastos de viaje y operación">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="flag"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay gastos'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o el filtro de estado para encontrar gastos.'
                : canCreate
                  ? 'Registre el primer gasto de viaje / operación con el botón «Nuevo Gasto».'
                  : 'Todavía no se registraron gastos para esta empresa.'
            }
          />
        ) : (
          filtered.map((g) => {
            const moneda = data ? buscarPorId(data.monedas, g.monedaId) : null
            const estado = ESTADOS_GASTO.find((e) => e.value === (g.estado || 'pendiente')) || ESTADOS_GASTO[0]
            const enlace = enlaceInfo(g)
            return (
              <div key={g.id} className="gasto-mini-card">
                <div className="gasto-mini-top">
                  <span className="gasto-mini-title">{g.concepto || '—'}</span>
                  <span className={`badge ${estado.badge}`}>
                    <span className="dot" />
                    {estado.label}
                  </span>
                </div>

                <div className="gasto-mini-meta">
                  <span>
                    <strong>{formatearMonto(g.monto)}</strong>{' '}
                    <span className="cell-sub">{moneda?.codigo || '—'}</span>
                  </span>
                  <span className="cell-sub">{g.fecha || '—'}</span>
                </div>

                {enlace.tipo || g.observacion ? (
                  <div className="gasto-mini-sub">
                    {enlace.tipo ? `${enlace.tipo}: ${enlace.principal}` : ''}
                    {enlace.tipo && g.observacion ? ' · ' : ''}
                    {g.observacion || ''}
                  </div>
                ) : null}

                {hasActions ? (
                  <div className="gasto-mini-footer">
                    <span className="cell-sub" title={g.id}>
                      ID {String(g.id).slice(0, 8)}
                    </span>
                    <div className="gasto-mini-actions">
                      {canEdit ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline btn-icon-sm"
                          onClick={() => setFormModal({ initial: g })}
                          title="Editar"
                          aria-label={`Editar ${g.concepto}`}
                        >
                          <Icon name="pencil" size={14} />
                        </button>
                      ) : null}
                      {canDelete ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft btn-icon-sm"
                          onClick={() => handleDelete(g)}
                          title="Eliminar"
                          aria-label={`Eliminar ${g.concepto}`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>

      {formModal ? (
        <GastoFormModal
          initial={formModal.initial}
          presupuestos={data?.presupuestos || []}
          pedidos={allPedidos}
          monedas={data?.monedas || []}
          actor={actor}
          companyId={companyId}
          envId={envId}
          onClose={() => setFormModal(null)}
          onSaved={() => {
            setFormModal(null)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// MODAL DE CREACIÓN / EDICIÓN
// ---------------------------------------------------------------------------

function GastoFormModal({ initial, presupuestos, pedidos, monedas, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState({
    fecha: initial?.fecha || hoyISO(),
    concepto: initial?.concepto || '',
    enlace:
      initial?.enlaceTipo && initial?.enlaceId ? `${initial.enlaceTipo}:${initial.enlaceId}` : '',
    monto: initial?.monto ?? '',
    monedaId: initial?.monedaId || '',
    estado: initial?.estado || 'pendiente',
    observacion: initial?.observacion || '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const cambiar = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }))

  const submit = async (e) => {
    e.preventDefault()
    const concepto = form.concepto.trim()
    const fecha = form.fecha.trim()
    const monto = Number(form.monto)
    if (!fecha) {
      setError('La fecha del gasto es obligatoria.')
      return
    }
    if (!concepto) {
      setError('El concepto del gasto es obligatorio.')
      return
    }
    if (!isFinite(monto) || monto <= 0) {
      setError('El monto debe ser un número mayor que 0.')
      return
    }
    if (!form.monedaId) {
      setError('Seleccione la moneda del gasto.')
      return
    }

    let enlaceTipo = null
    let enlaceId = null
    if (form.enlace.includes(':')) {
      const [tipo, refId] = form.enlace.split(':')
      enlaceTipo = tipo === 'presupuesto' ? 'presupuesto' : 'pedido'
      enlaceId = String(refId || '').trim() || null
    }

    const datos = {
      fecha,
      concepto,
      enlaceTipo,
      enlaceId,
      monto,
      monedaId: form.monedaId,
      estado: form.estado || 'pendiente',
      observacion: form.observacion.trim(),
    }

    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(initial, datos, CAMPOS_AUDITABLES).map((d) => ({
          campo: d.campo,
          antes: d.antes,
          despues: d.despues,
        }))
        await editarTextil(envId, TEXTIL_COLS.gastos, initial.id, datos, {
          actor,
          companyId,
          registroLabel: concepto,
          diferencias,
          operacion: 'editar',
        })
        toast.success('Gasto actualizado.')
      } else {
        await crearTextil(envId, TEXTIL_COLS.gastos, companyId, datos, {
          actor,
          companyId,
          registroLabel: concepto,
          diferencias: [],
          operacion: 'crear',
        })
        toast.success('Gasto registrado.')
      }
      onSaved()
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el gasto.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar gasto' : 'Nuevo gasto'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Fecha" required htmlFor="gasto-fecha">
          <input
            id="gasto-fecha"
            className="input"
            type="date"
            value={form.fecha}
            onChange={(e) => cambiar('fecha', e.target.value)}
            autoFocus
          />
        </Field>

        <Field label="Concepto" required error={error || undefined} htmlFor="gasto-concepto" hint="Ej. Transporte, materiales, aduanas…">
          <input
            id="gasto-concepto"
            className="input"
            placeholder="Ej. Transporte, materiales…"
            value={form.concepto}
            onChange={(e) => cambiar('concepto', e.target.value)}
          />
        </Field>

        <Field
          label="Vincular a"
          htmlFor="gasto-enlace"
          hint="Presupuesto, pedido (incluye los embebidos en presupuestos) o sin enlace."
        >
          <select
            id="gasto-enlace"
            className="select"
            value={form.enlace}
            onChange={(e) => cambiar('enlace', e.target.value)}
          >
            <option value="">-- Sin enlace --</option>
            {presupuestos.length > 0 ? (
              <optgroup label="Presupuestos">
                {presupuestos.map((p) => (
                  <option key={`presupuesto:${p.id}`} value={`presupuesto:${p.id}`}>
                    {p.codigo ? `${p.codigo} — ` : ''}
                    {p.descripcion || p.id}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {pedidos.length > 0 ? (
              <optgroup label="Pedidos">
                {pedidos.map((ped) => (
                  <option key={`pedido:${ped.id}`} value={`pedido:${ped.id}`}>
                    {ped.codigo || ped.id}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </Field>

        <Field label="Estado" htmlFor="gasto-estado">
          <select
            id="gasto-estado"
            className="select"
            value={form.estado}
            onChange={(e) => cambiar('estado', e.target.value)}
          >
            {ESTADOS_GASTO.map((e) => (
              <option key={e.value} value={e.value}>
                {e.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Monto" required htmlFor="gasto-monto">
          <input
            id="gasto-monto"
            className="input"
            type="number"
            min="0"
            step="0.01"
            value={form.monto}
            onChange={(e) => cambiar('monto', e.target.value)}
            placeholder="0.00"
          />
        </Field>

        <Field label="Moneda" required htmlFor="gasto-moneda">
          <select
            id="gasto-moneda"
            className="select"
            value={form.monedaId}
            onChange={(e) => cambiar('monedaId', e.target.value)}
          >
            <option value="">-- Seleccione --</option>
            {monedas.map((m) => (
              <option key={m.id} value={m.id}>
                {m.codigo} - {m.nombre}
              </option>
            ))}
          </select>
        </Field>

        <div className="span-2">
          <Field label="Observación" htmlFor="gasto-observacion">
            <textarea
              id="gasto-observacion"
              className="input"
              rows={2}
              value={form.observacion}
              onChange={(e) => cambiar('observacion', e.target.value)}
              placeholder="Detalle adicional del gasto (opcional)"
              style={{ resize: 'vertical' }}
            />
          </Field>
        </div>

        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar
          </button>
        </div>
      </form>
    </Modal>
  )
}