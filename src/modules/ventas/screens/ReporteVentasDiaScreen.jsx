
import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { EmptyState } from '../../../shared/components/Common'
import { Icon } from '../../../shared/components/Icon'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listWhere } from '../../../shared/services/firestoreService'
import { fechaOperativaISO, formatBs } from '../../../shared/services/ventas/arqueo'
import {
  listarVentasDelDia,
  agruparVentasPorUsuario,
} from '../../../shared/services/ventas/reportesService'
import {
  agruparVentasPorSucursal,
  construirReporteVentasDia,
} from '../../../shared/services/ventas/reportesVentasDia'
import PdfViewer from '../../../shared/components/pdf/PdfViewer'

const MODULE_KEY = 'ventas_reporte_ventas_dia'

const estilos = `
.rvd-screen { display:flex; flex-direction:column; gap:14px; }
.rvd-filters { display:grid; grid-template-columns:repeat(3,minmax(180px,1fr)); gap:10px; }
.rvd-filter { display:flex; flex-direction:column; gap:5px; min-width:0; }
.rvd-filter label { font-size:12px; color:var(--text-muted); }
.rvd-actions { display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap; }
.rvd-seg { display:inline-flex; border:1px solid var(--border-color); border-radius:10px; overflow:hidden; width:max-content; max-width:100%; }
.rvd-seg button { display:inline-flex; align-items:center; gap:6px; padding:8px 14px; border:none; background:var(--surface-card,#fff); color:var(--text); font-size:12.5px; font-weight:600; cursor:pointer; }
.rvd-seg button + button { border-left:1px solid var(--border-color); }
.rvd-seg button.active { background:var(--primary,#059669); color:#fff; }
.rvd-summary { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; }
.rvd-stat { padding:12px; border:1px solid var(--border-color); border-radius:10px; background:var(--surface-card); min-width:0; }
.rvd-stat span { display:block; font-size:11px; color:var(--text-muted); }
.rvd-stat strong { display:block; margin-top:5px; font-size:18px; overflow-wrap:anywhere; }
.rvd-table-wrap { overflow-x:auto; border:1px solid var(--border-color); border-radius:10px; }
.rvd-table { width:100%; min-width:720px; border-collapse:collapse; font-size:12px; }
.rvd-table th,.rvd-table td { padding:10px; text-align:left; border-bottom:1px solid var(--border-color); }
.rvd-table th { background:var(--surface-2); color:var(--text-muted); }
.rvd-table .num { text-align:right; white-space:nowrap; }
.rvd-table tfoot { font-weight:700; background:var(--surface-2); }
.rvd-sucursal-head { padding:10px 12px; background:var(--surface-2); font-weight:800; font-size:12.5px; color:var(--primary,#059669); border-bottom:1px solid var(--border-color); }
.rvd-mobile { display:none; flex-direction:column; gap:9px; }
.rvd-card { padding:12px; border:1px solid var(--border-color); border-radius:10px; display:flex; flex-direction:column; gap:8px; }
.rvd-card-titulo { font-weight:800; color:var(--primary,#059669); font-size:13px; }
.rvd-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.rvd-grid span { display:block; color:var(--text-muted); font-size:10px; }
.rvd-grid strong { display:block; font-size:13px; }
@media(max-width:760px) {
 .rvd-filters { grid-template-columns:1fr; }
 .rvd-summary { grid-template-columns:repeat(2,minmax(0,1fr)); }
 .rvd-actions { justify-content:stretch; }
 .rvd-actions .btn { flex:1 1 100%; justify-content:center; }
 .rvd-table-wrap { display:none; }
 .rvd-mobile { display:flex; }
}
`

async function cargarSucursales(envId, companyId) {
  const docs = await listWhere(
    envId,
    'branches',
    [['companyId', '=', companyId]]
  )

  return docs
    .filter((b) => !b.deleted && b.enabled !== false)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'))
}

export default function ReporteVentasDiaScreen() {
  const { envId } = useEnvironment()

  const {
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    branchOptions,
    profile,
    can,
  } = useAuth()

  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [sucursalesAdmin, setSucursalesAdmin] = useState([])
  const [fecha, setFecha] = useState(fechaOperativaISO())
  const [vista, setVista] = useState('usuario') // 'usuario' | 'sucursal'
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [pdf, setPdf] = useState(null)

  const canView = can(MODULE_KEY, 'view')

  const company = isSuperAdmin
    ? visibleCompanies.find((x) => x.id === selectedCompanyId) || null
    : activeCompany

  const companyId = company?.id || null

  // Para usuarios normales se usan TODAS las sucursales asignadas.
  // Nunca se usa una lista general de sucursales de la empresa.
  const sucursalesVisibles = isSuperAdmin
    ? sucursalesAdmin
    : branchOptions

  const sucursalesAutorizadas = useMemo(
    () => sucursalesVisibles.filter(
      (b) => !b.deleted && b.enabled !== false
    ),
    [sucursalesVisibles]
  )

  const sucursalSeleccionada = useMemo(
    () => sucursalesAutorizadas.find(
      (b) => String(b.id) === String(selectedBranchId)
    ) || null,
    [sucursalesAutorizadas, selectedBranchId]
  )

  const idsAutorizados = useMemo(
    () => sucursalesAutorizadas.map((b) => String(b.id)),
    [sucursalesAutorizadas]
  )

  const sucursalLabel = sucursalSeleccionada
    ? sucursalSeleccionada.name
    : 'Todas las sucursales autorizadas'

  useEffect(() => {
    setSelectedCompanyId('')
    setSelectedBranchId('')
    setSucursalesAdmin([])
    setData(null)
    setPdf(null)
    setFecha(fechaOperativaISO())
  }, [envId])

  useEffect(() => {
    let cancelled = false

    setSelectedBranchId('')
    setData(null)
    setPdf(null)
    setSucursalesAdmin([])

    if (!isSuperAdmin || !companyId) return undefined

    cargarSucursales(envId, companyId)
      .then((result) => {
        if (!cancelled) setSucursalesAdmin(result)
      })
      .catch(() => {
        if (!cancelled) {
          toast.error('No se pudieron cargar las sucursales.')
        }
      })

    return () => { cancelled = true }
  }, [envId, companyId, isSuperAdmin])

  useEffect(() => {
    let cancelled = false

    async function load() {
      setData(null)
      setPdf(null)

      if (!companyId || !fecha || idsAutorizados.length === 0) {
        setLoading(false)
        return
      }

      setLoading(true)

      try {
        const ventas = await listarVentasDelDia(envId, {
          companyId,
          fecha,
          branchId: selectedBranchId || null,
          branchIds: idsAutorizados,
        })

        const sucursalesReporte = selectedBranchId
          ? sucursalesAutorizadas.filter(
              (b) => String(b.id) === String(selectedBranchId)
            )
          : sucursalesAutorizadas

        const resumenUsuario = agruparVentasPorUsuario(
          ventas,
          sucursalesReporte
        )

        const resumenSucursal = agruparVentasPorSucursal(
          ventas,
          sucursalesReporte
        )

        if (!cancelled) {
          setData({
            ventas,
            usuarios: resumenUsuario.usuarios,
            total: resumenUsuario.total,
            sucursalesDetalle: resumenSucursal.sucursales,
          })
        }
      } catch (error) {
        if (!cancelled) {
          toast.error(error.message || 'Error al cargar las ventas.')
          setData({
            ventas: [],
            usuarios: [],
            sucursalesDetalle: [],
            total: {
              cantidadVentas: 0,
              totalBs: 0,
              cantidadAnuladas: 0,
              anuladasBs: 0,
            },
          })
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()

    return () => { cancelled = true }
  }, [
    envId,
    companyId,
    fecha,
    selectedBranchId,
    idsAutorizados,
    sucursalesAutorizadas,
  ])

  const construirReporte = () =>
    construirReporteVentasDia({
      vista,
      empresaNombre: company?.name || '',
      usuarioNombre: profile?.fullName || profile?.username || '',
      fecha,
      sucursalLabel,
      usuarios: data?.usuarios || [],
      sucursalesDetalle: data?.sucursalesDetalle || [],
      total: data?.total || {},
    })

  const generarPdf = () => {
    if (!data || !company) return

    try {
      const { blob, fileName } = construirReporte().generarPdf(
        vista === 'sucursal' ? 'ventas-por-sucursal' : 'ventas-por-usuario'
      )

      setPdf({ blob, fileName })
    } catch (error) {
      toast.error(error.message || 'No se pudo generar el PDF.')
    }
  }

  const descargarExcel = () => {
    if (!data || !company) return

    try {
      const nombre = construirReporte().descargarExcel(
        vista === 'sucursal' ? 'ventas-por-sucursal' : 'ventas-por-usuario'
      )
      toast.success(`Excel generado: ${nombre}`)
    } catch (error) {
      toast.error(error.message || 'No se pudo generar el Excel.')
    }
  }

  const sinMovimientos =
    vista === 'usuario'
      ? (data?.usuarios?.length || 0) === 0
      : (data?.sucursalesDetalle?.length || 0) === 0

  if (!canView) return null

  return (
    <div className="rvd-screen">
      <style>{estilos}</style>

      <PageHeader
        icon="users"
        title="Ventas del día por usuario y sucursal"
        description="Consulta las ventas completadas y anuladas del día agrupadas por vendedor o por sucursal, y expórtalas a PDF o Excel."
      />

      <section className="rvd-filters">
        {isSuperAdmin && (
          <div className="rvd-filter">
            <label>Empresa</label>
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
            >
              <option value="">Seleccione una empresa</option>
              {visibleCompanies.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="rvd-filter">
          <label>Sucursal autorizada</label>
          <select
            className="select"
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            disabled={!companyId || sucursalesAutorizadas.length === 0}
          >
            <option value="">Todas las sucursales autorizadas</option>
            {sucursalesAutorizadas.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </select>
        </div>

        <div className="rvd-filter">
          <label>Fecha operativa</label>
          <input
            className="input"
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
          />
        </div>
      </section>

      <div className="rvd-actions">
        <div className="rvd-seg" role="group" aria-label="Agrupar reporte por">
          <button
            type="button"
            className={vista === 'usuario' ? 'active' : ''}
            onClick={() => setVista('usuario')}
          >
            <Icon name="users" size={14} /> Por usuario
          </button>
          <button
            type="button"
            className={vista === 'sucursal' ? 'active' : ''}
            onClick={() => setVista('sucursal')}
          >
            <Icon name="store" size={14} /> Por sucursal
          </button>
        </div>
      </div>

      <div className="rvd-actions">
        <button
          className="btn btn-outline"
          onClick={() => setFecha(fechaOperativaISO())}
          disabled={loading}
        >
          <Icon name="calendar" size={15} /> Hoy
        </button>

        <button
          className="btn btn-outline"
          onClick={descargarExcel}
          disabled={loading || !data || !company || sinMovimientos}
        >
          <Icon name="file-excel" size={15} /> Descargar Excel
        </button>

        <button
          className="btn btn-primary"
          onClick={generarPdf}
          disabled={loading || !data || !company || sinMovimientos}
        >
          <Icon name="file-pdf" size={15} /> Generar y ver PDF
        </button>
      </div>

      {loading && <TableLoading rows={5} />}

      {!loading && !companyId && (
        <EmptyState
          icon="building"
          title="Seleccione una empresa"
          description="Debe seleccionar una empresa para consultar las ventas."
        />
      )}

      {!loading && companyId && idsAutorizados.length === 0 && (
        <EmptyState
          icon="store"
          title="Sin sucursales asignadas"
          description="No tiene sucursales autorizadas para consultar."
        />
      )}

      {!loading && data && (
        <>
          <section className="rvd-summary">
            <div className="rvd-stat">
              <span>Ventas completadas</span>
              <strong>{data.total.cantidadVentas}</strong>
            </div>
            <div className="rvd-stat">
              <span>Total vendido</span>
              <strong>{formatBs(data.total.totalBs)} Bs</strong>
            </div>
            <div className="rvd-stat">
              <span>Ventas anuladas</span>
              <strong>{data.total.cantidadAnuladas}</strong>
            </div>
            <div className="rvd-stat">
              <span>Monto anulado</span>
              <strong>{formatBs(data.total.anuladasBs)} Bs</strong>
            </div>
          </section>

          <div>
            Fecha: {fecha} · {sucursalLabel} ·{' '}
            {vista === 'usuario'
              ? `${data.usuarios.length} usuario(s)`
              : `${data.sucursalesDetalle.length} sucursal(es)`}
          </div>

          {sinMovimientos ? (
            <EmptyState
              icon="inbox"
              title="No hay movimientos"
              description="No existen ventas para la fecha y las sucursales seleccionadas."
            />
          ) : vista === 'usuario' ? (
            <>
              <div className="rvd-table-wrap">
                <table className="rvd-table">
                  <thead>
                    <tr>
                      <th>Usuario</th>
                      <th>Sucursales</th>
                      <th className="num">Ventas</th>
                      <th className="num">Total Bs</th>
                      <th className="num">Anuladas</th>
                      <th className="num">Anulado Bs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.usuarios.map((item) => (
                      <tr key={item.usuarioId}>
                        <td>
                          <strong>{item.usuarioNombre}</strong>
                          <div>{item.usuarioUsername && `@${item.usuarioUsername}`}</div>
                        </td>
                        <td>{item.sucursales.join(', ')}</td>
                        <td className="num">{item.cantidadVentas}</td>
                        <td className="num">{formatBs(item.totalBs)}</td>
                        <td className="num">{item.cantidadAnuladas}</td>
                        <td className="num">{formatBs(item.anuladasBs)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}>TOTAL</td>
                      <td className="num">{data.total.cantidadVentas}</td>
                      <td className="num">{formatBs(data.total.totalBs)}</td>
                      <td className="num">{data.total.cantidadAnuladas}</td>
                      <td className="num">{formatBs(data.total.anuladasBs)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="rvd-mobile">
                {data.usuarios.map((item) => (
                  <article className="rvd-card" key={item.usuarioId}>
                    <strong>{item.usuarioNombre}</strong>
                    <small>{item.sucursales.join(', ')}</small>
                    <div className="rvd-grid">
                      <div>
                        <span>Ventas</span>
                        <strong>{item.cantidadVentas}</strong>
                      </div>
                      <div>
                        <span>Total vendido</span>
                        <strong>{formatBs(item.totalBs)} Bs</strong>
                      </div>
                      <div>
                        <span>Anuladas</span>
                        <strong>{item.cantidadAnuladas}</strong>
                      </div>
                      <div>
                        <span>Monto anulado</span>
                        <strong>{formatBs(item.anuladasBs)} Bs</strong>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <>
              {data.sucursalesDetalle.map((sucursal) => (
                <div key={sucursal.branchId}>
                  <div className="rvd-table-wrap">
                    <div className="rvd-sucursal-head">
                      <Icon name="store" size={13} /> {sucursal.branchNombre}
                    </div>
                    <table className="rvd-table">
                      <thead>
                        <tr>
                          <th>Vendedor</th>
                          <th className="num">Ventas</th>
                          <th className="num">Total Bs</th>
                          <th className="num">Anuladas</th>
                          <th className="num">Anulado Bs</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sucursal.usuarios.map((item) => (
                          <tr key={item.usuarioId}>
                            <td>
                              <strong>{item.usuarioNombre}</strong>
                              <div>{item.usuarioUsername && `@${item.usuarioUsername}`}</div>
                            </td>
                            <td className="num">{item.cantidadVentas}</td>
                            <td className="num">{formatBs(item.totalBs)}</td>
                            <td className="num">{item.cantidadAnuladas}</td>
                            <td className="num">{formatBs(item.anuladasBs)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>TOTAL {sucursal.branchNombre}</td>
                          <td className="num">{sucursal.cantidadVentas}</td>
                          <td className="num">{formatBs(sucursal.totalBs)}</td>
                          <td className="num">{Math.round(Number(sucursal.cantidadAnuladas) || 0)}</td>
                          <td className="num">{formatBs(sucursal.anuladasBs)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="rvd-mobile">
                    <article className="rvd-card">
                      <strong className="rvd-card-titulo">{sucursal.branchNombre}</strong>
                      {sucursal.usuarios.map((item) => (
                        <div key={item.usuarioId}>
                          <strong>{item.usuarioNombre}</strong>
                          <div className="rvd-grid">
                            <div>
                              <span>Ventas</span>
                              <strong>{item.cantidadVentas}</strong>
                            </div>
                            <div>
                              <span>Total vendido</span>
                              <strong>{formatBs(item.totalBs)} Bs</strong>
                            </div>
                            <div>
                              <span>Anuladas</span>
                              <strong>{item.cantidadAnuladas}</strong>
                            </div>
                            <div>
                              <span>Monto anulado</span>
                              <strong>{formatBs(item.anuladasBs)} Bs</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                      <div className="rvd-grid">
                        <div>
                          <span>Total sucursal</span>
                          <strong>{formatBs(sucursal.totalBs)} Bs</strong>
                        </div>
                        <div>
                          <span>Anulado sucursal</span>
                          <strong>{formatBs(sucursal.anuladasBs)} Bs</strong>
                        </div>
                      </div>
                    </article>
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}

      {pdf && (
        <PdfViewer
          file={pdf.blob}
          fileName={pdf.fileName}
          onClose={() => setPdf(null)}
        />
      )}
    </div>
  )
}
