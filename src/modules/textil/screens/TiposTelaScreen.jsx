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
  normalizarPrefijoTela,
  validarPrefijoTela,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_tipos_tela'

function TiposTelaResponsivoStyles() {
  return (
    <style>{`
      .tt-desktop-only { display: block; }
      .tt-mobile-only { display: none; }

      @media (max-width: 720px) {
        .tt-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .tt-screen .toolbar .search,
        .tt-screen .toolbar .select,
        .tt-screen .toolbar .btn {
          width: 100%;
        }
        .tt-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .tt-desktop-only { display: none; }
        .tt-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      .tt-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .tt-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .tt-mini-title {
        font-weight: 600;
        font-size: 0.92rem;
        word-break: break-word;
      }
      .tt-mini-actions {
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

export default function TiposTelaScreen() {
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
      const tipos = await listarTextil(envId, TEXTIL_COLS.tiposTela, companyId)
      const ordenados = [...(tipos || [])].sort((a, b) =>
        String(a?.codigo || '').localeCompare(String(b?.codigo || ''), 'es')
      )
      setData({ tipos: ordenados })
    } catch {
      setData({ tipos: [] })
      toast.error('No se pudieron cargar los tipos de tela.')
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
    let list = data.tipos || []
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((t) =>
        [t?.codigo, t?.nombre, t?.prefijo].some((v) => String(v || '').toLowerCase().includes(q))
      )
    }
    if (statusFilter !== 'all') {
      list = list.filter((t) => (t?.enabled !== false) === (statusFilter === 'enabled'))
    }
    return list
  }, [data, search, statusFilter])

  const filtersActive = Boolean(search.trim()) || statusFilter !== 'all'
  const conAcciones = canToggleStatus || canEdit || canDelete

  const handleToggle = async (t) => {
    const enabling = t.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Habilitar el tipo de tela "${t.nombre}" (${t.codigo})?`
        : `¿Deshabilitar el tipo de tela "${t.nombre}" (${t.codigo})? Dejará de estar disponible para nuevos registros.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setTextilEnabled(envId, TEXTIL_COLS.tiposTela, t.id, enabling, {
        actor,
        companyId,
        registroLabel: `${t.codigo} — ${t.nombre}`,
      })
      toast.success(enabling ? 'Tipo de tela habilitado.' : 'Tipo de tela deshabilitado.')
      await load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo cambiar el estado del tipo de tela.')
    }
  }

  const handleDelete = async (t) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar el tipo de tela "${t.nombre}" (${t.codigo})? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.tiposTela, t.id, {
        actor,
        companyId,
        registroLabel: `${t.codigo} — ${t.nombre}`,
      })
      toast.success('Tipo de tela eliminado (eliminación lógica).')
      await load()
    } catch (e) {
      toast.error(e?.message || 'No se pudo eliminar el tipo de tela.')
    }
  }

  if (!companyId) {
    return (
      <div className="tt-screen">
        <TiposTelaResponsivoStyles />
        <PageHeader
          icon="layers"
          title="Tipos de Tela (Textil)"
          description="Catálogo de tipos de tela de la empresa."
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
          icon="layers"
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
    <div className="tt-screen">
      <TiposTelaResponsivoStyles />
      <PageHeader
        icon="layers"
        title="Tipos de Tela (Textil)"
        description="Tipos de tela disponibles en el catálogo textil de la empresa."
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
            placeholder="Buscar por código o nombre…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar tipos de tela"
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

        <span className="list-count">{filtered ? `${filtered.length} tipo(s) de tela` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nuevo tipo de tela
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap tt-desktop-only">
        <table className="table" aria-label="Tipos de tela del catálogo textil">
          <thead>
            <tr>
              <th>Código</th>
              <th>Nombre de la Tela</th>
              <th>Prefijo</th>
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
                    icon="layers"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay tipos de tela'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar tipos de tela.'
                        : 'Cree el primer tipo de tela del catálogo textil con el botón «Nuevo tipo de tela».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((t) => (
                <tr key={t.id}>
                  <td>
                    <span className="chip">{t.codigo}</span>
                  </td>
                  <td className="cell-main">{t.nombre}</td>
                  <td>
                    {t.prefijo ? (
                      <span className="chip" title={`Códigos de tienda con prefijo ${t.prefijo}NN`}>
                        {t.prefijo}
                      </span>
                    ) : (
                      <span className="cell-sub">—</span>
                    )}
                  </td>
                  <td>
                    <StatusBadge enabled={t.enabled !== false} deleted={Boolean(t.deleted)} />
                  </td>
                  {conAcciones ? (
                    <td className="cell-actions">
                      {canEdit ? (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: t })}>
                          <Icon name="pencil" size={14} /> Editar
                        </button>
                      ) : null}
                      {canToggleStatus && !t.deleted ? (
                        <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(t)}>
                          <Icon name="power" size={14} /> {t.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                        </button>
                      ) : null}
                      {canDelete && !t.deleted ? (
                        <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(t)}>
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
      <div className="tt-mobile-only" aria-label="Lista de tipos de tela">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="layers"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay tipos de tela'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar tipos de tela.'
                : 'Cree el primer tipo de tela del catálogo textil con el botón «Nuevo tipo de tela».'
            }
          />
        ) : (
          filtered.map((t) => (
            <div key={t.id} className="tt-mini-card">
              <div className="tt-mini-top">
                <span className="chip">{t.codigo}</span>
                {t.prefijo ? <span className="chip">Prefijo: {t.prefijo}</span> : null}
                <StatusBadge enabled={t.enabled !== false} deleted={Boolean(t.deleted)} />
              </div>
              <div className="tt-mini-title">{t.nombre}</div>
              {conAcciones ? (
                <div className="tt-mini-actions">
                  {canEdit ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: t })}>
                      <Icon name="pencil" size={14} /> Editar
                    </button>
                  ) : null}
                  {canToggleStatus && !t.deleted ? (
                    <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => handleToggle(t)}>
                      <Icon name="power" size={14} /> {t.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                    </button>
                  ) : null}
                  {canDelete && !t.deleted ? (
                    <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(t)}>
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
        <TipoTelaFormModal
          initial={formModal.initial}
          actor={actor}
          companyId={companyId}
          envId={envId}
          onClose={() => setFormModal(null)}
          onSaved={async () => {
            setFormModal(null)
            await load()
          }}
        />
      ) : null}
    </div>
  )
}

function TipoTelaFormModal({ initial, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState({
    codigo: initial?.codigo || '',
    nombre: initial?.nombre || '',
    prefijo: initial?.prefijo || '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [prefijoAviso, setPrefijoAviso] = useState('')

  useEffect(() => {
    if (isEdit) return undefined
    let vivo = true
    siguienteCodigoCatalogo(envId, TEXTIL_COLS.tiposTela, companyId, 'TELA')
      .then((cod) => {
        if (vivo && cod) {
          setForm((f) => (f.codigo ? f : { ...f, codigo: cod }))
        }
      })
      .catch(() => {
        if (vivo) {
          setError('No se pudo generar el código automático. Intente nuevamente.')
        }
      })
    return () => {
      vivo = false
    }
  }, [envId, companyId, isEdit])

  const cambiarPrefijo = (valor) => {
    if (error) setError('')
    const normalizado = normalizarPrefijoTela(valor)
    setForm((f) => ({ ...f, prefijo: normalizado }))
    if (
      isEdit &&
      normalizarPrefijoTela(initial?.prefijo) &&
      normalizado &&
      normalizado !== normalizarPrefijoTela(initial?.prefijo)
    ) {
      setPrefijoAviso(
        `Está cambiando el prefijo de "${normalizarPrefijoTela(
          initial?.prefijo
        )}" a "${normalizado}". Los códigos de tienda ya asignados (ej. ${normalizarPrefijoTela(
          initial?.prefijo
        )}1) se conservan y siguen siendo buscables; los NUEVOS códigos usarán el prefijo "${normalizado}".`
      )
    } else {
      setPrefijoAviso('')
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')

    const codigo = String(form.codigo || '').trim()
    const nombre = String(form.nombre || '').trim()
    const prefijoRaw = String(form.prefijo || '').trim()

    if (!codigo) {
      setError('El código automático aún se está generando; espere un instante.')
      return
    }
    if (!nombre) {
      setError('El nombre del tipo de tela es obligatorio.')
      return
    }

    // Valida el prefijo (formato + unicidad entre tipos ACTIVOS de la empresa)
    const validacion = await validarPrefijoTela(envId, companyId, prefijoRaw, isEdit ? initial.id : null)
    if (!validacion.ok) {
      setError(validacion.error)
      return
    }
    const prefijo = validacion.prefijo

    setSaving(true)
    try {
      if (isEdit) {
        const diferencias = diferenciasEntre(initial, { codigo, nombre, prefijo }, [
          'codigo',
          'nombre',
          'prefijo',
        ]).map((d) => ({
          campo: d.campo,
          antes: d.antes,
          despues: d.despues,
        }))
        await editarTextil(
          envId,
          TEXTIL_COLS.tiposTela,
          initial.id,
          { codigo, nombre, prefijo },
          {
            actor,
            companyId,
            registroLabel: `${codigo} — ${nombre}`,
            diferencias,
          }
        )
        toast.success('Tipo de tela actualizado.')
      } else {
        await crearTextil(
          envId,
          TEXTIL_COLS.tiposTela,
          companyId,
          { codigo, nombre, prefijo },
          {
            actor,
            companyId,
            registroLabel: `${codigo} — ${nombre}`,
          }
        )
        toast.success('Tipo de tela creado.')
      }
      await onSaved()
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el tipo de tela.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar tipo de tela' : 'Nuevo tipo de tela'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field
          label="Código Tela (Autogenerado)"
          htmlFor="tela-codigo"
          hint={
            isEdit
              ? 'El código se asigna al crear y no puede modificarse.'
              : 'Se genera automáticamente (TELA-NNN).'
          }
        >
          <input id="tela-codigo" className="input" value={form.codigo} readOnly placeholder="Generando…" />
        </Field>
        <Field
          label="Prefijo de tienda (opcional)"
          htmlFor="tela-prefijo"
          hint={
            '1 a 3 letras (A-Z). Se usa para los códigos únicos de tienda de los rollos: ej. "T" → T1, T2, T3... '
            + 'No puede repetirse entre los tipos de tela habilitados de la empresa.'
          }
        >
          <input
            id="tela-prefijo"
            className="input"
            value={form.prefijo}
            onChange={(e) => cambiarPrefijo(e.target.value)}
            placeholder="Ej: T para Tafeta, E para Encaje"
            maxLength={3}
            style={{ textTransform: 'uppercase', maxWidth: 160 }}
          />
          {prefijoAviso ? (
            <div
              style={{
                marginTop: 6,
                fontSize: '0.8rem',
                color: '#92400e',
                background: '#fef3c7',
                border: '1px solid #fcd34d',
                borderRadius: 8,
                padding: '6px 10px',
              }}
            >
              {prefijoAviso}
            </div>
          ) : null}
        </Field>
        <Field label="Nombre de la Tela" required error={error || undefined} htmlFor="tela-nombre">
          <input
            id="tela-nombre"
            className="input"
            value={form.nombre}
            onChange={(e) => {
              if (error) setError('')
              setForm({ ...form, nombre: e.target.value })
            }}
            placeholder="Ej: Piel de sirena, Magitex"
            autoFocus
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