import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { actorFromSession } from '../../../shared/services/textilService'
import { listWhere } from '../../../shared/services/firestoreService'
import {
  getPanelTesoreria,
  getBoveda,
  abrirCaja,
  cerrarCaja,
  calcularResumenVentasCaja,
  verificarVigenciaVendedor,
  ESTADO_JORNADA,
  ESTADO_CAJA,
} from '../../../shared/services/ventas/tesoreriaService'
import { formatBs } from '../../../shared/services/ventas/arqueo'
import { anularVenta } from '../../../shared/services/ventas/ventasService'
import { ArqueoModal } from '../../../shared/components/ventas/ArqueoModal'

const MODULE_KEY = 'ventas_micaja'

/** Badge de estado de una venta */
function badgeEstadoVenta(venta) {
  if (venta?.estado === 'COMPLETADA') return <span className="badge badge-success">COMPLETADA</span>
  if (venta?.estado === 'ANULADA') return <span className="badge badge-danger">ANULADA</span>
  return <span className="badge badge-muted">{venta?.estado || '—'}</span>
}

function MiCajaResponsivoStyles() {
  return (
    <style>{`
      .mc-desktop-only { display: block; }
      .mc-mobile-only { display: none; }

      .mc-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 10px;
      }
      .mc-panel-title { font-size: 1rem; font-weight: 700; margin: 0; }
      .mc-ok-detalle { font-size: 0.85rem; margin-top: 3px; }
      .mc-centrar { display: flex; justify-content: center; margin: 10px 0 0; }
      .mc-acciones { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
      .mc-bloqueo-detalle { font-size: 0.85rem; margin-top: 4px; }

      .mc-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .mc-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .mc-mini-title { font-weight: 700; font-size: 0.9rem; }
      .mc-mini-sub { font-size: 0.78rem; color: var(--text-muted, #64748b); }

      @media (max-width: 720px) {
        .mc-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .mc-screen .toolbar .select,
        .mc-screen .toolbar .btn {
          width: 100%;
        }
        .mc-desktop-only { display: none; }
        .mc-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .mc-acciones .btn { width: 100%; }
      }
    `}</style>
  )
}

export default function MiCajaScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, activeBranch, branchOptions, activeRoleRef, can } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [branches, setBranches] = useState(null) // sucursales Firestore (superadmin); null = cargando
  const [panel, setPanel] = useState(null) // getPanelTesoreria con userId
  const [resumenMiCaja, setResumenMiCaja] = useState(null) // ventas de mi caja ABIERTA
  const [vigencia, setVigencia] = useState(null) // verificarVigenciaVendedor (null si no es vendedor)
  const [bovedaCuentas, setBovedaCuentas] = useState([])

  // Modales
  const [modalAbrirCaja, setModalAbrirCaja] = useState(false)
  const [modalCerrarCaja, setModalCerrarCaja] = useState(false)
  const [modalAnular, setModalAnular] = useState(null) // venta a anular
  const [motivoAnulacion, setMotivoAnulacion] = useState('')
  const [errorAnulacion, setErrorAnulacion] = useState('')
  const [saving, setSaving] = useState(false)

  const canView = can(MODULE_KEY, 'view')
  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')

  const esVendedor = activeRoleRef?.roleId === 'role_seller'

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

  const load = async () => {
    if (!companyId || !branchId) {
      setPanel(null)
      setResumenMiCaja(null)
      setVigencia(null)
      return
    }
    // Panel de tesorería enfocado en el usuario logueado (su caja abierta)
    try {
      const p = await getPanelTesoreria(envId, companyId, branchId, user?.uid || null)
      setPanel(p)
      if (p.cajaAbierta) {
        try {
          const res = await calcularResumenVentasCaja(envId, p.cajaAbierta.id)
          setResumenMiCaja(res)
        } catch {
          setResumenMiCaja(null)
        }
      } else {
        setResumenMiCaja(null)
      }
    } catch (e) {
      setPanel(null)
      setResumenMiCaja(null)
      toast.error('No se pudo cargar su caja: ' + (e?.message || 'error desconocido'))
    }
    // Vigencia del vendedor: solo exigida cuando el rol activo es vendedor
    if (esVendedor) {
      try {
        const v = await verificarVigenciaVendedor(envId, user.uid, companyId, branchId, 'role_seller')
        setVigencia(v)
      } catch {
        setVigencia({ vigente: false, assignment: null, venceEn: null, asignaciones: [] })
      }
    } else {
      setVigencia(null)
    }
    // Cuentas de la bóveda como sugerencia para el arqueo de apertura
    try {
      const b = await getBoveda(envId, companyId)
      setBovedaCuentas(b?.cuentas || [])
    } catch {
      setBovedaCuentas([])
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, branchId, esVendedor, user?.uid])

  // -------------------------------------------------------------------------
  // DERIVADOS
  // -------------------------------------------------------------------------

  const jornadaHoy = panel?.jornadaHoy || null
  const cajaAbierta = panel?.cajaAbierta || null

  // Bloqueo por vigencia vencida o sin asignación (solo para rol vendedor)
  const bloqueoVigencia = esVendedor && vigencia !== null && !vigencia.vigente
  const sinAsignacion = !vigencia?.assignment && (vigencia?.asignaciones || []).length === 0
  const detalleBloqueo = sinAsignacion ? 'SIN VIGENCIA' : 'VENCIDO'

  // Teórico actual de mi caja = apertura + ventas completadas
  const teoricoMiCaja = cajaAbierta
    ? Number((Number(cajaAbierta.apertura?.totalBs || 0) + Number(resumenMiCaja?.ventasBs || 0)).toFixed(2))
    : null

  // Mis cajas del día (turnos/relevos)
  const misCajas = useMemo(
    () =>
      (panel?.cajas || [])
        .filter((c) => String(c.usuarioId) === String(user?.uid || ''))
        .sort((a, b) => Number(a.numero || 0) - Number(b.numero || 0)),
    [panel, user]
  )

  // Ventas de mi caja abierta, más recientes primero
  const ventasDeMiCaja = useMemo(() => {
    const list = resumenMiCaja?.ventas || []
    return [...list].sort((a, b) =>
      `${b.fecha || ''} ${b.hora || ''}`.localeCompare(`${a.fecha || ''} ${a.hora || ''}`)
    )
  }, [resumenMiCaja])

  // Payload de vigencia exigido por el servicio al abrir caja (solo vendedores)
  const construirVigenciaPayload = () => {
    if (!esVendedor) return null
    return {
      requerida: true,
      vigente: Boolean(vigencia?.vigente),
      validFrom: vigencia?.assignment?.startDate || null,
      validUntil: vigencia?.assignment?.expiryDate || null,
      validUntilMs: vigencia?.venceEn ? vigencia.venceEn.getTime() : null,
    }
  }

  // -------------------------------------------------------------------------
  // ACCIONES
  // -------------------------------------------------------------------------

  const submitAperturaCaja = async (arqueo) => {
    const { numero } = await abrirCaja(envId, {
      jornada: jornadaHoy,
      usuario: {
        usuarioId: user?.uid,
        usuarioNombre: user?.fullName || user?.displayName || user?.email || 'Usuario',
      },
      arqueo,
      vigencia: construirVigenciaPayload(),
    })
    toast.success(`Caja #${numero} abierta.`)
    setModalAbrirCaja(false)
    load()
  }

  const submitCierreCaja = async (arqueo) => {
    const caja = cajaAbierta
    const { diferencia, teorico } = await cerrarCaja(envId, caja, arqueo, actor)
    const msg =
      diferencia.tipo === 'cuadrada'
        ? `Caja #${caja.numero} cerrada. Arqueo cuadrado (${formatBs(teorico)} Bs teóricos).`
        : `Caja #${caja.numero} cerrada con ${diferencia.tipo} de ${formatBs(diferencia.monto)} Bs (teórico ${formatBs(teorico)} Bs).`
    if (diferencia.tipo === 'cuadrada') toast.success(msg)
    else toast.warning(msg)
    setModalCerrarCaja(false)
    load()
  }

  const submitAnulacion = async (e) => {
    e.preventDefault()
    const motivo = motivoAnulacion.trim()
    if (motivo.length < 5) {
      setErrorAnulacion('El motivo de la anulación es obligatorio (mínimo 5 caracteres).')
      return
    }
    setSaving(true)
    try {
      await anularVenta(envId, modalAnular, motivo, actor)
      toast.success(`Venta ${modalAnular.codigo} anulada: el stock fue restaurado.`)
      setModalAnular(null)
      load()
    } catch (err) {
      setErrorAnulacion(err?.message || 'No se pudo anular la venta.')
    } finally {
      setSaving(false)
    }
  }

  // -------------------------------------------------------------------------
  // GATES DE RENDER
  // -------------------------------------------------------------------------

  if (!companyId) {
    return (
      <div className="mc-screen">
        <MiCajaResponsivoStyles />
        <PageHeader
          icon="user"
          title="Mi Caja"
          description="Su caja individual de la jornada del día: apertura, ventas, anulaciones y cierre con arqueo."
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
          icon="user"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa y la sucursal donde desea operar su caja.'
              : 'Active una empresa en la barra de contexto para operar su caja.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="mc-screen">
        <MiCajaResponsivoStyles />
        <PageHeader
          icon="user"
          title="Mi Caja"
          description="Su caja individual de la jornada del día: apertura, ventas, anulaciones y cierre con arqueo."
        />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar Mi Caja. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  // Superadmin: mientras cargan las sucursales de la empresa elegida
  if (isSuperAdmin && branches === null) {
    return (
      <div className="mc-screen">
        <MiCajaResponsivoStyles />
        <PageHeader
          icon="user"
          title="Mi Caja"
          description="Su caja individual de la jornada del día: apertura, ventas, anulaciones y cierre con arqueo."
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
      <div className="mc-screen">
        <MiCajaResponsivoStyles />
        <PageHeader
          icon="user"
          title="Mi Caja"
          description="Su caja individual de la jornada del día: apertura, ventas, anulaciones y cierre con arqueo."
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
              : 'Active una sucursal en la barra de contexto para operar su caja.'
          }
        />
      </div>
    )
  }

  // BLOQUEO POR VIGENCIA: el vendedor no puede abrir caja ni vender
  if (bloqueoVigencia) {
    return (
      <div className="mc-screen">
        <MiCajaResponsivoStyles />
        <PageHeader
          icon="user"
          title="Mi Caja"
          description="Su caja individual de la jornada del día: apertura, ventas, anulaciones y cierre con arqueo."
        />
        <div className="toolbar">
          <span className="list-count">Sucursal: {branch?.name || '—'}</span>
          <button type="button" className="btn btn-outline" onClick={load}>
            <Icon name="refresh" size={16} /> Actualizar
          </button>
        </div>
        <div className="teso-bloqueo">
          <Icon name="ban" size={20} />
          <div>
            <strong>Su permiso de venta está {detalleBloqueo}.</strong> No puede abrir caja ni vender hasta que el
            administrador extienda su fecha límite.
            {vigencia?.venceEn ? (
              <div className="mc-bloqueo-detalle">
                Vigencia vencida desde:{' '}
                {vigencia.venceEn.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' })}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  // -------------------------------------------------------------------------
  // CONTENIDO PRINCIPAL
  // -------------------------------------------------------------------------

  return (
    <div className="mc-screen">
      <MiCajaResponsivoStyles />
      <PageHeader
        icon="user"
        title="Mi Caja"
        description="Su caja individual de la jornada del día: apertura, ventas, anulaciones y cierre con arqueo."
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

        <span className="list-count">Sucursal: {branch?.name || '—'}</span>

        <button type="button" className="btn btn-outline" onClick={load}>
          <Icon name="refresh" size={16} /> Actualizar
        </button>
      </div>

      {!panel ? (
        <TableLoading />
      ) : !jornadaHoy ? (
        /* La jornada de hoy no está abierta */
        <EmptyState
          icon="clock"
          title="La jornada de hoy no está abierta"
          description="Pida al encargado que la abra. La jornada diaria de la sucursal debe estar ABIERTA para poder abrir su caja y vender."
        />
      ) : jornadaHoy.estado === ESTADO_JORNADA.CERRADA ? (
        /* Jornada de hoy cerrada */
        <div className="card">
          <div className="teso-card">
            <span className="teso-card-label">Jornada cerrada · {jornadaHoy.fecha}</span>
            <span className="teso-card-value">{formatBs(jornadaHoy.cierre?.totalBs)} Bs</span>
            <span className="teso-card-sub">
              La jornada de hoy ya fue cerrada con arqueo de cierre. No se puede vender; solo un administrador puede
              reabrirla de forma excepcional (con auditoría).
            </span>
          </div>
        </div>
      ) : (
        <>
          {/* JORNADA ABIERTA — MI CAJA */}
          {cajaAbierta ? (
            <div className="card">
              <div className="teso-ok">
                <Icon name="check" size={17} />
                <div>
                  <strong>Caja #{cajaAbierta.numero} abierta</strong>
                  <div className="mc-ok-detalle">
                    Apertura: <strong>{formatBs(cajaAbierta.apertura?.totalBs)} Bs</strong> · Teórico actual:{' '}
                    <strong>{formatBs(teoricoMiCaja)} Bs</strong> · Ventas:{' '}
                    <strong>{Number(resumenMiCaja?.cantidadVentas || 0)}</strong> (
                    {formatBs(resumenMiCaja?.ventasBs)} Bs) · Anuladas:{' '}
                    <strong>{Number(resumenMiCaja?.anuladas || 0)}</strong> ({formatBs(resumenMiCaja?.anuladasBs)} Bs)
                  </div>
                </div>
              </div>
              <div className="mc-acciones">
                {canEdit ? (
                  <button type="button" className="btn btn-primary" onClick={() => setModalCerrarCaja(true)}>
                    <Icon name="lock" size={16} /> Cerrar mi caja
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="card">
              <EmptyState
                icon="coins"
                title="No tiene una caja abierta"
                description="Abra su caja con el arqueo de apertura para comenzar a vender en el Punto de Venta. Puede abrir y cerrar varias cajas al día (turnos/relevos)."
              />
              {canCreate ? (
                <div className="mc-centrar">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setModalAbrirCaja(true)}
                    disabled={esVendedor && !vigencia}
                    title={
                      esVendedor && !vigencia
                        ? 'Verificando su vigencia de venta…'
                        : 'La bóveda/sucursal entrega estos fondos a su turno'
                    }
                  >
                    <Icon name="plus" size={16} /> Abrir mi caja
                  </button>
                </div>
              ) : (
                <p className="cell-sub mc-centrar" style={{ marginTop: 8 }}>
                  Solo un usuario con permiso de creación puede abrir caja.
                </p>
              )}
            </div>
          )}

          {/* MIS CAJAS DEL DÍA — TABLA (desktop) */}
          <div className="card mc-desktop-only" style={{ marginTop: 16 }}>
            <div className="mc-panel-head">
              <h3 className="mc-panel-title">Mis cajas del día</h3>
              <span className="cell-sub">{misCajas.length} caja(s)</span>
            </div>
            <div className="table-wrap">
              <table className="table" aria-label="Mis cajas del día">
                <thead>
                  <tr>
                    <th>N.º</th>
                    <th>Estado</th>
                    <th>Apertura</th>
                    <th>Cierre</th>
                    <th>Diferencia</th>
                  </tr>
                </thead>
                <tbody>
                  {misCajas.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <EmptyState
                          icon="inbox"
                          title="Sin cajas suyas en la jornada de hoy"
                          description="Cuando abra su caja, aparecerá aquí con su estado y arqueos."
                        />
                      </td>
                    </tr>
                  ) : (
                    misCajas.map((c) => {
                      const cerrada = c.estado === ESTADO_CAJA.CERRADA
                      const dif = c.diferenciaCierre
                      return (
                        <tr key={c.id}>
                          <td className="cell-main">#{c.numero}</td>
                          <td>
                            {cerrada ? (
                              <span className="badge badge-muted">CERRADA</span>
                            ) : (
                              <span className="badge badge-success">ABIERTA</span>
                            )}
                          </td>
                          <td>
                            <span className="price-pill">{formatBs(c.apertura?.totalBs)} Bs</span>
                          </td>
                          <td>{c.cierre ? `${formatBs(c.cierre.totalBs)} Bs` : <span className="cell-sub">—</span>}</td>
                          <td>
                            {cerrada && dif ? (
                              dif.tipo === 'cuadrada' ? (
                                <span className="badge badge-success">Cuadrada</span>
                              ) : dif.tipo === 'sobrante' ? (
                                <span className="badge badge-warning">Sobrante {formatBs(dif.monto)} Bs</span>
                              ) : (
                                <span className="badge badge-danger">Faltante {formatBs(dif.monto)} Bs</span>
                              )
                            ) : (
                              <span className="cell-sub">—</span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* MIS CAJAS DEL DÍA — CARDS (móvil) */}
          <div className="mc-mobile-only" style={{ marginTop: 16 }} aria-label="Mis cajas del día">
            <h3 className="mc-panel-title">Mis cajas del día</h3>
            {misCajas.length === 0 ? (
              <EmptyState
                icon="inbox"
                title="Sin cajas suyas en la jornada de hoy"
                description="Cuando abra su caja, aparecerá aquí con su estado y arqueos."
              />
            ) : (
              misCajas.map((c) => {
                const cerrada = c.estado === ESTADO_CAJA.CERRADA
                const dif = c.diferenciaCierre
                return (
                  <div className="mc-mini-card" key={c.id}>
                    <div className="mc-mini-top">
                      <span className="mc-mini-title">Caja #{c.numero}</span>
                      {cerrada ? (
                        <span className="badge badge-muted">CERRADA</span>
                      ) : (
                        <span className="badge badge-success">ABIERTA</span>
                      )}
                    </div>
                    <div className="mc-mini-sub">
                      Apertura: <strong>{formatBs(c.apertura?.totalBs)} Bs</strong> · Cierre:{' '}
                      <strong>{c.cierre ? `${formatBs(c.cierre.totalBs)} Bs` : '—'}</strong>
                    </div>
                    {cerrada && dif ? (
                      <div className="mc-mini-sub">
                        {dif.tipo === 'cuadrada'
                          ? 'Arqueo cuadrado'
                          : `${dif.tipo === 'sobrante' ? 'Sobrante' : 'Faltante'}: ${formatBs(dif.monto)} Bs`}
                      </div>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>

          {/* VENTAS DE MI CAJA ABIERTA — TABLA (desktop) */}
          {cajaAbierta ? (
            <div className="card mc-desktop-only" style={{ marginTop: 16 }}>
              <div className="mc-panel-head">
                <h3 className="mc-panel-title">Ventas de mi caja actual</h3>
                <span className="cell-sub">{ventasDeMiCaja.length} venta(s)</span>
              </div>
              <div className="table-wrap">
                <table className="table" aria-label="Ventas de mi caja abierta">
                  <thead>
                    <tr>
                      <th>Hora</th>
                      <th>Código</th>
                      <th>Total Bs</th>
                      <th>Estado</th>
                      {canEdit ? <th className="cell-actions">Acciones</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {ventasDeMiCaja.length === 0 ? (
                      <tr>
                        <td colSpan={canEdit ? 5 : 4}>
                          <EmptyState
                            icon="inbox"
                            title="Aún no hay ventas en esta caja"
                            description="Las ventas que registre en el Punto de Venta aparecerán aquí."
                          />
                        </td>
                      </tr>
                    ) : (
                      ventasDeMiCaja.map((v) => (
                        <tr key={v.id}>
                          <td className="cell-main">{v.hora || '—'}</td>
                          <td>{v.codigo || '—'}</td>
                          <td>
                            <span className="price-pill">{formatBs(v.totales?.totalBs ?? v.totalBs ?? 0)} Bs</span>
                          </td>
                          <td>
                            {badgeEstadoVenta(v)}
                            {v.estado === 'ANULADA' && v.motivoAnulacion ? (
                              <span className="cell-sub"> {v.motivoAnulacion}</span>
                            ) : null}
                          </td>
                          {canEdit ? (
                            <td className="cell-actions">
                              {v.estado === 'COMPLETADA' ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger-soft"
                                  onClick={() => {
                                    setMotivoAnulacion('')
                                    setErrorAnulacion('')
                                    setModalAnular(v)
                                  }}
                                >
                                  <Icon name="ban" size={14} /> Anular
                                </button>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {/* VENTAS DE MI CAJA ABIERTA — CARDS (móvil) */}
          {cajaAbierta ? (
            <div className="mc-mobile-only" style={{ marginTop: 16 }} aria-label="Ventas de mi caja abierta">
              <h3 className="mc-panel-title">Ventas de mi caja actual</h3>
              {ventasDeMiCaja.length === 0 ? (
                <EmptyState
                  icon="inbox"
                  title="Aún no hay ventas en esta caja"
                  description="Las ventas que registre en el Punto de Venta aparecerán aquí."
                />
              ) : (
                ventasDeMiCaja.map((v) => (
                  <div className="mc-mini-card" key={v.id}>
                    <div className="mc-mini-top">
                      <span className="mc-mini-title">{v.codigo || '—'}</span>
                      {badgeEstadoVenta(v)}
                    </div>
                    <div className="mc-mini-sub">
                      Hora: <strong>{v.hora || '—'}</strong> · Total:{' '}
                      <strong>{formatBs(v.totales?.totalBs ?? v.totalBs ?? 0)} Bs</strong>
                    </div>
                    {v.estado === 'ANULADA' && v.motivoAnulacion ? (
                      <div className="mc-mini-sub">Motivo: {v.motivoAnulacion}</div>
                    ) : null}
                    {canEdit && v.estado === 'COMPLETADA' ? (
                      <div className="mc-mini-top">
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => {
                            setMotivoAnulacion('')
                            setErrorAnulacion('')
                            setModalAnular(v)
                          }}
                        >
                          <Icon name="ban" size={14} /> Anular
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          ) : null}
        </>
      )}

      {/* MODAL: apertura de mi caja */}
      <ArqueoModal
        open={modalAbrirCaja}
        onClose={() => setModalAbrirCaja(false)}
        modo="apertura"
        titulo="Abrir mi caja"
        descripcion="Fondos con los que inicia su turno de venta. El sistema valida que la jornada de hoy esté abierta y su vigencia vigente."
        cuentasSugeridas={bovedaCuentas}
        submitText="Abrir mi caja"
        onSubmit={submitAperturaCaja}
      />

      {/* MODAL: cierre de mi caja */}
      <ArqueoModal
        open={modalCerrarCaja}
        onClose={() => setModalCerrarCaja(false)}
        modo="cierre"
        titulo={`Cerrar mi caja #${cajaAbierta?.numero ?? ''}`}
        descripcion="Confirme el conteo del dinero al terminar su turno. El sistema comparará contra el monto teórico (apertura + ventas)."
        teoricoBs={teoricoMiCaja}
        submitText="Confirmar cierre de mi caja"
        onSubmit={submitCierreCaja}
      />

      {/* MODAL: anular venta con motivo obligatorio */}
      {modalAnular ? (
        <Modal open title={`Anular venta ${modalAnular.codigo || ''}`} onClose={() => setModalAnular(null)} size="sm">
          <form className="form-grid" onSubmit={submitAnulacion} noValidate>
            <p className="cell-sub" style={{ margin: 0 }}>
              La venta quedará como ANULADA, el stock se restaurará automáticamente y el monto teórico de su caja bajará
              al recalcular.
            </p>
            <Field
              label="Motivo de la anulación"
              required
              error={errorAnulacion || undefined}
              htmlFor="mc-motivo-anulacion"
            >
              <textarea
                id="mc-motivo-anulacion"
                className="input"
                rows={3}
                placeholder="Ej: el cliente devolvió la tela por error de color"
                value={motivoAnulacion}
                onChange={(e) => setMotivoAnulacion(e.target.value)}
                autoFocus
              />
            </Field>
            <div className="modal-footer span-2">
              <button type="button" className="btn btn-outline" onClick={() => setModalAnular(null)} disabled={saving}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-danger" disabled={saving}>
                {saving ? <Spinner size={16} /> : <Icon name="ban" size={16} />} Anular venta
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}
