// ============================================================================
// BOTÓN ATRÁS GLOBAL PARA ANDROID (CAPACITOR 8 + REACT ROUTER 6)
// ============================================================================

import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

// Pila compartida para modales y visor PDF. El último registrado es el superior.
const pilaModales = []
let secuenciaModal = 0
let iniciado = false
let ultimaPresionAtras = 0

export function registrarModalAbierto(onClose) {
  const id = ++secuenciaModal
  pilaModales.push({ id, close: onClose })
  return id
}

export function desregistrarModalAbierto(id) {
  const index = pilaModales.findIndex((item) => item.id === id)
  if (index >= 0) pilaModales.splice(index, 1)
}

export function esModalSuperior(id) {
  return pilaModales.length > 0 &&
    pilaModales[pilaModales.length - 1].id === id
}

function cerrarModalSuperior() {
  const modal = pilaModales.pop()
  if (!modal) return false
  try {
    modal.close?.()
  } catch (error) {
    console.warn('No se pudo cerrar el elemento superior:', error)
  }
  return true
}

function hayPanelesAbiertos() {
  return Boolean(document.querySelector(
    '.dropdown-menu, .campana-panel, .umenu-panel'
  ))
}

function cerrarPanelesAbiertos() {
  document.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
  }))
}

function hayDrawerAbierto() {
  return Boolean(document.querySelector('.sidebar-backdrop'))
}

function cerrarDrawer() {
  document.querySelector('.sidebar-backdrop')?.click()
}

function obtenerIndiceHistorial() {
  const idx = window.history?.state?.idx
  return Number.isInteger(idx) ? idx : 0
}

function mostrarAvisoSalida() {
  window.dispatchEvent(new CustomEvent('app:back-exit-warning'))
}

function manejarBotonAtras() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return
  }

  // 1. Modal o visor PDF superior.
  if (pilaModales.length > 0) {
    cerrarModalSuperior()
    return
  }

  // 2. Dropdown, campana o menú de usuario.
  if (hayPanelesAbiertos()) {
    cerrarPanelesAbiertos()
    return
  }

  // 3. Menú lateral móvil.
  if (hayDrawerAbierto()) {
    cerrarDrawer()
    return
  }

  // 4. Navegación hacia la pantalla anterior.
  const idx = obtenerIndiceHistorial()
  if (idx > 0) {
    ultimaPresionAtras = 0
    window.history.back()
    return
  }

  // Si Android abrió directamente una ruta interna (idx 0), volver al inicio
  // en lugar de cerrar la aplicación.
  if (window.location.pathname !== '/') {
    ultimaPresionAtras = 0
    window.location.replace('/')
    return
  }

  // 5. En el inicio: doble pulsación para salir.
  const ahora = Date.now()
  if (ahora - ultimaPresionAtras <= 2000) {
    ultimaPresionAtras = 0
    App.exitApp()
    return
  }

  ultimaPresionAtras = ahora
  mostrarAvisoSalida()
}

/**
 * Instala el listener nativo una sola vez.
 * Capacitor entrega aquí el evento del botón físico/gesto Atrás.
 */
export async function iniciarBotonAtras() {
  if (iniciado || !Capacitor.isNativePlatform()) return
  iniciado = true

  try {
    await App.addListener('backButton', () => {
      manejarBotonAtras()
    })
  } catch (error) {
    iniciado = false
    console.error('No se pudo instalar el botón Atrás:', error)
  }
}
