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

const MODULE_KEY = 'textil_monedas'

export default function MonedasScreen() {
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
      const monedas = await listarTextil(envId, TEXTIL_COLS.monedas, companyId)
      monedas.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      setData({ monedas })
    } catch {
      setData({ monedas: [] })
      toast.error('No se pudo cargar las monedas.')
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
    let list = data.monedas
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((m) => [m.nombre, m.codigo].some((v) => String(v || '').toLowerCase().includes(q)))
    }
    if (statusFilter !== 'all') {
      list = list.filter((m) => (m.enabled !== false) === (statusFilter === 'enabled'))
    }
    return list
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'

  const handleToggle = async (m) => {
    const enabling = m.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar la moneda "${m.nombre}"?`
        : `¿Deshabilitar la moneda "${m.nombre}"? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setTextilEnabled(envId, TEXTIL_COLS.monedas, m.id, enabling, {
        actor,
        companyId,
        registroLabel: `${m.codigo} — ${m.nombre}`,
      })
      toast.success(enabling ? 'Moneda habilitada.' : 'Moneda deshabilitada.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  const handleDelete = async (m) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar la moneda "${m.nombre}" (${m.codigo})? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.monedas, m.id, {
        actor,
        companyId,
        registroLabel: `${m.codigo} — ${m.nombre}`,
      })
      toast.success('Moneda eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div>
        <PageHeader icon="coins" title="Monedas (Textil)" description="Catálogo de monedas de la empresa." />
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
          icon="coins"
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
    <div className="monedas-screen">
      {/* Estilos responsivos encapsulados para móvil y web */}
      <style>{`
        .monedas-desktop-table { display: block; }
        .monedas-mobile-list { display: none; }

        @media (max-width: 680px) {
          .monedas-screen .toolbar {
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
          }
          .monedas-screen .toolbar .search,
          .monedas-screen .toolbar .select,
          .monedas-screen .toolbar .btn {
            width: 100%;
          }
          .monedas-screen .list-count {
            text-align: right;
            font-size: 0.82rem;
          }
          .monedas-desktop-table { display: none; }
          .monedas-mobile-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
          }
        }

        /* Tarjeta compacta para celular */
        .moneda-mini-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border: 1px solid var(--border-color, #e2e8f0);
          border-radius: 10px;
          background: var(--surface-card, #ffffff);
        }
        .moneda-mini-left {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
          flex: 1;
        }
        .moneda-mini-title {
          font-weight: 600;
          font-size: 0.92rem;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .moneda-mini-meta {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          font-size: 0.78rem;
        }
        .moneda-mini-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .moneda-mini-actions .btn-icon-sm {
          padding: 6px;
          min-width: 30px;
          height: 30px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
      `}</style>

      <PageHeader
        icon="coins"
        title="Monedas (Textil)"
        description="Monedas disponibles en el catálogo textil de la empresa."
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
            placeholder="Buscar por nombre o código…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar monedas"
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

        <span className="list-count">{filtered ? `${filtered.length} moneda(s)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nueva moneda
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap monedas-desktop-table">
        <table className="table" aria-label="Monedas del catálogo textil">
          <thead>
            <tr>
              <th>Nombre de la Moneda</th>
              <th>Código / Símbolo</th>
              <th>Estado</th>
              {hasActions ? <th className="cell-actions">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={hasActions ? 4 : 3}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={hasActions ? 4 : 3}>
                  <EmptyState
                    icon="coins"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay monedas'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar monedas.'
                        : 'Cree la primera moneda del catálogo textil con el botón «Nueva moneda».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((m) => (
                <tr key={m.id}>
                  <td className="cell-main">{m.nombre}</td>
                  <td>
                    <span className="chip">{m.codigo}</span>
                  </td>
                  <td>
                    <StatusBadge enabled={m.enabled !== false} deleted={Boolean(m.deleted)} />
                  </td>
                  {hasActions ? (
                    <td className="cell-actions">
                      {canEdit ? (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: m })}>
                          <Icon name="pencil" size={14} /> Editar
                        </button>
                      ) : null}
                      {canToggleStatus && !m.deleted ? (
                        <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(m)}>
                          <Icon name="power" size={14} /> {m.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        </button>
                      ) : null}
                      {canDelete && !m.deleted ? (
                        <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(m)}>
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

      {/* VISTA CELULAR: CARDS COMPACTAS */}
      <div className="monedas-mobile-list" aria-label="Lista de monedas">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="coins"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay monedas'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar monedas.'
                : 'Cree la primera moneda del catálogo textil con el botón «Nueva moneda».'
            }
          />
        ) : (
          filtered.map((m) => (
            <div key={m.id} className="moneda-mini-card">
              <div className="moneda-mini-left">
                <span className="moneda-mini-title">{m.nombre}</span>
                <div className="moneda-mini-meta">
                  <span className="chip">{m.codigo}</span>
                  <StatusBadge enabled={m.enabled !== false} deleted={Boolean(m.deleted)} />
                </div>
              </div>

              {hasActions ? (
                <div className="moneda-mini-actions">
                  {canEdit ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline btn-icon-sm"
                      onClick={() => setFormModal({ initial: m })}
                      title="Editar"
                      aria-label={`Editar ${m.nombre}`}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                  ) : null}
                  {canToggleStatus && !m.deleted ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-warning-soft btn-icon-sm"
                      onClick={() => handleToggle(m)}
                      title={m.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                      aria-label={`${m.enabled === false ? 'Habilitar' : 'Deshabilitar'} ${m.nombre}`}
                    >
                      <Icon name="power" size={14} />
                    </button>
                  ) : null}
                  {canDelete && !m.deleted ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft btn-icon-sm"
                      onClick={() => handleDelete(m)}
                      title="Eliminar"
                      aria-label={`Eliminar ${m.nombre}`}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      {formModal ? (
        <MonedaFormModal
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

function MonedaFormModal({ initial, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState({
    nombre: initial?.nombre || '',
    codigo: initial?.codigo || '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const nombre = form.nombre.trim()
    const codigo = form.codigo.trim()
    if (!nombre || !codigo) {
      setError('El nombre y el código de la moneda son obligatorios.')
      return
    }
    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(initial, { nombre, codigo }, ['nombre', 'codigo'])
          .map((d) => ({ campo: d.campo, antes: d.antes, despues: d.despues }))
        await editarTextil(envId, TEXTIL_COLS.monedas, initial.id, { nombre, codigo }, {
          actor,
          companyId,
          registroLabel: `${codigo} — ${nombre}`,
          diferencias,
        })
        toast.success('Moneda actualizada.')
      } else {
        await crearTextil(envId, TEXTIL_COLS.monedas, companyId, { nombre, codigo }, {
          actor,
          companyId,
          registroLabel: `${codigo} — ${nombre}`,
        })
        toast.success('Moneda creada.')
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar la moneda.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar moneda' : 'Nueva moneda'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre de la Moneda" required error={error || undefined} htmlFor="mon-nombre">
          <input
            id="mon-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            placeholder="Ej: Boliviano"
            autoFocus
          />
        </Field>
        <Field label="Código / Símbolo" required htmlFor="mon-codigo" hint="Ej: BOB (Bs.), USD ($), CLP ($)">
          <input
            id="mon-codigo"
            className="input"
            value={form.codigo}
            onChange={(e) => setForm({ ...form, codigo: e.target.value })}
            placeholder="BOB (Bs.)"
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