import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { Checkbox, EmptyState, Field } from '../../../shared/components/Common'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  getLocationPermission,
  saveLocationPermission,
  removeLocationPermission,
} from '../../../shared/services/organizationService'
import { byOrder } from '../../../shared/utils/format'

/**
 * Roles y permisos con alcance de ubicación (sucursal o almacén) — req. 9.5.
 *
 * CONTRATO (la invocan BranchesScreen y WarehousesScreen):
 *   { locationType: 'branch' | 'warehouse',
 *     location: { id, name, code, companyId, ... },
 *     onBack: () => void }
 *
 * Reglas implementadas (req. 9.5):
 * - Muestra la matriz de permisos: si la ubicación tiene un override exclusivo
 *   se muestran esos permisos; si no, los permisos BASE del rol.
 * - Guardar crea/reemplaza la configuración exclusiva de la ubicación.
 * - Restaurar elimina el override: la ubicación vuelve a los permisos base.
 * - Los cambios afectan únicamente al alcance configurado y no a otras
 *   sucursales (ni almacenes ni el resto de la empresa).
 */
export default function LocationPermissionsScreen({ locationType, location, onBack }) {
  const { envId } = useEnvironment()
  const { can, roles, catalog } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const MODULE_KEY = locationType === 'branch' ? 'branches' : 'warehouses'

  // Roles activos del catálogo (habilitados y no eliminados)
  const activeRoles = useMemo(
    () => roles.filter((r) => !r.deleted && r.enabled !== false).sort(byOrder),
    [roles]
  )

  const [roleId, setRoleId] = useState('') // por defecto: el primer rol
  const [override, setOverride] = useState(null) // permiso exclusivo de la ubicación (o null)
  const [checkedIds, setCheckedIds] = useState(() => new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const role = activeRoles.find((r) => r.id === roleId) || null
  const canAssign = can(MODULE_KEY, 'assign_roles')

  // Rol seleccionado por defecto: el primero del catálogo
  useEffect(() => {
    if (!roleId && activeRoles.length > 0) setRoleId(activeRoles[0].id)
  }, [roleId, activeRoles])

  /**
   * Carga la configuración del rol para esta ubicación: el override exclusivo
   * (locationPermissions) o, en su defecto, los permisos BASE del rol.
   */
  const loadOverride = async (roleObj) => {
    if (!roleObj) {
      setOverride(null)
      setCheckedIds(new Set())
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const perm = await getLocationPermission(envId, locationType, location.id, roleObj.code)
      setOverride(perm || null)
      const base = perm?.featureIds || catalog?.rolePermissions?.[roleObj.id] || []
      setCheckedIds(new Set(base))
    } catch {
      setOverride(null)
      setCheckedIds(new Set(catalog?.rolePermissions?.[roleObj.id] || []))
      toast.error('No se pudo cargar la configuración de permisos de la ubicación.')
    } finally {
      setLoading(false)
    }
  }

  // Al cambiar de rol (o de ubicación/entorno) se recarga la configuración
  useEffect(() => {
    loadOverride(role)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, locationType, location?.id, role?.id])

  /**
   * Matriz de permisos: filas = submenús del catálogo con al menos una
   * funcionalidad; columnas = un código de funcionalidad distinto en orden
   * de aparición (view, create, edit, toggle_status, delete, assign_users…).
   */
  const matrix = useMemo(() => {
    const submenus = (catalog?.submenus || []).filter((s) => !s.deleted)
    const features = (catalog?.features || []).filter((f) => !f.deleted)
    const rows = submenus
      .map((s) => ({
        submenu: s,
        feats: features.filter((f) => f.submenuId === s.id).sort(byOrder),
      }))
      .filter((r) => r.feats.length > 0)
      .sort((a, b) => byOrder(a.submenu, b.submenu))
    // Cabecera de cada columna: nombre corto de la funcionalidad (f.name)
    const codeNames = new Map()
    for (const row of rows) {
      for (const f of row.feats) {
        if (!codeNames.has(f.code)) codeNames.set(f.code, f.name || f.code)
      }
    }
    return { rows, columns: Array.from(codeNames.entries()) }
  }, [catalog])

  const toggleFeature = (featureId, checked) => {
    setCheckedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(featureId)
      else next.delete(featureId)
      return next
    })
  }

  /** Alterna todas las funcionalidades habilitadas de la fila (submenú) */
  const toggleRow = (row, checked) => {
    const ids = row.feats.filter((f) => f.enabled !== false).map((f) => f.id)
    setCheckedIds((prev) => {
      const next = new Set(prev)
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)))
      return next
    })
  }

  /** Guarda el override exclusivo de la ubicación para el rol (req. 9.5) */
  const save = async () => {
    if (!role) return
    const ok = await confirm({
      title: 'Guardar permisos de la ubicación',
      message: `¿Está seguro de que desea guardar los permisos del rol "${role.name}" con alcance exclusivo a "${location.name}"? Esta configuración no afectará a otras sucursales ni almacenes.`,
      type: 'info',
      confirmText: 'Guardar permisos',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setSaving(true)
    try {
      await saveLocationPermission(envId, {
        locationType,
        locationId: location.id,
        companyId: location.companyId,
        roleId: role.id,
        roleCode: role.code,
        featureIds: Array.from(checkedIds),
      })
      toast.success('Permisos exclusivos de la ubicación guardados.')
      await loadOverride(role)
    } catch (e) {
      toast.error(e?.message || 'No se pudieron guardar los permisos.')
    } finally {
      setSaving(false)
    }
  }

  /** Elimina el override: la ubicación vuelve a los permisos base del rol */
  const restore = async () => {
    if (!role) return
    const ok = await confirm({
      title: 'Restaurar permisos base',
      message: `¿Está seguro de que desea eliminar la configuración exclusiva del rol "${role.name}" en "${location.name}"? La ubicación volverá a usar los permisos base del rol.`,
      type: 'warning',
      confirmText: 'Restaurar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setSaving(true)
    try {
      await removeLocationPermission(envId, locationType, location.id, role.code)
      toast.info('La ubicación volverá a usar los permisos base del rol.')
      await loadOverride(role)
    } catch (e) {
      toast.error(e?.message || 'No se pudo restaurar la configuración.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        icon="key"
        title={`Roles y permisos · ${location.name}`}
        description="Permisos de los roles con alcance exclusivo a esta ubicación."
        actions={
          onBack ? (
            <button type="button" className="btn btn-outline" onClick={onBack}>
              <Icon name="arrow-left" size={16} /> Volver
            </button>
          ) : null
        }
      />

      {/* Alcance de la configuración (req. 9.5) */}
      <div className="perm-note">
        <Icon name="shield-check" size={16} />
        <span>
          Los cambios deben afectar únicamente al alcance configurado y no a otras sucursales: solo
          modifican esta ubicación ({location.code}) y no al resto de la empresa.
        </span>
      </div>

      <div className="toolbar">
        <Field label="Rol" htmlFor="loc-perm-role">
          <select
            id="loc-perm-role"
            className="select"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            aria-label="Seleccionar rol"
            style={{ minWidth: 280 }}
            disabled={loading || activeRoles.length === 0}
          >
            {activeRoles.length === 0 ? <option value="">Sin roles disponibles</option> : null}
            {activeRoles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.code})
              </option>
            ))}
          </select>
        </Field>
        {loading ? null : override ? (
          <span className="badge badge-warning">
            <span className="dot" /> Configuración exclusiva
          </span>
        ) : (
          <span className="badge badge-muted">
            <span className="dot" /> Permisos base
          </span>
        )}
      </div>

      {/* Nota de estado: override vs. permisos base */}
      {override ? (
        <div className="alert alert-warning mb-4">
          <Icon name="alert" size={16} />
          <span>
            Esta ubicación usa permisos exclusivos. Los cambios no afectan a otras sucursales ni
            almacenes.
          </span>
        </div>
      ) : (
        <div className="alert alert-info mb-4">
          <Icon name="info" size={16} />
          <span>
            Mostrando los permisos BASE del rol. Al guardar, se creará una configuración exclusiva
            para esta ubicación.
          </span>
        </div>
      )}

      {loading ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <TableLoading rows={6} />
          </div>
        </div>
      ) : activeRoles.length === 0 ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <EmptyState
              icon="shield"
              title="Sin roles"
              description="No hay roles habilitados en el sistema para configurar."
            />
          </div>
        </div>
      ) : (
        <div className="perm-matrix">
          <table>
            <thead>
              <tr>
                <th>Submenú</th>
                {matrix.columns.map(([code, name]) => (
                  <th key={code} title={code}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row) => {
                // El «Todo» de la fila solo considera funcionalidades habilitadas
                const enabledFeats = row.feats.filter((f) => f.enabled !== false)
                const checkedCount = enabledFeats.filter((f) => checkedIds.has(f.id)).length
                const all = enabledFeats.length > 0 && checkedCount === enabledFeats.length
                const some = checkedCount > 0 && !all
                return (
                  <tr key={row.submenu.id}>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span>{row.submenu.name}</span>
                        <Checkbox
                          label="Todo"
                          checked={all}
                          indeterminate={some}
                          onChange={(v) => toggleRow(row, v)}
                          disabled={!canAssign || enabledFeats.length === 0}
                        />
                      </div>
                    </td>
                    {matrix.columns.map(([code]) => {
                      const feat = row.feats.find((f) => f.code === code)
                      return (
                        <td key={code} title={feat ? `${row.submenu.name} · ${feat.name}` : undefined}>
                          {feat ? (
                            <Checkbox
                              checked={checkedIds.has(feat.id)}
                              onChange={(v) => toggleFeature(feat.id, v)}
                              disabled={!canAssign || feat.enabled === false}
                            />
                          ) : null}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Botonera (estilo modal-footer) */}
      <div className="modal-footer" style={{ padding: 0, marginTop: 16 }}>
        <button type="button" className="btn btn-outline" onClick={onBack} disabled={saving}>
          Cancelar
        </button>
        {override && canAssign ? (
          <button type="button" className="btn btn-outline" onClick={restore} disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="refresh" size={16} />} Restaurar permisos base
          </button>
        ) : null}
        {canAssign ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={save}
            disabled={saving || loading || !role}
          >
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar permisos
          </button>
        ) : null}
      </div>
    </div>
  )
}
