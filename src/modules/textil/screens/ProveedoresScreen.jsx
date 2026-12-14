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
  siguienteCodigoCatalogo,
  actorFromSession,
  diferenciasEntre,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_proveedores'

export default function ProveedoresScreen() {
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
      const [proveedores, paises, monedas] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.paises, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
      ])
      proveedores.sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'es'))
      paises.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      monedas.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
      setData({ proveedores, paises, monedas })
    } catch {
      setData({ proveedores: [], paises: [], monedas: [] })
      toast.error('No se pudo cargar los proveedores.')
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
    let list = data.proveedores
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((prov) => {
        const pais = data.paises.find((p) => String(p.id) === String(prov.paisId))
        const moneda = data.monedas.find((m) => String(m.id) === String(prov.monedaId))
        const monedaTxt = moneda ? `${moneda.nombre} ${moneda.codigo}` : ''
        return [prov.codigo, prov.nombre, pais?.nombre, monedaTxt].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      })
    }
    if (statusFilter !== 'all') {
      list = list.filter((prov) => (prov.enabled !== false) === (statusFilter === 'enabled'))
    }
    return list
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'

  const handleToggle = async (prov) => {
    const enabling = prov.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar el proveedor "${prov.nombre}" (${prov.codigo})?`
        : `¿Deshabilitar el proveedor "${prov.nombre}" (${prov.codigo})? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setTextilEnabled(envId, TEXTIL_COLS.proveedores, prov.id, enabling, {
        actor,
        companyId,
        registroLabel: `${prov.codigo} — ${prov.nombre}`,
      })
      toast.success(enabling ? 'Proveedor habilitado.' : 'Proveedor deshabilitado.')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  const handleDelete = async (prov) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar el proveedor "${prov.nombre}" (${prov.codigo})? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.proveedores, prov.id, {
        actor,
        companyId,
        registroLabel: `${prov.codigo} — ${prov.nombre}`,
      })
      toast.success('Proveedor eliminado (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div className="proveedores-screen">
        <PageHeader icon="store" title="Proveedores (Textil)" description="Catálogo de proveedores de la empresa." />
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
              ? 'Seleccione la empresa cuyo catálogo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar su catálogo textil.'
          }
        />
      </div>
    )
  }

  return (
    <div className="proveedores-screen">
      {/* Estilos responsivos encapsulados para móvil y web */}
      <style>{`
        .proveedores-desktop-table { display: block; }
        .proveedores-mobile-list { display: none; }

        @media (max-width: 680px) {
          .proveedores-screen .toolbar {
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
          }
          .proveedores-screen .toolbar .search,
          .proveedores-screen .toolbar .select,
          .proveedores-screen .toolbar .btn {
            width: 100%;
          }
          .proveedores-screen .list-count {
            text-align: right;
            font-size: 0.82rem;
          }
          .proveedores-desktop-table { display: none; }
          .proveedores-mobile-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
          }
        }

        /* Tarjeta compacta para celular */
        .prov-mini-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border: 1px solid var(--border-color, #e2e8f0);
          border-radius: 10px;
          background: var(--surface-card, #ffffff);
        }
        .prov-mini-left {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          flex: 1;
        }
        .prov-mini-top {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .prov-mini-title {
          font-weight: 600;
          font-size: 0.92rem;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .prov-mini-meta {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          font-size: 0.78rem;
          color: var(--text-muted, #64748b);
        }
        .prov-mini-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .prov-mini-actions .btn-icon-sm {
          padding: 6px;
          min-width: 30px;
          height: 30px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
      `}</style>

      <PageHeader
        icon="store"
        title="Proveedores (Textil)"
        description="Proveedores del catálogo textil de la empresa, con país y moneda preferida de pago."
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
            placeholder="Buscar por código, nombre, país o moneda…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar proveedores"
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

        <span className="list-count">{filtered ? `${filtered.length} proveedor(es)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nuevo proveedor
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap proveedores-desktop-table">
        <table className="table" aria-label="Proveedores del catálogo textil">
          <thead>
            <tr>
              <th>Código</th>
              <th>Proveedor</th>
              <th>País</th>
              <th>Moneda Preferida</th>
              <th>Estado</th>
              {hasActions ? <th className="cell-actions">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={hasActions ? 6 : 5}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={hasActions ? 6 : 5}>
                  <EmptyState
                    icon="store"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay proveedores'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar proveedores.'
                        : 'Cree el primer proveedor del catálogo textil con el botón «Nuevo proveedor».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((prov) => {
                const pais = data.paises.find((p) => String(p.id) === String(prov.paisId))
                const moneda = data.monedas.find((m) => String(m.id) === String(prov.monedaId))
                return (
                  <tr key={prov.id}>
                    <td>
                      <span className="chip">{prov.codigo}</span>
                    </td>
                    <td className="cell-main">{prov.nombre}</td>
                    <td>{pais ? pais.nombre : <span className="cell-sub">No asignado</span>}</td>
                    <td>
                      {moneda ? (
                        `${moneda.nombre} (${moneda.codigo})`
                      ) : (
                        <span className="cell-sub">No asignada</span>
                      )}
                    </td>
                    <td>
                      <StatusBadge enabled={prov.enabled !== false} deleted={Boolean(prov.deleted)} />
                    </td>
                    {hasActions ? (
                      <td className="cell-actions">
                        {canEdit ? (
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: prov })}>
                            <Icon name="pencil" size={14} /> Editar
                          </button>
                        ) : null}
                        {canToggleStatus && !prov.deleted ? (
                          <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(prov)}>
                            <Icon name="power" size={14} /> {prov.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                          </button>
                        ) : null}
                        {canDelete && !prov.deleted ? (
                          <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(prov)}>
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
      <div className="proveedores-mobile-list" aria-label="Lista de proveedores">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="store"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay proveedores'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar proveedores.'
                : 'Cree el primer proveedor del catálogo textil con el botón «Nuevo proveedor».'
            }
          />
        ) : (
          filtered.map((prov) => {
            const pais = data.paises.find((p) => String(p.id) === String(prov.paisId))
            const moneda = data.monedas.find((m) => String(m.id) === String(prov.monedaId))
            return (
              <div key={prov.id} className="prov-mini-card">
                <div className="prov-mini-left">
                  <div className="prov-mini-top">
                    <span className="chip">{prov.codigo}</span>
                    <span className="prov-mini-title">{prov.nombre}</span>
                    <StatusBadge enabled={prov.enabled !== false} deleted={Boolean(prov.deleted)} />
                  </div>
                  <div className="prov-mini-meta">
                    <span>{pais ? pais.nombre : 'País no asignado'}</span>
                    <span>·</span>
                    <span>{moneda ? `${moneda.nombre} (${moneda.codigo})` : 'Moneda no asignada'}</span>
                  </div>
                </div>

                {hasActions ? (
                  <div className="prov-mini-actions">
                    {canEdit ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline btn-icon-sm"
                        onClick={() => setFormModal({ initial: prov })}
                        title="Editar"
                        aria-label={`Editar ${prov.nombre}`}
                      >
                        <Icon name="pencil" size={14} />
                      </button>
                    ) : null}
                    {canToggleStatus && !prov.deleted ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-warning-soft btn-icon-sm"
                        onClick={() => handleToggle(prov)}
                        title={prov.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        aria-label={`${prov.enabled === false ? 'Habilitar' : 'Deshabilitar'} ${prov.nombre}`}
                      >
                        <Icon name="power" size={14} />
                      </button>
                    ) : null}
                    {canDelete && !prov.deleted ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-soft btn-icon-sm"
                        onClick={() => handleDelete(prov)}
                        title="Eliminar"
                        aria-label={`Eliminar ${prov.nombre}`}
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
        <ProveedorFormModal
          initial={formModal.initial}
          paises={data?.paises || []}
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

function ProveedorFormModal({ initial, paises, monedas, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState({
    codigo: initial?.codigo || '',
    nombre: initial?.nombre || '',
    paisId: initial?.paisId != null && String(initial.paisId) !== '' ? String(initial.paisId) : '',
    monedaId: initial?.monedaId != null && String(initial.monedaId) !== '' ? String(initial.monedaId) : '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isEdit) return undefined
    let vivo = true
    siguienteCodigoCatalogo(envId, TEXTIL_COLS.proveedores, companyId, 'PROV')
      .then((cod) => {
        if (vivo) setForm((f) => (f.codigo ? f : { ...f, codigo: cod }))
      })
      .catch(() => {
        if (vivo) setError('No se pudo generar el código automático. Intente nuevamente.')
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const paisNombre = (id) => {
    if (id === null || id === undefined || String(id) === '') return null
    const p = paises.find((x) => String(x.id) === String(id))
    return p ? p.nombre : null
  }
  const monedaNombre = (id) => {
    if (id === null || id === undefined || String(id) === '') return null
    const m = monedas.find((x) => String(x.id) === String(id))
    return m ? `${m.nombre} (${m.codigo})` : null
  }

  const submit = async (e) => {
    e.preventDefault()
    const codigo = form.codigo.trim()
    const nombre = form.nombre.trim()
    const paisId = form.paisId || null
    const monedaId = form.monedaId || null
    if (!codigo) {
      setError('El código automático aún se está generando; espere un instante.')
      return
    }
    if (!nombre || !paisId || !monedaId) {
      setError('El nombre del proveedor, el país y la moneda preferida son obligatorios.')
      return
    }
    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(
          {
            codigo: initial.codigo,
            nombre: initial.nombre,
            paisId: paisNombre(initial.paisId),
            monedaId: monedaNombre(initial.monedaId),
          },
          { codigo, nombre, paisId: paisNombre(paisId), monedaId: monedaNombre(monedaId) },
          ['codigo', 'nombre', 'paisId', 'monedaId']
        ).map((d) => ({ campo: d.campo, antes: d.antes, despues: d.despues }))
        await editarTextil(
          envId,
          TEXTIL_COLS.proveedores,
          initial.id,
          { codigo, nombre, paisId, monedaId },
          {
            actor,
            companyId,
            registroLabel: `${codigo} — ${nombre}`,
            diferencias,
          }
        )
        toast.success('Proveedor actualizado.')
      } else {
        await crearTextil(
          envId,
          TEXTIL_COLS.proveedores,
          companyId,
          { codigo, nombre, paisId, monedaId },
          {
            actor,
            companyId,
            registroLabel: `${codigo} — ${nombre}`,
          }
        )
        toast.success('Proveedor creado.')
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el proveedor.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar proveedor' : 'Nuevo proveedor'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field
          label="Código Proveedor (Automático)"
          htmlFor="prov-codigo"
          hint={isEdit ? 'El código se asigna al crear y no puede modificarse.' : 'Se genera automáticamente (PROV-NNN).'}
        >
          <input id="prov-codigo" className="input" value={form.codigo} readOnly placeholder="Generando…" />
        </Field>
        <Field label="Nombre del Proveedor" required error={error || undefined} htmlFor="prov-nombre">
          <input
            id="prov-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            placeholder="Ej: Shing One, Glotex"
            autoFocus
          />
        </Field>
        <Field label="País" required htmlFor="prov-pais" hint="Se toma del catálogo de países de la empresa.">
          <select
            id="prov-pais"
            className="select"
            value={form.paisId}
            onChange={(e) => setForm({ ...form, paisId: e.target.value })}
          >
            <option value="">-- Seleccione un país --</option>
            {paises.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {`${p.nombre}${p.enabled === false ? ' — deshabilitado' : ''}`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Moneda Preferida de Pago" required htmlFor="prov-moneda">
          <select
            id="prov-moneda"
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