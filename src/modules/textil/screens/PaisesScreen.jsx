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

const MODULE_KEY = 'textil_paises'

export default function PaisesScreen() {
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
  const hasActions = canToggleStatus || canEdit || canDelete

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
      const [paises, monedas] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.paises, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
      ])
      paises.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      monedas.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      setData({ paises, monedas })
    } catch {
      setData({ paises: [], monedas: [] })
      toast.error('No se pudo cargar los países.')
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
    let list = data.paises
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((p) => {
        const moneda = data.monedas.find((m) => String(m.id) === String(p.monedaId))
        const monedaTxt = moneda ? `${moneda.nombre} ${moneda.codigo}` : ''
        return [p.nombre, p.prefijo, monedaTxt].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      })
    }
    if (statusFilter !== 'all') {
      list = list.filter((p) => (p.enabled !== false) === (statusFilter === 'enabled'))
    }
    return list
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'

  const handleToggle = async (p) => {
    const enabling = p.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar el país "${p.nombre}"?`
        : `¿Deshabilitar el país "${p.nombre}"? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setTextilEnabled(envId, TEXTIL_COLS.paises, p.id, enabling, {
        actor,
        companyId,
        registroLabel: p.nombre,
      })
      toast.success(enabling ? 'País habilitado.' : 'País deshabilitado.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  const handleDelete = async (p) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar el país "${p.nombre}"? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.paises, p.id, {
        actor,
        companyId,
        registroLabel: p.nombre,
      })
      toast.success('País eliminado (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div>
        <PageHeader icon="globe" title="Países (Textil)" description="Catálogo de países de la empresa." />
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
          icon="globe"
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
    <div className="paises-screen">
      {/* Estilos responsivos encapsulados para móvil y web */}
      <style>{`
        .paises-desktop-table { display: block; }
        .paises-mobile-list { display: none; }

        @media (max-width: 680px) {
          .paises-screen .toolbar {
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
          }
          .paises-screen .toolbar .search,
          .paises-screen .toolbar .select,
          .paises-screen .toolbar .btn {
            width: 100%;
          }
          .paises-screen .list-count {
            text-align: right;
            font-size: 0.82rem;
          }
          .paises-desktop-table { display: none; }
          .paises-mobile-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
          }
        }

        /* Tarjeta compacta para celular */
        .pais-mini-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border: 1px solid var(--border-color, #e2e8f0);
          border-radius: 10px;
          background: var(--surface-card, #ffffff);
        }
        .pais-mini-left {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          flex: 1;
        }
        .pais-mini-top {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .pais-mini-title {
          font-weight: 600;
          font-size: 0.92rem;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .pais-mini-meta {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          font-size: 0.78rem;
          color: var(--text-muted, #64748b);
        }
        .pais-mini-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .pais-mini-actions .btn-icon-sm {
          padding: 6px;
          min-width: 30px;
          height: 30px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
      `}</style>

      <PageHeader
        icon="globe"
        title="Países (Textil)"
        description="Países disponibles en el catálogo textil de la empresa, con su moneda oficial y prefijo telefónico."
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
            placeholder="Buscar por país, prefijo o moneda…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar países"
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

        <span className="list-count">{filtered ? `${filtered.length} país(es)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nuevo país
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap paises-desktop-table">
        <table className="table" aria-label="Países del catálogo textil">
          <thead>
            <tr>
              <th>País</th>
              <th>Moneda Oficial</th>
              <th>Prefijo Telefónico</th>
              <th>Estado</th>
              {hasActions ? <th className="cell-actions">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={hasActions ? 5 : 4}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={hasActions ? 5 : 4}>
                  <EmptyState
                    icon="globe"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay países'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar países.'
                        : 'Cree el primer país del catálogo textil con el botón «Nuevo país».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const moneda = data.monedas.find((m) => String(m.id) === String(p.monedaId))
                return (
                  <tr key={p.id}>
                    <td className="cell-main">{p.nombre}</td>
                    <td>
                      {moneda ? (
                        `${moneda.nombre} (${moneda.codigo})`
                      ) : (
                        <span className="cell-sub">No asignada</span>
                      )}
                    </td>
                    <td>{p.prefijo || '—'}</td>
                    <td>
                      <StatusBadge enabled={p.enabled !== false} deleted={Boolean(p.deleted)} />
                    </td>
                    {hasActions ? (
                      <td className="cell-actions">
                        {canEdit ? (
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: p })}>
                            <Icon name="pencil" size={14} /> Editar
                          </button>
                        ) : null}
                        {canToggleStatus && !p.deleted ? (
                          <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(p)}>
                            <Icon name="power" size={14} /> {p.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                          </button>
                        ) : null}
                        {canDelete && !p.deleted ? (
                          <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(p)}>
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

      {/* VISTA CELULAR: CARDS COMPACTAS */}
      <div className="paises-mobile-list" aria-label="Lista de países">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="globe"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay países'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar países.'
                : 'Cree el primer país del catálogo textil con el botón «Nuevo país».'
            }
          />
        ) : (
          filtered.map((p) => {
            const moneda = data.monedas.find((m) => String(m.id) === String(p.monedaId))
            return (
              <div key={p.id} className="pais-mini-card">
                <div className="pais-mini-left">
                  <div className="pais-mini-top">
                    <span className="pais-mini-title">{p.nombre}</span>
                    {p.prefijo ? <span className="chip">{p.prefijo}</span> : null}
                    <StatusBadge enabled={p.enabled !== false} deleted={Boolean(p.deleted)} />
                  </div>
                  <div className="pais-mini-meta">
                    <span>
                      {moneda ? `${moneda.nombre} (${moneda.codigo})` : 'Moneda no asignada'}
                    </span>
                  </div>
                </div>

                {hasActions ? (
                  <div className="pais-mini-actions">
                    {canEdit ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline btn-icon-sm"
                        onClick={() => setFormModal({ initial: p })}
                        title="Editar"
                        aria-label={`Editar ${p.nombre}`}
                      >
                        <Icon name="pencil" size={14} />
                      </button>
                    ) : null}
                    {canToggleStatus && !p.deleted ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-warning-soft btn-icon-sm"
                        onClick={() => handleToggle(p)}
                        title={p.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        aria-label={`${p.enabled === false ? 'Habilitar' : 'Deshabilitar'} ${p.nombre}`}
                      >
                        <Icon name="power" size={14} />
                      </button>
                    ) : null}
                    {canDelete && !p.deleted ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-soft btn-icon-sm"
                        onClick={() => handleDelete(p)}
                        title="Eliminar"
                        aria-label={`Eliminar ${p.nombre}`}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>

      {formModal ? (
        <PaisFormModal
          initial={formModal.initial}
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

function PaisFormModal({ initial, monedas, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState({
    nombre: initial?.nombre || '',
    monedaId: initial?.monedaId != null && String(initial.monedaId) !== '' ? String(initial.monedaId) : '',
    prefijo: initial?.prefijo || '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const monedaNombre = (id) => {
    if (id === null || id === undefined || String(id) === '') return null
    const m = monedas.find((x) => String(x.id) === String(id))
    return m ? `${m.nombre} (${m.codigo})` : null
  }

  const submit = async (e) => {
    e.preventDefault()
    const nombre = form.nombre.trim()
    const prefijo = form.prefijo.trim()
    const monedaId = form.monedaId || null
    if (!nombre || !prefijo || !monedaId) {
      setError('El nombre del país, la moneda oficial y el prefijo telefónico son obligatorios.')
      return
    }
    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(
          {
            nombre: initial.nombre,
            monedaId: monedaNombre(initial.monedaId),
            prefijo: initial.prefijo,
          },
          { nombre, monedaId: monedaNombre(monedaId), prefijo },
          ['nombre', 'monedaId', 'prefijo']
        ).map((d) => ({ campo: d.campo, antes: d.antes, despues: d.despues }))
        await editarTextil(envId, TEXTIL_COLS.paises, initial.id, { nombre, monedaId, prefijo }, {
          actor,
          companyId,
          registroLabel: nombre,
          diferencias,
        })
        toast.success('País actualizado.')
      } else {
        await crearTextil(envId, TEXTIL_COLS.paises, companyId, { nombre, monedaId, prefijo }, {
          actor,
          companyId,
          registroLabel: nombre,
        })
        toast.success('País creado.')
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el país.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar país' : 'Nuevo país'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre del País" required error={error || undefined} htmlFor="pais-nombre">
          <input
            id="pais-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            placeholder="Ej: Bolivia"
            autoFocus
          />
        </Field>
        <Field label="Moneda Oficial del País" required htmlFor="pais-moneda" hint="Se toma del catálogo de monedas de la empresa.">
          <select
            id="pais-moneda"
            className="select"
            value={form.monedaId}
            onChange={(e) => setForm({ ...form, monedaId: e.target.value })}
          >
            <option value="">-- Seleccione una moneda --</option>
            {monedas.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {`${m.nombre} (${m.codigo})${m.enabled === false ? ' — deshabilitada' : ''}`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prefijo Telefónico" required htmlFor="pais-prefijo" hint="Ej: +591 (Bolivia), +56 (Chile), +86 (China)">
          <input
            id="pais-prefijo"
            className="input"
            value={form.prefijo}
            onChange={(e) => setForm({ ...form, prefijo: e.target.value })}
            placeholder="Ej: +591"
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