// ============================================================================
// NAVEGACIÓN DESDE NOTIFICACIONES — CLASE NUEVA (no modifica servicios previos)
// ============================================================================
// Requerimiento del usuario:
//   "cuando presione esa notificación debe de ir a esa solicitud de traspaso,
//    y si lo marca como leído ya no debe de poder ver esa notificación, y
//    esto es por usuario".
//
// Esta clase traduce una notificación (referenciaTipo + referenciaId) a una
// RUTA de la app. La campana (CampanaNotificaciones.jsx) la usa al hacer clic:
//   1. Marca la notificación como leída PARA ESE USUARIO (leidoPor.uid en
//      Firestore, ya existente) → deja de verse en su campana.
//   2. Navega a la pantalla del traspaso con ?traspaso=<id>; la pantalla de
//      Traspasos abre directamente el detalle de esa solicitud.
//
// La ruta del módulo se resuelve con los SUBMENÚS configurados en la base de
// datos (key `ventas_traspasos`), así se respeta el menú personalizado de cada
// empresa; si no estuviera configurado se usa la ruta estándar.
// ============================================================================

/** Identificador interno del submenú de traspasos (registry de módulos) */
const KEY_TRASPASOS = 'ventas_traspasos'

/** Ruta estándar por si el submenú no está configurado en la base */
const RUTA_TRASPASOS_POR_DEFECTO = '/ventas/traspasos'

/** Busca la ruta configurada de un submenú por su key */
function rutaDeSubmenu(allSubmenus, key) {
  const lista = Array.isArray(allSubmenus) ? allSubmenus : []
  const sub = lista.find(
    (s) => s && s.path && String(s.key || '') === String(key)
  )
  return sub?.path || null
}

/**
 * Devuelve el destino de una notificación:
 *   { moduloKey, path }  → navegar a `path` (el módulo es `moduloKey`)
 *   null                 → notificación sin destino (solo se marca leída)
 *
 * Nunca lanza.
 */
export function resolverUrlNotificacion(allSubmenus, notificacion) {
  try {
    if (!notificacion) return null

    const tipo = String(notificacion.referenciaTipo || '')
    const refId = notificacion.referenciaId
    if (!refId) return null

    if (tipo === 'traspaso') {
      const ruta = rutaDeSubmenu(allSubmenus, KEY_TRASPASOS) || RUTA_TRASPASOS_POR_DEFECTO
      return {
        moduloKey: KEY_TRASPASOS,
        path: `${ruta}?traspaso=${encodeURIComponent(String(refId))}`,
      }
    }

    // Otros tipos futuros: agregar aquí su mapeo
    return null
  } catch {
    return null
  }
}

export default resolverUrlNotificacion
