// Traducción de códigos de error de Firebase a mensajes claros en español,
// sin revelar información sensible (requerimiento 3.3).

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Credenciales incorrectas. Verifique su usuario/correo y contraseña.',
  'auth/invalid-login-credentials': 'Credenciales incorrectas. Verifique su usuario/correo y contraseña.',
  'auth/user-not-found': 'Credenciales incorrectas. Verifique su usuario/correo y contraseña.',
  'auth/wrong-password': 'Credenciales incorrectas. Verifique su usuario/correo y contraseña.',
  'auth/invalid-email': 'El correo electrónico no tiene un formato válido.',
  'auth/user-disabled': 'Su cuenta está deshabilitada. Contacte al administrador.',
  'auth/email-already-in-use': 'El correo electrónico ya se encuentra registrado.',
  'auth/weak-password': 'La contraseña no cumple con los requisitos mínimos de seguridad.',
  'auth/too-many-requests': 'Se detectaron demasiados intentos. Inténtelo nuevamente más tarde.',
  'auth/network-request-fired': 'Error de conexión. Verifique su red e inténtelo de nuevo.',
  'auth/network-request-failed': 'Error de conexión. Verifique su red e inténtelo de nuevo.',
  'auth/operation-not-allowed': 'Operación no permitida. Contacte al administrador.',
  'auth/popup-closed-by-user': 'Operación cancelada.',
}

/** Códigos de negocio propios del sistema */
const APP_ERRORS = {
  INVALID_CREDENTIALS: 'Credenciales incorrectas. Verifique su usuario/correo y contraseña.',
  USERNAME_TAKEN: 'El nombre de usuario ya se encuentra registrado en este entorno.',
  NO_ENV_ACCESS: 'No tiene autorización para ingresar al entorno seleccionado.',
  USER_DISABLED: 'Su cuenta se encuentra deshabilitada en este entorno. Contacte al administrador.',
  ROLE_UNAVAILABLE: 'Su rol no se encuentra disponible. Contacte al administrador.',
  PASSWORDS_DONT_MATCH: 'Las contraseñas no coinciden.',
  SESSION_ERROR: 'No se pudo completar el inicio de sesión. Inténtelo nuevamente.',
  FIREBASE_NOT_CONFIGURED: 'Falta la configuración de Firebase (revise el archivo .env).',
}

export function friendlyError(codeOrError) {
  if (!codeOrError) return 'Ocurrió un error inesperado. Inténtelo nuevamente.'
  const code = typeof codeOrError === 'string' ? codeOrError : codeOrError.code || ''
  return (
    APP_ERRORS[code] ||
    AUTH_ERRORS[code] ||
    (typeof codeOrError === 'string' && codeOrError) ||
    'Ocurrió un error inesperado. Inténtelo nuevamente.'
  )
}
