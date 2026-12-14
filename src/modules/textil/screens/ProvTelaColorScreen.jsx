import { useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  TEXTIL_COLS,
  listarTextil,
  crearTextil,
  editarTextil,
  eliminarTextil,
  actorFromSession,
  diferenciasEntre,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_prov_tela_color'

const normalizarTexto = (valor) =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .trim()

/* =========================================================
   SELECTOR MÚLTIPLE GENÉRICO
   Permite seleccionar uno, varios o todos.
   Incluye buscador y selección individual.
========================================================= */

function SelectorMultiple({
  opciones = [],
  seleccionados = [],
  onChange,
  titulo,
  placeholder,
  buscadorPlaceholder,
  obtenerEtiqueta = (item) => item.nombre,
  renderOpcion = null,
  renderSeleccion = null,
}) {
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const contenedorRef = useRef(null)

  useEffect(() => {
    if (!abierto) return undefined

    const cerrar = (ev) => {
      if (contenedorRef.current && !contenedorRef.current.contains(ev.target)) {
        setAbierto(false)
        setBusqueda('')
      }
    }

    document.addEventListener('mousedown', cerrar)
    document.addEventListener('touchstart', cerrar)

    return () => {
      document.removeEventListener('mousedown', cerrar)
      document.removeEventListener('touchstart', cerrar)
    }
  }, [abierto])

  const idsSeleccionados = useMemo(
    () => new Set(seleccionados.map(String)),
    [seleccionados]
  )

  const todosSeleccionados =
    opciones.length > 0 && seleccionados.length === opciones.length

  const filtradas = useMemo(() => {
    const q = normalizarTexto(busqueda)

    if (!q) return opciones

    return opciones.filter((item) =>
      normalizarTexto(obtenerEtiqueta(item)).includes(q)
    )
  }, [opciones, busqueda, obtenerEtiqueta])

  const alternar = (id) => {
    const idTexto = String(id)

    if (idsSeleccionados.has(idTexto)) {
      onChange(seleccionados.filter((x) => String(x) !== idTexto))
    } else {
      onChange([...seleccionados, idTexto])
    }
  }

  const seleccionarTodos = () => {
    if (todosSeleccionados) {
      onChange([])
    } else {
      onChange(opciones.map((item) => String(item.id)))
    }
  }

  const textoBoton = useMemo(() => {
    if (seleccionados.length === 0 || todosSeleccionados) {
      return placeholder
    }

    if (seleccionados.length === 1) {
      const item = opciones.find(
        (x) => String(x.id) === String(seleccionados[0])
      )

      return item ? obtenerEtiqueta(item) : placeholder
    }

    return `${seleccionados.length} seleccionados`
  }, [seleccionados, todosSeleccionados, opciones, placeholder, obtenerEtiqueta])

  return (
    <div ref={contenedorRef} className="ptc-multi-select">
      <button
        type="button"
        className="select ptc-multi-trigger"
        onClick={() => setAbierto((prev) => !prev)}
        aria-expanded={abierto}
        aria-label={titulo}
      >
        <span className="ptc-multi-trigger-content">
          {renderSeleccion && seleccionados.length === 1 && !todosSeleccionados
            ? renderSeleccion(
                opciones.find(
                  (x) => String(x.id) === String(seleccionados[0])
                )
              )
            : textoBoton}
        </span>

        <span className="ptc-multi-arrow">
          {abierto ? '▲' : '▼'}
        </span>
      </button>

      {abierto ? (
        <div className="ptc-multi-dropdown">
          <input
            type="text"
            className="input"
            placeholder={buscadorPlaceholder}
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            autoFocus
          />

          <div className="ptc-multi-options">
            <label className="ptc-multi-option ptc-multi-all">
              <input
                type="checkbox"
                checked={todosSeleccionados}
                onChange={seleccionarTodos}
              />

              <span>
                {todosSeleccionados ? 'Todos seleccionados' : 'Seleccionar todos'}
              </span>
            </label>

            {filtradas.length === 0 ? (
              <div className="ptc-multi-empty">
                No se encontraron resultados.
              </div>
            ) : (
              filtradas.map((item) => {
                const activo = idsSeleccionados.has(String(item.id))

                return (
                  <label
                    key={item.id}
                    className={`ptc-multi-option ${activo ? 'selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={activo}
                      onChange={() => alternar(item.id)}
                    />

                    <span className="ptc-multi-option-content">
                      {renderOpcion
                        ? renderOpcion(item)
                        : obtenerEtiqueta(item)}
                    </span>
                  </label>
                )
              })
            )}
          </div>

          <div className="ptc-multi-footer">
            <span>
              {seleccionados.length === 0 || todosSeleccionados
                ? `Todos (${opciones.length})`
                : `${seleccionados.length} de ${opciones.length}`}
            </span>

            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => {
                setAbierto(false)
                setBusqueda('')
              }}
            >
              Listo
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* =========================================================
   SELECTOR DE COLOR PARA EL FORMULARIO
   Este selector sigue siendo de selección única.
========================================================= */

function SelectorColorBuscable({
  coloresDisponibles,
  valorSeleccionado,
  onChange,
  placeholderTodos = 'Color (todos)',
  buscadorPlaceholder = 'Buscar color…',
  incluirOpcionTodos = true,
  bloqueadosPorId = null,
  desplegarEnFlujo = false,
}) {
  const [abierto, setAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const contenedorRef = useRef(null)

  useEffect(() => {
    if (!abierto) return undefined

    const onClick = (ev) => {
      if (contenedorRef.current && !contenedorRef.current.contains(ev.target)) {
        setAbierto(false)
      }
    }

    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [abierto])

  const actual = useMemo(
    () =>
      coloresDisponibles.find(
        (c) => String(c.id) === String(valorSeleccionado)
      ) || null,
    [coloresDisponibles, valorSeleccionado]
  )

  const filtrados = useMemo(() => {
    const q = normalizarTexto(busqueda)

    if (!q) return coloresDisponibles

    return coloresDisponibles.filter((c) => {
      const bloqueado = bloqueadosPorId?.get(String(c.id))

      return [
        c.nombre,
        c.codigo,
        c.hex,
        bloqueado?.codigoProveedor,
      ].some((v) => normalizarTexto(v).includes(q))
    })
  }, [coloresDisponibles, busqueda, bloqueadosPorId])

  const seleccionar = (id) => {
    onChange(id)
    setAbierto(false)
    setBusqueda('')
  }

  return (
    <div ref={contenedorRef} style={{ position: 'relative', width: '100%' }}>
      <button
        type="button"
        className={desplegarEnFlujo ? 'input' : 'select'}
        onClick={() => setAbierto((prev) => !prev)}
        aria-expanded={abierto}
        aria-label="Seleccionar color"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          width: '100%',
          textAlign: 'left',
          cursor: 'pointer',
          background: 'var(--surface-card, #ffffff)',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          {actual ? (
            <>
              <span
                className="color-dot"
                style={{
                  backgroundColor: actual.hex || '#cbd5e1',
                  flexShrink: 0,
                }}
                aria-hidden="true"
              />

              <span
                style={{
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {actual.nombre}
              </span>
            </>
          ) : (
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: !incluirOpcionTodos
                  ? 'var(--text-muted, #64748b)'
                  : undefined,
              }}
            >
              {placeholderTodos}
            </span>
          )}
        </span>

        <span style={{ opacity: 0.65, fontSize: '0.78rem', flexShrink: 0 }}>
          {abierto ? '▲' : '▼'}
        </span>
      </button>

      {abierto ? (
        <div
          style={
            desplegarEnFlujo
              ? {
                  marginTop: 6,
                  width: '100%',
                  background: 'var(--surface-card, #ffffff)',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  borderRadius: 10,
                  boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }
              : {
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  left: 0,
                  right: 0,
                  zIndex: 40,
                  background: 'var(--surface-card, #ffffff)',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  borderRadius: 10,
                  boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }
          }
        >
          <input
            type="text"
            className="input"
            placeholder={buscadorPlaceholder}
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            autoFocus
            style={{ padding: '6px 10px', fontSize: '0.86rem' }}
          />

          <div
            style={{
              maxHeight: 190,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {incluirOpcionTodos ? (
              <button
                type="button"
                onClick={() => seleccionar('')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 8px',
                  border: 'none',
                  borderRadius: 7,
                  background: !valorSeleccionado
                    ? 'var(--surface-2, #f1f5f9)'
                    : 'transparent',
                  fontWeight: !valorSeleccionado ? 700 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: '0.86rem',
                }}
              >
                {placeholderTodos}
              </button>
            ) : null}

            {filtrados.length === 0 ? (
              <div
                style={{
                  padding: '8px',
                  fontSize: '0.82rem',
                  color: 'var(--text-muted, #64748b)',
                }}
              >
                Sin colores que coincidan
              </div>
            ) : (
              filtrados.map((c) => {
                const infoBloqueo = bloqueadosPorId?.get(String(c.id))
                const estaBloqueado = Boolean(infoBloqueo)
                const activo =
                  String(c.id) === String(valorSeleccionado)

                const etiquetaExtra = infoBloqueo?.codigoProveedor
                  ? ` - ${infoBloqueo.codigoProveedor}`
                  : ''

                return (
                  <button
                    type="button"
                    key={c.id}
                    disabled={estaBloqueado}
                    onClick={() => {
                      if (!estaBloqueado) seleccionar(c.id)
                    }}
                    title={
                      estaBloqueado
                        ? `Ya existe esta combinación (${c.nombre}${etiquetaExtra})`
                        : c.nombre
                    }
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '7px 8px',
                      border: 'none',
                      borderRadius: 7,
                      background: activo
                        ? 'var(--surface-2, #f1f5f9)'
                        : 'transparent',
                      fontWeight: activo ? 700 : 400,
                      cursor: estaBloqueado ? 'not-allowed' : 'pointer',
                      opacity: estaBloqueado ? 0.45 : 1,
                      textAlign: 'left',
                      fontSize: '0.86rem',
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        minWidth: 0,
                      }}
                    >
                      <span
                        className="color-dot"
                        style={{
                          backgroundColor: c.hex || '#cbd5e1',
                          flexShrink: 0,
                        }}
                        aria-hidden="true"
                      />

                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {c.nombre}
                        {etiquetaExtra}
                      </span>
                    </span>

                    {estaBloqueado ? (
                      <small
                        style={{
                          color: 'var(--text-muted)',
                          flexShrink: 0,
                        }}
                      >
                        Ya creado
                      </small>
                    ) : null}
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

/* =========================================================
   CONTROL DE ORDENAMIENTO
========================================================= */

function OrdenamientoCampo({ titulo, valor, onChange }) {
  const elegir = (direccion) => {
    onChange(valor === direccion ? null : direccion)
  }

  return (
    <div className="ptc-sort-control">
      <span className="ptc-sort-label">{titulo}</span>

      <div className="ptc-sort-buttons">
        <button
          type="button"
          className={`ptc-sort-btn ${valor === 'asc' ? 'active' : ''}`}
          onClick={() => elegir('asc')}
          aria-label={`Ordenar ${titulo} ascendente`}
          aria-pressed={valor === 'asc'}
          title="Ascendente (A–Z)"
        >
          ↑
        </button>

        <button
          type="button"
          className={`ptc-sort-btn ${valor === 'desc' ? 'active' : ''}`}
          onClick={() => elegir('desc')}
          aria-label={`Ordenar ${titulo} descendente`}
          aria-pressed={valor === 'desc'}
          title="Descendente (Z–A)"
        >
          ↓
        </button>
      </div>
    </div>
  )
}

/* =========================================================
   PANTALLA PRINCIPAL
========================================================= */

export default function ProvTelaColorScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')

  // [] significa todos. Un arreglo con IDs representa selección múltiple.
  const [filtroProveedorIds, setFiltroProveedorIds] = useState([])
  const [filtroTelaIds, setFiltroTelaIds] = useState([])
  const [filtroColorIds, setFiltroColorIds] = useState([])

  const [ordenamiento, setOrdenamiento] = useState({
    proveedor: 'asc',
    tela: 'asc',
    color: null,
  })

  const [data, setData] = useState(null)
  const [formModal, setFormModal] = useState(null)

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canDelete = can(MODULE_KEY, 'delete')
  const conAcciones = canEdit || canDelete

  const company = isSuperAdmin
    ? visibleCompanies.find(
        (c) => String(c.id) === String(selectedCompanyId)
      ) || null
    : activeCompany

  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }

    try {
      const [relaciones, proveedores, telas, colores] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.provTelaColor, companyId),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
      ])

      const porNombre = (x) => String(x?.nombre || '')

      const proveedoresOrdenados = [...proveedores].sort((a, b) =>
        porNombre(a).localeCompare(porNombre(b), 'es', {
          sensitivity: 'base',
          numeric: true,
        })
      )

      const telasOrdenadas = [...telas].sort((a, b) =>
        porNombre(a).localeCompare(porNombre(b), 'es', {
          sensitivity: 'base',
          numeric: true,
        })
      )

      const coloresOrdenados = [...colores].sort((a, b) =>
        porNombre(a).localeCompare(porNombre(b), 'es', {
          sensitivity: 'base',
          numeric: true,
        })
      )

      setData({
        relaciones: [...relaciones],
        proveedores: proveedoresOrdenados,
        telas: telasOrdenadas,
        colores: coloresOrdenados,
      })
    } catch {
      setData({
        relaciones: [],
        proveedores: [],
        telas: [],
        colores: [],
      })

      toast.error('No se pudo cargar las relaciones Prov + Tela + Color.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  useEffect(() => {
    setFiltroProveedorIds([])
    setFiltroTelaIds([])
    setFiltroColorIds([])
    setSearch('')
  }, [envId, selectedCompanyId])

  const limpiarFiltros = () => {
    setSearch('')
    setFiltroProveedorIds([])
    setFiltroTelaIds([])
    setFiltroColorIds([])
  }

  const cambiarOrdenamiento = (campo, direccion) => {
    setOrdenamiento((prev) => ({
      ...prev,
      [campo]: direccion,
    }))
  }

  const filtered = useMemo(() => {
    if (!data) return null

    const mapaProveedores = new Map(
      data.proveedores.map((p) => [String(p.id), p])
    )

    const mapaTelas = new Map(
      data.telas.map((t) => [String(t.id), t])
    )

    const mapaColores = new Map(
      data.colores.map((c) => [String(c.id), c])
    )

    let list = [...data.relaciones]

    // Si el arreglo está vacío, no se aplica filtro: significa TODOS.
    if (filtroProveedorIds.length > 0) {
      const permitidos = new Set(filtroProveedorIds.map(String))

      list = list.filter((r) =>
        permitidos.has(String(r.proveedorId))
      )
    }

    if (filtroTelaIds.length > 0) {
      const permitidos = new Set(filtroTelaIds.map(String))

      list = list.filter((r) =>
        permitidos.has(String(r.telaId))
      )
    }

    if (filtroColorIds.length > 0) {
      const permitidos = new Set(filtroColorIds.map(String))

      list = list.filter((r) =>
        permitidos.has(String(r.colorId))
      )
    }

    const q = normalizarTexto(search)

    if (q) {
      list = list.filter((r) => {
        const prov = mapaProveedores.get(String(r.proveedorId))
        const tela = mapaTelas.get(String(r.telaId))
        const color = mapaColores.get(String(r.colorId))

        return [
          prov?.nombre,
          prov?.codigo,
          tela?.nombre,
          tela?.codigo,
          color?.nombre,
          color?.codigo,
          color?.hex,
          r.codigoProveedor,
        ].some((v) => normalizarTexto(v).includes(q))
      })
    }

    const criterios = [
      {
        campo: 'proveedor',
        obtener: (r) =>
          mapaProveedores.get(String(r.proveedorId))?.nombre || '',
      },
      {
        campo: 'tela',
        obtener: (r) =>
          mapaTelas.get(String(r.telaId))?.nombre || '',
      },
      {
        campo: 'color',
        obtener: (r) =>
          mapaColores.get(String(r.colorId))?.nombre || '',
      },
    ].filter((criterio) => ordenamiento[criterio.campo])

    return list
      .map((registro, indice) => ({ registro, indice }))
      .sort((a, b) => {
        for (const criterio of criterios) {
          const direccion = ordenamiento[criterio.campo]

          const comparacion = normalizarTexto(
            criterio.obtener(a.registro)
          ).localeCompare(
            normalizarTexto(criterio.obtener(b.registro)),
            'es',
            { sensitivity: 'base', numeric: true }
          )

          if (comparacion !== 0) {
            return direccion === 'desc'
              ? -comparacion
              : comparacion
          }
        }

        return a.indice - b.indice
      })
      .map((x) => x.registro)
  }, [
    data,
    search,
    filtroProveedorIds,
    filtroTelaIds,
    filtroColorIds,
    ordenamiento,
  ])

  const cantidadProveedoresSeleccionados =
    filtroProveedorIds.length === 0
      ? data?.proveedores.length || 0
      : filtroProveedorIds.length

  const cantidadTelasSeleccionadas =
    filtroTelaIds.length === 0
      ? data?.telas.length || 0
      : filtroTelaIds.length

  const cantidadColoresSeleccionados =
    filtroColorIds.length === 0
      ? data?.colores.length || 0
      : filtroColorIds.length

  const filtersActive = Boolean(
    search.trim() ||
      filtroProveedorIds.length > 0 ||
      filtroTelaIds.length > 0 ||
      filtroColorIds.length > 0
  )

  const handleDelete = async (r) => {
    const prov = data?.proveedores.find(
      (p) => String(p.id) === String(r.proveedorId)
    )

    const tela = data?.telas.find(
      (t) => String(t.id) === String(r.telaId)
    )

    const color = data?.colores.find(
      (c) => String(c.id) === String(r.colorId)
    )

    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar la relación "${prov?.nombre || 'N/A'} + ${
        tela?.nombre || 'N/A'
      }" con el color "${color?.nombre || 'N/A'}" (código proveedor ${
        r.codigoProveedor
      })? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })

    if (!ok) return

    try {
      await eliminarTextil(
        envId,
        TEXTIL_COLS.provTelaColor,
        r.id,
        {
          actor,
          companyId,
          registroLabel: `${prov?.nombre || 'N/A'} + ${
            tela?.nombre || 'N/A'
          } — ${color?.nombre || 'N/A'} (${r.codigoProveedor})`,
        }
      )

      toast.success('Relación eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div className="ptc-screen">
        <PageHeader
          icon="circle"
          title="Relaciones Prov + Tela + Color"
          description="Códigos de color del proveedor por tela y color del sistema."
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
          icon="circle"
          title={
            isSuperAdmin
              ? 'Seleccione una empresa'
              : 'Sin empresa activa'
          }
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo catálogo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar su catálogo textil.'
          }
        />
      </div>
    )
  }

  return (
    <div className="ptc-screen">
      <style>{`
        .ptc-desktop-table {
          display: block;
        }

        .ptc-mobile-list {
          display: none;
        }

        .ptc-filters-row {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
          gap: 8px;
          align-items: center;
          margin-bottom: 12px;
        }

        /* SELECTORES MÚLTIPLES */

        .ptc-multi-select {
          position: relative;
          width: 100%;
          min-width: 0;
        }

        .ptc-multi-trigger {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          width: 100%;
          min-height: 38px;
          text-align: left;
          cursor: pointer;
          background: var(--surface-card, #ffffff);
        }

        .ptc-multi-trigger-content {
          display: block;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .ptc-multi-arrow {
          flex-shrink: 0;
          opacity: .65;
          font-size: .75rem;
        }

        .ptc-multi-dropdown {
          position: absolute;
          top: calc(100% + 5px);
          left: 0;
          right: 0;
          z-index: 100;
          min-width: 220px;
          padding: 9px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          background: var(--surface-card, #ffffff);
          border: 1px solid var(--border-color, #cbd5e1);
          border-radius: 10px;
          box-shadow: 0 10px 25px rgba(15, 23, 42, .15);
        }

        .ptc-multi-options {
          max-height: 230px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .ptc-multi-option {
          display: flex;
          align-items: center;
          gap: 9px;
          min-height: 35px;
          padding: 6px 8px;
          border-radius: 7px;
          cursor: pointer;
          font-size: .86rem;
        }

        .ptc-multi-option:hover,
        .ptc-multi-option.selected {
          background: var(--surface-2, #f1f5f9);
        }

        .ptc-multi-option input {
          width: 16px;
          height: 16px;
          flex-shrink: 0;
          cursor: pointer;
          accent-color: var(--primary-color, #2563eb);
        }

        .ptc-multi-option-content {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .ptc-multi-all {
          border-bottom: 1px solid var(--border-color, #e2e8f0);
          border-radius: 0;
          font-weight: 650;
          padding-bottom: 9px;
        }

        .ptc-multi-empty {
          padding: 12px 8px;
          color: var(--text-muted, #64748b);
          font-size: .83rem;
        }

        .ptc-multi-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding-top: 7px;
          border-top: 1px solid var(--border-color, #e2e8f0);
          font-size: .78rem;
          color: var(--text-muted, #64748b);
        }

        /* ORDENAMIENTO */

        .ptc-sort-row {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 8px;
          margin: 0 0 12px;
        }

        .ptc-sort-control {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-width: 0;
          padding: 7px 9px;
          border: 1px solid var(--border-color, #e2e8f0);
          border-radius: 9px;
          background: var(--surface-card, #fff);
        }

        .ptc-sort-label {
          font-size: .82rem;
          font-weight: 600;
          color: var(--text-muted, #64748b);
        }

        .ptc-sort-buttons {
          display: flex;
          gap: 4px;
          flex-shrink: 0;
        }

        .ptc-sort-btn {
          width: 32px;
          height: 30px;
          border: 1px solid var(--border-color, #cbd5e1);
          border-radius: 7px;
          background: transparent;
          color: var(--text-color, inherit);
          cursor: pointer;
          font-size: 1rem;
          line-height: 1;
        }

        .ptc-sort-btn.active {
          background: var(--primary-color, var(--primary, #2563eb));
          border-color: var(--primary-color, var(--primary, #2563eb));
          color: #fff;
          font-weight: 700;
        }

        .ptc-sort-btn:focus-visible {
          outline: 2px solid var(--primary-color, #2563eb);
          outline-offset: 2px;
        }

        @media (max-width: 680px) {
          .ptc-screen .toolbar {
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
          }

          .ptc-screen .toolbar .search,
          .ptc-screen .toolbar .select,
          .ptc-screen .toolbar .btn {
            width: 100%;
          }

          .ptc-screen .list-count {
            text-align: right;
            font-size: 0.82rem;
          }

          .ptc-filters-row {
            grid-template-columns: 1fr;
          }

          .ptc-filters-row .btn {
            width: 100%;
          }

          .ptc-sort-row {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .ptc-sort-control {
            padding: 6px 8px;
          }

          .ptc-desktop-table {
            display: none;
          }

          .ptc-mobile-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
          }

          .ptc-multi-dropdown {
            min-width: 0;
          }
        }

        /* TARJETAS COMPACTAS PARA CELULAR/ANDROID */

        .ptc-mini-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border: 1px solid var(--border-color, #e2e8f0);
          border-radius: 10px;
          background: var(--surface-card, #ffffff);
        }

        .ptc-mini-left {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
          flex: 1;
        }

        .ptc-mini-top {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }

        .ptc-mini-title {
          font-weight: 600;
          font-size: 0.9rem;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .ptc-mini-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          font-size: 0.8rem;
        }

        .ptc-mini-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }

        .ptc-mini-actions .btn-icon-sm {
          padding: 6px;
          min-width: 30px;
          height: 30px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
      `}</style>

      <PageHeader
        icon="circle"
        title="Relaciones Prov + Tela + Color"
        description="Códigos de color del proveedor por tipo de tela y color del sistema."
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

        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>

          <input
            className="input"
            placeholder="Buscar por proveedor, tela, color o código…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar relaciones Prov + Tela + Color"
          />
        </div>

        <span className="list-count">
          {filtered ? `${filtered.length} relación(es)` : ''}
        </span>

        {canCreate ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setFormModal({ initial: null })}
          >
            <Icon name="plus" size={16} /> Nueva relación
          </button>
        ) : null}
      </div>

      {/* FILTROS MÚLTIPLES */}

      {data ? (
        <div
          className="ptc-filters-row"
          aria-label="Filtros de relaciones"
        >
          <SelectorMultiple
            opciones={data.proveedores}
            seleccionados={filtroProveedorIds}
            onChange={setFiltroProveedorIds}
            titulo="Filtrar por proveedores"
            placeholder="Proveedores (todos)"
            buscadorPlaceholder="Buscar proveedor..."
            obtenerEtiqueta={(p) =>
              `${p.codigo ? `${p.codigo} - ` : ''}${p.nombre}`
            }
          />

          <SelectorMultiple
            opciones={data.telas}
            seleccionados={filtroTelaIds}
            onChange={setFiltroTelaIds}
            titulo="Filtrar por tipos de tela"
            placeholder="Tipos de tela (todos)"
            buscadorPlaceholder="Buscar tipo de tela..."
            obtenerEtiqueta={(t) =>
              `${t.codigo ? `${t.codigo} - ` : ''}${t.nombre}`
            }
          />

          <SelectorMultiple
            opciones={data.colores}
            seleccionados={filtroColorIds}
            onChange={setFiltroColorIds}
            titulo="Filtrar por colores"
            placeholder="Colores (todos)"
            buscadorPlaceholder="Buscar color..."
            obtenerEtiqueta={(c) => c.nombre}
            renderOpcion={(c) => (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <span
                  className="color-dot"
                  style={{
                    backgroundColor: c.hex || '#cbd5e1',
                    flexShrink: 0,
                  }}
                  aria-hidden="true"
                />

                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {c.nombre}
                  {c.codigo ? ` (${c.codigo})` : ''}
                </span>
              </span>
            )}
            renderSeleccion={(c) =>
              c ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    overflow: 'hidden',
                  }}
                >
                  <span
                    className="color-dot"
                    style={{
                      backgroundColor: c.hex || '#cbd5e1',
                      flexShrink: 0,
                    }}
                  />

                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {c.nombre}
                  </span>
                </span>
              ) : 'Colores (todos)'
            }
          />

          <button
            type="button"
            className="btn btn-outline"
            onClick={limpiarFiltros}
            disabled={!filtersActive}
          >
            <Icon name="refresh" size={15} /> Limpiar
          </button>
        </div>
      ) : null}

      {/* ORDENAMIENTO: SOLO SE MUESTRA CUANDO HAY MÁS DE UNA OPCIÓN */}

      {data ? (
        <div
          className="ptc-sort-row"
          aria-label="Ordenamiento de relaciones"
        >
          {cantidadProveedoresSeleccionados > 1 ? (
            <OrdenamientoCampo
              titulo="Proveedor"
              valor={ordenamiento.proveedor}
              onChange={(direccion) =>
                cambiarOrdenamiento('proveedor', direccion)
              }
            />
          ) : null}

          {cantidadTelasSeleccionadas > 1 ? (
            <OrdenamientoCampo
              titulo="Tipo de tela"
              valor={ordenamiento.tela}
              onChange={(direccion) =>
                cambiarOrdenamiento('tela', direccion)
              }
            />
          ) : null}

          {cantidadColoresSeleccionados > 1 ? (
            <OrdenamientoCampo
              titulo="Color"
              valor={ordenamiento.color}
              onChange={(direccion) =>
                cambiarOrdenamiento('color', direccion)
              }
            />
          ) : null}
        </div>
      ) : null}

      {/* VISTA WEB: TABLA */}

      <div className="table-wrap ptc-desktop-table">
        <table
          className="table"
          aria-label="Relaciones Proveedor + Tipo de Tela + Color"
        >
          <thead>
            <tr>
              <th>Proveedor</th>
              <th>Tipo de Tela</th>
              <th>Color del Sistema</th>
              <th>Código Color Proveedor</th>
              {conAcciones ? (
                <th className="cell-actions">Acciones</th>
              ) : null}
            </tr>
          </thead>

          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={conAcciones ? 5 : 4}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={conAcciones ? 5 : 4}>
                  <EmptyState
                    icon="circle"
                    title={
                      filtersActive
                        ? 'Sin resultados'
                        : 'Aún no hay relaciones'
                    }
                    description={
                      filtersActive
                        ? 'Ajuste los filtros o pulse Limpiar para ver las relaciones Prov + Tela + Color.'
                        : 'Cree la primera relación con el botón «Nueva relación».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const prov = data.proveedores.find(
                  (p) => String(p.id) === String(r.proveedorId)
                )

                const tela = data.telas.find(
                  (t) => String(t.id) === String(r.telaId)
                )

                const color = data.colores.find(
                  (c) => String(c.id) === String(r.colorId)
                )

                return (
                  <tr key={r.id}>
                    <td className="cell-main">
                      {prov ? prov.nombre : 'N/A'}
                    </td>

                    <td>{tela ? tela.nombre : 'N/A'}</td>

                    <td>
                      <ColorRef color={color} />
                    </td>

                    <td>
                      <strong>
                        <code>{r.codigoProveedor}</code>
                      </strong>
                    </td>

                    {conAcciones ? (
                      <td className="cell-actions">
                        {canEdit ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() =>
                              setFormModal({ initial: r })
                            }
                          >
                            <Icon name="pencil" size={14} /> Editar
                          </button>
                        ) : null}

                        {canDelete ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-soft"
                            onClick={() => handleDelete(r)}
                          >
                            <Icon name="trash" size={14} /> Eliminar
                          </button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* VISTA CELULAR / ANDROID: TARJETAS */}

      <div
        className="ptc-mobile-list"
        aria-label="Lista de relaciones Prov + Tela + Color"
      >
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="circle"
            title={
              filtersActive
                ? 'Sin resultados'
                : 'Aún no hay relaciones'
            }
            description={
              filtersActive
                ? 'Ajuste los filtros o pulse Limpiar para ver las relaciones Prov + Tela + Color.'
                : 'Cree la primera relación con el botón «Nueva relación».'
            }
          />
        ) : (
          filtered.map((r) => {
            const prov = data.proveedores.find(
              (p) => String(p.id) === String(r.proveedorId)
            )

            const tela = data.telas.find(
              (t) => String(t.id) === String(r.telaId)
            )

            const color = data.colores.find(
              (c) => String(c.id) === String(r.colorId)
            )

            return (
              <div key={r.id} className="ptc-mini-card">
                <div className="ptc-mini-left">
                  <div className="ptc-mini-top">
                    <span className="ptc-mini-title">
                      {prov ? prov.nombre : 'N/A'}
                    </span>

                    <span className="chip">
                      {tela ? tela.nombre : 'N/A'}
                    </span>
                  </div>

                  <div className="ptc-mini-meta">
                    <ColorRef color={color} />

                    <strong>
                      <code>{r.codigoProveedor}</code>
                    </strong>
                  </div>
                </div>

                {conAcciones ? (
                  <div className="ptc-mini-actions">
                    {canEdit ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline btn-icon-sm"
                        onClick={() =>
                          setFormModal({ initial: r })
                        }
                        title="Editar"
                        aria-label={`Editar relación ${r.codigoProveedor}`}
                      >
                        <Icon name="pencil" size={14} />
                      </button>
                    ) : null}

                    {canDelete ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-soft btn-icon-sm"
                        onClick={() => handleDelete(r)}
                        title="Eliminar"
                        aria-label={`Eliminar relación ${r.codigoProveedor}`}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>

      {formModal ? (
        <RelacionColorFormModal
          initial={formModal.initial}
          relacionesExistentes={data?.relaciones || []}
          proveedores={data?.proveedores || []}
          telas={data?.telas || []}
          colores={data?.colores || []}
          actor={actor}
          companyId={companyId}
          envId={envId}
          onClose={() => setFormModal(null)}
          onSaved={() => {
            setFormModal(null)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

/* =========================================================
   REFERENCIA VISUAL DEL COLOR
========================================================= */

function ColorRef({ color }) {
  if (!color) return <span>N/A</span>

  const hex = color.hex || '#cbd5e1'
  const codigo = color.codigo || color.hex || ''

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
      }}
    >
      <span
        className="color-dot"
        style={{ backgroundColor: hex }}
        aria-hidden="true"
      />

      <span>{color.nombre}</span>

      {codigo ? (
        <small style={{ color: 'var(--text-muted)' }}>
          ({codigo})
        </small>
      ) : null}
    </span>
  )
}

/* =========================================================
   FORMULARIO DE CREACIÓN Y EDICIÓN
========================================================= */

function RelacionColorFormModal({
  initial,
  relacionesExistentes = [],
  proveedores,
  telas,
  colores,
  actor,
  companyId,
  envId,
  onClose,
  onSaved,
}) {
  const toast = useToast()
  const isEdit = Boolean(initial)

  const [proveedorId, setProveedorId] = useState(
    initial?.proveedorId != null
      ? String(initial.proveedorId)
      : ''
  )

  const [telaId, setTelaId] = useState(
    initial?.telaId != null
      ? String(initial.telaId)
      : ''
  )

  const [filas, setFilas] = useState(() => [
    {
      uid: 'fila_0',
      colorId:
        initial?.colorId != null
          ? String(initial.colorId)
          : '',
      codigoProveedor: initial?.codigoProveedor || '',
    },
  ])

  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const existentesParaProvTela = useMemo(() => {
    const mapa = new Map()

    if (!proveedorId || !telaId) return mapa

    for (const r of relacionesExistentes) {
      if (isEdit && String(r.id) === String(initial?.id)) {
        continue
      }

      if (
        String(r.proveedorId) === String(proveedorId) &&
        String(r.telaId) === String(telaId)
      ) {
        mapa.set(String(r.colorId), r)
      }
    }

    return mapa
  }, [
    relacionesExistentes,
    proveedorId,
    telaId,
    isEdit,
    initial?.id,
  ])

  useEffect(() => {
    setFilas((prev) =>
      prev.map((f) => {
        if (
          f.colorId &&
          existentesParaProvTela.has(String(f.colorId))
        ) {
          return { ...f, colorId: '' }
        }

        return f
      })
    )

    setError('')
  }, [existentesParaProvTela])

  const cambiarColorFila = (uid, nuevoColorId) => {
    if (
      nuevoColorId &&
      existentesParaProvTela.has(String(nuevoColorId))
    ) {
      setError(
        'Ese color ya está registrado para este proveedor y tipo de tela.'
      )
      return
    }

    const repetidoEnModal =
      nuevoColorId &&
      filas.some(
        (f) =>
          f.uid !== uid &&
          String(f.colorId) === String(nuevoColorId)
      )

    if (repetidoEnModal) {
      setError(
        'Ese color ya fue seleccionado en otra fila de este formulario.'
      )
      return
    }

    setError('')

    setFilas((prev) =>
      prev.map((f) =>
        f.uid === uid
          ? {
              ...f,
              colorId: nuevoColorId
                ? String(nuevoColorId)
                : '',
            }
          : f
      )
    )
  }

  const cambiarCodigoFila = (uid, nuevoCodigo) => {
    setError('')

    setFilas((prev) =>
      prev.map((f) =>
        f.uid === uid
          ? { ...f, codigoProveedor: nuevoCodigo }
          : f
      )
    )
  }

  const anadirFila = () => {
    setError('')

    setFilas((prev) => [
      ...prev,
      {
        uid: `fila_${Date.now()}_${prev.length + 1}`,
        colorId: '',
        codigoProveedor: '',
      },
    ])
  }

  const quitarFila = (uid) => {
    if (filas.length <= 1) return

    setError('')
    setFilas((prev) =>
      prev.filter((f) => f.uid !== uid)
    )
  }

  const submit = async (e) => {
    e.preventDefault()

    const provClean = String(proveedorId || '')
    const telaClean = String(telaId || '')

    if (!provClean || !telaClean) {
      setError('Seleccione proveedor y tipo de tela.')
      return
    }

    const vistosEnModal = new Set()
    const filasLimpias = []

    for (const f of filas) {
      const cId = String(f.colorId || '')
      const cod = String(f.codigoProveedor || '').trim()

      if (!cId || !cod) {
        setError(
          'Seleccione el color y escriba el código de color del proveedor en todas las filas.'
        )
        return
      }

      if (existentesParaProvTela.has(cId)) {
        const colNom =
          colores.find((c) => String(c.id) === cId)?.nombre ||
          'Color'

        const codPrev =
          existentesParaProvTela.get(cId)?.codigoProveedor || ''

        setError(
          `La combinación ya existe: ${colNom}${
            codPrev ? ` - ${codPrev}` : ''
          }. Solo puede existir una por proveedor y tipo de tela.`
        )

        return
      }

      if (vistosEnModal.has(cId)) {
        const colNom =
          colores.find((c) => String(c.id) === cId)?.nombre ||
          'Color'

        setError(`El color "${colNom}" está repetido en dos filas.`)
        return
      }

      vistosEnModal.add(cId)

      filasLimpias.push({
        colorId: cId,
        codigoProveedor: cod,
      })
    }

    setSaving(true)

    try {
      const prov = proveedores.find(
        (p) => String(p.id) === provClean
      )

      const tela = telas.find(
        (t) => String(t.id) === telaClean
      )

      if (isEdit) {
        const unica = filasLimpias[0]

        const color = colores.find(
          (c) => String(c.id) === unica.colorId
        )

        const registroLabel = `${
          prov?.nombre || 'Proveedor'
        } + ${tela?.nombre || 'Tela'} — ${
          color?.nombre || 'Color'
        } (${unica.codigoProveedor})`

        const antesCampos = {
          proveedorId:
            initial?.proveedorId != null
              ? String(initial.proveedorId)
              : '',
          telaId:
            initial?.telaId != null
              ? String(initial.telaId)
              : '',
          colorId:
            initial?.colorId != null
              ? String(initial.colorId)
              : '',
          codigoProveedor: initial?.codigoProveedor || '',
        }

        const nuevosCampos = {
          proveedorId: provClean,
          telaId: telaClean,
          colorId: unica.colorId,
          codigoProveedor: unica.codigoProveedor,
        }

        const nombreDe = {
          proveedorId: (id) =>
            proveedores.find(
              (p) => String(p.id) === String(id)
            )?.nombre || '(sin proveedor)',

          telaId: (id) =>
            telas.find(
              (t) => String(t.id) === String(id)
            )?.nombre || '(sin tela)',

          colorId: (id) => {
            const c = colores.find(
              (x) => String(x.id) === String(id)
            )

            return c
              ? `${c.nombre} (${c.codigo || c.hex})`
              : '(sin color)'
          },

          codigoProveedor: (v) => String(v ?? ''),
        }

        const diferencias = diferenciasEntre(
          antesCampos,
          nuevosCampos,
          [
            'proveedorId',
            'telaId',
            'colorId',
            'codigoProveedor',
          ]
        ).map((d) => ({
          campo:
            {
              proveedorId: 'Proveedor',
              telaId: 'Tipo de Tela',
              colorId: 'Color del Sistema',
              codigoProveedor: 'Código Color Proveedor',
            }[d.campo] || d.campo,

          antes: nombreDe[d.campo]
            ? nombreDe[d.campo](d.antes)
            : d.antes,

          despues: nombreDe[d.campo]
            ? nombreDe[d.campo](d.despues)
            : d.despues,
        }))

        await editarTextil(
          envId,
          TEXTIL_COLS.provTelaColor,
          initial.id,
          nuevosCampos,
          {
            actor,
            companyId,
            registroLabel,
            diferencias,
          }
        )

        toast.success('Relación actualizada.')
      } else {
        for (const f of filasLimpias) {
          const color = colores.find(
            (c) => String(c.id) === f.colorId
          )

          const registroLabel = `${
            prov?.nombre || 'Proveedor'
          } + ${tela?.nombre || 'Tela'} — ${
            color?.nombre || 'Color'
          } (${f.codigoProveedor})`

          await crearTextil(
            envId,
            TEXTIL_COLS.provTelaColor,
            companyId,
            {
              proveedorId: provClean,
              telaId: telaClean,
              colorId: f.colorId,
              codigoProveedor: f.codigoProveedor,
            },
            {
              actor,
              companyId,
              registroLabel,
            }
          )
        }

        toast.success(
          filasLimpias.length === 1
            ? 'Relación creada.'
            : `${filasLimpias.length} relaciones creadas.`
        )
      }

      onSaved()
    } catch (err) {
      setError(
        err.message || 'No se pudo guardar la relación.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={
        isEdit
          ? 'Editar relación Prov + Tela + Color'
          : 'Nueva relación Prov + Tela + Color'
      }
      onClose={onClose}
    >
      <form
        className="form-grid"
        onSubmit={submit}
        noValidate
      >
        <Field
          label="Proveedor"
          required
          htmlFor="ptc-proveedor"
          hint={
            proveedores.length === 0
              ? 'No hay proveedores en el catálogo; créelos primero en Configuración.'
              : undefined
          }
        >
          <select
            id="ptc-proveedor"
            className="select"
            value={proveedorId}
            onChange={(e) => setProveedorId(e.target.value)}
          >
            <option value="">-- Seleccione Proveedor --</option>

            {proveedores.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.codigo ? `${p.codigo} - ` : ''}
                {p.nombre}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="Tipo de Tela"
          required
          htmlFor="ptc-tela"
          hint={
            telas.length === 0
              ? 'No hay tipos de tela en el catálogo; créelos primero en Configuración.'
              : undefined
          }
        >
          <select
            id="ptc-tela"
            className="select"
            value={telaId}
            onChange={(e) => setTelaId(e.target.value)}
          >
            <option value="">-- Seleccione Tela --</option>

            {telas.map((t) => (
              <option key={t.id} value={String(t.id)}>
                {t.codigo ? `${t.codigo} - ` : ''}
                {t.nombre}
              </option>
            ))}
          </select>
        </Field>

        {filas.map((fila, idx) => {
          const bloqueadosFila = new Map(
            existentesParaProvTela
          )

          for (const otra of filas) {
            if (
              otra.uid !== fila.uid &&
              otra.colorId
            ) {
              if (
                !bloqueadosFila.has(String(otra.colorId))
              ) {
                bloqueadosFila.set(
                  String(otra.colorId),
                  { codigoProveedor: 'En fila' }
                )
              }
            }
          }

          return (
            <div
              key={fila.uid}
              className="span-2"
              style={{
                display: 'grid',
                gridTemplateColumns:
                  filas.length > 1
                    ? '1fr 1fr auto'
                    : '1fr 1fr',
                gap: 12,
                alignItems: 'start',
              }}
            >
              <Field
                label="Color (Catálogo Interno)"
                required
                hint={
                  colores.length === 0
                    ? 'No hay colores en el catálogo; créelos primero en Configuración.'
                    : idx === 0 && (!proveedorId || !telaId)
                      ? 'Seleccione proveedor y tela para ver qué colores ya existen.'
                      : undefined
                }
              >
                <SelectorColorBuscable
                  coloresDisponibles={colores}
                  valorSeleccionado={fila.colorId}
                  onChange={(nuevoId) =>
                    cambiarColorFila(fila.uid, nuevoId)
                  }
                  placeholderTodos="-- Seleccione Color --"
                  buscadorPlaceholder="Buscar color…"
                  incluirOpcionTodos={false}
                  bloqueadosPorId={bloqueadosFila}
                  desplegarEnFlujo
                />
              </Field>

              <Field
                label="Código de Color del Proveedor"
                required
                htmlFor={`ptc-codigo-${fila.uid}`}
                hint="Código con el que el proveedor identifica este color."
              >
                <input
                  id={`ptc-codigo-${fila.uid}`}
                  className="input"
                  value={fila.codigoProveedor}
                  onChange={(e) =>
                    cambiarCodigoFila(
                      fila.uid,
                      e.target.value
                    )
                  }
                  placeholder="Ej: Ax, 5r, 3-a"
                />
              </Field>

              {filas.length > 1 ? (
                <div style={{ paddingTop: 26 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => quitarFila(fila.uid)}
                    aria-label="Quitar fila"
                    title="Quitar fila"
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              ) : null}
            </div>
          )
        })}

        {error ? (
          <div className="alert alert-error span-2">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

        <div
          className="modal-footer span-2"
          style={{
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {!isEdit ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={anadirFila}
              disabled={saving}
            >
              <Icon name="plus" size={15} /> Añadir fila
            </button>
          ) : (
            <span />
          )}

          <div
            style={{
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              className="btn btn-outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancelar
            </button>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? (
                <Spinner size={16} />
              ) : (
                <Icon name="save" size={16} />
              )}
              {' '}Guardar
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}