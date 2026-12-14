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
  redondearMax5,
  formatear5Decimales,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_unidades'

function UnidadesResponsivoStyles() {
  return (
    <style>{`
      .und-desktop-only { display: block; }
      .und-mobile-only { display: none; }

      @media (max-width: 720px) {
        .und-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .und-screen .toolbar .search,
        .und-screen .toolbar .select,
        .und-screen .toolbar .btn {
          width: 100%;
        }
        .und-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .und-desktop-only { display: none; }
        .und-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      .und-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .und-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .und-mini-title {
        font-weight: 600;
        font-size: 0.92rem;
      }
      .und-mini-sub {
        font-size: 0.8rem;
        color: var(--text-muted, #64748b);
      }
      .und-mini-actions {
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

export default function UnidadesScreen() {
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
      const unidades = await listarTextil(envId, TEXTIL_COLS.unidades, companyId)
      unidades.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      setData({ unidades })
    } catch {
      setData({ unidades: [] })
      toast.error('No se pudo cargar las unidades de medida.')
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
    let list = data.unidades
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((u) => [u.nombre, u.abreviatura].some((v) => String(v || '').toLowerCase().includes(q)))
    }
    if (statusFilter !== 'all') {
      list = list.filter((u) => (u.enabled !== false) === (statusFilter === 'enabled'))
    }
    return list
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'
  const conAcciones = canToggleStatus || canEdit || canDelete

  const handleToggle = async (u) => {
    const enabling = u.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar la unidad "${u.nombre}" (${u.abreviatura})?`
        : `¿Deshabilitar la unidad "${u.nombre}" (${u.abreviatura})? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setTextilEnabled(envId, TEXTIL_COLS.unidades, u.id, enabling, {
        actor,
        companyId,
        registroLabel: `${u.nombre} (${u.abreviatura})`,
      })
      toast.success(enabling ? 'Unidad habilitada.' : 'Unidad deshabilitada.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  const handleDelete = async (u) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar la unidad "${u.nombre}" (${u.abreviatura})? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.unidades, u.id, {
        actor,
        companyId,
        registroLabel: `${u.nombre} (${u.abreviatura})`,
      })
      toast.success('Unidad eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div className="und-screen">
        <UnidadesResponsivoStyles />
        <PageHeader icon="gauge" title="Unidades de Medida (Textil)" description="Catálogo de unidades de medida de la empresa." />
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
          icon="gauge"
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
    <div className="und-screen">
      <UnidadesResponsivoStyles />
      <PageHeader
        icon="gauge"
        title="Unidades de Medida (Textil)"
        description="Unidades de medida del catálogo textil de la empresa con su conversión a metros."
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
            placeholder="Buscar por nombre o abreviatura…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar unidades de medida"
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

        <span className="list-count">{filtered ? `${filtered.length} unidad(es)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nueva unidad
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap und-desktop-only">
        <table className="table" aria-label="Unidades de medida del catálogo textil">
          <thead>
            <tr>
              <th>Nombre de la Unidad</th>
              <th>Abreviatura</th>
              <th>Equivalencia</th>
              <th>Tipo</th>
              <th>Estado</th>
              {conAcciones ? <th className="cell-actions">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={conAcciones ? 6 : 5}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={conAcciones ? 6 : 5}>
                  <EmptyState
                    icon="gauge"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay unidades de medida'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar unidades.'
                        : 'Cree la primera unidad de medida del catálogo textil con el botón «Nueva unidad».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((u) => (
                <tr key={u.id}>
                  <td className="cell-main">{u.nombre}</td>
                  <td>
                    <span className="chip">{u.abreviatura}</span>
                  </td>
                  <td>
                    1 {u.abreviatura} = <strong>{formatear5Decimales(u.metrosPorUnidad ?? 1)}</strong> m
                  </td>
                  <td>
                    {u.fijo ? (
                      <span className="badge badge-muted">Por defecto</span>
                    ) : (
                      <span className="badge badge-soft">Personalizada</span>
                    )}
                  </td>
                  <td>
                    <StatusBadge enabled={u.enabled !== false} deleted={Boolean(u.deleted)} />
                  </td>
                  {conAcciones ? (
                    <td className="cell-actions">
                      {canEdit ? (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: u })}>
                          <Icon name="pencil" size={14} /> Editar
                        </button>
                      ) : null}
                      {canToggleStatus && !u.deleted ? (
                        <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(u)}>
                          <Icon name="power" size={14} /> {u.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        </button>
                      ) : null}
                      {canDelete && !u.deleted && !u.fijo ? (
                        <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(u)}>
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
      <div className="und-mobile-only" aria-label="Lista de unidades de medida">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="gauge"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay unidades de medida'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar unidades.'
                : 'Cree la primera unidad de medida del catálogo textil con el botón «Nueva unidad».'
            }
          />
        ) : (
          filtered.map((u) => (
            <div key={u.id} className="und-mini-card">
              <div className="und-mini-top">
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="chip">{u.abreviatura}</span>
                  {u.fijo ? (
                    <span className="badge badge-muted">Por defecto</span>
                  ) : (
                    <span className="badge badge-soft">Personalizada</span>
                  )}
                </div>
                <StatusBadge enabled={u.enabled !== false} deleted={Boolean(u.deleted)} />
              </div>

              <div className="und-mini-title">{u.nombre}</div>

              <div className="und-mini-sub">
                Equivalencia: 1 {u.abreviatura} = <strong>{formatear5Decimales(u.metrosPorUnidad ?? 1)}</strong> m
              </div>

              {conAcciones ? (
                <div className="und-mini-actions">
                  {canEdit ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: u })}>
                      <Icon name="pencil" size={14} /> Editar
                    </button>
                  ) : null}
                  {canToggleStatus && !u.deleted ? (
                    <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(u)}>
                      <Icon name="power" size={14} /> {u.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                    </button>
                  ) : null}
                  {canDelete && !u.deleted && !u.fijo ? (
                    <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(u)}>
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
        <UnidadFormModal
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

function UnidadFormModal({ initial, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState({
    nombre: initial?.nombre || '',
    abreviatura: initial?.abreviatura || '',
    metrosPorUnidad: initial?.metrosPorUnidad != null ? String(initial.metrosPorUnidad) : '1',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const nombre = form.nombre.trim()
    const abreviatura = form.abreviatura.trim()
    const metros = redondearMax5(parseFloat(form.metrosPorUnidad))
    if (!nombre || !abreviatura) {
      setError('El nombre y la abreviatura de la unidad son obligatorios.')
      return
    }
    if (!isFinite(parseFloat(form.metrosPorUnidad)) || !(metros > 0)) {
      setError('La conversión a metros debe ser un número mayor que 0 (ej: Yarda = 0.9144).')
      return
    }
    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(
          {
            nombre: initial.nombre,
            abreviatura: initial.abreviatura,
            metrosPorUnidad: initial.metrosPorUnidad ?? 1,
          },
          { nombre, abreviatura, metrosPorUnidad: metros },
          ['nombre', 'abreviatura', 'metrosPorUnidad']
        ).map((d) => ({ campo: d.campo, antes: d.antes, despues: d.despues }))
        await editarTextil(
          envId,
          TEXTIL_COLS.unidades,
          initial.id,
          { nombre, abreviatura, metrosPorUnidad: metros, fijo: Boolean(initial.fijo) },
          {
            actor,
            companyId,
            registroLabel: `${nombre} (${abreviatura})`,
            diferencias,
          }
        )
        toast.success('Unidad actualizada.')
      } else {
        await crearTextil(
          envId,
          TEXTIL_COLS.unidades,
          companyId,
          { nombre, abreviatura, metrosPorUnidad: metros, fijo: false },
          {
            actor,
            companyId,
            registroLabel: `${nombre} (${abreviatura})`,
          }
        )
        toast.success('Unidad creada.')
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar la unidad.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar unidad de medida' : 'Nueva unidad de medida'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre de la Unidad" required error={error || undefined} htmlFor="un-nombre">
          <input
            id="un-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            placeholder="Ej: Yarda, Centímetro"
            autoFocus
          />
        </Field>
        <Field label="Abreviatura" required htmlFor="un-abr">
          <input
            id="un-abr"
            className="input"
            value={form.abreviatura}
            onChange={(e) => setForm({ ...form, abreviatura: e.target.value })}
            placeholder="Ej: yd, cm"
          />
        </Field>
        <Field
          label="Conversión a Metros (1 unidad = X metros)"
          required
          htmlFor="un-metros"
          hint="Ej: Yarda = 0.9144 m; Metraje = 1 m. Máximo 5 decimales."
        >
          <input
            id="un-metros"
            className="input"
            type="number"
            step="0.00001"
            min="0.00001"
            value={form.metrosPorUnidad}
            onChange={(e) => setForm({ ...form, metrosPorUnidad: e.target.value })}
            placeholder="0.9144"
          />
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