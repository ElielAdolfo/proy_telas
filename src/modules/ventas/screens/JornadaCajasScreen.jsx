import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { actorFromSession } from '../../../shared/services/textilService'
import { listWhere } from '../../../shared/services/firestoreService'
import {
  getPanelTesoreria,
  getBoveda,
  abrirJornada,
  cerrarJornada,
  reabrirJornada,
  puedeReabrirJornada,
  listarCajasDeJornada,
  abrirCaja,
  cerrarCaja,
  calcularResumenVentasCaja,
  extenderVigencia,
  listarVigenciasSucursal,
  ESTADO_JORNADA,
  ESTADO_CAJA,
} from '../../../shared/services/ventas/tesoreriaService'
import {
  esFechaOperativaPasada,
  formatBs,
  cortesVacios,
  nuevaCuentaId,
  calcularEfectivoTotal,
} from '../../../shared/services/ventas/arqueo'
import { ArqueoModal } from '../../../shared/components/ventas/ArqueoModal'

const MODULE_KEY = 'ventas_jornada'

// ---------------------------------------------------------------------------
// HELPERS DE PRESENTACIÓN (puros, sin estado)
// ---------------------------------------------------------------------------

/** Badge estándar para la diferencia de un arqueo de cierre */
function badgeDiferencia(dif) {
  if (!dif || !dif.tipo) return <span className="cell-sub">—</span>
  if (dif.tipo === 'cuadrada') return <span className="badge badge-success">Cuadrada</span>
  if (dif.tipo === 'sobrante') return <span className="badge badge-warning">Sobrante {formatBs(dif.monto)} Bs</span>
  return <span className="badge badge-danger">Faltante {formatBs(dif.monto)} Bs</span>
}

/** Badge de estado de jornada: ABIERTA / CERRADA / VENCIDA (fecha pasada abierta) */
function badgeEstadoJornada(j) {
  if (!j) return null
  if (j.estado === ESTADO_JORNADA.ABIERTA && esFechaOperativaPasada(j.fecha)) {
    return <span className="badge badge-warning">VENCIDA</span>
  }
  if (j.estado === ESTADO_JORNADA.ABIERTA) return <span className="badge badge-success">ABIERTA</span>
  return <span className="badge badge-muted">CERRADA</span>
}

/** Convierte expiryDate (Timestamp de Firestore, Date o string) a Date válida */
function expiryToDate(asignacion) {
  const raw = asignacion?.expiryDate
  if (!raw) return null
  const d = typeof raw.toDate === 'function' ? raw.toDate() : new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Date → 'YYYY-MM-DD' local (para input type="date") */
function fechaInputDe(d) {
  if (!d) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function fechaCorta(d) {
  if (!d) return '—'
  return d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Suma los resúmenes de ventas de varias cajas */
function sumarResumenes(resumenes = {}) {
  return Object.values(resumenes).reduce(
    (a, r) => ({
      cantidadVentas: a.cantidadVentas + (Number(r?.cantidadVentas) || 0),
      ventasBs: a.ventasBs + (Number(r?.ventasBs) || 0),
      anuladas: a.anuladas + (Number(r?.anuladas) || 0),
      anuladasBs: a.anuladasBs + (Number(r?.anuladasBs) || 0),
    }),
    { cantidadVentas: 0, ventasBs: 0, anuladas: 0, anuladasBs: 0 }
  )
}

/** Busca el último cierre de caja individual (de la jornada actual o del historial) */
function construirArqueoDesdeUltimaCajaCerrada(cajasActuales = [], historial = [], jornadaHoyId = null) {
  const cerradasActuales = (cajasActuales || []).filter(
    (c) => c?.estado === ESTADO_CAJA.CERRADA && c?.cierre
  )
  if (cerradasActuales.length > 0) {
    const ultimaCaja = cerradasActuales[cerradasActuales.length - 1]
    return construirArqueoDesdeCierreJornada(ultimaCaja.cierre)
  }

  for (const j of historial || []) {
    if (jornadaHoyId && String(j?.id) === String(jornadaHoyId)) continue
    if (j?.cierre) {
      return construirArqueoDesdeCierreJornada(j.cierre)
    }
  }

  return null
}

function construirArqueoDesdeCierreJornada(cierre) {
  if (!cierre) return null

  const cortesBase = cortesVacios()
  if (cierre.cortes && typeof cierre.cortes === 'object') {
    for (const [key, cant] of Object.entries(cierre.cortes)) {
      if (key in cortesBase) {
        cortesBase[key] = Number(cant) || 0
      }
    }
  }

  const cuentasLimpias = Array.isArray(cierre.cuentas)
    ? cierre.cuentas
        .filter((cta) => String(cta?.nombre || '').trim() !== '' || (Number(cta?.monto) || 0) > 0)
        .map((cta) => ({
          id: cta?.id || nuevaCuentaId(),
          nombre: String(cta?.nombre || '').trim(),
          tipo: cta?.tipo === 'banco' ? 'banco' : 'qr',
          monto: Number(cta?.monto) || 0,
        }))
    : []

  const esModoTotal = cierre.modo === 'total'
  const efectivoTotal = esModoTotal
    ? Number(
        cierre.efectivoTotal !== undefined && cierre.efectivoTotal !== null
          ? cierre.efectivoTotal
          : cierre.totalBs
      ) || 0
    : calcularEfectivoTotal({ modo: 'cortes', cortes: cortesBase })

  return {
    modo: esModoTotal ? 'total' : 'cortes',
    cortes: cortesBase,
    efectivoTotal: Number(efectivoTotal.toFixed(2)),
    cuentas: cuentasLimpias,
  }
}

/** Consolida los arqueos de cierre de todas las cajas de la jornada/sucursal */
function construirArqueoInicialCierreJornada(cajas = []) {
  const cortesAcumulados = cortesVacios()
  const cuentasMap = new Map()
  let efectivoTotalCajasTotal = 0
  let tieneAlgunaCajaConModoTotal = false
  let tieneAlgunaCajaConModoCortes = false
  let tieneDatosDeCierre = false
  const numerosCajasTotal = []

  for (const caja of cajas) {
    const cierre = caja?.cierre
    if (!cierre) continue
    tieneDatosDeCierre = true

    if (cierre.modo === 'total') {
      tieneAlgunaCajaConModoTotal = true
      const montoEfectivo =
        cierre.efectivoTotal !== undefined && cierre.efectivoTotal !== null
          ? Number(cierre.efectivoTotal) || 0
          : Number(cierre.totalBs) || 0
      efectivoTotalCajasTotal += montoEfectivo
      if (caja?.numero !== undefined && caja?.numero !== null) {
        numerosCajasTotal.push(`#${caja.numero}`)
      }
    } else {
      tieneAlgunaCajaConModoCortes = true
      if (cierre.cortes && typeof cierre.cortes === 'object') {
        for (const [key, cant] of Object.entries(cierre.cortes)) {
          if (key in cortesAcumulados) {
            cortesAcumulados[key] = (Number(cortesAcumulados[key]) || 0) + (Number(cant) || 0)
          }
        }
      }
    }

    if (Array.isArray(cierre.cuentas)) {
      for (const cta of cierre.cuentas) {
        const nombreLimpio = String(cta?.nombre || '').trim()
        const tipo = cta?.tipo === 'banco' ? 'banco' : 'qr'
        const monto = Number(cta?.monto) || 0
        if (!nombreLimpio && monto === 0) continue

        const clave = `${nombreLimpio.toLowerCase()}::${tipo}`
        const prev = cuentasMap.get(clave)
        if (prev) {
          prev.monto = Number((prev.monto + monto).toFixed(2))
        } else {
          cuentasMap.set(clave, {
            id: cta?.id || nuevaCuentaId(),
            nombre: nombreLimpio,
            tipo,
            monto: Number(monto.toFixed(2)),
          })
        }
      }
    }
  }

  if (!tieneDatosDeCierre) return null

  const totalPorCortes = calcularEfectivoTotal({ modo: 'cortes', cortes: cortesAcumulados })
  const efectivoTotalRedondeado = Number(efectivoTotalCajasTotal.toFixed(2))
  const esMixto = tieneAlgunaCajaConModoTotal && tieneAlgunaCajaConModoCortes

  // Si hay mezcla, inicia en 'total' sumando cortes + cajas en modo total
  if (esMixto) {
    const detalleCajas =
      numerosCajasTotal.length > 0 ? `caja ${numerosCajasTotal.join(', ')}` : 'caja total'

    const cuentasMixtas = Array.from(cuentasMap.values())
    if (efectivoTotalRedondeado > 0) {
      cuentasMixtas.push({
        id: nuevaCuentaId(),
        nombre: detalleCajas,
        tipo: 'qr',
        monto: efectivoTotalRedondeado,
      })
    }

    return {
      modo: 'total',
      cortes: cortesAcumulados,
      efectivoTotal: Number((totalPorCortes + efectivoTotalRedondeado).toFixed(2)),
      cuentas: Array.from(cuentasMap.values()),
      // Datos para cuando el usuario cambie a "Conteo por cortes" en modo mixto
      _mixtoCortes: {
        cortes: cortesAcumulados,
        cuentas: cuentasMixtas,
      },
    }
  }
 
  const usarModoTotal = tieneAlgunaCajaConModoTotal && !tieneAlgunaCajaConModoCortes

  return {
    modo: usarModoTotal ? 'total' : 'cortes',
    cortes: cortesAcumulados,
    efectivoTotal: usarModoTotal ? efectivoTotalRedondeado : totalPorCortes,
    cuentas: Array.from(cuentasMap.values()),
  }
}

function JornadaResponsivoStyles() {
  return (
    <style>{`
      .jn-desktop-only { display: block; }
      .jn-mobile-only { display: none; }

      .jn-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }
      .jn-panel-title { font-size: 1rem; font-weight: 700; margin: 0; }
      .jn-ok-detalle { font-size: 0.85rem; margin-top: 3px; }
      .jn-alert {
        margin-top: 10px;
        display: flex;
        align-items: flex-start;
        gap: 8px;
      }
      .jn-alert .btn { margin-left: auto; flex-shrink: 0; }
      .jn-acciones { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
      .jn-centrar { display: flex; justify-content: center; margin: 10px 0 0; }
      .jn-cerrada-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }
      .jn-cerrada-head > div { display: flex; flex-direction: column; gap: 4px; }
      .jn-reabrir {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px dashed var(--border-color, #e2e8f0);
      }
      .jn-vigencias {
        max-height: 260px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }
      .jn-vigencia-fin {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: flex-end;
      }

      .jn-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .jn-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .jn-mini-title { font-weight: 700; font-size: 0.9rem; }
      .jn-mini-sub { font-size: 0.78rem; color: var(--text-muted, #64748b); }
      .jn-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        flex-wrap: wrap;
        padding-top: 5px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }

      @media (max-width: 720px) {
        .jn-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .jn-screen .toolbar .select,
        .jn-screen .toolbar .btn {
          width: 100%;
        }
        .jn-screen .list-count { text-align: right; font-size: 0.82rem; }
        .jn-desktop-only { display: none; }
        .jn-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .jn-acciones .btn { width: 100%; }
      }
    `}</style>
  )
}

// ---------------------------------------------------------------------------
// PANEL DE UNA JORNADA ABIERTA (la de HOY o la jornada VENCIDA en revisión)
// ---------------------------------------------------------------------------

function PanelJornadaAbierta({
  jornada,
  cajas,
  resumenes,
  esVencida,
  canCreate,
  canEdit,
  onAbrirCaja,
  onCerrarCaja,
  onCerrarJornada,
  onVolverHoy,
}) {
  const abiertas = cajas.filter((c) => c.estado === ESTADO_CAJA.ABIERTA)
  const resumen = sumarResumenes(resumenes)

  const botonCerrarJornada =
    canEdit && abiertas.length > 0 ? (
      <button
        type="button"
        className="btn btn-outline"
        disabled
        title={`Hay ${abiertas.length} caja(s) abierta(s): cierre todas las cajas antes de cerrar la jornada.`}
      >
        <Icon name="lock" size={16} /> {esVencida ? 'Cerrar jornada vencida' : 'Cerrar jornada'}
      </button>
    ) : canEdit ? (
      <button type="button" className="btn btn-rojo-jornada" onClick={onCerrarJornada}>
        <Icon name="lock" size={16} /> {esVencida ? 'Cerrar jornada vencida' : 'Cerrar jornada'}
      </button>
    ) : null

  return (
    <div className="card" style={{ marginTop: 16 }}>
      {esVencida ? (
        <div className="alert alert-warning jn-alert">
          <Icon name="alert" size={16} />
          <span>
            Jornada <strong>VENCIDA</strong> del {jornada.fecha}: cierre todas sus cajas y luego cierre la jornada para
            desbloquear la apertura de hoy. El cierre de una jornada vencida SÍ está permitido.
          </span>
          <button type="button" className="btn btn-sm btn-outline" onClick={onVolverHoy}>
            <Icon name="refresh" size={14} /> Volver a hoy
          </button>
        </div>
      ) : null}

      <div className="teso-ok">
        <Icon name="check" size={17} />
        <div>
          <strong>
            Jornada {esVencida ? 'vencida' : 'de hoy'} abierta · {jornada.fecha}
          </strong>
          <div className="jn-ok-detalle">
            Apertura: <strong>{formatBs(jornada.apertura?.totalBs)} Bs</strong> (
            {jornada.apertura?.modo === 'total' ? 'monto directo' : 'conteo por cortes'}) · Ventas:{' '}
            <strong>{resumen.cantidadVentas}</strong> ({formatBs(resumen.ventasBs)} Bs) · Anuladas:{' '}
            <strong>{resumen.anuladas}</strong> ({formatBs(resumen.anuladasBs)} Bs)
          </div>
        </div>
      </div>

      {abiertas.length > 0 ? (
        <div className="alert alert-warning jn-alert">
          <Icon name="alert" size={16} />
          <span>
            Hay {abiertas.length} caja(s) ABIERTA(s) ({abiertas.map((c) => `#${c.numero} ${c.usuarioNombre || ''}`).join(', ')}).
            No se puede cerrar la jornada hasta cerrarlas todas.
          </span>
        </div>
      ) : null}

      <div className="jn-acciones">
        {!esVencida && canCreate ? (
          <button type="button" className="btn btn-primary" onClick={onAbrirCaja}>
            <Icon name="plus" size={16} /> Abrir caja individual
          </button>
        ) : null}
        {botonCerrarJornada}
      </div>

      {/* CAJAS DE LA JORNADA — TABLA (desktop) */}
      <div className="jn-desktop-only table-wrap" style={{ marginTop: 14 }}>
        <table className="table" aria-label="Cajas de la jornada">
          <thead>
            <tr>
              <th>N.º</th>
              <th>Usuario</th>
              <th>Apertura</th>
              <th>Estado</th>
              <th>Ventas</th>
              <th>Diferencia</th>
              <th className="cell-actions">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {cajas.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon="inbox"
                    title="Sin cajas registradas todavía"
                    description={
                      esVencida
                        ? 'La jornada vencida no tiene cajas registradas: puede cerrarla directamente.'
                        : 'Use «Abrir caja individual» para registrar la primera caja del día.'
                    }
                  />
                </td>
              </tr>
            ) : (
              cajas.map((c) => {
                const r = resumenes[c.id]
                const cerrada = c.estado === ESTADO_CAJA.CERRADA
                return (
                  <tr key={c.id}>
                    <td className="cell-main">#{c.numero}</td>
                    <td>{c.usuarioNombre || '—'}</td>
                    <td>
                      <span className="price-pill">{formatBs(c.apertura?.totalBs)} Bs</span>
                    </td>
                    <td>
                      {cerrada ? <span className="badge badge-muted">CERRADA</span> : <span className="badge badge-success">ABIERTA</span>}
                    </td>
                    <td>{r ? `${r.cantidadVentas} venta(s) · ${formatBs(r.ventasBs)} Bs` : '—'}</td>
                    <td>{cerrada ? badgeDiferencia(c.diferenciaCierre) : <span className="cell-sub">—</span>}</td>
                    <td className="cell-actions">
                      {!cerrada && canEdit ? (
                        <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => onCerrarCaja(c)}>
                          <Icon name="lock" size={14} /> Cerrar caja
                        </button>
                      ) : null}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* CAJAS DE LA JORNADA — CARDS (móvil) */}
      <div className="jn-mobile-only" style={{ marginTop: 14 }} aria-label="Cajas de la jornada">
        {cajas.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="Sin cajas registradas todavía"
            description={
              esVencida
                ? 'La jornada vencida no tiene cajas registradas: puede cerrarla directamente.'
                : 'Use «Abrir caja individual» para registrar la primera caja del día.'
            }
          />
        ) : (
          cajas.map((c) => {
            const r = resumenes[c.id]
            const cerrada = c.estado === ESTADO_CAJA.CERRADA
            return (
              <div className="jn-mini-card" key={c.id}>
                <div className="jn-mini-top">
                  <span className="jn-mini-title">
                    Caja #{c.numero} · {c.usuarioNombre || '—'}
                  </span>
                  {cerrada ? <span className="badge badge-muted">CERRADA</span> : <span className="badge badge-success">ABIERTA</span>}
                </div>
                <div className="jn-mini-sub">
                  Apertura: <strong>{formatBs(c.apertura?.totalBs)} Bs</strong>
                </div>
                {r ? (
                  <div className="jn-mini-sub">
                    Ventas: <strong>{r.cantidadVentas}</strong> ({formatBs(r.ventasBs)} Bs)
                  </div>
                ) : null}
                {cerrada ? <div className="jn-mini-actions">{badgeDiferencia(c.diferenciaCierre)}</div> : null}
                {!cerrada && canEdit ? (
                  <div className="jn-mini-actions">
                    <button type="button" className="btn btn-sm btn-warning-soft" onClick={() => onCerrarCaja(c)}>
                      <Icon name="lock" size={14} /> Cerrar caja
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// VIGENCIAS DE VENDEDORES (solo con permiso de edición)
// ---------------------------------------------------------------------------

function VigenciasSucursalCard({ vigencias, onExtender }) {
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="jn-panel-head">
        <h3 className="jn-panel-title">Vigencias de vendedores</h3>
        <span className="cell-sub">Fecha límite del permiso de venta (rol vendedor en esta sucursal).</span>
      </div>
      {!vigencias ? (
        <TableLoading rows={2} />
      ) : vigencias.length === 0 ? (
        <EmptyState
          icon="users"
          title="Sin vendedores asignados"
          description="Las asignaciones de vendedores con su vigencia aparecerán aquí."
        />
      ) : (
        <div className="jn-vigencias">
          {vigencias.map((a) => {
            const d = expiryToDate(a)
            const estado = !d
              ? { texto: 'SIN LÍMITE', cls: 'badge-muted' }
              : d.getTime() >= Date.now()
                ? { texto: 'VIGENTE', cls: 'badge-success' }
                : { texto: 'VENCIDA', cls: 'badge-danger' }
            const nombre =
              a.usuario?.fullName || a.usuario?.displayName || a.usuario?.username || a.usuario?.email || a.userId
            return (
              <div className="vigencia-linea" key={a.id}>
                <span className="cell-main">{nombre}</span>
                <span className="jn-vigencia-fin">
                  <span className="cell-sub">{d ? `Vence: ${fechaCorta(d)}` : 'Sin fecha límite'}</span>
                  <span className={`badge ${estado.cls}`}>{estado.texto}</span>
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => onExtender(a)}>
                    <Icon name="calendar" size={14} /> Extender
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// HISTORIAL DE JORNADAS (tabla desktop + cards móvil)
// ---------------------------------------------------------------------------

function HistorialJornadas({ historial }) {
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="jn-panel-head">
        <h3 className="jn-panel-title">Historial de jornadas</h3>
        <span className="cell-sub">{historial ? `${historial.length} registro(s)` : ''}</span>
      </div>

      {/* TABLA (desktop) */}
      <div className="jn-desktop-only table-wrap">
        <table className="table" aria-label="Historial de jornadas">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Sucursal</th>
              <th>Estado</th>
              <th>Apertura</th>
              <th>Cierre</th>
              <th>Diferencia</th>
              <th>Ventas Bs</th>
              <th>N.º cajas</th>
            </tr>
          </thead>
          <tbody>
            {!historial ? (
              <tr>
                <td colSpan={8}>
                  <TableLoading />
                </td>
              </tr>
            ) : historial.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <EmptyState
                    icon="history"
                    title="Sin jornadas registradas"
                    description="Las jornadas diarias de esta sucursal aparecerán aquí al abrirse y cerrarse."
                  />
                </td>
              </tr>
            ) : (
              historial.map((j) => (
                <tr key={j.id}>
                  <td className="cell-main">{j.fecha || '—'}</td>
                  <td>{j.branchNombre || '—'}</td>
                  <td>{badgeEstadoJornada(j)}</td>
                  <td>
                    <span className="price-pill">{formatBs(j.apertura?.totalBs)} Bs</span>
                  </td>
                  <td>{j.cierre ? `${formatBs(j.cierre.totalBs)} Bs` : <span className="cell-sub">—</span>}</td>
                  <td>{j.diferenciaCierre ? badgeDiferencia(j.diferenciaCierre) : <span className="cell-sub">—</span>}</td>
                  <td>
                    {j.ventasResumen
                      ? `${j.ventasResumen.cantidadVentas} · ${formatBs(j.ventasResumen.ventasBs)} Bs`
                      : '—'}
                  </td>
                  <td>{j.cajasResumen ? Number(j.cajasResumen.total || 0) : '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* CARDS (móvil) */}
      <div className="jn-mobile-only" aria-label="Historial de jornadas">
        {!historial ? (
          <TableLoading />
        ) : historial.length === 0 ? (
          <EmptyState
            icon="history"
            title="Sin jornadas registradas"
            description="Las jornadas diarias de esta sucursal aparecerán aquí al abrirse y cerrarse."
          />
        ) : (
          historial.map((j) => (
            <div className="jn-mini-card" key={j.id}>
              <div className="jn-mini-top">
                <span className="jn-mini-title">{j.fecha || '—'}</span>
                {badgeEstadoJornada(j)}
              </div>
              <div className="jn-mini-sub">
                Sucursal: <strong>{j.branchNombre || '—'}</strong>
              </div>
              <div className="jn-mini-sub">
                Apertura: <strong>{formatBs(j.apertura?.totalBs)} Bs</strong> · Cierre:{' '}
                <strong>{j.cierre ? `${formatBs(j.cierre.totalBs)} Bs` : '—'}</strong>
              </div>
              <div className="jn-mini-sub">
                Ventas: <strong>{j.ventasResumen ? formatBs(j.ventasResumen.ventasBs) : '—'} Bs</strong> · Cajas:{' '}
                <strong>{j.cajasResumen ? Number(j.cajasResumen.total || 0) : '—'}</strong>
              </div>
              {j.diferenciaCierre ? <div className="jn-mini-actions">{badgeDiferencia(j.diferenciaCierre)}</div> : null}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// PANTALLA PRINCIPAL — JORNADA DIARIA Y CAJAS
// ---------------------------------------------------------------------------

export default function JornadaCajasScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, activeBranch, branchOptions, activeRoleRef, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [branches, setBranches] = useState(null) // sucursales Firestore (superadmin); null = cargando
  const [panel, setPanel] = useState(null) // getPanelTesoreria + resumenes por caja
  const [bovedaCuentas, setBovedaCuentas] = useState([])
  const [vigencias, setVigencias] = useState(null)
  const [vistaVencida, setVistaVencida] = useState(null) // { jornada, cajas, resumenes }

  // Modales de la pantalla
  const [modalAperturaJornada, setModalAperturaJornada] = useState(false)
  const [cierreJornada, setCierreJornada] = useState(null) // jornada a cerrar (hoy o vencida)
  const [modalAperturaCaja, setModalAperturaCaja] = useState(false)
  const [cajaACerrar, setCajaACerrar] = useState(null)
  const [modalReabrir, setModalReabrir] = useState(false)
  const [motivoReapertura, setMotivoReapertura] = useState('')
  const [errorReapertura, setErrorReapertura] = useState('')
  const [modalVigencia, setModalVigencia] = useState(null)
  const [fechaVigencia, setFechaVigencia] = useState('')
  const [saving, setSaving] = useState(false)
  const [cargandoVistaVencida, setCargandoVistaVencida] = useState(false)

  const canView = can(MODULE_KEY, 'view')
  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canToggle = can(MODULE_KEY, 'toggle_status')

  // Empresa: superadmin elige localmente; usuario normal usa la activa
  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  // Sucursal: superadmin elige de Firestore; usuario normal usa branchOptions/activa
  const branch = useMemo(() => {
    if (isSuperAdmin) {
      if (!branches) return null
      return branches.find((b) => b.id === selectedBranchId) || branches[0] || null
    }
    return branchOptions.find((b) => b.id === selectedBranchId) || activeBranch || branchOptions[0] || null
  }, [isSuperAdmin, branches, selectedBranchId, branchOptions, activeBranch])
  const branchId = branch?.id || null

  // Sucursales de la empresa elegida (superadmin) — filtradas y ordenadas por nombre
  useEffect(() => {
    let vigente = true
    if (!isSuperAdmin || !companyId) {
      setBranches(null)
      return undefined
    }
    setBranches(null)
    listWhere(envId, 'branches', [['companyId', '=', companyId]])
      .then((lista) => {
        if (!vigente) return
        const limpias = lista
          .filter((b) => !b.deleted && b.enabled !== false)
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'))
        setBranches(limpias)
      })
      .catch(() => {
        if (vigente) setBranches([])
      })
    return () => {
      vigente = false
    }
  }, [envId, isSuperAdmin, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
    setSelectedBranchId('')
  }, [envId])

  useEffect(() => {
    setSelectedBranchId('')
  }, [companyId])

  // Resumen de ventas de cada caja (calcularResumenVentasCaja por caja)
  const cargarResumenes = async (cajas) => {
    const res = {}
    await Promise.all(
      (cajas || []).map(async (c) => {
        res[c.id] = await calcularResumenVentasCaja(envId, c.id)
      })
    )
    return res
  }

  const load = async () => {
    setVistaVencida(null)
    setCargandoVistaVencida(false)
    if (!companyId || !branchId) {
      setPanel(null)
      setVigencias(null)
      return
    }
    try {
      const p = await getPanelTesoreria(envId, companyId, branchId)
      const resumenes = await cargarResumenes(p.cajas || [])
      setPanel({ ...p, resumenes })
    } catch (e) {
      setPanel({
        hoy: null,
        jornadaHoy: null,
        jornadasVencidasAbiertas: [],
        historial: [],
        cajas: [],
        cajaAbierta: null,
        jornadasVencidas: [],
        resumenes: {},
      })
      toast.error('No se pudo cargar el estado de la jornada: ' + (e?.message || 'error desconocido'))
    }
    try {
      const b = await getBoveda(envId, companyId)
      setBovedaCuentas(b?.cuentas || [])
    } catch {
      setBovedaCuentas([])
    }
    if (canEdit) {
      try {
        const vigs = await listarVigenciasSucursal(envId, companyId, branchId)
        setVigencias(vigs)
      } catch {
        setVigencias([])
      }
    } else {
      setVigencias(null)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId, canEdit])

  // -------------------------------------------------------------------------
  // ACCIONES
  // -------------------------------------------------------------------------

  /** Carga las cajas + resúmenes de una jornada vencida para revisar/cerrarla */
  const cargarVistaVencida = async (jornada) => {
    if (!jornada || cargandoVistaVencida) return
    setCargandoVistaVencida(true)
    try {
      const cajas = await listarCajasDeJornada(envId, jornada.id)
      const resumenes = await cargarResumenes(cajas)
      setVistaVencida({ jornada, cajas, resumenes })
    } catch (e) {
      toast.error('No se pudo cargar la jornada vencida: ' + (e?.message || 'error desconocido'))
    } finally {
      setCargandoVistaVencida(false)
    }
  }

  const submitAperturaJornada = async (arqueo) => {
    await abrirJornada(envId, { companyId, branchId, branchNombre: branch?.name || '', arqueo, actor })
    toast.success('Jornada de hoy abierta: la bóveda registró la entrega de fondos.')
    setModalAperturaJornada(false)
    load()
  }

  const submitCierreJornada = async (arqueo) => {
    const objetivo = cierreJornada
    const { diferencia } = await cerrarJornada(envId, objetivo, arqueo, actor)
    const msg =
      diferencia.tipo === 'cuadrada'
        ? `Jornada del ${objetivo.fecha} cerrada. Arqueo cuadrado.`
        : `Jornada del ${objetivo.fecha} cerrada con ${diferencia.tipo} de ${formatBs(diferencia.monto)} Bs.`
    if (diferencia.tipo === 'cuadrada') toast.success(msg)
    else toast.warning(msg)
    setCierreJornada(null)
    if (vistaVencida && String(objetivo.id) === String(vistaVencida.jornada.id)) setVistaVencida(null)
    load()
  }

  const submitAperturaCaja = async (arqueo) => {
    const { numero } = await abrirCaja(envId, {
      jornada: panel.jornadaHoy,
      usuario: {
        usuarioId: user?.uid,
        usuarioNombre: user?.fullName || user?.displayName || user?.email || 'Usuario',
      },
      arqueo,
      vigencia: null, // apertura desde la vista de jornada (encargados/administradores)
    })
    toast.success(`Caja #${numero} abierta.`)
    setModalAperturaCaja(false)
    load()
  }

  const submitCierreCaja = async (arqueo) => {
    const caja = cajaACerrar
    const { diferencia, teorico } = await cerrarCaja(envId, caja, arqueo, actor)
    const msg =
      diferencia.tipo === 'cuadrada'
        ? `Caja #${caja.numero} cerrada. Arqueo cuadrado (${formatBs(teorico)} Bs teóricos).`
        : `Caja #${caja.numero} cerrada con ${diferencia.tipo} de ${formatBs(diferencia.monto)} Bs (teórico ${formatBs(teorico)} Bs).`
    if (diferencia.tipo === 'cuadrada') toast.success(msg)
    else toast.warning(msg)
    setCajaACerrar(null)
    if (vistaVencida && String(caja.jornadaId) === String(vistaVencida.jornada.id)) {
      await cargarVistaVencida(vistaVencida.jornada)
    }
    load()
  }

  /** Confirmación previa + modal de motivo obligatorio (auditoría) */
  const pedirReapertura = async () => {
    const j = panel?.jornadaHoy
    if (!j) return
    const ok = await confirm({
      title: 'Reabrir jornada (excepcional)',
      message: `¿Reabrir la jornada CERRADA del ${j.fecha}? Esta acción excepcional queda registrada en auditoría (usuario, fecha/hora y motivo obligatorio).`,
      type: 'warning',
      confirmText: 'Continuar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    setMotivoReapertura('')
    setErrorReapertura('')
    setModalReabrir(true)
  }

  const submitReapertura = async (e) => {
    e.preventDefault()
    const motivo = motivoReapertura.trim()
    if (motivo.length < 5) {
      setErrorReapertura('El motivo de la reapertura es obligatorio (mínimo 5 caracteres).')
      return
    }
    setSaving(true)
    try {
      await reabrirJornada(envId, panel.jornadaHoy, motivo, actor)
      toast.warning('Jornada reabierta excepcionalmente: la acción quedó registrada en auditoría.')
      setModalReabrir(false)
      load()
    } catch (err) {
      setErrorReapertura(err?.message || 'No se pudo reabrir la jornada.')
    } finally {
      setSaving(false)
    }
  }

  const abrirModalVigencia = (asignacion) => {
    setFechaVigencia(fechaInputDe(expiryToDate(asignacion)))
    setModalVigencia(asignacion)
  }

  const submitVigencia = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      await extenderVigencia(envId, modalVigencia.id, fechaVigencia || null)
      toast.success(
        fechaVigencia ? 'Vigencia extendida correctamente.' : 'Fecha límite eliminada: la vigencia quedó SIN LÍMITE.'
      )
      setModalVigencia(null)
      load()
    } catch (err) {
      toast.error(err?.message || 'No se pudo actualizar la vigencia.')
    } finally {
      setSaving(false)
    }
  }

  // -------------------------------------------------------------------------
  // DERIVADOS DEL PANEL
  // -------------------------------------------------------------------------

  const jornadaHoy = panel?.jornadaHoy || null
  const esVistaVencida = Boolean(vistaVencida)
  const jornadaActiva = esVistaVencida ? vistaVencida.jornada : jornadaHoy
  const cajasActiva = esVistaVencida ? vistaVencida.cajas : panel?.cajas || []
  const resumenesActiva = esVistaVencida ? vistaVencida.resumenes : panel?.resumenes || {}
  const abiertasActiva = cajasActiva.filter((c) => c.estado === ESTADO_CAJA.ABIERTA)
  const hayVencidas = (panel?.jornadasVencidas?.length || 0) > 0
  const puedeReabrir = puedeReabrirJornada(isSuperAdmin, activeRoleRef?.roleId) && canToggle


  // -------------------------------------------------------------------------
  // DERIVADOS DEL PANEL
  // -------------------------------------------------------------------------

  const inicialAperturaJornada = useMemo(() => {
    const historial = panel?.historial || []
    const ultimaCerrada = historial.find(
      (j) =>
        j?.estado === ESTADO_JORNADA.CERRADA &&
        j?.cierre &&
        (!jornadaHoy || String(j.id) !== String(jornadaHoy.id))
    )
    return construirArqueoDesdeCierreJornada(ultimaCerrada?.cierre)
  }, [panel?.historial, jornadaHoy])

  const inicialAperturaCaja = useMemo(() => {
    return construirArqueoDesdeUltimaCajaCerrada(
      panel?.cajas || [],
      panel?.historial || [],
      jornadaHoy?.id || null
    )
  }, [panel?.cajas, panel?.historial, jornadaHoy?.id])

  // Teórico del cierre de jornada = apertura + ventas completadas de sus cajas
  const teoricoCierreJornada = useMemo(() => {
    if (!cierreJornada) return null
    const res = String(cierreJornada.id) === String(jornadaHoy?.id) ? panel?.resumenes || {} : vistaVencida?.resumenes || {}
    const ventas = Object.values(res).reduce((a, r) => a + (Number(r?.ventasBs) || 0), 0)
    return Number((Number(cierreJornada.apertura?.totalBs) || 0) + ventas).toFixed(2)
  }, [cierreJornada, jornadaHoy, panel, vistaVencida])

  // Teórico del cierre de caja = apertura de la caja + sus ventas completadas
  const teoricoCajaACerrar = useMemo(() => {
    if (!cajaACerrar) return null
    const res = String(cajaACerrar.jornadaId) === String(jornadaHoy?.id) ? panel?.resumenes || {} : vistaVencida?.resumenes || {}
    const r = res[cajaACerrar.id]
    return Number((Number(cajaACerrar.apertura?.totalBs) || 0) + (Number(r?.ventasBs) || 0)).toFixed(2)
  }, [cajaACerrar, jornadaHoy, panel, vistaVencida])

  // Autocompletado inicial del cierre de jornada sumando todas las cajas
  const inicialCierreJornada = useMemo(() => {
    if (!cierreJornada) return null
    return construirArqueoInicialCierreJornada(cajasActiva)
  }, [cierreJornada, cajasActiva])

  // -------------------------------------------------------------------------
  // GATES DE RENDER
  // -------------------------------------------------------------------------

  if (!companyId) {
    return (
      <div className="jn-screen">
        <JornadaResponsivoStyles />
        <PageHeader
          icon="calendar"
          title="Jornada Diaria y Cajas"
          description="Ciclo diario de caja por sucursal: apertura con fondos de la bóveda, cajas individuales por vendedor y cierre con arqueo."
        />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <EmptyState
          icon="calendar"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa y la sucursal cuya jornada diaria desea operar.'
              : 'Active una empresa en la barra de contexto para operar la jornada diaria.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="jn-screen">
        <JornadaResponsivoStyles />
        <PageHeader
          icon="calendar"
          title="Jornada Diaria y Cajas"
          description="Ciclo diario de caja por sucursal: apertura, cajas individuales y cierre con arqueo."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar la Jornada Diaria y Cajas. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  // Superadmin: mientras cargan las sucursales de la empresa elegida
  if (isSuperAdmin && branches === null) {
    return (
      <div className="jn-screen">
        <JornadaResponsivoStyles />
        <PageHeader
          icon="calendar"
          title="Jornada Diaria y Cajas"
          description="Ciclo diario de caja por sucursal: apertura, cajas individuales y cierre con arqueo."
        />
        <div className="toolbar">
          <select
            className="select"
            value={selectedCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            aria-label="Seleccionar empresa"
          >
            <option value="">Seleccione una empresa…</option>
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <TableLoading />
      </div>
    )
  }

  if (!branchId) {
    return (
      <div className="jn-screen">
        <JornadaResponsivoStyles />
        <PageHeader
          icon="calendar"
          title="Jornada Diaria y Cajas"
          description="Ciclo diario de caja por sucursal: apertura, cajas individuales y cierre con arqueo."
        />
        <div className="toolbar">
          {isSuperAdmin ? (
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : null}
          {isSuperAdmin ? (
            <select
              className="select"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              aria-label="Seleccionar sucursal"
            >
              <option value="">Seleccione una sucursal…</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <EmptyState
          icon="layers"
          title={isSuperAdmin ? 'Seleccione una sucursal' : 'Sin sucursal activa'}
          description={
            isSuperAdmin
              ? 'La empresa seleccionada no tiene sucursales activas.'
              : 'Active una sucursal en la barra de contexto para operar su jornada diaria.'
          }
        />
      </div>
    )
  }

  // -------------------------------------------------------------------------
  // CONTENIDO PRINCIPAL
  // -------------------------------------------------------------------------

  return (
    <div className="jn-screen">
      <JornadaResponsivoStyles />
      <PageHeader
        icon="calendar"
        title="Jornada Diaria y Cajas"
        description="Ciclo diario de caja por sucursal: apertura con fondos de la bóveda, cajas individuales por vendedor y cierre con arqueo."
      />

      <div className="toolbar">
        {isSuperAdmin ? (
          <select
            className="select"
            value={selectedCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            aria-label="Seleccionar empresa"
          >
            <option value="">Seleccione una empresa…</option>
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}

        {isSuperAdmin ? (
          <select
            className="select"
            value={branch?.id || ''}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Seleccionar sucursal"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : branchOptions.length > 1 ? (
          <select
            className="select"
            value={branch?.id || ''}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Seleccionar sucursal"
          >
            {branchOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : null}

        <span className="list-count">{panel ? `${panel.historial.length} jornada(s) en historial` : ''}</span>

        <button type="button" className="btn btn-outline" onClick={load}>
          <Icon name="refresh" size={16} /> Actualizar
        </button>
      </div>

      {/* ESCENARIO 2: la jornada de HOY ya está CERRADA */}
      {jornadaHoy && jornadaHoy.estado === ESTADO_JORNADA.CERRADA ? (
        <div className="card">
          <div className="jn-cerrada-head">
            <div>
              <span className="teso-card-label">Jornada cerrada · {jornadaHoy.fecha}</span>
              <span className="teso-card-value">{formatBs(jornadaHoy.cierre?.totalBs)} Bs</span>
              <span className="teso-card-sub">
                Arqueo de cierre ({jornadaHoy.cierre?.modo === 'total' ? 'monto directo' : 'conteo por cortes'}) ·{' '}
                {Number(jornadaHoy.ventasResumen?.cantidadVentas || 0)} venta(s) por{' '}
                {formatBs(jornadaHoy.ventasResumen?.ventasBs)} Bs
              </span>
            </div>
            {badgeDiferencia(jornadaHoy.diferenciaCierre)}
          </div>
          {puedeReabrir ? (
            <div className="jn-reabrir">
              <button type="button" className="btn btn-danger" onClick={pedirReapertura}>
                <Icon name="alert" size={16} /> Reabrir jornada (excepcional)
              </button>
              <span className="cell-sub">Acción exclusiva del Administrador con auditoría obligatoria.</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ESCENARIO 3a: BLOQUEO por jornada vencida (no existe jornada de hoy) */}
      {!jornadaHoy && !esVistaVencida && hayVencidas ? (
        <div className="teso-bloqueo">
          <Icon name="alert" size={20} />
          <div>
            <strong>BLOQUEO POR CAMBIO DE DÍA:</strong> la jornada del {panel.jornadasVencidas[0].fecha} sigue ABIERTA.{' '}
            Debe cerrar sus cajas y cerrar esa jornada antes de abrir la de hoy.
            <div style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm btn-danger-soft"
                disabled={cargandoVistaVencida}
                onClick={() => cargarVistaVencida(panel.jornadasVencidas[0])}
              >
                <Icon name="eye" size={14} />{' '}
                {cargandoVistaVencida ? 'Cargando...' : 'Ver y cerrar la jornada vencida'}
              </button>
              {cargandoVistaVencida ? <Spinner size={15} /> : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* ESCENARIO 3b: no existe jornada de hoy ni bloqueos */}
      {!jornadaHoy && !esVistaVencida && !hayVencidas ? (
        <div className="card">
          <EmptyState
            icon="calendar"
            title="La jornada de hoy no está abierta"
            description="Abra la jornada de hoy con el arqueo de apertura: la bóveda central entregará los fondos a esta sucursal para operar el día."
          />
          {canCreate ? (
            <div className="jn-centrar">
              <button type="button" className="btn btn-primary" onClick={() => setModalAperturaJornada(true)}>
                <Icon name="plus" size={16} /> Abrir jornada de hoy
              </button>
            </div>
          ) : (
            <p className="cell-sub jn-centrar" style={{ marginTop: 8 }}>
              Solo un usuario con permiso de creación puede abrir la jornada.
            </p>
          )}
        </div>
      ) : null}

      {/* PANEL DE LA JORNADA ABIERTA (hoy o vencida en revisión) */}
      {jornadaActiva && jornadaActiva.estado === ESTADO_JORNADA.ABIERTA ? (
        <PanelJornadaAbierta
          jornada={jornadaActiva}
          cajas={cajasActiva}
          resumenes={resumenesActiva}
          esVencida={esVistaVencida}
          canCreate={canCreate}
          canEdit={canEdit}
          onAbrirCaja={() => setModalAperturaCaja(true)}
          onCerrarCaja={setCajaACerrar}
          onCerrarJornada={() => setCierreJornada(jornadaActiva)}
          onVolverHoy={() => setVistaVencida(null)}
        />
      ) : null}

      {/* VIGENCIAS DE VENDEDORES (solo con permiso de edición) */}
      {canEdit ? <VigenciasSucursalCard vigencias={vigencias} onExtender={abrirModalVigencia} /> : null}

      {/* HISTORIAL DE JORNADAS */}
      <HistorialJornadas historial={panel ? panel.historial : null} />

      {/* MODAL: apertura de jornada de hoy */}
      <ArqueoModal
        open={modalAperturaJornada}
        onClose={() => setModalAperturaJornada(false)}
        modo="apertura"
        titulo="Abrir jornada de hoy"
        descripcion="La bóveda central entrega estos fondos a la sucursal para operar el día."
        inicial={inicialAperturaJornada}
        submitText="Abrir jornada"
        onSubmit={submitAperturaJornada}
      />

      {/* MODAL: cierre de jornada (hoy o vencida) */}
      <ArqueoModal
        open={Boolean(cierreJornada)}
        onClose={() => setCierreJornada(null)}
        modo="cierre"
        titulo={
          cierreJornada && vistaVencida && String(cierreJornada.id) === String(vistaVencida.jornada.id)
            ? 'Cerrar jornada vencida'
            : 'Cerrar jornada del día'
        }
        descripcion={`Confirme el arqueo de cierre de la jornada del ${cierreJornada?.fecha || ''}. Los fondos regresan a la bóveda central.`}
        inicial={inicialCierreJornada}
        teoricoBs={teoricoCierreJornada}
        submitText="Confirmar cierre de jornada" 
        onSubmit={submitCierreJornada}
      />

      {/* MODAL: apertura de caja individual */}
      <ArqueoModal
        open={modalAperturaCaja}
        onClose={() => setModalAperturaCaja(false)}
        modo="apertura"
        titulo="Abrir caja individual"
        descripcion="Fondos con los que inicia el turno de esta caja. Puede abrir y cerrar varias cajas al día (turnos/relevos)."
        inicial={inicialAperturaCaja}
        submitText="Abrir caja"
        onSubmit={submitAperturaCaja}
      />

      {/* MODAL: cierre de caja individual */}
      <ArqueoModal
        open={Boolean(cajaACerrar)}
        onClose={() => setCajaACerrar(null)}
        modo="cierre"
        titulo={`Cerrar caja #${cajaACerrar?.numero ?? ''}`}
        descripcion={`Arqueo de cierre de la caja de ${cajaACerrar?.usuarioNombre || '—'}.`}
        teoricoBs={teoricoCajaACerrar}
        submitText="Confirmar cierre de caja"
        onSubmit={submitCierreCaja}
      />

      {/* MODAL: reapertura excepcional con motivo obligatorio */}
      {modalReabrir ? (
        <Modal open title="Reabrir jornada (excepcional)" onClose={() => setModalReabrir(false)} size="sm">
          <form className="form-grid" onSubmit={submitReapertura} noValidate>
            <p className="cell-sub" style={{ margin: 0 }}>
              La reapertura de una jornada CERRADA es una acción excepcional que quedará registrada en auditoría con su
              usuario, fecha/hora y motivo.
            </p>
            <Field
              label="Motivo de la reapertura"
              required
              error={errorReapertura || undefined}
              htmlFor="jn-motivo-reapertura"
            >
              <textarea
                id="jn-motivo-reapertura"
                className="input"
                rows={3}
                placeholder="Ej: error de conteo detectado en el cierre de la caja #2"
                value={motivoReapertura}
                onChange={(e) => setMotivoReapertura(e.target.value)}
                autoFocus
              />
            </Field>
            <div className="modal-footer span-2">
              <button type="button" className="btn btn-outline" onClick={() => setModalReabrir(false)} disabled={saving}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-danger" disabled={saving}>
                {saving ? <Spinner size={16} /> : <Icon name="alert" size={16} />} Reabrir jornada
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* MODAL: extender vigencia de vendedor */}
      {modalVigencia ? (
        <Modal open title="Extender vigencia de vendedor" onClose={() => setModalVigencia(null)} size="sm">
          <form className="form-grid" onSubmit={submitVigencia} noValidate>
            <p className="cell-sub" style={{ margin: 0 }}>
              Vendedor:{' '}
              <strong>
                {modalVigencia.usuario?.fullName ||
                  modalVigencia.usuario?.username ||
                  modalVigencia.usuario?.email ||
                  modalVigencia.userId}
              </strong>
            </p>
            <Field
              label="Nueva fecha límite"
              htmlFor="jn-fecha-vigencia"
              hint="Vacíe la fecha para dejar la vigencia SIN LÍMITE."
            >
              <input
                id="jn-fecha-vigencia"
                className="input"
                type="date"
                value={fechaVigencia}
                onChange={(e) => setFechaVigencia(e.target.value)}
              />
            </Field>
            <div className="modal-footer span-2">
              <button type="button" className="btn btn-outline" onClick={() => setModalVigencia(null)} disabled={saving}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar vigencia
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}
