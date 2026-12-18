import { useEffect, useMemo, useState } from 'react'

import {
  PageHeader,
  TableLoading,
} from '../../../shared/components/PageHeader'

import {
  EmptyState,
} from '../../../shared/components/Common'

import {
  Icon,
} from '../../../shared/components/Icon'

import {
  useEnvironment,
} from '../../../shared/contexts/EnvironmentContext'

import {
  useAuth,
} from '../../../shared/contexts/AuthContext'

import {
  useToast,
} from '../../../shared/contexts/ToastContext'

import {
  listarInventarioSucursal,
  metrosDisponiblesDe,
} from '../../../shared/services/ventas/inventarioService'

import {
  listarTextil,
  TEXTIL_COLS,
} from '../../../shared/services/textilService'

import {
  ReporteGenerico,
} from '../../../shared/utils/reportesGenericos'

import PdfViewer from '../../../shared/components/pdf/PdfViewer'

// ============================================================================
// CONFIGURACIÓN
// ============================================================================

const MODULE_KEY = 'ventas_reporte_stock_sucursal'

// ============================================================================
// ESTILOS
// ============================================================================

const estilos = `
.rss-screen {
  display:flex;
  flex-direction:column;
  gap:14px;
}

.rss-toolbar {
  display:flex;
  gap:8px;
  flex-wrap:wrap;
  align-items:center;
}

.rss-filters {
  display:grid;
  grid-template-columns:repeat(3,minmax(180px,1fr));
  gap:12px;
}

.rss-field {
  display:flex;
  flex-direction:column;
  gap:6px;
  min-width:0;
}

.rss-field label {
  font-size:12px;
  color:var(--text-muted);
  font-weight:600;
}

.rss-field input,
.rss-field select {
  width:100%;
  min-height:39px;
}

.rss-multi {
  position:relative;
}

.rss-multi summary {
  list-style:none;
  cursor:pointer;
  border:1px solid var(--border-color);
  border-radius:8px;
  padding:10px;
  background:var(--surface-card);
  font-size:12px;
}

.rss-multi summary::-webkit-details-marker {
  display:none;
}

.rss-multi-panel {
  position:absolute;
  z-index:30;
  top:42px;
  left:0;
  right:0;
  max-height:260px;
  overflow:auto;
  padding:9px;
  background:var(--surface-card);
  border:1px solid var(--border-color);
  border-radius:9px;
  box-shadow:0 8px 25px #0002;
}

.rss-multi-panel input[type=search] {
  width:100%;
  margin-bottom:8px;
}

.rss-option {
  display:flex;
  align-items:center;
  gap:8px;
  padding:7px 3px;
  font-size:12px;
}

.rss-option input {
  width:auto;
  min-height:0;
}

.rss-color {
  width:12px;
  height:12px;
  border-radius:50%;
  border:1px solid #888;
  display:inline-block;
  flex:none;
}

.rss-states {
  display:flex;
  gap:18px;
  flex-wrap:wrap;
  padding:10px 12px;
  border:1px solid var(--border-color);
  border-radius:9px;
}

.rss-states label {
  display:flex;
  align-items:center;
  gap:7px;
  font-size:13px;
}

.rss-states input {
  width:16px;
  height:16px;
}

.rss-section {
  border:1px solid var(--border-color);
  border-radius:10px;
  overflow:hidden;
  background:var(--surface-card);
}

.rss-section-title {
  padding:12px;
  background:#08796F;
  color:#fff;
  font-weight:700;
  font-size:13px;
}

.rss-provider-heading {
  margin:10px 10px 0;
  padding:9px 12px;
  background:#E8F3FA;
  border:1px solid #D1E3EF;
  border-radius:5px;
  color:#31566F;
  font-size:12px;
  font-weight:700;
}

.rss-provider-block {
  padding:0 10px 12px;
}

.rss-table-wrap {
  overflow:auto;
}

.rss-table {
  width:100%;
  border-collapse:collapse;
  min-width:750px;
  font-size:12px;
}

.rss-table th,
.rss-table td {
  padding:9px 10px;
  border:1px solid var(--border-color);
  text-align:left;
  vertical-align:middle;
}

.rss-table th {
  background:#1E3A5F;
  color:#fff;
  font-size:11px;
  font-weight:700;
}

.rss-table .num {
  text-align:right;
  white-space:nowrap;
}

.rss-table tbody tr:nth-child(even) {
  background:#F8FAFC;
}

.rss-table tbody tr:hover {
  background:#EFF6FF;
}

.rss-color-cell {
  display:flex;
  align-items:center;
  gap:7px;
}

.rss-code {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  padding:4px 8px;
  background:#E8F3FA;
  border:1px solid #D1E3EF;
  border-radius:5px;
  color:#31566F;
  font-weight:700;
  white-space:nowrap;
}

.rss-code-missing {
  color:#94A3B8;
  font-size:11px;
}

.rss-status {
  display:inline-flex;
  align-items:center;
  padding:4px 8px;
  border-radius:5px;
  font-size:10px;
  font-weight:700;
  white-space:nowrap;
}

.rss-status-closed {
  background:#E2E8F0;
  color:#334155;
}

.rss-status-open {
  background:#FEF3C7;
  color:#92400E;
}

.rss-actions {
  display:flex;
  gap:8px;
  justify-content:flex-end;
  flex-wrap:wrap;
}

.rss-note {
  font-size:11px;
  color:var(--text-muted);
}

.rss-empty {
  padding:18px;
  color:var(--text-muted);
  font-size:12px;
}

@media(max-width:760px) {
  .rss-filters {
    grid-template-columns:1fr;
  }

  .rss-actions .btn {
    flex:1;
  }
}
`

// ============================================================================
// FUNCIONES GENERALES
// ============================================================================

const hoyLocal = () => {
  const d = new Date()

  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')

  return `${y}-${m}-${day}`
}

const texto = (v) => String(v ?? '').trim()

const numero = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const numeroSeguro = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const formatoMetros = (v) =>
  numero(v).toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

function resolverMetrajeRolloCerrado(lote = {}, fallbackDoc = null) {
  const candidatosUnitarios = [
    lote?.metrajePorRollo,
    lote?.metrajeInicial,
    lote?.metrajeActual,
    lote?.metrosRestantes,
    lote?.metrajeDisponible,
    lote?.metraje,
    fallbackDoc?.metrajePorRollo,
    fallbackDoc?.metrajeInicial,
    fallbackDoc?.metrajeActual,
    fallbackDoc?.metrosRestantes,
    fallbackDoc?.metrajeDisponible,
    fallbackDoc?.metraje,
  ]

  for (const c of candidatosUnitarios) {
    const val = numeroSeguro(c)
    if (val !== null && val > 0) return val
  }

  const totalMetros = numeroSeguro(lote?.metrosTotales ?? fallbackDoc?.metrosTotales)
  const cantRollos = Math.max(
    1,
    numeroSeguro(lote?.cantidadRollos ?? fallbackDoc?.cantidadRollos) || 1
  )
  if (totalMetros !== null && totalMetros > 0) {
    return totalMetros / cantRollos
  }

  return 0
}

function perteneceASucursalDoc(doc = {}, branchId = '', branchName = '') {
  if (!doc || doc.deleted || doc.enabled === false) return false
  const dest =
    doc?.destinoUbicacion && typeof doc.destinoUbicacion === 'object'
      ? doc.destinoUbicacion
      : null

  const rawId = texto(
    dest?.rawId ??
      dest?.id ??
      doc?.ubicacionDestinoId ??
      doc?.sucursalId ??
      doc?.branchId ??
      doc?.ubicacionId ??
      doc?.almacenId ??
      doc?.destinoId
  )

  const rawNombre = texto(
    dest?.nombre ??
      dest?.etiqueta ??
      doc?.sucursalDestino ??
      doc?.branchNombre ??
      doc?.sucursalNombre ??
      doc?.ubicacionNombre
  ).toLowerCase()

  if (!rawId || rawId === 'central' || rawId === 'almacen_central') {
    if (!rawNombre || rawNombre.includes('central')) return false
  }

  const bId = texto(branchId)
  const bName = texto(branchName).toLowerCase()

  if (bId && rawId === bId) return true
  if (bName && rawNombre === bName) return true
  return false
}

function buscarDocStockParaLote(lote = {}, producto = {}, stockDocs = []) {
  if (!Array.isArray(stockDocs) || !stockDocs.length) return null

  const loteId = texto(lote?.id)
  if (loteId) {
    const porId = stockDocs.find((d) => texto(d?.id) === loteId)
    if (porId) return porId
  }

  const codigoTienda = texto(lote?.codigoTienda).toLowerCase()
  const numeroRollo = texto(lote?.numeroRollo).toLowerCase()
  const provId = texto(lote?.proveedorId ?? producto?.proveedorId)
  const telaId = texto(lote?.telaId ?? producto?.telaId)
  const colorId = texto(lote?.colorId ?? producto?.colorId)

  return (
    stockDocs.find((d) => {
      const mismoGrupo =
        (!provId || texto(d?.proveedorId) === provId) &&
        (!telaId || texto(d?.telaId) === telaId) &&
        (!colorId || texto(d?.colorId) === colorId)
      if (!mismoGrupo) return false

      if (codigoTienda && texto(d?.codigoTienda).toLowerCase() === codigoTienda) {
        return true
      }
      if (numeroRollo && texto(d?.numeroRollo).toLowerCase() === numeroRollo) {
        return true
      }
      const metDoc = resolverMetrajeRolloCerrado(d)
      return metDoc > 0
    }) || null
  )
}

// ============================================================================
// MULTISELECT
// ============================================================================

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
    <div className="rss-field">

      <label>{label}</label>

      <details className="rss-multi">

        <summary>
          {selected.length
            ? `${selected.length} seleccionado(s)`
            : 'Todos'}
          {' '}⌄
        </summary>

        <div className="rss-multi-panel">

          <input
            type="search"
            className="input"
            placeholder={`Buscar ${label.toLowerCase()}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {filtradas.map((o) => (

            <label className="rss-option" key={o.id}>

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
            <div className="rss-note">
              No hay resultados.
            </div>
          )}

        </div>

      </details>

    </div>
  )
}

// ============================================================================
// CÓDIGO DE COLOR DEL PROVEEDOR
// ============================================================================

function obtenerCodigoProveedor(relaciones, item) {
  const rel = relaciones.find((r) =>
    !r.deleted &&
    String(r.proveedorId) === String(item.proveedorId) &&
    String(r.telaId) === String(item.telaId) &&
    String(r.colorId) === String(item.colorId)
  )

  return texto(rel?.codigoProveedor)
}

// ============================================================================
// PREFIJO DEL TIPO DE TELA
// ============================================================================

function obtenerPrefijo(telas, item) {
  const tela = telas.find(
    (t) => String(t.id) === String(item.telaId)
  )

  return texto(
    tela?.prefijo ||
    tela?.codigoPrefijo ||
    tela?.prefijoCodigo ||
    item?.telaPrefijo ||
    item?.prefijo ||
    item?.codigoPrefijo ||
    item?.prefijoCodigo
  )
}

// ============================================================================
// RESOLVER CÓDIGO DE TIENDA
// ============================================================================

function resolverCodigoTienda(rollo, prefijo) {
  const codigoGuardado = texto(
    rollo?.codigoTienda
  )

  if (codigoGuardado) {
    return codigoGuardado
  }

  const numeroCodigo = texto(
    rollo?.codigoTiendaNumero
  )

  if (numeroCodigo && prefijo) {
    return `${prefijo}${numeroCodigo}`
  }

  return ''
}

// ============================================================================
// AGRUPAR PRODUCTOS POR TELA Y PROVEEDOR
// ============================================================================

function agruparPorTelaYProveedor(productos = []) {
  const grupos = new Map()

  for (const p of productos) {

    const telaKey = String(
      p.telaId || p.telaNombre || 'sin-tela'
    )

    const proveedorKey = String(
      p.proveedorId ||
      p.proveedorNombre ||
      'sin-proveedor'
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

    grupo.proveedores
      .get(proveedorKey)
      .productos.push(p)
  }

  return [...grupos.values()]

    .map((grupo) => ({
      ...grupo,

      proveedores: [...grupo.proveedores.values()].sort(
        (a, b) =>
          a.proveedor.localeCompare(b.proveedor, 'es')
      ),
    }))

    .sort((a, b) =>
      a.tela.localeCompare(b.tela, 'es')
    )
}

// ============================================================================
// CONSTRUIR FILAS INDIVIDUALES
// ============================================================================

function construirFilasIndividuales(productos, estados, stockDocs = []) {
  const filas = []

  for (const p of productos) {

    const prefijo = texto(p.prefijo)

    // ------------------------------------------------------------------------
    // ROLLOS CERRADOS
    // ------------------------------------------------------------------------

    if (estados.cerrados) {

      for (const lote of p.lotesCerrados || []) {

        if (lote.deleted || lote.enabled === false) continue

        const cantidad = Math.max(
          0,
          Math.floor(numero(lote.cantidadRollos))
        )

        if (cantidad <= 0) continue

        const docStock = buscarDocStockParaLote(lote, p, stockDocs)
        const metrosCerrado = resolverMetrajeRolloCerrado(lote, docStock)

        for (let i = 0; i < cantidad; i++) {

          const codigoTienda =
            cantidad === 1
              ? resolverCodigoTienda(lote, prefijo) ||
                resolverCodigoTienda(docStock, prefijo)
              : ''

          const numeroRollo = texto(
            lote.numeroRollo || docStock?.numeroRollo
          )

          const etiquetaRollo =
            cantidad === 1
              ? numeroRollo || 'Rollo individual'
              : `${numeroRollo || 'Rollo'} - ${i + 1}`

          filas.push({

            id: `${lote.id || 'cerrado'}-${i + 1}`,

            tela: p.telaNombre,

            prefijo,

            proveedor: p.proveedorNombre,

            color: p.colorNombre,

            colorHex: p.colorHex,

            codigoProveedor: p.codigoColorProveedor,

            codigoTienda,

            rollo: etiquetaRollo,

            tipo: 'CERRADO',

            metros: metrosCerrado,

            fecha: lote.fechaIngreso || lote.fecha || docStock?.fechaIngreso || '',

          })
        }
      }
    }

    // ------------------------------------------------------------------------
    // ROLLOS ABIERTOS
    // ------------------------------------------------------------------------

    if (estados.abiertos) {

      for (const rollo of p.rollosAbiertos || []) {

        if (rollo.deleted || rollo.enabled === false) continue

        const metros = numero(
          rollo.metrosDisponibles ??
          metrosDisponiblesDe(rollo)
        )

        if (metros <= 0) continue

        filas.push({

          id: rollo.id || `abierto-${filas.length}`,

          tela: p.telaNombre,

          prefijo,

          proveedor: p.proveedorNombre,

          color: p.colorNombre,

          colorHex: p.colorHex,

          codigoProveedor: p.codigoColorProveedor,

          codigoTienda: resolverCodigoTienda(
            rollo,
            prefijo
          ),

          rollo:
            texto(rollo.numeroRollo) ||
            texto(rollo.origenNumeroRollo) ||
            texto(rollo.codigoTienda) ||
            'Rollo abierto',

          tipo: 'ABIERTO',

          metros,

          fecha:
            rollo.abiertoFecha ||
            rollo.fechaIngreso ||
            '',

        })
      }
    }
  }

  return filas.map((r, i) => ({
    ...r,
    numero: i + 1,
  }))
}

// ============================================================================
// CONSTRUIR FILAS DE UN PROVEEDOR
// ============================================================================

function construirFilasProveedor(proveedor, estados, stockDocs = []) {
  const productos = proveedor.productos || []

  return construirFilasIndividuales(
    productos,
    estados,
    stockDocs
  )
}

// ============================================================================
// COMPONENTE PRINCIPAL
// ============================================================================

export default function ReporteStockSucursalScreen() {

  const { envId } = useEnvironment()

  const {
    activeCompany,
    activeBranch,
    profile,
    can,
  } = useAuth()

  const toast = useToast()

  // --------------------------------------------------------------------------
  // ESTADOS
  // --------------------------------------------------------------------------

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

  const [stockDocsSucursal, setStockDocsSucursal] = useState([])

  const [loading, setLoading] = useState(false)

  const [pdf, setPdf] = useState(null)

  // --------------------------------------------------------------------------
  // PERMISOS Y CONTEXTO
  // --------------------------------------------------------------------------

  const canView = can(MODULE_KEY, 'view')

  const companyId = activeCompany?.id || ''

  const branchId = activeBranch?.id || ''

  const companyName = activeCompany?.name || ''

  const branchName = activeBranch?.name || ''

  // ==========================================================================
  // REINICIAR AL CAMBIAR EMPRESA, SUCURSAL O ENTORNO
  // ==========================================================================

  useEffect(() => {

    setProductos([])

    setStockDocsSucursal([])

    setPdf(null)

    setFecha(hoyLocal())

    setFiltros({
      telas: [],
      proveedores: [],
      colores: [],
    })

  }, [
    envId,
    companyId,
    branchId,
  ])

  // ==========================================================================
  // CARGAR CATÁLOGOS
  // ==========================================================================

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

          listarTextil(
            envId,
            TEXTIL_COLS.tiposTela,
            companyId
          ),

          listarTextil(
            envId,
            TEXTIL_COLS.proveedores,
            companyId
          ),

          listarTextil(
            envId,
            TEXTIL_COLS.colores,
            companyId
          ),

          listarTextil(
            envId,
            TEXTIL_COLS.provTelaColor,
            companyId
          ),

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
            error.message ||
            'No se pudieron cargar los filtros.'
          )

        }
      }
    }

    cargarCatalogos()

    return () => {
      cancelado = true
    }

  }, [
    envId,
    companyId,
  ])

  // ==========================================================================
  // CARGAR INVENTARIO DE LA SUCURSAL
  // ==========================================================================

  useEffect(() => {

    let cancelado = false

    async function cargarStock() {

      setProductos([])
      setStockDocsSucursal([])

      if (!companyId || !branchId) {

        setLoading(false)

        return
      }

      setLoading(true)

      try {

        const [inventario, docsStock] = await Promise.all([
          listarInventarioSucursal(
            envId,
            companyId,
            branchId,
            branchName
          ),
          listarTextil(
            envId,
            TEXTIL_COLS.stock,
            companyId
          ).catch(() => []),
        ])

        const docsFiltradosSucursal = (docsStock || []).filter((d) =>
          perteneceASucursalDoc(d, branchId, branchName)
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

            .filter((r) =>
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
          setStockDocsSucursal(docsFiltradosSucursal)
        }

      } catch (error) {

        if (!cancelado) {

          toast.error(
            error.message ||
            'No se pudo cargar el stock de la sucursal.'
          )

        }

      } finally {

        if (!cancelado) {
          setLoading(false)
        }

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

  // ==========================================================================
  // APLICAR FILTROS
  // ==========================================================================

  const productosFiltrados = useMemo(() => {

    return productos

      .filter((p) => {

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

      .map((p) => {

        const cerrados = estados.cerrados
          ? numero(p.rollosCerrados)
          : 0

        const abiertos = estados.abiertos
          ? p.rollosAbiertos.length
          : 0

        const metros = estados.abiertos
          ? p.rollosAbiertos.reduce(
              (total, r) =>
                total + numero(r.metrosDisponibles),
              0
            )
          : 0

        return {
          ...p,
          cerrados,
          abiertos,
          metros,
        }

      })

      .filter((p) =>
        p.cerrados > 0 || p.abiertos > 0
      )

  }, [
    productos,
    filtros,
    estados,
  ])

  // ==========================================================================
  // AGRUPACIONES POR TELA Y PROVEEDOR
  // ==========================================================================

  const grupos = useMemo(
    () => agruparPorTelaYProveedor(productosFiltrados),
    [productosFiltrados]
  )

  // ==========================================================================
  // FILAS INDIVIDUALES
  // ==========================================================================

  const filasIndividuales = useMemo(
    () => construirFilasIndividuales(
      productosFiltrados,
      estados,
      stockDocsSucursal
    ),
    [
      productosFiltrados,
      estados,
      stockDocsSucursal,
    ]
  )

  // ==========================================================================
  // LIMPIAR FILTROS
  // ==========================================================================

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

  // ==========================================================================
  // GENERAR PDF INDIVIDUAL
  // ==========================================================================

  const generarPdf = () => {

    if (!companyId || !branchId) {

      toast.warning(
        'Seleccione una empresa y una sucursal en la cabecera.'
      )

      return
    }

    if (!filasIndividuales.length) {

      toast.warning(
        'No hay rollos disponibles para generar el reporte.'
      )

      return
    }

    try {

      const reporte = new ReporteGenerico({

        titulo: 'STOCK ACTUAL POR SUCURSAL - INDIVIDUAL',

        empresa: companyName,

        usuario:
          profile?.fullName ||
          profile?.username ||
          '',

        fechaOperativa: fecha,

      })

      // ----------------------------------------------------------------------
      // DATOS GENERALES
      // ----------------------------------------------------------------------

      reporte.agregarDatos([

        {
          label: 'Sucursal',
          value: branchName,
        },

        {
          label: 'Fecha de consulta',
          value: fecha,
        },

        {
          label: 'Tipo de reporte',
          value: 'Individual por rollo',
        },

        {
          label: 'Estados',
          value: [
            estados.cerrados ? 'Cerrados' : '',
            estados.abiertos ? 'Abiertos' : '',
          ].filter(Boolean).join(' y '),
        },

      ])

      // ----------------------------------------------------------------------
      // COLUMNAS DEL REPORTE INDIVIDUAL
      // ----------------------------------------------------------------------

      const columnasIndividuales = [

        {
          key: 'numero',
          label: 'N.º',
          tipo: 'numero',
          align: 'center',
          width: 7,
        },

        {
          key: 'color',
          label: 'Color',
          align: 'left',
          width: 20,
        },

        {
          key: 'codigoProveedor',
          label: 'Código proveedor',
          align: 'center',
          width: 14,
        },

        {
          key: 'codigoTienda',
          label: 'Código tienda',
          align: 'center',
          width: 13,
        },

        {
          key: 'tipo',
          label: 'Estado',
          align: 'center',
          width: 12,
        },

        {
          key: 'metros',
          label: 'Metros disponibles',
          tipo: 'metros',
          align: 'right',
          width: 14,
        },

      ]

      // ----------------------------------------------------------------------
      // GENERAR SECCIONES INDIVIDUALES
      // ----------------------------------------------------------------------

      for (const grupo of grupos) {

        grupo.proveedores.forEach(
          (proveedor, indiceProveedor) => {

            const filasProveedor = construirFilasProveedor(
              proveedor,
              estados,
              stockDocsSucursal
            )

            if (!filasProveedor.length) return

            reporte.agregarSeccion({

              subtitulo: indiceProveedor === 0
                ? `${grupo.tela} (${grupo.prefijo || 'Sin prefijo'})`
                : '',

              mostrarSubtitulo: indiceProveedor === 0,

              nota: `Proveedor: ${proveedor.proveedor}`,

              notaFondo: '#E8F3FA',

              notaColor: '#31566F',

              tabla: {

                columnas: columnasIndividuales,

                filas: filasProveedor.map((r, indice) => ({

                  numero: indice + 1,

                  color: r.color || 'Sin color',

                  codigoProveedor:
                    r.codigoProveedor || '-',

                  codigoTienda: {

                    v: r.codigoTienda || 'Sin código',

                    bg: r.codigoTienda
                      ? '#E8F3FA'
                      : '#FFF7ED',

                    color: r.codigoTienda
                      ? '#31566F'
                      : '#9A3412',

                    bold: Boolean(r.codigoTienda),

                    align: 'center',

                  },

                  tipo: r.tipo,

                  metros: numero(r.metros),

                })),

              },

            })

          }
        )
      }

      // ----------------------------------------------------------------------
      // GENERAR DOCUMENTO PDF
      // ----------------------------------------------------------------------

      const resultado = reporte.generarPdf(
        'stock-sucursal-individual'
      )

      setPdf({

        blob: resultado.blob,

        fileName: resultado.fileName,

      })

    } catch (error) {

      console.error(
        'Error generando reporte individual de stock:',
        error
      )

      toast.error(
        error.message ||
        'No se pudo generar el PDF.'
      )

    }
  }

  // ==========================================================================
  // PERMISOS
  // ==========================================================================

  if (!canView) return null

  // ==========================================================================
  // INTERFAZ
  // ==========================================================================

  return (

    <div className="rss-screen">

      <style>{estilos}</style>

      <PageHeader
        icon="warehouse"
        title="Stock individual por sucursal"
        description="Consulta el detalle individual de cada rollo disponible en la sucursal seleccionada."
      />

      {!companyId || !branchId ? (

        <EmptyState
          icon="store"
          title="Seleccione empresa y sucursal"
          description="Este reporte utiliza exclusivamente la empresa y sucursal activas en la cabecera."
        />

      ) : (

        <>

          {/* ============================================================
              INFORMACIÓN Y FILTROS
              ============================================================ */}

          <section className="rss-section">

            <div className="rss-section-title">
              Información de la sucursal
            </div>

            <div style={{ padding: 12 }}>

              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  marginBottom: 14,
                }}
              >
                Empresa: {companyName}
                {' · '}
                Sucursal: {branchName}
              </div>

              <div className="rss-filters">

                {/* FECHA */}

                <div className="rss-field">

                  <label>Fecha de consulta</label>

                  <input
                    className="input"
                    type="date"
                    value={fecha}
                    max={hoyLocal()}
                    onChange={(e) => {

                      const nueva = e.target.value

                      if (nueva !== hoyLocal()) {

                        toast.warning(
                          'El inventario histórico todavía no está disponible. Se muestra el stock actual.'
                        )

                      }

                      setFecha(nueva)

                    }}
                  />

                  <span className="rss-note">
                    La fecha es de referencia. El inventario mostrado corresponde al stock actual.
                  </span>

                </div>

                {/* TIPO DE TELA */}

                <MultiSelect
                  label="Tipo de tela"
                  options={catalogos.telas.map((x) => ({
                    id: x.id,
                    label: x.nombre,
                  }))}
                  selected={filtros.telas}
                  onChange={(v) =>
                    setFiltros((f) => ({
                      ...f,
                      telas: v,
                    }))
                  }
                />

                {/* PROVEEDOR */}

                <MultiSelect
                  label="Proveedor"
                  options={catalogos.proveedores.map((x) => ({
                    id: x.id,
                    label: x.nombre,
                  }))}
                  selected={filtros.proveedores}
                  onChange={(v) =>
                    setFiltros((f) => ({
                      ...f,
                      proveedores: v,
                    }))
                  }
                />

                {/* COLORES */}

                <MultiSelect
                  label="Colores"
                  options={catalogos.colores.map((x) => ({
                    id: x.id,
                    label: `${x.nombre} (${x.codigo || x.codigoColor || ''})`,
                    color: x.hex || x.colorHex || '#cbd5e1',
                  }))}
                  selected={filtros.colores}
                  onChange={(v) =>
                    setFiltros((f) => ({
                      ...f,
                      colores: v,
                    }))
                  }
                  renderOption={(o) => (

                    <>
                      <span
                        className="rss-color"
                        style={{
                          background: o.color,
                        }}
                      />

                      {o.label}
                    </>

                  )}
                />

              </div>

              {/* ========================================================
                  ESTADOS
                  ======================================================== */}

              <div
                className="rss-states"
                style={{ marginTop: 12 }}
              >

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

              {/* ========================================================
                  LIMPIAR FILTROS
                  ======================================================== */}

              <div
                className="rss-actions"
                style={{ marginTop: 12 }}
              >

                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={limpiarFiltros}
                >

                  <Icon
                    name="x-circle"
                    size={15}
                  />

                  Limpiar filtros

                </button>

              </div>

            </div>

          </section>

          {/* ============================================================
              GENERAR PDF INDIVIDUAL
              ============================================================ */}

          <div className="rss-actions">

            <button
              type="button"
              className="btn btn-primary"
              onClick={generarPdf}
              disabled={
                loading ||
                !filasIndividuales.length
              }
            >

              <Icon
                name="file-pdf"
                size={15}
              />

              Generar y ver PDF individual

            </button>

          </div>

          {/* ============================================================
              CARGANDO
              ============================================================ */}

          {loading ? (

            <TableLoading rows={5} />

          ) : (

            <>

              {/* ========================================================
                  VISTA INDIVIDUAL POR TELA Y PROVEEDOR
                  ======================================================== */}

              {grupos.map((grupo) => (

                <section
                  className="rss-section"
                  key={grupo.key}
                >

                  {/* ENCABEZADO DEL TIPO DE TELA */}

                  <div className="rss-section-title">

                    {grupo.tela}
                    {' '}
                    ({grupo.prefijo || 'Sin prefijo'})

                  </div>

                  {/* PROVEEDORES */}

                  {grupo.proveedores.map((proveedor) => {

                    const filas = construirFilasProveedor(
                      proveedor,
                      estados,
                      stockDocsSucursal
                    )

                    if (!filas.length) return null

                    return (

                      <div key={proveedor.key}>

                        {/* ENCABEZADO DEL PROVEEDOR */}

                        <div className="rss-provider-heading">

                          Proveedor: {proveedor.proveedor}

                        </div>

                        <div className="rss-provider-block">

                          <div className="rss-table-wrap">

                            <table className="rss-table">

                              <thead>

                                <tr>

                                  <th>N.º</th>

                                  <th>Color</th>

                                  <th>Código proveedor</th>

                                  <th>Código tienda</th>

                                  <th>Estado</th>

                                  <th className="num">
                                    Metros disponibles
                                  </th>

                                </tr>

                              </thead>

                              <tbody>

                                {filas.map((r, indice) => (

                                  <tr key={r.id || indice}>

                                    {/* NÚMERO */}

                                    <td>
                                      {indice + 1}
                                    </td>

                                    {/* COLOR */}

                                    <td>

                                      <div className="rss-color-cell">

                                        <span
                                          className="rss-color"
                                          style={{
                                            background: r.colorHex || '#cbd5e1',
                                          }}
                                        />

                                        {r.color || 'Sin color'}

                                      </div>

                                    </td>

                                    {/* CÓDIGO PROVEEDOR */}

                                    <td>
                                      {r.codigoProveedor || '-'}
                                    </td>

                                    {/* CÓDIGO TIENDA */}

                                    <td>

                                      {r.codigoTienda ? (

                                        <span className="rss-code">
                                          {r.codigoTienda}
                                        </span>

                                      ) : (

                                        <span className="rss-code-missing">
                                          Sin código
                                        </span>

                                      )}

                                    </td>

                                    {/* ESTADO */}

                                    <td>

                                      <span
                                        className={`rss-status ${
                                          r.tipo === 'ABIERTO'
                                            ? 'rss-status-open'
                                            : 'rss-status-closed'
                                        }`}
                                      >

                                        {r.tipo === 'ABIERTO'
                                          ? 'Abierto'
                                          : 'Cerrado'}

                                      </span>

                                    </td>

                                    {/* METROS DISPONIBLES */}

                                    <td className="num">
                                      {`${formatoMetros(r.metros)} m`}
                                    </td>

                                  </tr>

                                ))}

                              </tbody>

                            </table>

                          </div>

                        </div>

                      </div>

                    )

                  })}

                </section>

              ))}

              {/* ========================================================
                  SIN RESULTADOS
                  ======================================================== */}

              {!filasIndividuales.length && (

                <EmptyState
                  icon="warehouse"
                  title="Sin stock disponible"
                  description="No existen rollos individuales que coincidan con los filtros y estados seleccionados."
                />

              )}

            </>

          )}

        </>

      )}

      {/* ================================================================
          VISOR PDF
          ================================================================ */}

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