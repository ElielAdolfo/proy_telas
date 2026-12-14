// Validaciones de formularios (compartidas por login, registro, etc.)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,20}$/

export function validateEmail(email) {
  if (!email || !email.trim()) return 'El correo electrónico es obligatorio.'
  if (!EMAIL_RE.test(email.trim())) return 'Ingrese un correo electrónico válido.'
  return null
}

export function validateUsername(username) {
  if (!username || !username.trim()) return 'El nombre de usuario es obligatorio.'
  if (!USERNAME_RE.test(username.trim()))
    return 'El nombre de usuario debe tener de 3 a 20 caracteres (letras, números, punto, guion).'
  return null
}

/**
 * Requisitos mínimos de seguridad para registros nuevos (requerimiento 4):
 * mínimo 8 caracteres, al menos una letra y un número.
 * (La contraseña 123456 existe solo en las cuentas DEMO de HELP.)
 */
export function validatePassword(password) {
  if (!password) return 'La contraseña es obligatoria.'
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.'
  if (!/[a-zA-Z]/.test(password)) return 'La contraseña debe incluir al menos una letra.'
  if (!/[0-9]/.test(password)) return 'La contraseña debe incluir al menos un número.'
  return null
}

export function validateFullName(name) {
  if (!name || !name.trim()) return 'El nombre completo es obligatorio.'
  if (name.trim().length < 3) return 'Ingrese el nombre completo.'
  return null
}

export function validateConfirmation(password, confirmation) {
  if (password !== confirmation) return 'Las contraseñas no coinciden.'
  return null
}
