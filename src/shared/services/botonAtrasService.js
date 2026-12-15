// ============================================================================
// BOTÓN ATRÁS EN ANDROID — CLASE NUEVA (MainActivity pregunta ANTES de salir)
// ============================================================================
// Requerimiento del usuario: "cuando voy atrás en celular este se sale nomas
// de la aplicación y debería ir al activity anterior o presionar 2 veces
// seguidas para salir de la aplicación".
//
// Cómo funciona:
// - MainActivity.java (Android) llama a window.__manejarBotonAtras() ANTES de
//   cerrar la aplicación. Esta clase decide qué hacer, en este orden:
//     1. Si hay un MODAL abierto (ventana, confirmación…) → lo cierra.
//     2. Si hay un panel desplegable abierto (dropdown, campana de
//        notificaciones, menú de usuario) → lo cierra (simula Escape).
//     3. Si el menú lateral (drawer) está abierto → lo cierra.
//     4. Si hay pantallas anteriores → VUELVE a la pantalla anterior.
//     5. Si está en la pantalla inicial → responde 'no' y MainActivity exige
//        presionar ATRÁS DOS VECES seguidas para salir (con aviso en pantalla).
// - El stack de modales también corrige Escape en modales apilados: solo se
//   cierra el modal superior (ej. una confirmación sobre una ventana grande).
// - En el navegador de escritorio la función existe pero nadie la invoca:
//   no interfiere en nada.
// ============================================================================

// ---------------------------------------------------------------------------
// PILA DE MODALES (el último abierto está arriba)
// ---------------------------------------------------------------------------
const pilaModales = []
let secuenciaModal = 0

/** Registra un modal abierto; devuelve su identificador en la pila */
export function registrarModalAbierto(onClose) {
  secuenciaModal += 1
  const id = secuenciaModal
  pilaModales.push({ id, close: onClose })
  return id
}

/** Quita un modal de la pila (al cerrarse o desmontarse) */
export function desregistrarModalAbierto(id) {
  const indice = pilaModales.findIndex((m) => m.id === id)
  if (indice >= 0) pilaModales.splice(indice, 1)
}

/** true solo si este modal es el más reciente (el que debe cerrar Escape) */
export function esModalSuperior(id) {
  return pilaModales.length > 0 && pilaModales[pilaModales.length - 1].id === id
}

/** Cierra el modal más reciente. Devuelve true si había uno */
function cerrarModalSuperior() {
  const superior = pilaModales.pop()
  if (!superior) return false
  try {
    superior.close?.()
  } catch {
    /* el modal ya no existe: no afecta al botón atrás */
  }
  return true
}

// ---------------------------------------------------------------------------
// MANEJADOR DEL BOTÓN ATRÁS (lo invoca MainActivity.java)
// ---------------------------------------------------------------------------

/** Paneles desplegables que se cierran con Escape (Dropdown, Campana, UserMenu) */
function hayPanelesAbiertos() {
  try {
    return Boolean(document.querySelector('.dropdown-menu, .campana-panel, .umenu-panel'))
  } catch {
    return false
  }
}

function cerrarPanelesAbiertos() {
  try {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  } catch {
    /* sin DOM (no debería pasar en la app) */
  }
}

function hayDrawerLateralAbierto() {
  try {
    return Boolean(document.querySelector('.sidebar-backdrop'))
  } catch {
    return false
  }
}

/**
 * Decide qué hace el botón atrás. Devuelve true si la web lo manejó
 * (cerrar modal/panel/drawer o volver atrás) y false si la pantalla ya es
 * la inicial (Android pedirá la segunda presión para salir).
 */
function manejarBotonAtras() {
  if (typeof document === 'undefined') return false

  // 1) Modal abierto → cerrarlo (de adentro hacia afuera)
  if (pilaModales.length > 0 && cerrarModalSuperior()) return true

  // 2) Panel desplegable abierto (dropdown / campana / menú de usuario)
  if (hayPanelesAbiertos()) {
    cerrarPanelesAbiertos()
    return true
  }

  // 3) Drawer lateral del móvil abierto → cerrarlo
  if (hayDrawerLateralAbierto()) {
    try {
      document.querySelector('.sidebar-backdrop')?.click()
    } catch {
      /* no pudo hacer clic: continuar */
    }
    return true
  }

  // 4) Hay pantallas anteriores → volver (React Router escucha el historial)
  try {
    const indice = Number(window.history?.state?.idx ?? 0)
    if (indice > 0) {
      window.history.back()
      return true
    }
  } catch {
    /* historial no disponible: tratar como pantalla inicial */
  }

  // 5) Pantalla inicial → MainActivity pide la segunda presión para salir
  return false
}

// ---------------------------------------------------------------------------
// INICIALIZACIÓN (se llama una sola vez desde main.jsx)
// ---------------------------------------------------------------------------
let iniciado = false

export function iniciarBotonAtras() {
  if (iniciado || typeof window === 'undefined') return
  iniciado = true
  try {
    // MainActivity.java consulta esta función antes de salir de la app
    window.__manejarBotonAtras = manejarBotonAtras
  } catch {
    /* entornos sin window: nada que hacer */
  }
}
