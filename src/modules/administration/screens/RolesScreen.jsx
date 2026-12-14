import { useEffect, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Switch } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll, createDoc, updateDocById, setEnabled, logicalDelete } from '../../../shared/services/firestoreService'
import { byOrder, slugify } from '../../../shared/utils/format'

const MODULE_KEY = 'roles'

/** Administración de roles (requerimiento 4.1) */
export default function RolesScreen() {
  const { envId } = useEnvironment()
  const { can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [roles, setRoles] = useState(null)
  const [users, setUsers] = useState([])
  const [modal, setModal] = useState(null)

  const load = async () => {
    try {
      const [r, u] = await Promise.all([listAll(envId, 'roles'), listAll(envId, 'users')])
      setRoles(r.filter((x) => !x.deleted).sort(byOrder))
      setUsers(u.filter((x) => !x.deleted))
    } catch {
      setRoles([])
      toast.error('No se pudo cargar los roles.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId])

  const usersOf = (roleId) => users.filter((u) => u.roleId === roleId).length

  const handleToggle = async (item) => {
    const enabling = item.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar el rol "${item.name}"?`
        : `¿Está seguro de que desea deshabilitar el rol "${item.name}"? Los usuarios con este rol no podrán iniciar sesión.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setEnabled(envId, 'roles', item.id, enabling)
      toast.success(enabling ? 'Rol habilitado.' : 'Rol deshabilitado.')
      load()
    } catch {
      toast.error('No se pudo cambiar el estado del rol.')
    }
  }

  const handleDelete = async (item) => {
    if (item.system) {
      toast.error('Este rol es del sistema y no puede eliminarse.')
      return
    }
    const count = usersOf(item.id)
    if (count > 0) {
      toast.error(`No se puede eliminar: hay ${count} usuario(s) con este rol asignado.`)
      return
    }
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Está seguro de que desea eliminar el rol "${item.name}"? Esta operación realizará una eliminación lógica y el registro dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await logicalDelete(envId, 'roles', item.id)
      toast.success('Rol eliminado (eliminación lógica).')
      load()
    } catch {
      toast.error('No se pudo eliminar el rol.')
    }
  }

  return (
    <div>
      <PageHeader
        icon="shield"
        title="Roles"
        description="Roles del sistema y su disponibilidad. Los permisos por funcionalidad se asignan en el módulo Permisos."
        actions={
          can(MODULE_KEY, 'create') ? (
            <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: 'create' })}>
              <Icon name="plus" size={17} /> Nuevo rol
            </button>
          ) : null
        }
      />

      <div className="table-wrap">
        <div className="table-scroll">
          {roles === null ? (
            <TableLoading />
          ) : roles.length === 0 ? (
            <EmptyState icon="shield" title="Sin roles" description="Crea el primer rol del sistema." />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Rol</th>
                  <th>Descripción</th>
                  <th>Usuarios</th>
                  <th>Estado</th>
                  <th style={{ textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="cell-main">
                        <span className="cell-icon">
                          <Icon name="shield" size={16} />
                        </span>
                        {r.name}
                      </span>
                      <span className="cell-sub mono">{r.code}{r.system ? ' · rol del sistema' : ''}</span>
                    </td>
                    <td className="text-muted">{r.description || '—'}</td>
                    <td>
                      <span className="chip">
                        <Icon name="users" size={13} /> {usersOf(r.id)}
                      </span>
                    </td>
                    <td>
                      <StatusBadge enabled={r.enabled !== false} />
                    </td>
                    <td>
                      <span className="cell-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Editar"
                          aria-label={`Editar ${r.name}`}
                          disabled={!can(MODULE_KEY, 'edit')}
                          onClick={() => setModal({ mode: 'edit', item: r })}
                        >
                          <Icon name="pencil" size={16} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn ${r.enabled === false ? '' : 'warning'}`}
                          title={r.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                          aria-label={r.enabled === false ? `Habilitar ${r.name}` : `Deshabilitar ${r.name}`}
                          disabled={!can(MODULE_KEY, 'toggle_status') || r.system}
                          onClick={() => handleToggle(r)}
                        >
                          <Icon name={r.enabled === false ? 'power' : 'ban'} size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title={r.system ? 'Rol del sistema: no eliminable' : 'Eliminar (eliminación lógica)'}
                          aria-label={`Eliminar ${r.name}`}
                          disabled={!can(MODULE_KEY, 'delete') || r.system}
                          onClick={() => handleDelete(r)}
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
        <RoleFormModal
          initial={modal.mode === 'edit' ? modal.item : null}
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

function RoleFormModal({ initial, onClose, onSaved }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const isEdit = Boolean(initial)

  const [form, setForm] = useState(
    initial
      ? { name: initial.name || '', code: initial.code || '', description: initial.description || '', order: initial.order ?? 99, enabled: initial.enabled !== false }
      : { name: '', code: '', description: '', order: 99, enabled: true }
  )

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return setError('El nombre del rol es obligatorio.')
    if (!form.code.trim()) return setError('El código del rol es obligatorio.')
    if (!/^[A-Z][A-Z0-9_]*$/.test(form.code.trim().toUpperCase()))
      return setError('El código debe estar en MAYÚSCULAS, sin espacios (ej.: ENCARGADO_COMPRAS).')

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
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        description: form.description.trim(),
        order: Number(form.order) || 99,
        enabled: form.enabled,
      }
      if (isEdit) {
        await updateDocById(envId, 'roles', initial.id, payload)
        toast.success('Rol actualizado correctamente.')
      } else {
        await createDoc(envId, 'roles', null, { ...payload, system: false })
        toast.success('Rol creado correctamente.')
      }
      onSaved()
    } catch {
      toast.error('No se pudo guardar el rol. Inténtelo nuevamente.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? 'Editar rol' : 'Nuevo rol'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Nombre del rol" required htmlFor="role-name">
          <input
            id="role-name"
            className="input"
            value={form.name}
            onChange={(e) => {
              const name = e.target.value
              setForm((f) => ({ ...f, name, code: !isEdit && !f.code ? slugify(name).replace(/-/g, '_').toUpperCase() : f.code }))
              setError(null)
            }}
            autoFocus
          />
        </Field>

        <Field label="Código" required htmlFor="role-code" hint="Identificador interno en MAYÚSCULAS">
          <input
            id="role-code"
            className="input mono"
            value={form.code}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
          />
        </Field>

        <Field label="Descripción" className="span-2" htmlFor="role-desc">
          <input
            id="role-desc"
            className="input"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </Field>

        <Field label="Orden de visualización" htmlFor="role-order">
          <input
            id="role-order"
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
