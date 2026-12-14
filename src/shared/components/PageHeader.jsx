import { Icon } from './Icon'
import { useAuth } from '../contexts/AuthContext'

/**
 * Encabezado estándar de página de módulo.
 * Debajo del título/descripción muestra el INDICADOR DE CONTEXTO de trabajo
 * (§2.4): "Sucursal: {nombre} · Rol: {rol}" cuando existen. Al usar useAuth
 * internamente, el indicador aparece en todas las pantallas automáticamente
 * (la empresa ya es visible en la cabecera global).
 */
export function PageHeader({ icon, title, description, actions }) {
  const { activeBranch, activeRoleRef } = useAuth()

  const chipParts = []
  if (activeBranch) chipParts.push(`Sucursal: ${activeBranch.name}`)
  if (activeRoleRef) chipParts.push(`Rol: ${activeRoleRef.label}`)
  const contextChip = chipParts.length > 0 ? chipParts.join(' · ') : null

  return (
    <div className="page-header">
      <div className="page-title">
        {icon ? (
          <span className="page-icon">
            <Icon name={icon} size={22} />
          </span>
        ) : null}
        <div>
          <h1>{title}</h1>
          {description ? <p className="page-desc">{description}</p> : null}
          {contextChip ? (
            <span className="ctx-chip" title={contextChip}>
              <Icon name="layers" size={12} className="ctx-chip-icon" />
              <span className="ctx-chip-text">{contextChip}</span>
            </span>
          ) : null}
        </div>
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  )
}

/** Esqueleto de carga de tabla */
export function TableLoading({ rows = 5 }) {
  return (
    <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="skeleton"
          style={{ height: 18, width: `${88 - i * 9}%` }}
        />
      ))}
    </div>
  )
}
