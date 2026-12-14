import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { Checkbox, EmptyState } from '../../../shared/components/Common'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll, getById, overwriteDoc } from '../../../shared/services/firestoreService'
import { byOrder } from '../../../shared/utils/format'

const MODULE_KEY = 'permissions'

/**
 * Asignación de permisos por rol (requerimiento 4.2).
 * Muestra todos los menús y submenús disponibles organizados jerárquicamente
 * y, debajo de cada submenú, sus funcionalidades con checkboxes.
 */
export default function PermissionsScreen() {
  const { envId } = useEnvironment()
  const { can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [roles, setRoles] = useState([])
  const [selectedRole, setSelectedRole] = useState('')
  const [menus, setMenus] = useState([])
  const [submenus, setSubmenus] = useState([])
  const [features, setFeatures] = useState([])
  const [allowed, setAllowed] = useState(new Set()) // featureIds permitidos (borrador)
  const [original, setOriginal] = useState(new Set())
  const [loadingTree, setLoadingTree] = useState(false)
  const [saving, setSaving] = useState(false)

  // Carga inicial de roles + estructura de navegación
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [r, m, s, f] = await Promise.all([
          listAll(envId, 'roles'),
          listAll(envId, 'menus'),
          listAll(envId, 'submenus'),
          listAll(envId, 'features'),
        ])
        if (cancelled) return
        const activeRoles = r.filter((x) => !x.deleted).sort(byOrder)
        setRoles(activeRoles)
        setMenus(m.filter((x) => !x.deleted).sort(byOrder))
        setSubmenus(s.filter((x) => !x.deleted).sort(byOrder))
        setFeatures(f.filter((x) => !x.deleted).sort(byOrder))
        if (activeRoles.length > 0) setSelectedRole((prev) => prev || activeRoles[0].id)
      } catch {
        toast.error('No se pudo cargar la configuración de permisos.')
      }
    }
    load()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId])

  // Al cambiar de rol: cargar sus permisos actuales
  useEffect(() => {
    if (!selectedRole) return
    let cancelled = false
    setLoadingTree(true)
    getById(envId, 'permissions', selectedRole)
      .then((perm) => {
        if (cancelled) return
        const set = new Set(perm?.featureIds || [])
        setAllowed(set)
        setOriginal(set)
      })
      .catch(() => toast.error('No se pudieron cargar los permisos del rol.'))
      .finally(() => setLoadingTree(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRole, envId])

  const role = roles.find((r) => r.id === selectedRole)
  const isSuperAdminRole = role?.code === 'SUPERADMIN'

  const tree = useMemo(
    () =>
      menus
        .map((menu) => ({
          ...menu,
          subs: submenus
            .filter((s) => s.menuId === menu.id)
            .map((s) => ({ ...s, feats: features.filter((f) => f.submenuId === s.id) })),
        }))
        .filter((m) => m.subs.length > 0),
    [menus, submenus, features]
  )

  const dirty = useMemo(() => {
    if (allowed.size !== original.size) return true
    for (const id of allowed) if (!original.has(id)) return true
    return false
  }, [allowed, original])

  const toggleFeature = (featureId, checked) => {
    setAllowed((prev) => {
      const next = new Set(prev)
      if (checked) next.add(featureId)
      else next.delete(featureId)
      return next
    })
  }

  const toggleSubmenu = (sub, checked) => {
    setAllowed((prev) => {
      const next = new Set(prev)
      sub.feats.forEach((f) => (checked ? next.add(f.id) : next.delete(f.id)))
      return next
    })
  }

  const toggleMenu = (menu, checked) => {
    setAllowed((prev) => {
      const next = new Set(prev)
      menu.subs.forEach((s) => s.feats.forEach((f) => (checked ? next.add(f.id) : next.delete(f.id))))
      return next
    })
  }

  const save = async () => {
    const ok = await confirm({
      title: 'Confirmar modificación',
      message: `¿Está seguro de que desea guardar los permisos del rol "${role?.name}"?`,
      type: 'info',
      confirmText: 'Guardar cambios',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    setSaving(true)
    try {
      await overwriteDoc(envId, 'permissions', selectedRole, {
        roleId: selectedRole,
        featureIds: Array.from(allowed),
      })
      setOriginal(new Set(allowed))
      toast.success('Permisos guardados correctamente.')
    } catch {
      toast.error('No se pudieron guardar los permisos.')
    } finally {
      setSaving(false)
    }
  }

  if (!can(MODULE_KEY, 'view')) return null

  return (
    <div>
      <PageHeader
        icon="key"
        title="Permisos"
        description="Selecciona un rol y marca las funcionalidades que tendrá disponibles en cada submenú."
        actions={
          can(MODULE_KEY, 'edit') && dirty ? (
            <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
              {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar cambios
            </button>
          ) : null
        }
      />

      <div className="toolbar">
        <select
          className="select"
          value={selectedRole}
          onChange={(e) => setSelectedRole(e.target.value)}
          aria-label="Seleccionar rol"
          style={{ minWidth: 280 }}
        >
          {roles.length === 0 ? <option value="">Sin roles disponibles</option> : null}
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({r.code})
            </option>
          ))}
        </select>
        {dirty ? (
          <span className="badge badge-warning">
            <span className="dot" /> Cambios sin guardar
          </span>
        ) : null}
      </div>

      {isSuperAdminRole ? (
        <div className="alert alert-info mb-3">
          <Icon name="sparkles" size={16} />
          <span>
            El rol <strong>Superadministrador</strong> tiene acceso total al sistema por diseño: sus permisos no
            necesitan marcarse uno por uno.
          </span>
        </div>
      ) : null}

      {loadingTree ? (
        <div className="table-wrap">
          <TableLoading rows={6} />
        </div>
      ) : roles.length === 0 ? (
 <div className="card"><EmptyState icon="shield" title="Sin roles" description="Primero crea roles en el módulo Roles." /></div>
      ) : (
        tree.map((menu) => (
          <div className="perm-block" key={menu.id}>
            <div className="perm-menu">
              <span className="pm-icon">
                <Icon name={menu.icon || 'circle'} size={16} />
              </span>
              <span className="pm-name">{menu.name}</span>
              <span className="list-count">Menú</span>
            </div>
            {menu.subs.map((sub) => {
              const checkedCount = sub.feats.filter((f) => allowed.has(f.id)).length
              const all = sub.feats.length > 0 && checkedCount === sub.feats.length
              const some = checkedCount > 0 && !all
              return (
                <div className="perm-sub" key={sub.id}>
                  <span className="ps-icon">
                    <Icon name={sub.icon || 'circle'} size={15} />
                  </span>
                  <span>
                    <span className="ps-name">{sub.name}</span>
                    <span className="ps-path">{sub.path}</span>
                  </span>
                  <span className="perm-features">
                    {sub.feats.length === 0 ? (
                      <span className="list-count">Sin funcionalidades configuradas</span>
                    ) : (
                      <>
                        <Checkbox
                          label="Todo"
                          checked={all}
                          indeterminate={some}
                          onChange={(v) => toggleSubmenu(sub, v)}
                          disabled={!can(MODULE_KEY, 'edit')}
                        />
                        {sub.feats.map((f) => (
                          <Checkbox
                            key={f.id}
                            label={f.name}
                            checked={allowed.has(f.id)}
                            onChange={(v) => toggleFeature(f.id, v)}
                            disabled={!can(MODULE_KEY, 'edit')}
                          />
                        ))}
                      </>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        ))
      )}

      {roles.length > 0 && can(MODULE_KEY, 'edit') ? (
        <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !dirty}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar cambios
          </button>
        </div>
      ) : null}
    </div>
  )
}
