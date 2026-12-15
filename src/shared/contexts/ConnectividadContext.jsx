// ============================================================================
// CONECTIVIDAD GLOBAL — CLASE NUEVA (detección de internet lento / sin red)
// ============================================================================
// Requerimiento del usuario: "en la parte de ventas si está muy lento el
// internet debería poder utilizarlo sin internet y cuando es así el fondo
// debería ponerse rojo". Ampliado a TODO el sistema: "todo el proyecto puede
// funcionar sin conexión y conexión lenta".
//
// Qué hace:
// 1. Detecta el estado de la red: 'online' | 'lento' | 'offline'.
//    - navigator.onLine false  → 'offline' (inmediato, evento del navegador)
//    - Sonda ligera cada 20 s a internet (generate_204):
//        · responde < 3 s   → 'online'
//        · responde >= 3 s  → 'lento'
//        · no responde      → 'lento' (el navegador aún cree que hay red)
// 2. Pinta el FONDO ROJO de toda la app cuando el modo es 'offline' o 'lento'
//    (clases CSS en <body>: sin-conexion / conexion-lenta, ver conectividad.css)
//    y muestra un banner inferior con lo pendiente de sincronizar.
// 3. SINCRONIZA al reconectar / abrir la app:
//    - la cola local de ventas (ventasOfflineService, Punto de Venta)
//    - la cola general de operaciones (sistemaOfflineService: traspasos,
//      y cualquier operación guardada sin conexión en el resto del sistema)
// 4. Las LECTURAS de todos los módulos funcionan sin conexión gracias al
//    cache persistente de Firestore (ver config/firebase.js).
// ============================================================================

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Icon } from '../components/Icon'
import { useEnvironment } from './EnvironmentContext'
import { useToast } from './ToastContext'
import {
  informarEstadoRed,
  sincronizarVentasPendientes,
  suscribirseCola,
  contarVentasPendientes,
} from '../services/ventas/ventasOfflineService'
import {
  sincronizarOperacionesPendientes,
  contarOperacionesPendientes,
  suscribirseColaGeneral,
} from '../services/sistemaOfflineService'

const ConnectividadContext = createContext(null)

const URL_PRUEBA = 'https://www.google.com/generate_204'
const INTERVALO_PRUEBA_MS = 20_000
const UMBRAL_LENTA_MS = 3_000
const TIEMPO_LIMITE_MS = 6_000

/** Sonda de red: mide si internet responde y con cuánta latencia */
async function probarRed() {
  const inicio = performance.now()
  try {
    const control = new AbortController()
    const temporizador = setTimeout(() => control.abort(), TIEMPO_LIMITE_MS)
    await fetch(`${URL_PRUEBA}?_=${Date.now()}`, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: control.signal,
    })
    clearTimeout(temporizador)
    return { ok: true, ms: Math.round(performance.now() - inicio) }
  } catch {
    return { ok: false, ms: Math.round(performance.now() - inicio) }
  }
}

export function ConnectividadProvider({ children }) {
  const { envId } = useEnvironment()
  const toast = useToast()

  const [estado, setEstado] = useState(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online'
  )
  const [pendientes, setPendientes] = useState(0) // ventas del Punto de Venta
  const [pendientesGeneral, setPendientesGeneral] = useState(0) // resto de operaciones
  const [sincronizando, setSincronizando] = useState(false)
  const estadoRef = useRef(estado)

  // ------------------------------------------------------------------
  // Sincronización de las colas locales (al reconectar / manual):
  // ventas del Punto de Venta + operaciones generales (traspasos, etc.)
  // ------------------------------------------------------------------
  const ejecutarSincronizacion = useCallback(
    async (silencioso = false) => {
      if (!envId) return
      setSincronizando(true)
      try {
        const res = await sincronizarVentasPendientes(envId, { silencioso: true })
        const resOps = await sincronizarOperacionesPendientes(envId, { silencioso: true })
        const sincronizadas = (res?.sincronizadas || 0) + (resOps?.sincronizadas || 0)
        const conError = (res?.conError || 0) + (resOps?.conError || 0)

        if (!silencioso || sincronizadas > 0 || conError > 0) {
          if (sincronizadas > 0) {
            toast.success(
              `Conexión restablecida: ${sincronizadas} operación(es) guardadas sin conexión fueron registradas correctamente.`
            )
          }
          if (conError > 0) {
            toast.error(
              `${conError} operación(es) sin conexión NO pudieron completarse (stock, estado o caja). Revise las listas pendientes del sistema.`
            )
          }
        }
      } finally {
        setSincronizando(false)
      }
    },
    [envId, toast]
  )

  // ------------------------------------------------------------------
  // Aplicar estado: clase CSS en <body> (fondo rojo) + servicio offline
  // ------------------------------------------------------------------
  const aplicarEstado = useCallback(
    (nuevo) => {
      const previo = estadoRef.current
      if (previo === nuevo) {
        // Igual estado: solo refrescar clase por si el body se recreó
        try {
          document.body.classList.toggle('sin-conexion', nuevo === 'offline')
          document.body.classList.toggle('conexion-lenta', nuevo === 'lento')
        } catch {
          /* no-DOM */
        }
        return
      }
      estadoRef.current = nuevo
      setEstado(nuevo)
      informarEstadoRed(nuevo)
      try {
        document.body.classList.toggle('sin-conexion', nuevo === 'offline')
        document.body.classList.toggle('conexion-lenta', nuevo === 'lento')
      } catch {
        /* no-DOM */
      }

      // Al recuperar la conexión: intentar enviar las ventas guardadas
      if (previo !== 'online' && nuevo === 'online') {
        ejecutarSincronizacion(true)
      }
    },
    [ejecutarSincronizacion]
  )

  // ------------------------------------------------------------------
  // Al montar: informar el estado inicial al servicio offline y pintar
  // las clases de body (p. ej. si la app abrió ya sin internet)
  // ------------------------------------------------------------------
  useEffect(() => {
    informarEstadoRed(estadoRef.current)
    try {
      document.body.classList.toggle('sin-conexion', estadoRef.current === 'offline')
      document.body.classList.toggle('conexion-lenta', estadoRef.current === 'lento')
    } catch {
      /* no-DOM */
    }
  }, [])

  // ------------------------------------------------------------------
  // Detección activa de la red (eventos del navegador + sonda periódica)
  // ------------------------------------------------------------------
  useEffect(() => {
    let activo = true

    const evaluar = async () => {
      if (!activo) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        aplicarEstado('offline')
        return
      }
      const res = await probarRed()
      if (!activo) return
      if (res.ok) {
        aplicarEstado(res.ms > UMBRAL_LENTA_MS ? 'lento' : 'online')
      } else {
        aplicarEstado('lento')
      }
    }

    evaluar()

    const intervalo = setInterval(evaluar, INTERVALO_PRUEBA_MS)
    const onOnline = () => evaluar()
    const onOffline = () => aplicarEstado('offline')
    const onVisible = () => {
      if (document.visibilityState === 'visible') evaluar()
    }

    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      activo = false
      clearInterval(intervalo)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
      try {
        document.body.classList.remove('sin-conexion', 'conexion-lenta')
      } catch {
        /* no-DOM */
      }
    }
  }, [aplicarEstado])

  // ------------------------------------------------------------------
  // Contador de ventas pendientes de sincronizar (cola local del POS)
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!envId) {
      setPendientes(0)
      return undefined
    }
    setPendientes(contarVentasPendientes(envId))
    const off = suscribirseCola((e) => {
      if (!e || String(e) === String(envId)) setPendientes(contarVentasPendientes(envId))
    })
    return off
  }, [envId])

  // ------------------------------------------------------------------
  // Contador de OPERACIONES GENERALES pendientes (traspasos, etc.)
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!envId) {
      setPendientesGeneral(0)
      return undefined
    }
    setPendientesGeneral(contarOperacionesPendientes(envId))
    const off = suscribirseColaGeneral((e) => {
      if (!e || String(e) === String(envId)) setPendientesGeneral(contarOperacionesPendientes(envId))
    })
    return off
  }, [envId])

  // Al abrir la app con conexión, sincronizar silenciosamente lo pendiente
  useEffect(() => {
    if (envId && estadoRef.current === 'online') ejecutarSincronizacion(true)
  }, [envId, ejecutarSincronizacion])

  const value = useMemo(
    () => ({
      estado,
      esOffline: estado === 'offline',
      esLento: estado === 'lento',
      sinConexion: estado !== 'online',
      pendientes, // ventas del Punto de Venta
      pendientesGeneral, // operaciones generales (traspasos, etc.)
      sincronizando,
      sincronizarAhora: () => ejecutarSincronizacion(false),
    }),
    [estado, pendientes, pendientesGeneral, sincronizando, ejecutarSincronizacion]
  )

  return (
    <ConnectividadContext.Provider value={value}>
      {children}

      {estado !== 'online' ? (
        <div
          className={`banner-conexion ${estado === 'offline' ? 'offline' : 'lento'}`}
          role="alert"
        >
          <span className="banner-conexion-icono">
            <Icon name={estado === 'offline' ? 'wifi-off' : 'alert'} size={17} />
          </span>
          <div className="banner-conexion-texto">
            <strong>
              {estado === 'offline'
                ? 'SIN CONEXIÓN — MODO OFFLINE'
                : 'CONEXIÓN MUY LENTA — MODO OFFLINE'}
            </strong>
            <span>
              El sistema sigue funcionando con los últimos datos guardados en el equipo. Sus
              cambios quedan registrados y se enviarán automáticamente al reconectar.
              {pendientes + pendientesGeneral > 0
                ? ` Pendientes de enviar: ${pendientes + pendientesGeneral}.`
                : ''}
            </span>
          </div>
          <button
            type="button"
            className="banner-conexion-btn"
            onClick={() => ejecutarSincronizacion(false)}
            disabled={sincronizando || pendientes + pendientesGeneral === 0}
          >
            <Icon name="refresh" size={14} />
            {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        </div>
      ) : null}
    </ConnectividadContext.Provider>
  )
}

export function useConnectividad() {
  const ctx = useContext(ConnectividadContext)
  if (!ctx) {
    // Componentes usados fuera del provider no deben romper la app
    return {
      estado: 'online',
      esOffline: false,
      esLento: false,
      sinConexion: false,
      pendientes: 0,
      sincronizando: false,
      sincronizarAhora: () => {},
    }
  }
  return ctx
}

export default ConnectividadProvider
