import { Icon, ICON_NAMES } from './Icon'

/**
 * Selector visual de iconos para menús y submenús.
 * El nombre seleccionado se guarda en Firestore (columna `icon`).
 */
export function IconPicker({ value, onChange }) {
  return (
    <div className="icon-picker">
      <div className="flex" style={{ gap: 10 }}>
        <span className="icon-preview">
          <Icon name={value || 'circle'} size={20} />
        </span>
        <input
          className="input"
          placeholder="Nombre del icono (selecciónalo abajo)"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      <div className="ip-grid">
        {ICON_NAMES.map((name) => (
          <button
            key={name}
            type="button"
            className={`ip-item ${value === name ? 'active' : ''}`}
            title={name}
            aria-label={`Icono ${name}`}
            onClick={() => onChange(name)}
          >
            <Icon name={name} size={19} />
          </button>
        ))}
      </div>
    </div>
  )
}
