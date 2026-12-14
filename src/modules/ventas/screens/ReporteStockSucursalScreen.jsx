
import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { EmptyState } from '../../../shared/components/Common'
import { Icon } from '../../../shared/components/Icon'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listWhere } from '../../../shared/services/firestoreService'
import { formatMetros } from '../../../shared/services/ventas/arqueo'
import { listarStockActualPorSucursales } from '../../../shared/services/ventas/reportesService'
import { crearPdfStockActualPorSucursal } from '../../../shared/utils/reportesPdf'
import PdfViewer from '../../../shared/components/pdf/PdfViewer'

const MODULE_KEY = 'ventas_reporte_stock_sucursal'

const estilos = `
.rss-screen { display:flex; flex-direction:column; gap:14px; }
.rss-filters { display:grid; grid-template-columns:minmax(220px,360px); gap:10px; }
.rss-filter { display:flex; flex-direction:column; gap:5px; }
.rss-filter label { font-size:12px; color:var(--text-muted); }
.rss-actions { display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap; }
.rss-summary { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; }
.rss-stat { padding:12px; border:1px solid var(--border-color); border-radius:10px; background:var(--surface-card); min-width:0; }
.rss-stat span { display:block; font-size:11px; color:var(--text-muted); }
.rss-stat strong { display:block; margin-top:5px; font-size:18px; overflow-wrap:anywhere; }
.rss-branch { border:1px solid var(--border-color); border-radius:11px; overflow:hidden; background:var(--surface-card); }
.rss-head { padding:13px; background:var(--surface-2); border-bottom:1px solid var(--border-color); display:flex; justify-content:space-between; gap:10px; }
.rss-head h3 { margin:0; font-size:14px; }
.rss-totals { display:flex; gap:12px; flex-wrap:wrap; font-size:11px; color:var(--text-muted); margin-top:6px; }
.rss-table-wrap { overflow-x:auto; }
.rss-table { width:100%; min-width:590px; border-collapse:collapse; font-size:12px; }
.rss-table th,.rss-table td { padding:10px 12px; border-bottom:1px solid var(--border-color); text-align:left; }
.rss-table th { color:var(--text-muted); font-size:11px; }
.rss-table .num { text-align:right; white-space:nowrap; }
.rss-product { display:flex; flex-direction:column; gap:3px; }
.rss-product small { color:var(--text-muted); }
.rss-mobile { display:none; flex-direction:column; gap:8px; padding:10px; }
.rss-card { border:1px solid var(--border-color); border-radius:9px; padding:10px; display:flex; flex-direction:column; gap:8px; }
.rss-card-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
.rss-card-grid span { display:block; color:var(--text-muted); font-size:10px; }
.rss-card-grid b { display:block; font-size:12px; margin-top:2px; }
.rss-empty { padding:16px; color:var(--text-muted); font-size:12px; }
@media(max-width:760px) {
 .rss-summary { grid-template-columns:repeat(2,minmax(0,1fr)); }
 .rss-actions { justify-content:stretch; }
 .rss-actions .btn { flex:1 1 100%; justify-content:center; }
 .rss-head { flex-direction:column; }
 .rss-table-wrap { display:none; }
 .rss-mobile { display:flex; }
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
    .sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'es')
    )
}

export default function ReporteStockSucursalScreen() {
  const { envId } = useEnvironment()

  const {
    isSuperAdmin,
    visibleCompanies,
    activeCompany,
    branchOptions,
    can,
  } = useAuth()

  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [sucursalesAdmin, setSucursalesAdmin] = useState([])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [pdf, setPdf] = useState(null)

  const canView = can(MODULE_KEY, 'view')

  const company = isSuperAdmin
    ? visibleCompanies.find((x) => x.id === selectedCompanyId) || null
    : activeCompany

  const companyId = company?.id || null

  // Usuario normal: exclusivamente sucursales asignadas.
  // Superadministrador: todas las sucursales de la empresa seleccionada.
  const sucursalesVisibles = useMemo(
    () => isSuperAdmin
      ? sucursalesAdmin
      : branchOptions,
    [isSuperAdmin, sucursalesAdmin, branchOptions]
  )

  const autorizadas = useMemo(
    () => sucursalesVisibles.filter(
      (b) => !b.deleted && b.enabled !== false
    ),
    [sucursalesVisibles]
  )

  useEffect(() => {
    setSelectedCompanyId('')
    setSucursalesAdmin([])
    setData(null)
    setPdf(null)
  }, [envId])

  useEffect(() => {
    let cancelled = false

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

      if (!companyId || autorizadas.length === 0) {
        setLoading(false)
        return
      }

      setLoading(true)

      try {
        const stock = await listarStockActualPorSucursales(
          envId,
          companyId,
          autorizadas
        )

        if (!cancelled) setData(stock)
      } catch (error) {
        if (!cancelled) {
          toast.error(error.message || 'No se pudo cargar el inventario.')
          setData([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()

    return () => { cancelled = true }
  }, [envId, companyId, autorizadas])

  const totales = useMemo(
    () => (data || []).reduce(
      (acc, branch) => ({
        sucursales: acc.sucursales + 1,
        productos: acc.productos + (branch.productos || []).length,
        cerrados: acc.cerrados + (Number(branch.totalRollosCerrados) || 0),
        abiertos: acc.abiertos + (Number(branch.totalRollosAbiertos) || 0),
        metros: acc.metros + (Number(branch.totalMetrosAbiertos) || 0),
      }),
      {
        sucursales: 0,
        productos: 0,
        cerrados: 0,
        abiertos: 0,
        metros: 0,
      }
    ),
    [data]
  )

  const generarPdf = () => {
    if (!data || !company) return

    try {
      const blob = crearPdfStockActualPorSucursal({
        empresaNombre: company.name,
        generadoEn: new Date().toLocaleString('es-BO'),
        sucursales: data,
      })

      setPdf({
        blob,
        fileName: 'stock-actual-por-sucursal.pdf',
      })
    } catch (error) {
      toast.error(error.message || 'No se pudo generar el PDF.')
    }
  }

  if (!canView) return null

  return (
    <div className="rss-screen">
      <style>{estilos}</style>

      <PageHeader
        icon="warehouse"
        title="Stock actual por sucursal"
        description="Consulta los rollos cerrados y los metros disponibles de los rollos abiertos."
      />

      {isSuperAdmin && (
        <section className="rss-filters">
          <div className="rss-filter">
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
        </section>
      )}

      <div className="rss-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={generarPdf}
          disabled={loading || !data || !company}
        >
          <Icon name="file-pdf" size={15} /> Generar y ver PDF
        </button>
      </div>

      {loading && <TableLoading rows={5} />}

      {!loading && !companyId && (
        <EmptyState
          icon="building"
          title="Seleccione una empresa"
          description="Seleccione una empresa para consultar su inventario."
        />
      )}

      {!loading && companyId && autorizadas.length === 0 && (
        <EmptyState
          icon="store"
          title="Sin sucursales autorizadas"
          description="No existen sucursales asignadas para esta empresa."
        />
      )}

      {!loading && data && (
        <>
          <section className="rss-summary">
            <div className="rss-stat">
              <span>Sucursales</span>
              <strong>{totales.sucursales}</strong>
            </div>
            <div className="rss-stat">
              <span>Productos con stock</span>
              <strong>{totales.productos}</strong>
            </div>
            <div className="rss-stat">
              <span>Rollos cerrados</span>
              <strong>{totales.cerrados}</strong>
            </div>
            <div className="rss-stat">
              <span>Metros abiertos disponibles</span>
              <strong>{formatMetros(totales.metros)} m</strong>
            </div>
          </section>

          {data.map((branch) => (
            <section className="rss-branch" key={branch.branchId}>
              <header className="rss-head">
                <div>
                  <h3>{branch.branchNombre}</h3>
                  <div className="rss-totals">
                    <span>{branch.totalRollosCerrados} cerrados</span>
                    <span>{branch.totalRollosAbiertos} abiertos</span>
                    <span>{formatMetros(branch.totalMetrosAbiertos)} m disponibles</span>
                  </div>
                </div>
                <span className="rss-totals">
                  {branch.productos.length} productos
                </span>
              </header>

              {branch.productos.length === 0 ? (
                <div className="rss-empty">
                  Esta sucursal no tiene rollos disponibles.
                </div>
              ) : (
                <>
                  <div className="rss-table-wrap">
                    <table className="rss-table">
                      <thead>
                        <tr>
                          <th>Proveedor / Tela / Color</th>
                          <th className="num">Cerrados</th>
                          <th className="num">Abiertos</th>
                          <th className="num">Metros disponibles</th>
                        </tr>
                      </thead>
                      <tbody>
                        {branch.productos.map((item) => (
                          <tr key={item.id}>
                            <td>
                              <div className="rss-product">
                                <strong>{item.proveedorNombre}</strong>
                                <small>
                                  {item.telaNombre} · {item.colorNombre}
                                </small>
                              </div>
                            </td>
                            <td className="num">{item.rollosCerrados}</td>
                            <td className="num">{item.cantidadRollosAbiertos}</td>
                            <td className="num">
                              {formatMetros(item.metrosAbiertos)} m
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="rss-mobile">
                    {branch.productos.map((item) => (
                      <article className="rss-card" key={item.id}>
                        <strong>{item.proveedorNombre}</strong>
                        <small>
                          {item.telaNombre} · {item.colorNombre}
                        </small>
                        <div className="rss-card-grid">
                          <div>
                            <span>Cerrados</span>
                            <b>{item.rollosCerrados}</b>
                          </div>
                          <div>
                            <span>Abiertos</span>
                            <b>{item.cantidadRollosAbiertos}</b>
                          </div>
                          <div>
                            <span>Metros</span>
                            <b>{formatMetros(item.metrosAbiertos)} m</b>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </section>
          ))}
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
