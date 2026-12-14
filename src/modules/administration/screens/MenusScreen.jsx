import { useEffect, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Field, Switch } from '../../../shared/components/Common'
import { IconPicker } from '../../../shared/components/IconPicker'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll, createDoc, updateDocById, setEnabled, logicalDelete } from '../../../shared/services/firestoreService'
import { byOrder } from '../../../shared/utils/format'

const MODULE_KEY = 'menus'
const EMPTY = { name: '', description: '', icon: 'list', order: 1, enabled: true }

/** Administración de menús principales (requerimiento 3.1) */
export default function MenusScreen() {
  const { envId } = useEnvironment()
  const { can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [menus, setMenus] = useState(null)
  const [submenus, setSubmenus] = useState([])
  const [modal, setModal] = useState(null) // null | { mode: 'create' } | { mode: 'edit', item }
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [m, s] = await Promise.all([listAll(envId, 'menus'), listAll(envId, 'submenus')])
        if (cancelled) return
        setMenus(m.filter((x) => !x.deleted).sort(byOrder))
        setSubmenus(s)
      } catch {
        if (!cancelled) {
          setMenus([])
          toast.error('No se pudo cargar los menús.')
        }
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [envId, toast])

  const activeSubmenusOf = (menuId) =>
    submenus.filter((s) => s.menuId === menuId && !s.deleted && s.enabled !== false).length

  const handleToggle = async (item) => {
    const enabling = item.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar el menú "${item.name}"?`
        : `¿Está seguro de que desea deshabilitar el menú "${item.name}"? Dejará de aparecer en la navegación.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setEnabled(envId, 'menus', item.id, enabling)
      setMenus((prev) => prev.map((m) => (m.id === item.id ? { ...m, enabled: enabling } : m)))
      toast.success(enabling ? 'Menú habilitado.' : 'Menú deshabilitado.')
    } catch {
      toast.error('No se pudo cambiar el estado del menú.')
    }
  }

  const handleDelete = async (item) => {
    const activeSubs = activeSubmenusOf(item.id)
    if (activeSubs > 0) {
      toast.error(`No se puede eliminar: el menú "${item.name}" tiene ${activeSubs} submenú(s) activo(s). Resuelva primero sus dependencias.`)
      return
    }
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar el menú "${item.name}"? Esta operación realizará una eliminación lógica y el registro dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await logicalDelete(envId, 'menus', item.id)
      setMenus((prev) => prev.filter((m) => m.id !== item.id))
      toast.success('Menú eliminado (eliminación lógica).')
    } catch {
      toast.error('No se pudo eliminar el menú.')
    }
  }

  return (
    <div>
      <PageHeader
        icon="list"
        title="Menús"
        description="Menús principales del sistema. Agrupan submenús y definen la navegación."
        actions={
          can(MODULE_KEY, 'create') ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: 'create' })}>
              <Icon name="plus" size={17} /> Nuevo menú
            </button>
          ) : null
        }
      />

      <div className="table-wrap">
        <div className="table-scroll">
          {menus === null ? (
            <TableLoading />
          ) : menus.length === 0 ? (
            <EmptyState
              icon="list"
              title="Aún no hay menús"
              description="Crea el primer menú para comenzar a construir la navegación del sistema."
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Menú</th>
                  <th>Descripción</th>
                  <th>Orden</th>
                  <th>Submenús activos</th>
                  <th>Estado</th>
                  <th style={{ textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {menus.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <span className="cell-main">
                        <span className="cell-icon">
                          <Icon name={m.icon || 'circle'} size={17} />
                        </span>
                        {m.name}
                      </span>
                    </td>
                    <td className="text-muted">{m.description || '—'}</td>
                    <td className="mono">{m.order ?? '—'}</td>
                    <td>
                      <span className="chip">
                        <Icon name="git-branch" size={13} /> {activeSubmenusOf(m.id)}
                      </span>
                    </td>
                    <td>
                      <StatusBadge enabled={m.enabled !== false} />
                    </td>
                    <td>
                      <span className="cell-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Editar"
                          aria-label={`Editar ${m.name}`}
                          disabled={!can(MODULE_KEY, 'edit')}
                          onClick={() => setModal({ mode: 'edit', item: m })}
                        >
                          <Icon name="pencil" size={16} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn ${m.enabled === false ? '' : 'warning'}`}
                          title={m.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                          aria-label={m.enabled === false ? `Habilitar ${m.name}` : `Deshabilitar ${m.name}`}
                          disabled={!can(MODULE_KEY, 'toggle_status')}
                          onClick={() => handleToggle(m)}
                        >
                          <Icon name={m.enabled === false ? 'power' : 'ban'} size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Eliminar (eliminación lógica)"
                          aria-label={`Eliminar ${m.name}`}
                          disabled={!can(MODULE_KEY, 'delete')}
                          onClick={() => handleDelete(m)}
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
        <MenuFormModal
          initial={modal.mode === 'edit' ? modal.item : null}
          saving={saving}
          onClose={() => setModal(null)}
          onSubmit={async (data) => {
            setSaving(true)
            try {
              if (modal.mode === 'edit') {
                await updateDocById(envId, 'menus', modal.item.id, data)
                toast.success('Menú actualizado correctamente.')
              } else {
                await createDoc(envId, 'menus', null, data)
                toast.success('Menú creado correctamente.')
              }
              setModal(null)
              const fresh = await listAll(envId, 'menus')
              setMenus(fresh.filter((x) => !x.deleted).sort(byOrder))
            } catch (e) {
              toast.error('No se pudo guardar el menú. Verifique los datos e inténtelo de nuevo.')
            } finally {
              setSaving(false)
            }
          }}
        />
      ) : null}
    </div>
  )
}

/** Modal de creación/edición de menú con confirmación (req. 8.1) */
function MenuFormModal({ initial, saving, onClose, onSubmit }) {
  const confirm = useConfirm()
  const [form, setForm] = useState(
    initial
      ? { name: initial.name || '', description: initial.description || '', icon: initial.icon || 'list', order: initial.order ?? 1, enabled: initial.enabled !== false }
      : { ...EMPTY }
  )
  const [error, setError] = useState(null)

  const isEdit = Boolean(initial)

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) {
      setError('El nombre del menú es obligatorio.')
      return
    }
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
    await onSubmit({
      name: form.name.trim(),
      description: form.description.trim(),
      icon: form.icon,
      order: Number(form.order) || 1,
      enabled: form.enabled,
    })
  }

  return (
    <Modal open title={isEdit ? 'Editar menú' : 'Nuevo menú'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre del menú" required error={error} htmlFor="menu-name">
          <input
            id="menu-name"
            className="input"
            value={form.name}
            onChange={(e) => {
              setForm((f) => ({ ...f, name: e.target.value }))
              setError(null)
            }}
            autoFocus
          />
        </Field>

        <Field label="Orden de visualización" htmlFor="menu-order">
          <input
            id="menu-order"
            className="input"
            type="number"
            min={1}
            value={form.order}
            onChange={(e) => setForm((f) => ({ ...f, order: e.target.value }))}
          />
        </Field>

        <Field label="Descripción" className="span-2" htmlFor="menu-desc">
          <input
            id="menu-desc"
            className="input"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </Field>

        <Field label="Icono" className="span-2">
          <IconPicker value={form.icon} onChange={(icon) => setForm((f) => ({ ...f, icon }))} />
        </Field>

        <div className="span-2 flex-between">
          <Switch
            checked={form.enabled}
            onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            label="Menú habilitado"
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
