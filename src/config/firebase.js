// ============================================================================
// CONFIGURACIÓN DE FIREBASE POR ENTORNO
// ============================================================================
// - HELP usa las variables VITE_FB_* (proyecto principal).
// - PROD usa las variables VITE_FB_PROD_* si existen; si no, comparte el
//   proyecto principal (la separación se garantiza por rutas de Firestore:
//   environments/help/** vs environments/prod/** y por las Security Rules).
// - Con VITE_USE_EMULATORS=true se conecta a los emuladores locales
//   (firebase emulators:start) sin tocar ningún proyecto real.
// ============================================================================

import { initializeApp, getApps } from 'firebase/app'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import {
  getFirestore,
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'

const USE_EMULATORS = import.meta.env.VITE_USE_EMULATORS === 'true'

function readVars(prefix) {
  const v = (key) => import.meta.env[`VITE_FB_${prefix}${key}`]
  return {
    apiKey: v('API_KEY'),
    authDomain: v('AUTH_DOMAIN'),
    projectId: v('PROJECT_ID'),
    storageBucket: v('STORAGE_BUCKET'),
    messagingSenderId: v('MESSAGING_SENDER_ID'),
    appId: v('APP_ID'),
  }
}

const MAIN_CONFIG = readVars('')
const PROD_CONFIG = readVars('PROD_')
const HAS_PROD_PROJECT = Boolean(PROD_CONFIG.apiKey && PROD_CONFIG.projectId)

/** true si el entorno PROD tiene su propio proyecto Firebase */
export function prodUsesSeparateProject() {
  return HAS_PROD_PROJECT
}

/** ¿Hay configuración suficiente para usar este entorno? */
export function isFirebaseConfigured(envId) {
  if (USE_EMULATORS) return true
  if (envId === 'prod' && HAS_PROD_PROJECT) return true
  return Boolean(MAIN_CONFIG.apiKey && MAIN_CONFIG.projectId)
}

function getConfigFor(envId) {
  if (envId === 'prod' && HAS_PROD_PROJECT) return PROD_CONFIG
  return MAIN_CONFIG
}

const appsByEnv = {}
const authEmulatorConnected = new Set()
const firestoreEmulatorConnected = new Set()

function getAppName(envId) {
  // HELP (y cualquier entorno sin proyecto propio) comparten "app-main".
  // PROD con proyecto separado tiene su propia app.
  return envId === 'prod' && HAS_PROD_PROJECT ? 'app-prod' : 'app-main'
}

export function getFirebaseApp(envId) {
  if (appsByEnv[envId]) return appsByEnv[envId]

  let config
  if (USE_EMULATORS) {
    config = {
      apiKey: 'demo-api-key',
      authDomain: 'demo.firebaseapp.com',
      projectId: MAIN_CONFIG.projectId || 'demo-sistema',
    }
  } else {
    config = getConfigFor(envId)
    if (!config.apiKey || !config.projectId) {
      throw new Error('FIREBASE_NOT_CONFIGURED')
    }
  }

  const name = getAppName(envId)
  const existing = getApps().find((a) => a.name === name)
  const app = existing || initializeApp(config, name)
  appsByEnv[envId] = app
  return app
}

export function getAuthInstance(envId) {
  const auth = getAuth(getFirebaseApp(envId))
  const key = getFirebaseApp(envId).name
  if (USE_EMULATORS && !authEmulatorConnected.has(key)) {
    authEmulatorConnected.add(key)
    try {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    } catch {
      /* ya conectada */
    }
  }
  return auth
}

/**
 * CACHE PERSISTENTE OFFLINE (CLASE NUEVA AQUÍ): Firestore guarda los datos en
 * IndexedDB del dispositivo. Así el Punto de Venta (y todo el sistema) puede
 * LEER los últimos datos SIN INTERNET y las escrituras se encolan y envían
 * solas al reconectar. Complementa la cola local de ventasOfflineService.
 */
const firestorePorApp = {}

function inicializarFirestoreOffline(app) {
  if (firestorePorApp[app.name]) return firestorePorApp[app.name]

  let db
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    })
  } catch {
    // Si IndexedDB no está disponible (contexto inseguro) o la instancia ya
    // existía con otra configuración, se usa Firestore normal.
    db = getFirestore(app)
  }

  firestorePorApp[app.name] = db
  return db
}

export function getDbInstance(envId) {
  const db = inicializarFirestoreOffline(getFirebaseApp(envId))
  if (USE_EMULATORS && !firestoreEmulatorConnected.has(envId)) {
    firestoreEmulatorConnected.add(envId)
    try {
      connectFirestoreEmulator(db, '127.0.0.1', 8080)
    } catch {
      /* ya conectado */
    }
  }
  return db
}

/**
 * Instancia de Auth SECUNDARIA (misma configuración, app distinta).
 * Se usa para que un Superadministrador pueda crear cuentas de otros
 * usuarios SIN cerrar su propia sesión: crear un usuario con
 * createUserWithEmailAndPassword en la instancia principal reemplazaría
 * la sesión actual por la del usuario nuevo.
 */
export function getSecondaryAuthInstance(envId) {
  const mainApp = getFirebaseApp(envId)
  const name = `${mainApp.name}-secondary`
  const existing = getApps().find((a) => a.name === name)
  const app = existing || initializeApp(mainApp.options, name)
  const auth = getAuth(app)
  if (USE_EMULATORS && !authEmulatorConnected.has(name)) {
    authEmulatorConnected.add(name)
    try {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    } catch {
      /* ya conectada */
    }
  }
  return auth
}
