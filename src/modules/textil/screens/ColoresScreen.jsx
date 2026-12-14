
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

const MODULE_KEY = 'textil_colores'
const HEX_RE = /^#[0-9a-fA-F]{6}$/

export default function ColoresScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  // Ordenamiento: nombre A-Z por defecto
  const [sortBy, setSortBy] = useState('nombre')
  const [sortDirection, setSortDirection] = useState('asc')

  const [data, setData] = useState(null)
  const [formModal, setFormModal] = useState(null)

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canToggleStatus = can(MODULE_KEY, 'toggle_status')
  const canDelete = can(MODULE_KEY, 'delete')
  const hasActions = canToggleStatus || canEdit || canDelete

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => String(c.id) === String(selectedCompanyId)) || null
    : activeCompany

  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }

    try {
      const colores = await listarTextil(
        envId,
        TEXTIL_COLS.colores,
        companyId
      )

      setData({ colores })
    } catch {
      setData({ colores: [] })
      toast.error('No se pudo cargar los colores.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  // Búsqueda, filtros y ordenamiento
  const filtered = useMemo(() => {
    if (!data) return null

    let list = [...data.colores]

    // Buscar por nombre o hexadecimal
    const q = search.trim().toLocaleLowerCase('es')

    if (q) {
      list = list.filter((c) =>
        [c.nombre, c.hex].some((v) =>
          String(v || '').toLocaleLowerCase('es').includes(q)
        )
      )
    }

    // Filtrar por estado
    if (statusFilter !== 'all') {
      list = list.filter(
        (c) => (c.enabled !== false) === (statusFilter === 'enabled')
      )
    }

    // Ordenar sin distinguir mayúsculas y minúsculas
    list.sort((a, b) => {
      const valorA = String(
        sortBy === 'hex' ? a.hex || '' : a.nombre || ''
      )

      const valorB = String(
        sortBy === 'hex' ? b.hex || '' : b.nombre || ''
      )

      const resultado = valorA.localeCompare(
        valorB,
        'es',
        {
          sensitivity: 'base',
          numeric: true,
          ignorePunctuation: false,
        }
      )

      if (resultado !== 0) {
        return sortDirection === 'asc' ? resultado : -resultado
      }

      // Si coinciden, ordenar por nombre como segundo criterio
      const nombreA = String(a.nombre || '')
      const nombreB = String(b.nombre || '')

      const desempate = nombreA.localeCompare(
        nombreB,
        'es',
        { sensitivity: 'base', numeric: true }
      )

      return sortDirection === 'asc' ? desempate : -desempate
    })

    return list
  }, [data, search, statusFilter, sortBy, sortDirection])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'

  const handleToggle = async (c) => {
    const enabling = c.enabled === false

    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar el color "${c.nombre}"?`
        : `¿Deshabilitar el color "${c.nombre}"? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })

    if (!ok) return

    try {
      await setTextilEnabled(
        envId,
        TEXTIL_COLS.colores,
        c.id,
        enabling,
        {
          actor,
          companyId,
          registroLabel: `${c.nombre} (${c.hex})`,
        }
      )

      toast.success(enabling ? 'Color habilitado.' : 'Color deshabilitado.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  const handleDelete = async (c) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar el color "${c.nombre}" (${c.hex})? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })

    if (!ok) return

    try {
      await eliminarTextil(
        envId,
        TEXTIL_COLS.colores,
        c.id,
        {
          actor,
          companyId,
          registroLabel: `${c.nombre} (${c.hex})`,
        }
      )

      toast.success('Color eliminado (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  // Selector de empresa
  if (!companyId) {
    return (
      <div>
        <PageHeader
          icon="circle"
          title="Colores (Textil)"
          description="Catálogo de colores de la empresa."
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
          icon="circle"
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
    <div className="colores-screen">

      <style>{`
        .colores-desktop-table {
          display: block;
        }

        .colores-mobile-list {
          display: none;
        }

        /* Controles de ordenamiento */
        .colores-sort-controls {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }

        .colores-sort-controls .select {
          min-width: 175px;
        }

        .colores-sort-arrows {
          display: flex;
          align-items: center;
          gap: 4px;
        }

        .colores-sort-btn {
          width: 38px;
          height: 38px;
          min-width: 38px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 8px;
          font-size: 20px;
          font-weight: 700;
          line-height: 1;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }

        .colores-sort-btn:not(.active) {
          background: var(--surface-card, #fff);
          color: var(--text-muted, #64748b);
          border: 1px solid var(--border-color, #e2e8f0);
        }

        .colores-sort-btn.active {
          background: var(--primary, #059669);
          color: white;
          border: 1px solid var(--primary, #059669);
        }

        .colores-sort-btn:focus-visible {
          outline: 2px solid var(--primary, #059669);
          outline-offset: 2px;
        }

        @media (max-width: 680px) {
          .colores-screen .toolbar {
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
          }

          .colores-screen .toolbar .search,
          .colores-screen .toolbar .select,
          .colores-screen .toolbar .btn {
            width: 100%;
          }

          .colores-screen .list-count {
            text-align: right;
            font-size: 0.82rem;
          }

          .colores-desktop-table {
            display: none;
          }

          .colores-mobile-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
          }

          .colores-sort-controls {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            width: 100%;
          }

          .colores-sort-controls .select {
            width: 100%;
            min-width: 0;
          }

          .colores-sort-arrows {
            justify-content: flex-end;
          }

          .colores-sort-btn {
            width: 40px;
            height: 40px;
            min-width: 40px;
          }
        }

        /* Tarjetas para celular */
        .color-mini-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border: 1px solid var(--border-color, #e2e8f0);
          border-radius: 10px;
          background: var(--surface-card, #ffffff);
        }

        .color-mini-left {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
          flex: 1;
        }

        .color-mini-swatch {
          width: 30px;
          height: 30px;
          border-radius: 8px;
          border: 1px solid rgba(0,0,0,0.15);
          flex-shrink: 0;
        }

        .color-mini-info {
          display: flex;
          flex-direction: column;
          min-width: 0;
        }

        .color-mini-title {
          font-weight: 600;
          font-size: 0.92rem;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .color-mini-meta {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-top: 2px;
          font-size: 0.78rem;
          flex-wrap: wrap;
        }

        .color-mini-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }

        .color-mini-actions .btn-icon-sm {
          padding: 6px;
          min-width: 30px;
          height: 30px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
      `}</style>

      <PageHeader
        icon="circle"
        title="Colores (Textil)"
        description="Colores disponibles en el catálogo textil de la empresa, con su código hexadecimal."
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

        {/* Buscador */}
        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>

          <input
            className="input"
            placeholder="Buscar por nombre o código hex…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar colores"
          />
        </div>

        {/* Filtro de estado */}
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

        {/* ORDENAMIENTO */}
        <div className="colores-sort-controls">

          <select
            className="select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Ordenar colores por"
            title="Seleccionar criterio de ordenamiento"
          >
            <option value="nombre">Ordenar por nombre</option>
            <option value="hex">Ordenar por hexadecimal</option>
          </select>

          <div className="colores-sort-arrows">

            {/* Ascendente */}
            <button
              type="button"
              className={`colores-sort-btn ${sortDirection === 'asc' ? 'active' : ''}`}
              onClick={() => setSortDirection('asc')}
              aria-label="Orden ascendente"
              aria-pressed={sortDirection === 'asc'}
              title={
                sortBy === 'nombre'
                  ? 'Ordenar de A a Z'
                  : 'Ordenar de menor a mayor hexadecimal'
              }
            >
              ↑
            </button>

            {/* Descendente */}
            <button
              type="button"
              className={`colores-sort-btn ${sortDirection === 'desc' ? 'active' : ''}`}
              onClick={() => setSortDirection('desc')}
              aria-label="Orden descendente"
              aria-pressed={sortDirection === 'desc'}
              title={
                sortBy === 'nombre'
                  ? 'Ordenar de Z a A'
                  : 'Ordenar de mayor a menor hexadecimal'
              }
            >
              ↓
            </button>

          </div>
        </div>

        <span className="list-count">
          {filtered ? `${filtered.length} color(es)` : ''}
        </span>

        {canCreate ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setFormModal({ initial: null })}
          >
            <Icon name="plus" size={16} /> Nuevo color
          </button>
        ) : null}

      </div>

      {/* TABLA ESCRITORIO */}
      <div className="table-wrap colores-desktop-table">
        <table className="table" aria-label="Colores del catálogo textil">

          <thead>
            <tr>
              <th>Muestra</th>
              <th>Código Hexadecimal</th>
              <th>Nombre del Color</th>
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
                    icon="circle"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay colores'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar colores.'
                        : 'Cree el primer color del catálogo textil con el botón «Nuevo color».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id}>

                  <td>
                    <span
                      className="color-dot"
                      style={{ backgroundColor: c.hex }}
                      aria-hidden="true"
                    />
                    <span className="sr-only">
                      {`Muestra del color ${c.nombre}`}
                    </span>
                  </td>

                  <td>
                    <code>{String(c.hex || '').toUpperCase()}</code>
                  </td>

                  <td className="cell-main">{c.nombre}</td>

                  <td>
                    <StatusBadge
                      enabled={c.enabled !== false}
                      deleted={Boolean(c.deleted)}
                    />
                  </td>

                  {hasActions ? (
                    <td className="cell-actions">

                      {canEdit ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => setFormModal({ initial: c })}
                        >
                          <Icon name="pencil" size={14} /> Editar
                        </button>
                      ) : null}

                      {canToggleStatus && !c.deleted ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-warning-soft"
                          onClick={() => handleToggle(c)}
                        >
                          <Icon name="power" size={14} />
                          {c.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        </button>
                      ) : null}

                      {canDelete && !c.deleted ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => handleDelete(c)}
                        >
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

      {/* TARJETAS CELULAR / ANDROID */}
      <div className="colores-mobile-list" aria-label="Lista de colores">

        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="circle"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay colores'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar colores.'
                : 'Cree el primer color del catálogo textil con el botón «Nuevo color».'
            }
          />
        ) : (
          filtered.map((c) => (
            <div key={c.id} className="color-mini-card">

              <div className="color-mini-left">

                <span
                  className="color-mini-swatch"
                  style={{ backgroundColor: c.hex }}
                  aria-hidden="true"
                />

                <div className="color-mini-info">

                  <span className="color-mini-title">
                    {c.nombre}
                  </span>

                  <div className="color-mini-meta">
                    <code>{String(c.hex || '').toUpperCase()}</code>

                    <StatusBadge
                      enabled={c.enabled !== false}
                      deleted={Boolean(c.deleted)}
                    />
                  </div>

                </div>
              </div>

              {hasActions ? (
                <div className="color-mini-actions">

                  {canEdit ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline btn-icon-sm"
                      onClick={() => setFormModal({ initial: c })}
                      title="Editar"
                      aria-label={`Editar ${c.nombre}`}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                  ) : null}

                  {canToggleStatus && !c.deleted ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-warning-soft btn-icon-sm"
                      onClick={() => handleToggle(c)}
                      title={c.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                      aria-label={`${c.enabled === false ? 'Habilitar' : 'Deshabilitar'} ${c.nombre}`}
                    >
                      <Icon name="power" size={14} />
                    </button>
                  ) : null}

                  {canDelete && !c.deleted ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft btn-icon-sm"
                      onClick={() => handleDelete(c)}
                      title="Eliminar"
                      aria-label={`Eliminar ${c.nombre}`}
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

      {/* FORMULARIO */}
      {formModal ? (
        <ColorFormModal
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

// ======================================================
// FORMULARIO CREAR / EDITAR COLOR
// ======================================================

function ColorFormModal({ initial, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)

  const [form, setForm] = useState({
    hex: initial?.hex || '#000000',
    nombre: initial?.nombre || '',
  })

  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const pickerValue = HEX_RE.test(form.hex)
    ? form.hex
    : '#000000'

  const submit = async (e) => {
    e.preventDefault()

    const hex = form.hex.trim()
    const nombre = form.nombre.trim()

    if (!HEX_RE.test(hex)) {
      setError('El código hexadecimal debe tener el formato #RRGGBB (ej: #dc2626).')
      return
    }

    if (!nombre) {
      setError('El nombre del color es obligatorio.')
      return
    }

    setSaving(true)

    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(
          initial,
          { hex, nombre },
          ['hex', 'nombre']
        ).map((d) => ({
          campo: d.campo,
          antes: d.antes,
          despues: d.despues,
        }))

        await editarTextil(
          envId,
          TEXTIL_COLS.colores,
          initial.id,
          { hex, nombre },
          {
            actor,
            companyId,
            registroLabel: `${nombre} (${hex})`,
            diferencias,
          }
        )

        toast.success('Color actualizado.')
      } else {
        await crearTextil(
          envId,
          TEXTIL_COLS.colores,
          companyId,
          { hex, nombre },
          {
            actor,
            companyId,
            registroLabel: `${nombre} (${hex})`,
          }
        )

        toast.success('Color creado.')
      }

      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el color.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={isEdit ? 'Editar color' : 'Nuevo color'}
      onClose={onClose}
    >
      <form className="form-grid" onSubmit={submit} noValidate>

        <Field
          label="Código Hexadecimal"
          required
          error={error || undefined}
          htmlFor="col-hex"
          hint="Ej: #dc2626 (rojo), #facc15 (amarillo), #ffffff (blanco)"
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>

            <input
              type="color"
              aria-label="Selector de color"
              value={pickerValue}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  hex: e.target.value,
                }))
              }
              style={{
                width: 56,
                height: 38,
                padding: 2,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            />

            <input
              id="col-hex"
              className="input"
              value={form.hex}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  hex: e.target.value,
                }))
              }
              placeholder="#dc2626"
              style={{ flex: 1, minWidth: 0 }}
            />

          </div>
        </Field>

        <Field
          label="Nombre del Color"
          required
          htmlFor="col-nombre"
        >
          <input
            id="col-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                nombre: e.target.value,
              }))
            }
            placeholder="Ej: Rojo, Amarillo, Blanco"
            autoFocus
          />
        </Field>

        <div className="modal-footer span-2">

          <button
            type="button"
            className="btn btn-outline"
            onClick={onClose}
            disabled={saving}
          >
            Cancelar
          </button>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving}
          >
            {saving
              ? <Spinner size={16} />
              : <Icon name="save" size={16} />
            }
            Guardar
          </button>

        </div>

      </form>
    </Modal>
  )
}
