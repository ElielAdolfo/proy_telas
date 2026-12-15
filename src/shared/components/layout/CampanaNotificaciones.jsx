// ============================================================================
// CAMPANA DE NOTIFICACIONES — COMPONENTE NUEVO (para el Header global)
// ============================================================================
// - Suscripción en TIEMPO REAL (onSnapshot) a environments/{env}/notificaciones
//   filtrando por `destinatarios array-contains uid` (notificacionesService).
// - Badge con el número de notificaciones NO leídas.
// - REQUERIMIENTO: "cuando presione esa notificación debe de ir a esa solicitud
//   de traspaso y si lo marca como leído ya no debe de poder ver esa
//   notificación, y esto es por usuario".
//   · SOLO se muestran las notificaciones que este usuario NO ha leído:
//     al marcar como leída desaparece de SU campana (lecturas por usuario en
//     `leidoPor`, los demás destinatarios siguen viéndola).
//   · Clic en la notificación → se marca leída + va a la solicitud de traspaso
//     (navegación resuelta por notificacionesNavegacionService).
//   · Botón ✓ → solo marca como leída sin navegar.
//   · Botón "Marcar todas" → las limpia todas del usuario.
// - Con el cache offline de Firestore sigue mostrando la última lista sin
//   conexión (la campana no depende de la red para renderizarse).
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../Icon'
import { useAuth } from '../../contexts/AuthContext'
import { useEnvironment } from '../../contexts/EnvironmentContext'
import { useToast } from '../../contexts/ToastContext'
import { resolverUrlNotificacion } from '../../services/notificacionesNavegacionService'
import {
  suscribirseNotificaciones,
  marcarNotificacionLeida,
  marcarTodasNotificacionesLeidas,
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
  const { user, can, allSubmenus } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()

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

  // SOLO se ven las notificaciones NO leídas POR ESTE USUARIO: al marcar
  // como leída desaparece de su lista (los otros destinatarios la siguen viendo).
  const visibles = useMemo(
    () => notificaciones.filter((n) => !n.leidoPor?.[String(uid)]),
    [notificaciones, uid]
  )
  const noLeidas = visibles.length

  /** Clic en la notificación: marca leída (por usuario) y abre la solicitud */
  const abrirNotificacion = (n) => {
    const destino = resolverUrlNotificacion(allSubmenus, n)
    if (destino && typeof can === 'function' && !can(destino.moduloKey, 'view')) {
      toast.warning('Su usuario no tiene permiso para ver esa solicitud.')
      return
    }
    marcarNotificacionLeida(envId, n.id, uid)
    setAbierta(false)
    if (destino) navigate(destino.path)
  }

  /** Solo marcar como leída (desaparece) sin navegar */
  const soloMarcarLeida = (n) => {
    marcarNotificacionLeida(envId, n.id, uid)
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
            {visibles.length === 0 ? (
              <div className="campana-vacia">
                <Icon name="inbox" size={22} />
                <span>No tienes notificaciones</span>
              </div>
            ) : (
              visibles.map((n) => {
                const icono = ICONO_POR_TIPO[n.tipo] || 'info'
                const fecha = formatoRelativo(tiempoEnMs(n.createdAt))
                return (
                  <div
                    key={n.id}
                    role="menuitem"
                    className="campana-item sin-leer"
                    title="Clic para abrir la notificación"
                  >
                    <button
                      type="button"
                      className="campana-item-main"
                      onClick={() => abrirNotificacion(n)}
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
                    </button>
                    <button
                      type="button"
                      className="campana-leer-btn"
                      onClick={() => soloMarcarLeida(n)}
                      title="Marcar como leída"
                      aria-label="Marcar como leída"
                    >
                      <Icon name="check" size={14} />
                    </button>
                  </div>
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
