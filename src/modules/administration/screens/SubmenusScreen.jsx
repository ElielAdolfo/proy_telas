import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Switch } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { IconPicker } from '../../../shared/components/IconPicker'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  listAll,
  createDoc,
  updateDocById,
  setEnabled,
  logicalDelete,
} from '../../../shared/services/firestoreService'
import { byOrder, slugify } from '../../../shared/utils/format'
import { FEATURE_PRESETS } from '../../../seeding/initialData'

const MODULE_KEY = 'submenus'

/**
- Administración de submenús y sus FUNCIONALIDADES (requerimientos 3.2 y 3.3).
- Cada submenú define qué operaciones existen dentro de él (ver, nuevo,
- editar, habilitar/deshabilitar, eliminar, y cualquier otra que se agregue).
 */
export default function SubmenusScreen() {
  const { envId } = useEnvironment()
  const { can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [menus, setMenus] = useState([])
  const [submenus, setSubmenus] = useState(null)
  const [features, setFeatures] = useState([])
  const [filterMenu, setFilterMenu] = useState('all')
  const [modal, setModal] = useState(null)

  const load = async () => {
    try {
      const [m, s, f] = await Promise.all([
        listAll(envId, 'menus'),
        listAll(envId, 'submenus'),
        listAll(envId, 'features'),
      ])
      setMenus(m.filter((x) => !x.deleted).sort(byOrder))
      setSubmenus(s.filter((x) => !x.deleted).sort(byOrder))
      setFeatures(f)
    } catch {
      setSubmenus([])
      toast.error('No se pudo cargar los submenús.')
    }
  }

  useEffect(() => {
    let cancelled = false
    if (!cancelled) load()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId])

  const menuName = (id) => menus.find((m) => m.id === id)?.name || '—'
  const featuresOf = (subId) => features.filter((f) => f.submenuId === subId && !f.deleted).sort(byOrder)

  const visible = useMemo(() => {
    if (!submenus) return null
    return filterMenu === 'all' ? submenus : submenus.filter((s) => s.menuId === filterMenu)
  }, [submenus, filterMenu])

  const handleToggle = async (item) => {
    const enabling = item.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar el submenú "${item.name}"?`
        : `¿Está seguro de que desea deshabilitar el submenú "${item.name}"? Dejará de aparecer en la navegación.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setEnabled(envId, 'submenus', item.id, enabling)
      toast.success(enabling ? 'Submenú habilitado.' : 'Submenú deshabilitado.')
      load()
    } catch {
      toast.error('No se pudo cambiar el estado del submenú.')
    }
  }

  const handleDelete = async (item) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar el submenú "${item.name}"? Esta operación realizará una eliminación lógica y el registro dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await logicalDelete(envId, 'submenus', item.id)
      toast.success('Submenú eliminado (eliminación lógica).')
      load()
    } catch {
      toast.error('No se pudo eliminar el submenú.')
    }
  }

  return (
    <div>
      <PageHeader
        icon="git-branch"
        title="Submenús"
        description="Módulos del sistema. Cada submenú define sus propias funcionalidades y se conecta con una pantalla mediante su identificador."
        actions={
          can(MODULE_KEY, 'create') ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: 'create' })}>
              <Icon name="plus" size={17} /> Nuevo submenú
            </button>
          ) : null
        }
      />

      <div className="toolbar">
        <select
          className="select"
          value={filterMenu}
          onChange={(e) => setFilterMenu(e.target.value)}
          aria-label="Filtrar por menú"
        >
          <option value="all">Todos los menús</option>
          {menus.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <span className="list-count">{visible ? `${visible.length} submenú(s)` : ''}</span>
      </div>

      <div className="table-wrap">
        <div className="table-scroll">
          {visible === null ? (
            <TableLoading />
          ) : visible.length === 0 ? (
            <EmptyState icon="git-branch" title="Sin submenús" description="Crea el primer submenú para este menú." />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Submenú</th>
                  <th>Menú</th>
                  <th>Identificador</th>
                  <th>Ruta</th>
                  <th>Funcionalidades</th>
                  <th>Orden</th>
                  <th>Estado</th>
                  <th style={{ textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="cell-main">
                        <span className="cell-icon">
                          <Icon name={s.icon || 'circle'} size={16} />
                        </span>
                        {s.name}
                      </span>
                    </td>
                    <td className="text-muted">{menuName(s.menuId)}</td>
                    <td className="mono">{s.key}</td>
                    <td className="mono">{s.path}</td>
                    <td>
                      <span className="chip">
                        <Icon name="shield-check" size={13} /> {featuresOf(s.id).length}
                      </span>
                    </td>
                    <td className="mono">{s.order ?? 1}</td>
                    <td>
                      <StatusBadge enabled={s.enabled !== false} />
                    </td>
                    <td>
                      <span className="cell-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Editar"
                          aria-label={`Editar ${s.name}`}
                          disabled={!can(MODULE_KEY, 'edit')}
                          onClick={() => setModal({ mode: 'edit', item: s })}
                        >
                          <Icon name="pencil" size={16} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn ${s.enabled === false ? '' : 'warning'}`}
                          title={s.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                          aria-label={s.enabled === false ? `Habilitar ${s.name}` : `Deshabilitar ${s.name}`}
                          disabled={!can(MODULE_KEY, 'toggle_status')}
                          onClick={() => handleToggle(s)}
                        >
                          <Icon name={s.enabled === false ? 'power' : 'ban'} size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Eliminar (eliminación lógica)"
                          aria-label={`Eliminar ${s.name}`}
                          disabled={!can(MODULE_KEY, 'delete')}
                          onClick={() => handleDelete(s)}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {modal ? (
        <SubmenuFormModal
          menus={menus}
          initial={modal.mode === 'edit' ? modal.item : null}
          existingFeatures={modal.mode === 'edit' ? featuresOf(modal.item.id) : []}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

function SubmenuFormModal({ menus, initial, existingFeatures, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const { can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const isEdit = Boolean(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [drafts, setDrafts] = useState([])

  const [form, setForm] = useState(
    initial
      ? {
          menuId: initial.menuId || '',
          name: initial.name || '',
          description: initial.description || '',
          icon: initial.icon || 'circle',
          key: initial.key || '',
          path: initial.path || '',
          order: initial.order ?? 1,
          enabled: initial.enabled !== false,
        }
      : { menuId: '', name: '', description: '', icon: 'circle', key: '', path: '', order: 1, enabled: true }
  )

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return setError('El nombre del submenú es obligatorio.')
    if (!form.menuId) return setError('Selecciona el menú principal al que pertenece.')
    if (!form.key.trim()) return setError('El identificador interno es obligatorio.')
    if (!form.path.trim()) return setError('La ruta de navegación es obligatoria.')
    if (!/^[a-z][a-z0-9_-]*$/.test(form.key.trim()))
      return setError('El identificador debe estar en minúsculas, sin espacios (ej.: sucursales o ventas_reporte).')

    const ok = await confirm({
      title: isEdit ? 'Confirmar modificación' : 'Confirmar creación',
      message: isEdit
        ? '¿Está seguro de que desea guardar los cambios realizados?'
        : '¿Está seguro de que desea crear este registro?',
      type: 'info',
      confirmText: isEdit ? 'Guardar cambios' : 'Crear',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      const payload = {
        menuId: form.menuId,
        name: form.name.trim(),
        description: form.description.trim(),
        icon: form.icon,
        key: form.key.trim(),
        path: form.path.trim().startsWith('/') ? form.path.trim() : `/${form.path.trim()}`,
        order: Number(form.order) || 1,
        enabled: form.enabled,
      }

      let submenuId = initial?.id
      if (isEdit) {
        await updateDocById(envId, 'submenus', submenuId, payload)
        toast.success('Submenú actualizado correctamente.')
      } else {
        submenuId = await createDoc(envId, 'submenus', null, payload)
        toast.success('Submenú creado correctamente.')
      }

      // Funcionalidades nuevas (borradores) creadas junto al submenú
      for (const d of drafts) {
        await createDoc(envId, 'features', null, {
          submenuId,
          code: d.code.trim(),
          name: d.name.trim() || d.code.trim(),
          description: d.description || '',
          order: Number(d.order) || 99,
          enabled: true,
        })
      }
      onSaved()
    } catch {
      toast.error('No se pudo guardar el submenú. Inténtelo nuevamente.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar submenú' : 'Nuevo submenú'} onClose={onClose} size="lg">
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Menú principal" required htmlFor="sub-menu">
          <select
            id="sub-menu"
            className="select"
            value={form.menuId}
            onChange={(e) => setForm((f) => ({ ...f, menuId: e.target.value }))}
          >
            <option value="">Selecciona un menú…</option>
            {menus.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Nombre del submenú" required htmlFor="sub-name">
          <input
            id="sub-name"
            className="input"
            value={form.name}
            onChange={(e) => {
              const name = e.target.value
              setForm((f) => ({
                ...f,
                name,
                key: !isEdit && !f.key ? slugify(name) : f.key,
                path: !isEdit && !f.path ? `/${slugify(name)}` : f.path,
              }))
              setError(null)
            }}
            autoFocus
          />
        </Field>

        <Field label="Descripción" htmlFor="sub-desc">
          <input
            id="sub-desc"
            className="input"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </Field>

        <Field label="Icono">
          <IconPicker value={form.icon} onChange={(icon) => setForm((f) => ({ ...f, icon }))} />
        </Field>

        <Field label="Identificador interno (key)" required htmlFor="sub-key" hint="Conecta el submenú con la pantalla del módulo en _registry.js">
          <input
            id="sub-key"
            className="input mono"
            value={form.key}
            onChange={(e) => {
              setForm((f) => ({ ...f, key: e.target.value }))
              setError(null)
            }}
          />
        </Field>

        <Field label="Ruta de navegación" required htmlFor="sub-path" hint="Ej.: /administracion/usuarios">
          <input
            id="sub-path"
            className="input mono"
            value={form.path}
            onChange={(e) => setForm((f) => ({ ...f, path: e.target.value }))}
          />
        </Field>

        <Field label="Orden de visualización" htmlFor="sub-order">
          <input
            id="sub-order"
            className="input"
            type="number"
            min={1}
            value={form.order}
            onChange={(e) => setForm((f) => ({ ...f, order: e.target.value }))}
          />
        </Field>

        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <Switch checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} label="Habilitado" />
        </div>

        {error ? (
          <div className="span-2 alert alert-error">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

        {/* -------- Funcionalidades del submenú (requerimiento 3.3) -------- */}
        <div className="span-2">
          <FeaturesEditor
            submenuId={initial?.id || null}
            existing={existingFeatures}
            drafts={drafts}
            setDrafts={setDrafts}
            canEdit={can('submenus', 'edit')}
          />
        </div>

        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />}
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Editor de la lista de funcionalidades de un submenú */
function FeaturesEditor({ submenuId, existing, drafts, setDrafts, canEdit }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState({ code: 'view', name: 'Ver/listar', order: 1 })

  const addDraft = () => {
    if (!draft.code.trim()) return toast.error('El código de la funcionalidad es obligatorio.')
    if (drafts.some((d) => d.code === draft.code.trim()) || existing.some((f) => f.code === draft.code.trim()))
      return toast.error('Ya existe una funcionalidad con ese código en este submenú.')
    setDrafts((d) => [...d, { ...draft, code: draft.code.trim(), order: Number(draft.order) || 99 }])
  }

  const toggleFeature = async (f) => {
    const enabling = f.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: `¿Está seguro de que desea ${enabling ? 'habilitar' : 'deshabilitar'} la funcionalidad "${f.name}"?`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setBusy(true)
    try {
      await setEnabled(envId, 'features', f.id, enabling)
      f.enabled = enabling
      toast.success('Funcionalidad actualizada.')
    } catch {
      toast.error('No se pudo actualizar la funcionalidad.')
    } finally {
      setBusy(false)
    }
  }

  const deleteFeature = async (f) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar la funcionalidad "${f.name}" (${f.code})? Los roles dejarán de tener este permiso disponible.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setBusy(true)
    try {
      await logicalDelete(envId, 'features', f.id)
      existing.splice(existing.indexOf(f), 1)
      toast.success('Funcionalidad eliminada.')
    } catch {
      toast.error('No se pudo eliminar la funcionalidad.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="features-editor">
      <div className="flex-between">
        <span className="section-title" style={{ margin: 0 }}>
          <Icon name="shield-check" size={15} /> Funcionalidades del submenú
        </span>
        {busy ? <Spinner size={15} /> : null}
      </div>
      <p className="text-muted" style={{ fontSize: 12.5, marginTop: 6 }}>
        Definen qué operaciones pueden realizarse dentro del submenú. Los permisos de los roles se
        asignan sobre estas funcionalidades (Administración → Permisos).
      </p>

      {submenuId ? (
        existing.length > 0 ? (
          <div className="features-list">
            {existing.sort(byOrder).map((f) => (
              <div key={f.id} className="flex-between" style={{ padding: '6px 2px' }}>
                <span className={f.enabled === false ? 'feature-chip off' : 'feature-chip'}>
                  <Icon name={f.code === 'view' ? 'eye' : f.code === 'create' ? 'plus' : f.code === 'edit' ? 'pencil' : f.code === 'delete' ? 'trash' : 'power'} size={13} />
                  {f.name}
                  <span className="mono" style={{ fontSize: 10.5, opacity: 0.7 }}>({f.code})</span>
                </span>
                {canEdit ? (
                  <span className="flex" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 30, height: 30 }}
                      title={f.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                      onClick={() => toggleFeature(f)}
                      disabled={busy}
                    >
                      <Icon name={f.enabled === false ? 'power' : 'ban'} size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      style={{ width: 30, height: 30 }}
                      title="Eliminar funcionalidad"
                      onClick={() => deleteFeature(f)}
                      disabled={busy}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted" style={{ fontSize: 13, marginTop: 10 }}>
            Este submenú aún no tiene funcionalidades. Agrega la primera abajo.
          </p>
        )
      ) : (
        <p className="text-muted" style={{ fontSize: 13, marginTop: 10 }}>
          Las funcionalidades que agregues aquí se crearán junto con el submenú al guardar.
        </p>
      )}

      {drafts.length > 0 ? (
        <div className="features-list">
          {drafts.map((d, i) => (
            <div key={`${d.code}-${i}`} className="flex-between" style={{ padding: '4px 2px' }}>
              <span className="feature-chip">
                <Icon name="plus" size={13} /> {d.name || d.code}{' '}
                <span className="mono" style={{ fontSize: 10.5, opacity: 0.7 }}>({d.code}) · nueva</span>
              </span>
              <button
                type="button"
                className="icon-btn danger"
                style={{ width: 30, height: 30 }}
                title="Quitar"
                onClick={() => setDrafts((prev) => prev.filter((_, idx) => idx !== i))}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {canEdit ? (
        <div className="feature-row" style={{ marginTop: 12 }}>
          <select className="select" value={draft.code} onChange={(e) => {
            const preset = FEATURE_PRESETS.find((p) => p.code === e.target.value)
            setDraft((d) => ({ ...d, code: e.target.value, name: preset ? preset.name : d.name }))
          }}>
            {FEATURE_PRESETS.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} ({p.code})
              </option>
            ))}
            <option value="custom">Personalizada…</option>
          </select>
          <input
            className="input"
            placeholder="Nombre visible"
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            disabled={draft.code === 'custom' ? false : false}
          />
          <input
            className="input"
            type="number"
            min={1}
            title="Orden"
            value={draft.order}
            onChange={(e) => setDraft((d) => ({ ...d, order: e.target.value }))}
          />
          <span className="fr-actions">
            <button type="button" className="btn btn-sm btn-outline" onClick={addDraft}>
              <Icon name="plus" size={14} /> Agregar
            </button>
          </span>
          {draft.code === 'custom' ? (
            <input
              className="input"
              placeholder="código personalizado (ej.: approve)"
              onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
              style={{ gridColumn: '1 / -1' }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}