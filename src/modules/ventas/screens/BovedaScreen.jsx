import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState } from '../../../shared/components/Common'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { actorFromSession } from '../../../shared/services/textilService'
import {
  getBoveda,
  guardarBoveda,
  listarMovimientosBoveda,
} from '../../../shared/services/ventas/tesoreriaService'
import { TODAS_DENOMINACIONES, formatBs } from '../../../shared/services/ventas/arqueo'
import { ArqueoModal } from '../../../shared/components/ventas/ArqueoModal'

const MODULE_KEY = 'ventas_boveda'

// Etiquetas de los tipos de movimiento de bóveda (badge + texto legible)
const TIPO_MOV = {
  ENTREGA_JORNADA: { texto: 'Entrega a jornada', cls: 'badge-soft' },
  RECEPCION_JORNADA: { texto: 'Recepción de jornada', cls: 'badge-success' },
  AJUSTE_INVENTARIO: { texto: 'Ajuste manual', cls: 'badge-muted' },
}

function BovedaResponsivoStyles() {
  return (
    <style>{`
      .bv-desktop-only { display: block; }
      .bv-mobile-only { display: none; }

      .bv-desglose {
        margin-top: 14px;
        padding-top: 10px;
        border-top: 1px dashed var(--border-color, #e2e8f0);
        display: flex;
        flex-direction: column;
      }
      .bv-desglose-titulo {
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-muted, #64748b);
        margin-bottom: 4px;
      }
      .bv-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 12px;
      }
      .bv-panel-title { font-size: 1rem; font-weight: 700; margin: 0; }

      .bv-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .bv-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .bv-mini-title { font-weight: 700; font-size: 0.9rem; }
      .bv-mini-sub { font-size: 0.78rem; color: var(--text-muted, #64748b); }

      @media (max-width: 720px) {
        .bv-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .bv-screen .toolbar .select,
        .bv-screen .toolbar .btn {
          width: 100%;
        }
        .bv-desktop-only { display: none; }
        .bv-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }
    `}</style>
  )
}

export default function BovedaScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, activeRoleRef, can } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [boveda, setBoveda] = useState(null)
  const [movimientos, setMovimientos] = useState(null)
  const [modalAjuste, setModalAjuste] = useState(false)

  const canView = can(MODULE_KEY, 'view')
  const canEdit = can(MODULE_KEY, 'edit')

  // Superadministrador: la empresa se elige localmente; el resto usa la empresa activa
  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  // La bóveda es EXCLUSIVA del Administrador de empresa (el superadmin puede auditar/ajustar)
  const esAdminEmpresa = isSuperAdmin || activeRoleRef?.roleId === 'role_admin'

  // Identidad estable para el ArqueoModal (evita reiniciar el formulario en cada render)
  const cuentasSugeridas = useMemo(() => boveda?.cuentas || [], [boveda])

  const load = async () => {
    if (!companyId) {
      setBoveda(null)
      setMovimientos(null)
      return
    }
    try {
      const [b, movs] = await Promise.all([
        getBoveda(envId, companyId),
        listarMovimientosBoveda(envId, companyId, 30),
      ])
      setBoveda(b)
      setMovimientos(movs)
    } catch (e) {
      setBoveda(null)
      setMovimientos([])
      toast.error('No se pudo cargar la bóveda: ' + (e?.message || 'error desconocido'))
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  // Ajuste manual del capital central (el ArqueoModal muestra el error si falla)
  const guardarAjuste = async (arqueo) => {
    await guardarBoveda(envId, companyId, arqueo, arqueo.cuentas, {
      actor,
      descripcion: 'Ajuste manual desde Bóveda',
    })
    toast.success('Capital de la bóveda actualizado.')
    setModalAjuste(false)
    load()
  }

  // Totales del panel (bóveda sin documento = capital en cero)
  const efectivo = boveda?.efectivo || null
  const cuentas = boveda?.cuentas || []
  const totalEfectivo = Number(efectivo?.totalBs) || 0
  const totalCuentas = cuentas.reduce((a, c) => a + (Number(c?.monto) || 0), 0)
  const totalBoveda = Number(boveda?.totalBs) || totalEfectivo + totalCuentas

  if (!companyId) {
    return (
      <div className="bv-screen">
        <BovedaResponsivoStyles />
        <PageHeader
          icon="lock"
          title="Bóveda"
          description="Capital central en efectivo (cortes de billetes/monedas) y saldos de cuentas QR/bancos. Entrega y recibe fondos de las jornadas diarias."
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
          icon="lock"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuya bóveda central desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar su bóveda.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="bv-screen">
        <BovedaResponsivoStyles />
        <PageHeader
          icon="lock"
          title="Bóveda"
          description="Capital central en efectivo (cortes de billetes/monedas) y saldos de cuentas QR/bancos."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar la Bóveda. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  if (!esAdminEmpresa) {
    return (
      <div className="bv-screen">
        <BovedaResponsivoStyles />
        <PageHeader
          icon="lock"
          title="Bóveda"
          description="Capital central en efectivo (cortes de billetes/monedas) y saldos de cuentas QR/bancos."
        />
        <EmptyState
          icon="shield"
          title="Acceso exclusivo del Administrador de la empresa"
          description="La Bóveda central solo puede ser consultada y ajustada por el Administrador de la empresa."
        />
      </div>
    )
  }

  return (
    <div className="bv-screen">
      <BovedaResponsivoStyles />
      <PageHeader
        icon="lock"
        title="Bóveda"
        description="Capital central en efectivo (cortes de billetes/monedas) y saldos de cuentas QR/bancos. Entrega y recibe fondos de las jornadas diarias."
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
        <span className="list-count">{movimientos ? `${movimientos.length} movimiento(s)` : ''}</span>
        {canEdit ? (
          <button type="button" className="btn btn-primary" onClick={() => setModalAjuste(true)}>
            <Icon name="coins" size={16} /> Ajustar capital
          </button>
        ) : null}
      </div>

      {/* PANEL DE CAPITAL CENTRAL */}
      <div className="card bv-panel">
        <div className="bv-panel-head">
          <h3 className="bv-panel-title">Capital central</h3>
          {canEdit ? (
            <button type="button" className="btn btn-sm btn-outline" onClick={() => setModalAjuste(true)}>
              <Icon name="pencil" size={14} /> Ajustar capital
            </button>
          ) : null}
        </div>

        <div className="teso-cards">
          <div className="teso-card">
            <span className="teso-card-label">Total Bóveda</span>
            <span className="teso-card-value">{formatBs(totalBoveda)} Bs</span>
            <span className="teso-card-sub">Efectivo + cuentas QR/bancos</span>
          </div>
          <div className="teso-card">
            <span className="teso-card-label">Efectivo</span>
            <span className="teso-card-value">{formatBs(totalEfectivo)} Bs</span>
            <span className="teso-card-sub">
              {efectivo?.modo === 'total' ? 'Ingresado como monto directo' : 'Conteo por cortes'}
            </span>
          </div>
          <div className="teso-card">
            <span className="teso-card-label">QR / Bancos</span>
            <span className="teso-card-value">{formatBs(totalCuentas)} Bs</span>
            <span className="teso-card-sub">{cuentas.length} cuenta(s)</span>
          </div>
        </div>

        {/* Desglose: cortes con cantidad > 0 + cuentas QR/banco */}
        <div className="bv-desglose">
          <span className="bv-desglose-titulo">Desglose del capital</span>
          {TODAS_DENOMINACIONES.map((d) => {
            const cant = Number(efectivo?.cortes?.[d.key]) || 0
            if (cant <= 0) return null
            return (
              <div className="teso-corte-linea" key={d.key}>
                <span>
                  {d.etiqueta} × {cant}
                </span>
                <strong>{formatBs(cant * d.valor)} Bs</strong>
              </div>
            )
          })}
          {cuentas.map((c) => (
            <div className="teso-corte-linea" key={c.id}>
              <span>
                <Icon name={c.tipo === 'banco' ? 'building' : 'phone'} size={13} /> {c.nombre} (
                {c.tipo === 'banco' ? 'Banco' : 'QR'})
              </span>
              <strong>{formatBs(c.monto)} Bs</strong>
            </div>
          ))}
          {totalEfectivo === 0 && cuentas.length === 0 ? (
            <span className="cell-sub">Sin efectivo ni cuentas registradas. Use «Ajustar capital» para definir el capital central.</span>
          ) : null}
        </div>

        <div className="teso-ok" style={{ marginTop: 12 }}>
          <Icon name="info" size={17} />
          <span>La bóveda entrega los fondos de apertura de cada Jornada Diaria y recibe los fondos al cierre.</span>
        </div>
      </div>

      {/* HISTORIAL DE MOVIMIENTOS — TABLA (desktop) */}
      <div className="card bv-desktop-only" style={{ marginTop: 16 }}>
        <div className="bv-panel-head">
          <h3 className="bv-panel-title">Historial de movimientos</h3>
        </div>
        <div className="table-wrap">
          <table className="table" aria-label="Historial de movimientos de bóveda">
            <thead>
              <tr>
                <th>Fecha / hora</th>
                <th>Tipo</th>
                <th>Sucursal</th>
                <th>Descripción</th>
                <th>Total Bs</th>
              </tr>
            </thead>
            <tbody>
              {!movimientos ? (
                <tr>
                  <td colSpan={5}>
                    <TableLoading />
                  </td>
                </tr>
              ) : movimientos.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon="history"
                      title="Sin movimientos registrados"
                      description="Aquí aparecen las entregas de apertura, las recepciones de cierre de jornadas y los ajustes manuales de capital."
                    />
                  </td>
                </tr>
              ) : (
                movimientos.map((m) => {
                  const meta = TIPO_MOV[m.tipo] || { texto: m.tipo || '—', cls: 'badge-muted' }
                  return (
                    <tr key={m.id}>
                      <td>
                        <span className="cell-main">{m.fecha || '—'}</span>
                        <span className="cell-sub">{m.hora || ''}</span>
                      </td>
                      <td>
                        <span className={`badge ${meta.cls}`}>{meta.texto}</span>
                      </td>
                      <td>{m.branchNombre || <span className="cell-sub">—</span>}</td>
                      <td>{m.descripcion || <span className="cell-sub">—</span>}</td>
                      <td>
                        <span className="price-pill">{formatBs(m.totalBs)} Bs</span>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* HISTORIAL DE MOVIMIENTOS — CARDS (móvil) */}
      <div className="bv-mobile-only" style={{ marginTop: 16 }} aria-label="Historial de movimientos de bóveda">
        <h3 className="bv-panel-title">Historial de movimientos</h3>
        {!movimientos ? (
          <TableLoading />
        ) : movimientos.length === 0 ? (
          <EmptyState
            icon="history"
            title="Sin movimientos registrados"
            description="Aquí aparecen las entregas de apertura, las recepciones de cierre de jornadas y los ajustes manuales de capital."
          />
        ) : (
          movimientos.map((m) => {
            const meta = TIPO_MOV[m.tipo] || { texto: m.tipo || '—', cls: 'badge-muted' }
            return (
              <div className="bv-mini-card" key={m.id}>
                <div className="bv-mini-top">
                  <span className={`badge ${meta.cls}`}>{meta.texto}</span>
                  <span className="cell-sub">
                    {m.fecha || '—'} {m.hora || ''}
                  </span>
                </div>
                <div className="bv-mini-title">{formatBs(m.totalBs)} Bs</div>
                <div className="bv-mini-sub">
                  Sucursal: <strong>{m.branchNombre || '—'}</strong>
                </div>
                {m.descripcion ? <div className="bv-mini-sub">{m.descripcion}</div> : null}
              </div>
            )
          })
        )}
      </div>

      {/* MODAL DE AJUSTE DE CAPITAL (arqueo en modo edición) */}
      <ArqueoModal
        open={modalAjuste}
        onClose={() => setModalAjuste(false)}
        modo="edicion"
        titulo="Ajustar capital de la Bóveda"
        descripcion="Defina el efectivo por cortes de billetes/monedas y los saldos de cuentas QR/banco que conforman el capital central de la empresa."
        inicial={boveda?.efectivo || null}
        cuentasSugeridas={cuentasSugeridas}
        submitText="Guardar ajuste"
        onSubmit={guardarAjuste}
      />
    </div>
  )
}
