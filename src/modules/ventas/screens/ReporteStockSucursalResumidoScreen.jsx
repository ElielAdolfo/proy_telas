import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { EmptyState } from '../../../shared/components/Common'
import { Icon } from '../../../shared/components/Icon'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  listarInventarioSucursal,
  metrosDisponiblesDe,
} from '../../../shared/services/ventas/inventarioService'
import {
  listarTextil,
  TEXTIL_COLS,
} from '../../../shared/services/textilService'
import { ReporteGenerico } from '../../../shared/utils/reportesGenericos'
import PdfViewer from '../../../shared/components/pdf/PdfViewer'

const MODULE_KEY = 'resumido'

const estilos = `
.rssr-screen{display:flex;flex-direction:column;gap:14px}
.rssr-filters{display:grid;grid-template-columns:repeat(3,minmax(180px,1fr));gap:12px}
.rssr-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.rssr-field>label{font-size:12px;color:var(--text-muted);font-weight:600}
.rssr-field input{width:100%;min-height:39px}
.rssr-multi{position:relative}
.rssr-multi summary{list-style:none;cursor:pointer;border:1px solid var(--border-color);border-radius:8px;padding:10px;background:var(--surface-card);font-size:12px}
.rssr-multi summary::-webkit-details-marker{display:none}
.rssr-panel{position:absolute;z-index:30;top:42px;left:0;right:0;max-height:260px;overflow:auto;padding:9px;background:var(--surface-card);border:1px solid var(--border-color);border-radius:9px;box-shadow:0 8px 25px #0002}
.rssr-panel input[type=search]{width:100%;margin-bottom:8px}
.rssr-option{display:flex;align-items:center;gap:8px;padding:7px 3px;font-size:12px}
.rssr-option input{width:auto;min-height:0}
.rssr-color{width:12px;height:12px;border-radius:50%;border:1px solid #888;display:inline-block;flex:none}
.rssr-states{display:flex;gap:18px;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--border-color);border-radius:9px}
.rssr-states label{display:flex;align-items:center;gap:7px;font-size:13px}
.rssr-states input{width:16px;height:16px}
.rssr-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.rssr-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.rssr-stat{padding:12px;border:1px solid var(--border-color);border-radius:10px;background:var(--surface-card)}
.rssr-stat span{display:block;font-size:11px;color:var(--text-muted)}
.rssr-stat strong{display:block;font-size:19px;margin-top:5px}
.rssr-section{border:1px solid var(--border-color);border-radius:10px;overflow:hidden;background:var(--surface-card)}
.rssr-title{padding:12px;background:var(--surface-2);font-weight:700}
.rssr-subtitle{padding:11px 12px;font-weight:700;border-bottom:1px solid var(--border-color)}
.rssr-provider-heading{margin:10px 10px 0 22px;padding:9px 12px;background:#E8F3FA;border:1px solid #C9DFED;border-radius:7px;color:#28536B;font-size:12px;font-weight:700}
.rssr-provider-block{padding:0 10px 10px 22px}
.rssr-table-wrap{overflow:auto}
.rssr-table{width:100%;border-collapse:collapse;min-width:620px;font-size:12px}
.rssr-table th,.rssr-table td{padding:10px;border-bottom:1px solid var(--border-color);text-align:left}
.rssr-table th{color:var(--text-muted);font-size:11px}
.rssr-table .num{text-align:right;white-space:nowrap}
.rssr-color-cell{display:flex;align-items:center;gap:7px}
.rssr-rollos{font-size:11px;color:var(--text-muted);margin-top:4px}
.rssr-note{font-size:11px;color:var(--text-muted)}
@media(max-width:760px){
 .rssr-filters{grid-template-columns:1fr}
 .rssr-summary{grid-template-columns:repeat(2,minmax(0,1fr))}
 .rssr-actions .btn{flex:1}
}
`

const hoyLocal = () => {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}

const texto = (v) => String(v ?? '').trim()
const numero = (v) => Number(v) || 0

const formatoMetros = (v) =>
  `${numero(v).toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} m`

function MultiSelect({
  label,
  options = [],
  selected = [],
  onChange,
  renderOption,
}) {
  const [search, setSearch] = useState('')

  const filtradas = options.filter((o) =>
    texto(o.label).toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="rssr-field">
      <label>{label}</label>

      <details className="rssr-multi">
        <summary>
          {selected.length
            ? `${selected.length} seleccionado(s)`
            : 'Todos'}
          {' '}⌄
        </summary>

        <div className="rssr-panel">
          <input
            type="search"
            className="input"
            placeholder={`Buscar ${label.toLowerCase()}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {filtradas.map((o) => (
            <label className="rssr-option" key={o.id}>
              <input
                type="checkbox"
                checked={selected.includes(String(o.id))}
                onChange={(e) => {
                  const id = String(o.id)
                  onChange(
                    e.target.checked
                      ? [...selected, id]
                      : selected.filter((x) => x !== id)
                  )
                }}
              />
              {renderOption ? renderOption(o) : o.label}
            </label>
          ))}

          {!filtradas.length && (
            <div className="rssr-note">No hay resultados.</div>
          )}
        </div>
      </details>
    </div>
  )
}

function obtenerRelacion(relaciones, item) {
  return relaciones.find((r) =>
    !r.deleted &&
    String(r.proveedorId) === String(item.proveedorId) &&
    String(r.telaId) === String(item.telaId) &&
    String(r.colorId) === String(item.colorId)
  )
}

function obtenerCodigoProveedor(relaciones, item) {
  const relacion = obtenerRelacion(relaciones, item)
  return texto(relacion?.codigoProveedor || relacion?.codigoColorProveedor)
}

function obtenerPrefijo(telas, item) {
  const tela = telas.find(
    (t) => String(t.id) === String(item.telaId)
  )

  return texto(
    tela?.prefijo ||
    tela?.codigoPrefijo ||
    tela?.prefijoCodigo ||
    item?.prefijo ||
    item?.codigoPrefijo ||
    item?.prefijoCodigo
  )
}

function construirDatosResumen(productos, estados) {
  return productos.map((p) => {
    const cerrados = estados.cerrados
      ? numero(p.rollosCerrados)
      : 0

    const rollosAbiertos = estados.abiertos
      ? (p.rollosAbiertos || []).filter(
          (r) => metrosDisponiblesDe(r) > 0
        )
      : []

    const metros = rollosAbiertos.reduce(
      (total, r) => total + metrosDisponiblesDe(r),
      0
    )

    return {
      ...p,
      cerrados,
      abiertos: rollosAbiertos.length,
      metros,
      detalleRollos: rollosAbiertos.map((r) => ({
        numero:
          r.numeroRollo ||
          r.codigoTienda ||
          r.origenNumeroRollo ||
          r.id,
        metros: metrosDisponiblesDe(r),
      })),
    }
  }).filter((p) => p.cerrados > 0 || p.abiertos > 0)
}

/*
 * Agrupación correcta:
 * Tipo de tela
 *   ├── Proveedor 1
 *   ├── Proveedor 2
 *   └── Proveedor 3
 */
function agruparProductos(productos) {
  const grupos = new Map()

  for (const p of productos) {
    const telaKey = String(p.telaId || p.telaNombre || 'sin-tela')
    const proveedorKey = String(
      p.proveedorId || p.proveedorNombre || 'sin-proveedor'
    )

    if (!grupos.has(telaKey)) {
      grupos.set(telaKey, {
        key: telaKey,
        tela: p.telaNombre || 'Tela sin nombre',
        prefijo: texto(p.prefijo),
        proveedores: new Map(),
      })
    }

    const grupo = grupos.get(telaKey)

    if (!grupo.prefijo && p.prefijo) {
      grupo.prefijo = texto(p.prefijo)
    }

    if (!grupo.proveedores.has(proveedorKey)) {
      grupo.proveedores.set(proveedorKey, {
        key: proveedorKey,
        proveedor: p.proveedorNombre || 'Proveedor sin nombre',
        productos: [],
      })
    }

    grupo.proveedores.get(proveedorKey).productos.push(p)
  }

  return [...grupos.values()]
    .map((grupo) => ({
      ...grupo,
      proveedores: [...grupo.proveedores.values()].sort((a, b) =>
        a.proveedor.localeCompare(b.proveedor, 'es')
      ),
    }))
    .sort((a, b) => a.tela.localeCompare(b.tela, 'es'))
}

export default function ReporteStockSucursalResumidoScreen() {
  const { envId } = useEnvironment()

  const {
    activeCompany,
    activeBranch,
    profile,
    can,
  } = useAuth()

  const toast = useToast()

  const [fecha, setFecha] = useState(hoyLocal())

  const [estados, setEstados] = useState({
    cerrados: true,
    abiertos: true,
  })

  const [filtros, setFiltros] = useState({
    telas: [],
    proveedores: [],
    colores: [],
  })

  const [catalogos, setCatalogos] = useState({
    telas: [],
    proveedores: [],
    colores: [],
    relaciones: [],
  })

  const [productos, setProductos] = useState([])
  const [loading, setLoading] = useState(false)
  const [pdf, setPdf] = useState(null)

  const canView = can(MODULE_KEY, 'view')

  const companyId = activeCompany?.id || ''
  const branchId = activeBranch?.id || ''
  const companyName = activeCompany?.name || ''
  const branchName = activeBranch?.name || ''

  useEffect(() => {
    setProductos([])
    setPdf(null)
    setFecha(hoyLocal())
    setFiltros({
      telas: [],
      proveedores: [],
      colores: [],
    })
  }, [envId, companyId, branchId])

  // Catálogos de la empresa activa.
  useEffect(() => {
    let cancelado = false

    async function cargarCatalogos() {
      if (!companyId) {
        setCatalogos({
          telas: [],
          proveedores: [],
          colores: [],
          relaciones: [],
        })
        return
      }

      try {
        const [
          telas,
          proveedores,
          colores,
          relaciones,
        ] = await Promise.all([
          listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
          listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
          listarTextil(envId, TEXTIL_COLS.colores, companyId),
          listarTextil(envId, TEXTIL_COLS.provTelaColor, companyId),
        ])

        if (!cancelado) {
          setCatalogos({
            telas,
            proveedores,
            colores,
            relaciones,
          })
        }
      } catch (error) {
        if (!cancelado) {
          toast.error(
            error.message || 'No se pudieron cargar los filtros.'
          )
        }
      }
    }

    cargarCatalogos()

    return () => {
      cancelado = true
    }
  }, [envId, companyId])

  // Inventario limitado estrictamente a la sucursal activa.
  useEffect(() => {
    let cancelado = false

    async function cargarStock() {
      setProductos([])

      if (!companyId || !branchId) {
        setLoading(false)
        return
      }

      setLoading(true)

      try {
        const inventario = await listarInventarioSucursal(
          envId,
          companyId,
          branchId,
          branchName
        )

        const resultado = inventario.map((item) => ({
          ...item,

          codigoColorProveedor: obtenerCodigoProveedor(
            catalogos.relaciones,
            item
          ),

          prefijo: obtenerPrefijo(
            catalogos.telas,
            item
          ),

          rollosAbiertos: (item.rollosAbiertos || [])
            .filter(
              (r) =>
                !r.deleted &&
                metrosDisponiblesDe(r) > 0
            )
            .map((r) => ({
              ...r,
              metrosDisponibles: metrosDisponiblesDe(r),
            })),

          lotesCerrados: item.lotesCerrados || [],
        }))

        if (!cancelado) {
          setProductos(resultado)
        }
      } catch (error) {
        if (!cancelado) {
          toast.error(
            error.message || 'No se pudo cargar el stock.'
          )
        }
      } finally {
        if (!cancelado) setLoading(false)
      }
    }

    cargarStock()

    return () => {
      cancelado = true
    }
  }, [
    envId,
    companyId,
    branchId,
    branchName,
    catalogos.relaciones,
    catalogos.telas,
  ])

  const productosFiltrados = useMemo(() => {
    const filtrados = productos.filter((p) => {
      if (
        filtros.telas.length &&
        !filtros.telas.includes(String(p.telaId))
      ) return false

      if (
        filtros.proveedores.length &&
        !filtros.proveedores.includes(String(p.proveedorId))
      ) return false

      if (
        filtros.colores.length &&
        !filtros.colores.includes(String(p.colorId))
      ) return false

      return true
    })

    return construirDatosResumen(filtrados, estados)
  }, [productos, filtros, estados])

  const grupos = useMemo(
    () => agruparProductos(productosFiltrados),
    [productosFiltrados]
  )

  const totales = useMemo(() => ({
    productos: productosFiltrados.length,
    cerrados: productosFiltrados.reduce(
      (a, p) => a + p.cerrados,
      0
    ),
    abiertos: productosFiltrados.reduce(
      (a, p) => a + p.abiertos,
      0
    ),
    metros: productosFiltrados.reduce(
      (a, p) => a + p.metros,
      0
    ),
  }), [productosFiltrados])

  const limpiarFiltros = () => {
    setFiltros({
      telas: [],
      proveedores: [],
      colores: [],
    })

    setEstados({
      cerrados: true,
      abiertos: true,
    })
  }

  const generarPdf = () => {
    if (!companyId || !branchId) {
      toast.warning('Seleccione una empresa y una sucursal en la cabecera.')
      return
    }

    if (!productosFiltrados.length) {
      toast.warning('No hay stock para generar el reporte.')
      return
    }

    try {
      const reporte = new ReporteGenerico({
        titulo: 'STOCK ACTUAL POR SUCURSAL RESUMIDO',
        empresa: companyName,
        usuario: profile?.fullName || profile?.username || '',
        fechaOperativa: fecha,
      })

      reporte.agregarDatos([
        { label: 'Sucursal', value: branchName },
        { label: 'Fecha seleccionada', value: fecha },
        {
          label: 'Estados',
          value: [
            estados.cerrados ? 'Cerrados' : '',
            estados.abiertos ? 'Abiertos' : '',
          ].filter(Boolean).join(' y '),
        },
      ])

      const columnas = [
        {
          key: 'color',
          label: 'Color (código)',
          align: 'left',
          width: 48,
        },
        {
          key: 'cerrados',
          label: 'Cerrados',
          tipo: 'numero',
          align: 'right',
          width: 17,
        },
        {
          key: 'abiertos',
          label: 'Abiertos',
          tipo: 'numero',
          align: 'right',
          width: 17,
        },
        {
          key: 'metros',
          label: 'Metros disponibles',
          tipo: 'metros',
          align: 'right',
          width: 26,
        },
      ]

      for (const grupo of grupos) {
        grupo.proveedores.forEach((proveedor, indiceProveedor) => {
          reporte.agregarSeccion({
            subtitulo: indiceProveedor === 0
              ? `${grupo.tela} (${grupo.prefijo || 'Sin prefijo'})`
              : '',

            mostrarSubtitulo: indiceProveedor === 0,

            nota: `Proveedor: ${proveedor.proveedor}`,

            notaFondo: '#E8F3FA',
            notaColor: '#31566F',

            tablaSangria: 12,

            tabla: {
              columnas,

              filas: proveedor.productos.map((p) => ({
                color: `${p.colorNombre} (${p.codigoColorProveedor || '-'})`,
                cerrados: p.cerrados,
                abiertos: p.abiertos,
                metros: p.metros,
              })),
            },
          })
        })
      }

      const { blob, fileName } = reporte.generarPdf(
        'stock-actual-sucursal-resumido'
      )

      setPdf({ blob, fileName })
    } catch (error) {
      toast.error(error.message || 'No se pudo generar el PDF.')
    }
  }

  if (!canView) return null

  return (
    <div className="rssr-screen">
      <style>{estilos}</style>

      <PageHeader
        icon="warehouse"
        title="Stock actual por sucursal resumido"
        description="Resumen de rollos cerrados y abiertos agrupados por tipo de tela y proveedor de la sucursal seleccionada."
      />

      {!companyId || !branchId ? (
        <EmptyState
          icon="store"
          title="Seleccione empresa y sucursal"
          description="El reporte utiliza exclusivamente la empresa y sucursal activas en la cabecera."
        />
      ) : (
        <>
          <section className="rssr-section">
            <div className="rssr-subtitle">
              Empresa: {companyName} · Sucursal: {branchName}
            </div>

            <div style={{ padding: 12 }}>
              <div className="rssr-filters">
                <div className="rssr-field">
                  <label>Fecha de consulta</label>
                  <input
                    className="input"
                    type="date"
                    value={fecha}
                    max={hoyLocal()}
                    onChange={(e) => setFecha(e.target.value)}
                  />
                  <span className="rssr-note">
                    La fecha se guarda como fecha de consulta del reporte.
                    El inventario que actualmente registra el sistema es el que se muestra.
                  </span>
                </div>

                <MultiSelect
                  label="Tipo de tela"
                  options={catalogos.telas.map((x) => ({
                    id: x.id,
                    label: x.nombre,
                  }))}
                  selected={filtros.telas}
                  onChange={(v) =>
                    setFiltros((f) => ({ ...f, telas: v }))
                  }
                />

                <MultiSelect
                  label="Proveedor"
                  options={catalogos.proveedores.map((x) => ({
                    id: x.id,
                    label: x.nombre,
                  }))}
                  selected={filtros.proveedores}
                  onChange={(v) =>
                    setFiltros((f) => ({ ...f, proveedores: v }))
                  }
                />

                <MultiSelect
                  label="Colores"
                  options={catalogos.colores.map((x) => ({
                    id: x.id,
                    label: `${x.nombre} (${x.codigo || x.codigoColor || ''})`,
                    color: x.hex || x.colorHex || '#cbd5e1',
                  }))}
                  selected={filtros.colores}
                  onChange={(v) =>
                    setFiltros((f) => ({ ...f, colores: v }))
                  }
                  renderOption={(o) => (
                    <>
                      <span
                        className="rssr-color"
                        style={{ background: o.color }}
                      />
                      {o.label}
                    </>
                  )}
                />
              </div>

              <div className="rssr-states" style={{ marginTop: 12 }}>
                <label>
                  <input
                    type="checkbox"
                    checked={estados.cerrados}
                    onChange={(e) =>
                      setEstados((s) => ({
                        ...s,
                        cerrados: e.target.checked,
                      }))
                    }
                  />
                  Cerrados
                </label>

                <label>
                  <input
                    type="checkbox"
                    checked={estados.abiertos}
                    onChange={(e) =>
                      setEstados((s) => ({
                        ...s,
                        abiertos: e.target.checked,
                      }))
                    }
                  />
                  Abiertos
                </label>
              </div>

              <div className="rssr-actions" style={{ marginTop: 12 }}>
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={limpiarFiltros}
                >
                  <Icon name="x-circle" size={15} />
                  Limpiar filtros
                </button>
              </div>
            </div>
          </section>

          <div className="rssr-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={generarPdf}
              disabled={loading || !productosFiltrados.length}
            >
              <Icon name="file-pdf" size={15} />
              Generar y ver PDF
            </button>
          </div>

          {loading ? (
            <TableLoading rows={5} />
          ) : (
            <>
              <section className="rssr-summary">
                <div className="rssr-stat">
                  <span>Productos</span>
                  <strong>{totales.productos}</strong>
                </div>
                <div className="rssr-stat">
                  <span>Rollos cerrados</span>
                  <strong>{totales.cerrados}</strong>
                </div>
                <div className="rssr-stat">
                  <span>Rollos abiertos</span>
                  <strong>{totales.abiertos}</strong>
                </div>
                <div className="rssr-stat">
                  <span>Metros disponibles</span>
                  <strong>{formatoMetros(totales.metros)}</strong>
                </div>
              </section>

              {!grupos.length ? (
                <EmptyState
                  icon="package"
                  title="Sin stock para mostrar"
                  description="No hay productos que coincidan con los filtros seleccionados."
                />
              ) : (
                grupos.map((grupo) => (
                  <section className="rssr-section" key={grupo.key}>
                    <div className="rssr-title">
                      {grupo.tela} ({grupo.prefijo || 'Sin prefijo'})
                    </div>

                    {grupo.proveedores.map((proveedor) => (
                      <div key={proveedor.key}>
                        <div className="rssr-provider-heading">
                          Proveedor: {proveedor.proveedor}
                        </div>

                        <div className="rssr-provider-block">
                          <div className="rssr-table-wrap">
                            <table className="rssr-table">
                              <thead>
                                <tr>
                                  <th>Color (código)</th>
                                  <th className="num">Cerrados</th>
                                  <th className="num">Abiertos</th>
                                  <th className="num">Metros disponibles</th>
                                </tr>
                              </thead>

                              <tbody>
                                {proveedor.productos.map((p) => (
                                  <tr key={p.id}>
                                    <td>
                                      <div className="rssr-color-cell">
                                        <span
                                          className="rssr-color"
                                          style={{
                                            background: p.colorHex || '#cbd5e1',
                                          }}
                                        />
                                        {p.colorNombre} ({p.codigoColorProveedor || '-'})
                                      </div>

                                      {p.detalleRollos.length > 0 && (
                                        <div className="rssr-rollos">
                                          {p.detalleRollos.map((r, i) => (
                                            <span key={`${r.numero}-${i}`}>
                                              {r.numero}: {formatoMetros(r.metros)}
                                              {i < p.detalleRollos.length - 1
                                                ? ' · '
                                                : ''}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </td>

                                    <td className="num">{p.cerrados}</td>
                                    <td className="num">{p.abiertos}</td>
                                    <td className="num">
                                      {formatoMetros(p.metros)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    ))}
                  </section>
                ))
              )}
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