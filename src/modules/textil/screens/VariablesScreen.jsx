import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field } from '../../../shared/components/Common'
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
  setTextilEnabled,
  actorFromSession,
  diferenciasEntre,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_variables'

function VariablesResponsivoStyles() {
  return (
    <style>{`
      .var-desktop-only { display: block; }
      .var-mobile-only { display: none; }

      @media (max-width: 720px) {
        .var-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .var-screen .toolbar .search,
        .var-screen .toolbar .select,
        .var-screen .toolbar .btn {
          width: 100%;
        }
        .var-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .var-desktop-only { display: none; }
        .var-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      .var-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .var-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .var-mini-title {
        font-weight: 600;
        font-size: 0.92rem;
      }
      .var-mini-sub {
        font-size: 0.8rem;
        color: var(--text-muted, #64748b);
      }
      .var-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 5px;
        padding-top: 5px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }
    `}</style>
  )
}

export default function VariablesScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [data, setData] = useState(null)
  const [formModal, setFormModal] = useState(null)

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canToggleStatus = can(MODULE_KEY, 'toggle_status')
  const canDelete = can(MODULE_KEY, 'delete')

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
      const variables = await listarTextil(envId, TEXTIL_COLS.variables, companyId)
      variables.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      setData({ variables })
    } catch {
      setData({ variables: [] })
      toast.error('No se pudo cargar las variables.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  const filtered = useMemo(() => {
    if (!data) return null
    let list = data.variables
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((v) => [v.nombre, v.descripcion].some((x) => String(x || '').toLowerCase().includes(q)))
    }
    if (statusFilter !== 'all') {
      list = list.filter((v) => (v.enabled !== false) === (statusFilter === 'enabled'))
    }
    return list
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'
  const conAcciones = canToggleStatus || canEdit || canDelete

  const handleToggle = async (v) => {
    const enabling = v.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar la variable "${v.nombre}"?`
        : `¿Deshabilitar la variable "${v.nombre}"? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setTextilEnabled(envId, TEXTIL_COLS.variables, v.id, enabling, {
        actor,
        companyId,
        registroLabel: v.nombre,
      })
      toast.success(enabling ? 'Variable habilitada.' : 'Variable deshabilitada.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  const handleDelete = async (v) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar la variable "${v.nombre}"? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.variables, v.id, {
        actor,
        companyId,
        registroLabel: v.nombre,
      })
      toast.success('Variable eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div className="var-screen">
        <VariablesResponsivoStyles />
        <PageHeader icon="sparkles" title="Variables (Textil)" description="Catálogo de variables del motor textil de la empresa." />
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
          icon="sparkles"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo catálogo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar su catálogo textil.'
          }
        />
      </div>
    )
  }

  return (
    <div className="var-screen">
      <VariablesResponsivoStyles />
      <PageHeader
        icon="sparkles"
        title="Variables (Textil)"
        description="Variables del motor textil de la empresa (altura, metraje, gramaje, número de rollo…)."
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
            placeholder="Buscar por nombre o descripción…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar variables"
          />
        </div>

        <select
          className="select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filtrar por estado"
        >
          <option value="all">Todos los estados</option>
          <option value="enabled">Habilitados</option>
          <option value="disabled">Deshabilitados</option>
        </select>

        <span className="list-count">{filtered ? `${filtered.length} variable(s)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nueva variable
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap var-desktop-only">
        <table className="table" aria-label="Variables del catálogo textil">
          <thead>
            <tr>
              <th>Nombre de la Variable</th>
              <th>Descripción</th>
              <th>Origen</th>
              <th>Estado</th>
              {conAcciones ? <th className="cell-actions">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={conAcciones ? 5 : 4}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={conAcciones ? 5 : 4}>
                  <EmptyState
                    icon="sparkles"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay variables'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar variables.'
                        : 'Cree la primera variable del catálogo textil con el botón «Nueva variable».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((v) => (
                <tr key={v.id}>
                  <td className="cell-main">{v.nombre}</td>
                  <td>{v.descripcion || <span className="cell-sub">—</span>}</td>
                  <td>
                    {v.fijo ? (
                      <span className="badge badge-muted">Sistema (No eliminable)</span>
                    ) : (
                      <span className="badge badge-soft">Adicional</span>
                    )}
                  </td>
                  <td>
                    <StatusBadge enabled={v.enabled !== false} deleted={Boolean(v.deleted)} />
                  </td>
                  {conAcciones ? (
                    <td className="cell-actions">
                      {canEdit ? (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: v })}>
                          <Icon name="pencil" size={14} /> Editar
                        </button>
                      ) : null}
                      {canToggleStatus && !v.deleted ? (
                        <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(v)}>
                          <Icon name="power" size={14} /> {v.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        </button>
                      ) : null}
                      {canDelete && !v.deleted && !v.fijo ? (
                        <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(v)}>
                          <Icon name="trash" size={14} /> Eliminar
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* VISTA CELULAR / ANDROID: CARDS COMPACTAS */}
      <div className="var-mobile-only" aria-label="Lista de variables">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="sparkles"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay variables'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar variables.'
                : 'Cree la primera variable del catálogo textil con el botón «Nueva variable».'
            }
          />
        ) : (
          filtered.map((v) => (
            <div key={v.id} className="var-mini-card">
              <div className="var-mini-top">
                {v.fijo ? (
                  <span className="badge badge-muted">Sistema (No eliminable)</span>
                ) : (
                  <span className="badge badge-soft">Adicional</span>
                )}
                <StatusBadge enabled={v.enabled !== false} deleted={Boolean(v.deleted)} />
              </div>

              <div className="var-mini-title">{v.nombre}</div>

              <div className="var-mini-sub">{v.descripcion || '—'}</div>

              {conAcciones ? (
                <div className="var-mini-actions">
                  {canEdit ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: v })}>
                      <Icon name="pencil" size={14} /> Editar
                    </button>
                  ) : null}
                  {canToggleStatus && !v.deleted ? (
                    <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(v)}>
                      <Icon name="power" size={14} /> {v.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                    </button>
                  ) : null}
                  {canDelete && !v.deleted && !v.fijo ? (
                    <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(v)}>
                      <Icon name="trash" size={14} /> Eliminar
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      {formModal ? (
        <VariableFormModal
          initial={formModal.initial}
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

function VariableFormModal({ initial, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const esFijo = Boolean(initial?.fijo)
  const [form, setForm] = useState({
    nombre: initial?.nombre || '',
    descripcion: initial?.descripcion || '',
    mostrarEnCarrito: initial?.mostrarEnCarrito === true,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const nombre = form.nombre.trim()
    const descripcion = form.descripcion.trim()
    if (!nombre) {
      setError('El nombre de la variable es obligatorio.')
      return
    }
    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(initial, { nombre, descripcion, mostrarEnCarrito: form.mostrarEnCarrito }, ['nombre', 'descripcion', 'mostrarEnCarrito'])
          .map((d) => ({ campo: d.campo, antes: d.antes, despues: d.despues }))
        await editarTextil(
          envId,
          TEXTIL_COLS.variables,
          initial.id,
          { nombre, descripcion, mostrarEnCarrito: form.mostrarEnCarrito, fijo: esFijo },
          {
            actor,
            companyId,
            registroLabel: nombre,
            diferencias,
          }
        )
        toast.success('Variable actualizada.')
      } else {
        await crearTextil(envId, TEXTIL_COLS.variables, companyId, { nombre, descripcion, mostrarEnCarrito: form.mostrarEnCarrito, fijo: false }, {
          actor,
          companyId,
          registroLabel: nombre,
        })
        toast.success('Variable creada.')
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar la variable.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar variable' : 'Nueva variable'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field
          label="Nombre de la Variable"
          required
          error={error || undefined}
          htmlFor="var-nombre"
          hint={esFijo ? 'Las variables del sistema no permiten modificar el nombre.' : 'Ej: Gramaje, Número de rollo'}
        >
          <input
            id="var-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            placeholder="Ej: Gramaje, Número de rollo"
            readOnly={esFijo}
            autoFocus={!esFijo}
          />
        </Field>
        <Field label="Descripción" htmlFor="var-descripcion" hint="Detalle de uso de la variable.">
          <input
            id="var-descripcion"
            className="input"
            value={form.descripcion}
            onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
            placeholder="Detalle de uso"
          />
        </Field>
        <Field
          label="Mostrar en Carrito / Ventas"
          htmlFor="var-carrito"
          hint="Si está activo, esta variable se renderiza como selector en la tarjeta del producto del Punto de Venta antes de agregarlo al carrito."
        >
          <label className="switch" style={{ marginTop: 4 }}>
            <input
              id="var-carrito"
              type="checkbox"
              checked={form.mostrarEnCarrito}
              onChange={(e) => setForm({ ...form, mostrarEnCarrito: e.target.checked })}
            />
            <span className="track" aria-hidden="true" />
            <span className="switch-label">{form.mostrarEnCarrito ? 'Visible en el carrito del POS' : 'No visible en el carrito'}</span>
          </label>
        </Field>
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