// ============================================================================
// CAMPANA DE NOTIFICACIONES — COMPONENTE NUEVO (para el Header global)
// ============================================================================
// - Suscripción en TIEMPO REAL (onSnapshot) a environments/{env}/notificaciones
//   filtrando por `destinatarios array-contains uid` (notificacionesService).
// - Badge con el número de notificaciones NO leídas.
// - Panel desplegable: lista, marcar una como leída (clic) y marcar todas.
// - Con el cache offline de Firestore sigue mostrando la última lista sin
//   conexión (la campana no depende de la red para renderizarse).
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { useAuth } from '../../contexts/AuthContext'
import { useEnvironment } from '../../contexts/EnvironmentContext'
import {
  suscribirseNotificaciones,
  marcarNotificacionLeida,
  marcarTodasNotificacionesLeidas,
  contarNoLeidas,
  tiempoEnMs,
} from '../../services/notificacionesService'

const ICONO_POR_TIPO = {
  traspaso_enviado: 'send',
  general: 'info',
}

function formatoRelativo(ms) {
  if (!ms) return ''
  const diff = Date.now() - ms
  if (diff < 60_000) return 'hace un momento'
  const min = Math.floor(diff / 60_000)
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.floor(h / 24)
  if (d < 7) return `hace ${d} d`
  return new Date(ms).toLocaleDateString('es-BO', { day: '2-digit', month: 'short' })
}

export function CampanaNotificaciones() {
  const { envId } = useEnvironment()
  const { user } = useAuth()

  const [abierta, setAbierta] = useState(false)
  const [notificaciones, setNotificaciones] = useState([])
  const rootRef = useRef(null)

  const uid = user?.uid

  // Suscripción en tiempo real (funciona también desde cache offline)
  useEffect(() => {
    if (!envId || !uid) {
      setNotificaciones([])
      return undefined
    }
    const off = suscribirseNotificaciones(
      envId,
      uid,
      (lista) => setNotificaciones(lista),
      () => {
        /* errores silenciosos: se muestra la última lista */
      }
    )
    return () => {
      if (typeof off === 'function') off()
    }
  }, [envId, uid])

  // Cierre por clic externo o Escape (mismo patrón del UserMenu)
  useEffect(() => {
    if (!abierta) return undefined
    const onDoc = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setAbierta(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setAbierta(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [abierta])

  const noLeidas = useMemo(() => contarNoLeidas(notificaciones, uid), [notificaciones, uid])

  const marcarUna = (n) => {
    if (!n.leidoPor?.[uid]) marcarNotificacionLeida(envId, n.id, uid)
  }

  const marcarTodo = () => {
    marcarTodasNotificacionesLeidas(envId, uid, notificaciones)
  }

  if (!uid) return null

  return (
    <div className="campana" ref={rootRef}>
      <button
        type="button"
        className="campana-trigger"
        onClick={() => setAbierta((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={abierta}
        aria-label="Notificaciones"
        title="Notificaciones"
      >
        <Icon name="bell" size={18} />
        {noLeidas > 0 ? (
          <span className="campana-badge">{noLeidas > 9 ? '9+' : noLeidas}</span>
        ) : null}
      </button>

      {abierta ? (
        <div className="campana-panel" role="menu" aria-label="Lista de notificaciones">
          <div className="campana-head">
            <strong>Notificaciones</strong>
            {noLeidas > 0 ? (
              <button
                type="button"
                className="campana-marcar"
                onClick={marcarTodo}
                title="Marcar todas como leídas"
              >
                <Icon name="check" size={13} /> Marcar todas
              </button>
            ) : null}
          </div>

          <div className="campana-lista">
            {notificaciones.length === 0 ? (
              <div className="campana-vacia">
                <Icon name="inbox" size={22} />
                <span>No tienes notificaciones</span>
              </div>
            ) : (
              notificaciones.map((n) => {
                const leida = Boolean(n.leidoPor?.[uid])
                const icono = ICONO_POR_TIPO[n.tipo] || 'info'
                const fecha = formatoRelativo(tiempoEnMs(n.createdAt))
                return (
                  <button
                    key={n.id}
                    type="button"
                    role="menuitem"
                    className={`campana-item ${leida ? '' : 'sin-leer'}`}
                    onClick={() => marcarUna(n)}
                    title={leida ? 'Leída' : 'Clic para marcar como leída'}
                  >
                    <span className="campana-item-icon">
                      <Icon name={icono} size={15} />
                    </span>
                    <span className="campana-item-body">
                      <span className="campana-item-titulo">{n.titulo}</span>
                      <span className="campana-item-msg">{n.mensaje}</span>
                      <span className="campana-item-fecha">
                        {fecha}
                        {n.createdByName ? ` · ${n.createdByName}` : ''}
                      </span>
                    </span>
                    {!leida ? <span className="campana-punto" aria-hidden="true" /> : null}
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default CampanaNotificaciones
