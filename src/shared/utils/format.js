/** Formatea un Timestamp/Date/ISO de Firestore a fecha legible */
export function formatDate(value) {
  if (!value) return '—'
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleDateString('es-BO', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return '—'
  }
}

/** Fecha y hora legibles (p. ej. "12 mar 2025, 14:05") */
export function formatDateTime(value) {
  if (!value) return '—'
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleString('es-BO', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

/** Fecha relativa compacta: "hace 2 días", "hace 3 h", "hace instantes" */
export function timeAgo(value) {
  if (!value) return '—'
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value)
    const diff = Date.now() - date.getTime()
    if (Number.isNaN(diff)) return '—'
    const min = Math.floor(diff / 60000)
    if (min < 1) return 'hace instantes'
    if (min < 60) return `hace ${min} min`
    const h = Math.floor(min / 60)
    if (h < 24) return `hace ${h} h`
    const d = Math.floor(h / 24)
    if (d < 30) return `hace ${d} día${d === 1 ? '' : 's'}`
    return formatDate(date)
  } catch {
    return '—'
  }
}

/** Valor de input[type=date] (yyyy-mm-dd) desde un Timestamp/Date/ISO */
export function toDateInputValue(value) {
  if (!value) return ''
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value)
    if (Number.isNaN(date.getTime())) return ''
    const pad = (n) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  } catch {
    return ''
  }
}

/** Iniciales para el avatar (p. ej. "María Pérez" -> "MP") */
export function initials(fullName) {
  if (!fullName) return '?'
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('')
}

/** Genera un identificador (key) a partir de un nombre */
export function slugify(text) {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

/** Ordena una lista por el campo "order" ascendente y luego por nombre */
export function byOrder(a, b) {
  const oa = typeof a.order === 'number' ? a.order : 999
  const ob = typeof b.order === 'number' ? b.order : 999
  if (oa !== ob) return oa - ob
  return String(a.name || '').localeCompare(String(b.name || ''), 'es')
}
