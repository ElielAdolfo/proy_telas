import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { Checkbox, EmptyState, Field } from '../../../shared/components/Common'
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
  normalizarInstancias,
  obtenerRelacionPTV,
  obtenerColumnasDinamicas,
  generarCombinaciones,
  uidAleatorio,
  redondearMax5,
  formatear5Decimales,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_prov_tela_variable'

const buscarPor = (lista, id) => (lista || []).find((x) => String(x.id) === String(id)) || null

const ordenarPorNombre = (lista) =>
  [...(lista || [])].sort((a, b) => String(a?.nombre || '').localeCompare(String(b?.nombre || ''), 'es'))

const nuevoValor = () => ({ id: uidAleatorio('val'), valor: '', unidadId: null, usadoEnHistorial: false })

const RADIO_LABEL = { display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 13.5 }

const ETIQUETAS_AUDITORIA = {
  proveedor: 'Proveedor',
  tela: 'Tipo de Tela',
  metrajeReferencia: 'Metraje de referencia',
  modalidadPrecio: 'Modalidad de precio',
  permitirExcepcionPedido: 'Excepción de precio por fila',
  variables: 'Variables (generales y columnas)',
  precios: 'Esquema de precios',
}

function resumenRelacion(rel, catalogos) {
  const prov = buscarPor(catalogos.proveedores, rel.proveedorId)
  const tela = buscarPor(catalogos.telas, rel.telaId)
  const insts = normalizarInstancias(rel.instanciasVariables || [])
  const generales = insts
    .filter((x) => x.esGeneral)
    .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999))
  const columnas = obtenerColumnasDinamicas(rel, false)
  const codigoMoneda = (id) => buscarPor(catalogos.monedas, id)?.codigo || ''
  let precios
  if ((rel.modalidadPrecio || 'combinacion') === 'unico') {
    const pu = rel.precioUnico || {}
    precios = `Único: ${formatear5Decimales(pu.precio || 0)} ${codigoMoneda(pu.monedaId)} / ${pu.unidadCobro || 'metro'}`
  } else {
    const todas = rel.combinacionesPrecios || []
    const activas = todas.filter((c) => c.activa !== false)
    precios = `${activas.length} combinación(es) activa(s) de ${todas.length}`
  }
  return {
    proveedor: prov?.nombre || '(sin proveedor)',
    tela: tela?.nombre || '(sin tela)',
    metrajeReferencia: formatear5Decimales(rel.metrajeReferencia || 0),
    modalidadPrecio: rel.modalidadPrecio || 'combinacion',
    permitirExcepcionPedido: String(rel.permitirExcepcionPedido !== false),
    variables: `Generales: ${
      generales.map((g) => `#${g.ordenGeneral} ${g.etiquetaInstancia}`).join(' · ') || 'ninguna'
    } | Columnas: ${columnas.map((o) => `#${o.orden} ${o.etiquetaInstancia}`).join(' → ') || 'ninguna'}`,
    precios,
  }
}

function ProvTelaVariableResponsivoStyles() {
  return (
    <style>{`
      .ptv-desktop-only { display: block; }
      .ptv-mobile-only { display: none; }

      @media (max-width: 680px) {
        .ptv-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .ptv-screen .toolbar .search,
        .ptv-screen .toolbar .select,
        .ptv-screen .toolbar .btn {
          width: 100%;
        }
        .ptv-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .ptv-desktop-only { display: none; }
        .ptv-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      /* Card compacta de relación en el listado */
      .ptv-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ptv-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ptv-mini-title {
        font-weight: 600;
        font-size: 0.92rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ptv-mini-sub {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
      }
      .ptv-mini-section {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 0.78rem;
      }
      .ptv-mini-label {
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--text-muted, #64748b);
      }
      .ptv-mini-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .ptv-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 5px;
        padding-top: 5px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }
      .ptv-mini-actions .btn-icon-sm {
        padding: 6px;
        min-width: 30px;
        height: 30px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      /* Card compacta de filas dentro del editor */
      .ptv-item-card {
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 8px;
        padding: 9px 11px;
        background: var(--surface-2, #f8fafc);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .ptv-item-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ptv-item-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 0.8rem;
      }
      .ptv-item-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
      }
      .ptv-item-field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 0.72rem;
        color: var(--text-muted, #64748b);
      }
      .ptv-item-field .input,
      .ptv-item-field .select {
        width: 100%;
        min-width: 0;
        max-width: none;
      }
    `}</style>
  )
}

export default function ProvTelaVariableScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [telaFilter, setTelaFilter] = useState('')
  const [proveedorFilter, setProveedorFilter] = useState('')
  const [data, setData] = useState(null)
  const [view, setView] = useState(null)

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canDelete = can(MODULE_KEY, 'delete')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => String(c.id) === String(selectedCompanyId)) || null
    : activeCompany
  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }
    try {
      const [relaciones, proveedores, telas, monedas, unidades, variables] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
        listarTextil(envId, TEXTIL_COLS.unidades, companyId),
        listarTextil(envId, TEXTIL_COLS.variables, companyId),
      ])
      const provs = ordenarPorNombre(proveedores)
      const tls = ordenarPorNombre(telas)
      const nombreProv = (id) => provs.find((p) => String(p.id) === String(id))?.nombre || ''
      const nombreTela = (id) => tls.find((t) => String(t.id) === String(id))?.nombre || ''
      relaciones.sort(
        (a, b) =>
          nombreProv(a.proveedorId).localeCompare(nombreProv(b.proveedorId), 'es') ||
          nombreTela(a.telaId).localeCompare(nombreTela(b.telaId), 'es')
      )
      setData({
        relaciones,
        proveedores: provs,
        telas: tls,
        monedas: ordenarPorNombre(monedas),
        unidades: ordenarPorNombre(unidades),
        variables: ordenarPorNombre(variables),
      })
    } catch {
      setData({ relaciones: [], proveedores: [], telas: [], monedas: [], unidades: [], variables: [] })
      toast.error('No se pudo cargar las relaciones Prov + Tela + Variable.')
    }
  }

  useEffect(() => {
    setView(null)
    setTelaFilter('')
    setProveedorFilter('')
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
    setTelaFilter('')
    setProveedorFilter('')
  }, [envId])

  const filtered = useMemo(() => {
    if (!data) return null
    let list = data.relaciones
    if (telaFilter) {
      list = list.filter((r) => String(r.telaId) === String(telaFilter))
    }
    if (proveedorFilter) {
      list = list.filter((r) => String(r.proveedorId) === String(proveedorFilter))
    }
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((r) => {
        const prov = buscarPor(data.proveedores, r.proveedorId)
        const tela = buscarPor(data.telas, r.telaId)
        const etiquetas = normalizarInstancias(r.instanciasVariables || [])
          .map((i) => `${i.nombreBase} ${i.etiquetaInstancia}`)
          .join(' ')
        return [prov?.nombre, tela?.nombre, etiquetas].some((v) => String(v || '').toLowerCase().includes(q))
      })
    }
    return list
  }, [data, search, telaFilter, proveedorFilter])

  const filtersActive = Boolean(search.trim() || telaFilter || proveedorFilter)

  const monedaDefault = data?.monedas?.[0]?.id != null ? String(data.monedas[0].id) : ''

  const nuevaRelacion = () => {
    setView({
      mode: 'editor',
      estado: {
        id: null,
        esEdicion: false,
        proveedorId: '',
        telaId: '',
        metrajeReferencia: 50,
        modalidadPrecio: 'combinacion',
        permitirExcepcionPedido: true,
        precioUnico: { precio: 0, monedaId: monedaDefault, unidadCobro: 'metro' },
        instancias: [],
        combinacionesPrevias: [],
      },
    })
  }

  const abrirEditor = (rel) => {
    const clon = JSON.parse(JSON.stringify(rel))
    setView({
      mode: 'editor',
      estado: {
        id: rel.id,
        esEdicion: true,
        proveedorId: clon.proveedorId != null ? String(clon.proveedorId) : '',
        telaId: clon.telaId != null ? String(clon.telaId) : '',
        metrajeReferencia: clon.metrajeReferencia != null ? clon.metrajeReferencia : 50,
        modalidadPrecio: clon.modalidadPrecio === 'unico' ? 'unico' : 'combinacion',
        permitirExcepcionPedido: clon.permitirExcepcionPedido !== false,
        precioUnico: {
          precio: clon.precioUnico?.precio != null ? clon.precioUnico.precio : 0,
          monedaId: clon.precioUnico?.monedaId != null ? String(clon.precioUnico.monedaId) : monedaDefault,
          unidadCobro: clon.precioUnico?.unidadCobro || 'metro',
        },
        instancias: normalizarInstancias(clon.instanciasVariables || []),
        combinacionesPrevias: Array.isArray(clon.combinacionesPrecios) ? clon.combinacionesPrecios : [],
      },
    })
  }

  const handleDelete = async (r) => {
    const prov = buscarPor(data?.proveedores, r.proveedorId)
    const tela = buscarPor(data?.telas, r.telaId)
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar la relación "${prov?.nombre || 'N/A'} + ${tela?.nombre || 'N/A'}"? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.provTelaVariable, r.id, {
        actor,
        companyId,
        registroLabel: `Prov ${prov?.nombre || 'N/A'} + Tela ${tela?.nombre || 'N/A'}`,
      })
      toast.success('Relación eliminada (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message)
    }
  }

  if (!companyId) {
    return (
      <div className="ptv-screen">
        <ProvTelaVariableResponsivoStyles />
        <PageHeader
          icon="boxes"
          title="Relaciones Prov + Tela + Variable"
          description="Variables generales/ordenables y esquema de precios por proveedor y tela."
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
          icon="boxes"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo catálogo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar su catálogo textil.'
          }
        />
      </div>
    )
  }

  if (view?.mode === 'editor') {
    return (
      <div className="ptv-screen">
        <ProvTelaVariableResponsivoStyles />
        <PageHeader
          icon="boxes"
          title="Relaciones Prov + Tela + Variable"
          description="Variables generales/ordenables y esquema de precios por proveedor y tela."
        />
        <nav className="subview-breadcrumb" aria-label="Navegación de subvista">
          <button type="button" className="crumb-link" onClick={() => setView(null)}>
            Listado de relaciones
          </button>
          <span className="crumb-sep">/</span>
          <span className="crumb-current">{view.estado.esEdicion ? 'Editar relación' : 'Nueva relación'}</span>
        </nav>
        <RelacionVariableEditor
          estadoInicial={view.estado}
          catalogos={{
            proveedores: data?.proveedores || [],
            telas: data?.telas || [],
            monedas: data?.monedas || [],
            unidades: data?.unidades || [],
            variables: data?.variables || [],
          }}
          relacionesActuales={data?.relaciones || []}
          actor={actor}
          companyId={companyId}
          envId={envId}
          onCancel={() => setView(null)}
          onSaved={() => {
            setView(null)
            load()
          }}
        />
      </div>
    )
  }

  const conAcciones = canEdit || canDelete

  const renderEsquemaPrecios = (r) => {
    if (r.modalidadPrecio === 'unico') {
      const pu = r.precioUnico || {}
      const mon = buscarPor(data.monedas, pu.monedaId)
      return (
        <span className="price-pill">
          Único: {formatear5Decimales(pu.precio || 0)} {mon ? mon.codigo : ''} / {pu.unidadCobro || 'metro'}
        </span>
      )
    }
    const activas = (r.combinacionesPrecios || []).filter((c) => c.activa !== false)
    if (activas.length === 0) {
      return (
        <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>
          Precio definido por fila / combinación libre
        </span>
      )
    }
    return activas.map((c) => {
      const mon = buscarPor(data.monedas, c.monedaId)
      const desc = (c.partes || []).map((p) => p.valor).join(' × ')
      return (
        <div key={c.clave} style={{ fontSize: '0.8rem' }}>
          • {desc || 'Base'}: <strong>{formatear5Decimales(c.precio)}</strong> {mon ? mon.codigo : ''} ({c.unidadCobro})
        </div>
      )
    })
  }

  return (
    <div className="ptv-screen">
      <ProvTelaVariableResponsivoStyles />
      <PageHeader
        icon="boxes"
        title="Relaciones Prov + Tela + Variable"
        description="Configure qué variables son generales (subtítulo), ordenables (columnas) o ambas, y su esquema de precios."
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
            placeholder="Buscar por proveedor, tela o variable…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar relaciones Prov + Tela + Variable"
          />
        </div>

        <select
          className="select"
          value={telaFilter}
          onChange={(e) => setTelaFilter(e.target.value)}
          aria-label="Filtrar por tipo de tela"
        >
          <option value="">Todos los tipos de tela</option>
          {(data?.telas || []).map((t) => (
            <option key={t.id} value={String(t.id)}>
              {t.nombre}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={proveedorFilter}
          onChange={(e) => setProveedorFilter(e.target.value)}
          aria-label="Filtrar por proveedor"
        >
          <option value="">Todos los proveedores</option>
          {(data?.proveedores || []).map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.nombre}
            </option>
          ))}
        </select>

        <span className="list-count">{filtered ? `${filtered.length} relación(es)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={nuevaRelacion}>
            <Icon name="plus" size={16} /> Nueva Relación
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap ptv-desktop-only">
        <table className="table" aria-label="Relaciones Proveedor + Tipo de Tela + Variables">
          <thead>
            <tr>
              <th>Proveedor</th>
              <th>Tela</th>
              <th>Variables Generales y Valores</th>
              <th>Variables Ordenables</th>
              <th>Esquema de Precios</th>
              {conAcciones ? <th className="cell-actions">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={conAcciones ? 6 : 5}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={conAcciones ? 6 : 5}>
                  <EmptyState
                    icon="boxes"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay relaciones'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o los filtros para encontrar relaciones Prov + Tela + Variable.'
                        : 'Cree la primera relación con el botón «Nueva Relación».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const prov = buscarPor(data.proveedores, r.proveedorId)
                const tela = buscarPor(data.telas, r.telaId)
                const insts = normalizarInstancias(r.instanciasVariables || [])
                const generales = insts
                  .filter((x) => x.esGeneral)
                  .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999))
                const ordenables = insts
                  .filter((x) => x.esOrdenable)
                  .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999))
                return (
                  <tr key={r.id}>
                    <td className="cell-main">{prov ? prov.nombre : 'N/A'}</td>
                    <td>
                      <strong>{tela ? tela.nombre : 'N/A'}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        Ref. rollo: {formatear5Decimales(r.metrajeReferencia || 0)} m
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {generales.length === 0 ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>Sin generales</span>
                        ) : (
                          generales.map((g) => {
                            const vals =
                              (g.valores || [])
                                .map((v) => {
                                  const u = buscarPor(data.unidades, v.unidadId)
                                  return `${v.valor}${u ? ` ${u.abreviatura}` : ''}`
                                })
                                .join(', ') || 'Dinámico'
                            return (
                              <span key={g.instanciaId} className="var-badge">
                                #{g.ordenGeneral} {g.etiquetaInstancia}: {vals}
                              </span>
                            )
                          })
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {ordenables.length === 0 ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>Sin ordenables</span>
                        ) : (
                          ordenables.map((o) => {
                            const ambos = o.esGeneral ? ' [General+Col]' : ''
                            const pres = o.mostrarPresupuesto !== false ? 'Presup.: Sí' : 'Presup.: No'
                            return (
                              <span key={o.instanciaId} className="var-badge">
                                #{o.orden} {o.etiquetaInstancia}
                                {ambos} ({pres})
                              </span>
                            )
                          })
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                        {renderEsquemaPrecios(r)}
                        {r.permitirExcepcionPedido !== false ? (
                          <span className="chip">+ Editable por fila</span>
                        ) : null}
                      </div>
                    </td>
                    {conAcciones ? (
                      <td className="cell-actions">
                        {canEdit ? (
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => abrirEditor(r)}>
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

      {/* VISTA CELULAR / ANDROID: CARDS COMPACTAS */}
      <div className="ptv-mobile-only" aria-label="Lista de relaciones Prov + Tela + Variable">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="boxes"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay relaciones'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda o los filtros para encontrar relaciones Prov + Tela + Variable.'
                : 'Cree la primera relación con el botón «Nueva Relación».'
            }
          />
        ) : (
          filtered.map((r) => {
            const prov = buscarPor(data.proveedores, r.proveedorId)
            const tela = buscarPor(data.telas, r.telaId)
            const insts = normalizarInstancias(r.instanciasVariables || [])
            const generales = insts
              .filter((x) => x.esGeneral)
              .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999))
            const ordenables = insts
              .filter((x) => x.esOrdenable)
              .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999))
            return (
              <div key={r.id} className="ptv-mini-card">
                <div className="ptv-mini-top">
                  <span className="ptv-mini-title">{prov ? prov.nombre : 'N/A'}</span>
                  <span className="chip">{tela ? tela.nombre : 'N/A'}</span>
                </div>

                <div className="ptv-mini-sub">
                  Ref. rollo: <strong>{formatear5Decimales(r.metrajeReferencia || 0)} m</strong>
                </div>

                <div className="ptv-mini-section">
                  <span className="ptv-mini-label">Generales</span>
                  <div className="ptv-mini-badges">
                    {generales.length === 0 ? (
                      <span className="cell-sub">Sin generales</span>
                    ) : (
                      generales.map((g) => {
                        const vals =
                          (g.valores || [])
                            .map((v) => {
                              const u = buscarPor(data.unidades, v.unidadId)
                              return `${v.valor}${u ? ` ${u.abreviatura}` : ''}`
                            })
                            .join(', ') || 'Dinámico'
                        return (
                          <span key={g.instanciaId} className="var-badge">
                            #{g.ordenGeneral} {g.etiquetaInstancia}: {vals}
                          </span>
                        )
                      })
                    )}
                  </div>
                </div>

                <div className="ptv-mini-section">
                  <span className="ptv-mini-label">Ordenables</span>
                  <div className="ptv-mini-badges">
                    {ordenables.length === 0 ? (
                      <span className="cell-sub">Sin ordenables</span>
                    ) : (
                      ordenables.map((o) => {
                        const ambos = o.esGeneral ? ' [G+C]' : ''
                        const pres = o.mostrarPresupuesto !== false ? 'Pres: Sí' : 'Pres: No'
                        return (
                          <span key={o.instanciaId} className="var-badge">
                            #{o.orden} {o.etiquetaInstancia}
                            {ambos} ({pres})
                          </span>
                        )
                      })
                    )}
                  </div>
                </div>

                <div className="ptv-mini-section">
                  <span className="ptv-mini-label">Esquema de Precios</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
                    {renderEsquemaPrecios(r)}
                    {r.permitirExcepcionPedido !== false ? (
                      <span className="chip">+ Editable por fila</span>
                    ) : null}
                  </div>
                </div>

                {conAcciones ? (
                  <div className="ptv-mini-actions">
                    {canEdit ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline btn-icon-sm"
                        onClick={() => abrirEditor(r)}
                        title="Editar"
                        aria-label={`Editar relación ${prov?.nombre || ''} ${tela?.nombre || ''}`}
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
                        aria-label={`Eliminar relación ${prov?.nombre || ''} ${tela?.nombre || ''}`}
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
    </div>
  )
}

function RelacionVariableEditor({
  estadoInicial,
  catalogos,
  relacionesActuales,
  actor,
  companyId,
  envId,
  onCancel,
  onSaved,
}) {
  const confirm = useConfirm()
  const toast = useToast()
  const { proveedores, telas, monedas, unidades, variables } = catalogos
  const [estado, setEstado] = useState(estadoInicial)
  const [variableSeleccionada, setVariableSeleccionada] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const monedaDefaultId = monedas?.[0]?.id != null ? String(monedas[0].id) : ''
  const instancias = estado.instancias

  const generales = useMemo(
    () =>
      instancias
        .filter((i) => i.esGeneral)
        .sort((a, b) => (Number(a.ordenGeneral) || 999) - (Number(b.ordenGeneral) || 999)),
    [instancias]
  )
  const ordenables = useMemo(
    () =>
      instancias
        .filter((i) => i.esOrdenable)
        .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999)),
    [instancias]
  )

  const combinaciones = useMemo(() => {
    const crudo = generarCombinaciones(generales, estado.combinacionesPrevias)
    return crudo.map((c) => ({
      clave: c.clave,
      partes: (c.partes || []).map((p) => {
        const inst = generales.find((g) => g.instanciaId === p.instanciaId)
        const val = (inst?.valores || []).find((v) => String(v.id) === String(p.valorId))
        const uni = val ? buscarPor(unidades, val.unidadId) : null
        return { ...p, texto: `${p.etiquetaInstancia}: ${p.valor}${uni ? ` ${uni.abreviatura}` : ''}` }
      }),
      activa: c.activa !== false,
      precio: c.precio ?? 0,
      monedaId: c.monedaId != null ? String(c.monedaId) : monedaDefaultId,
      unidadCobro: c.unidadCobro || 'metro',
    }))
  }, [generales, estado.combinacionesPrevias, unidades, monedaDefaultId])

  const provActual = buscarPor(proveedores, estado.proveedorId)
  const telaActual = buscarPor(telas, estado.telaId)
  const columnasResumen = obtenerColumnasDinamicas({ instanciasVariables: instancias }, false)

  const resumenTexto = useMemo(() => {
    const metrajeStr = `${formatear5Decimales(parseFloat(estado.metrajeReferencia) || 0)} m`

    const generalesTexto =
      generales.length === 0
        ? 'Ninguna (subtítulo base)'
        : generales
            .map((g) => {
              const vals = (g.valores || [])
                .map((v) => String(v.valor || '').trim())
                .filter(Boolean)
                .map((txt, idx) => {
                  const rawVal = (g.valores || []).filter((v) => String(v.valor || '').trim() !== '')[idx]
                  const u = rawVal ? buscarPor(unidades, rawVal.unidadId) : null
                  return `${txt}${u ? ` ${u.abreviatura}` : ''}`
                })
              const valsResumen = vals.length ? `[${vals.join(', ')}]` : '[libre]'
              const rolExtra = g.esOrdenable ? ' · también columna' : ''
              return `#${g.ordenGeneral} ${g.etiquetaInstancia} (${g.nombreBase})${rolExtra} ${valsResumen}`
            })
            .join(' · ')

    const columnasTexto =
      columnasResumen.length === 0
        ? 'Ninguna'
        : columnasResumen
            .map((o) => {
              const tags = []
              if (o.esGeneral) tags.push('general')
              tags.push(o.mostrarPresupuesto !== false ? 'visible en presupuesto' : 'oculto en presupuesto')
              const opts = (o.valores || []).map((v) => String(v.valor || '').trim()).filter(Boolean)
              const optsStr = opts.length ? ` · opc: ${opts.join('/')}` : ''
              return `#${o.orden} ${o.etiquetaInstancia} (${tags.join(', ')}${optsStr})`
            })
            .join(' → ')

    let preciosTexto = ''
    if (estado.modalidadPrecio === 'unico') {
      const pu = estado.precioUnico || {}
      const mon = buscarPor(monedas, pu.monedaId)
      preciosTexto = `Precio único: ${formatear5Decimales(pu.precio || 0)} ${mon?.codigo || ''} por ${
        pu.unidadCobro || 'metro'
      }`
    } else {
      const activas = combinaciones.filter((c) => c.activa !== false)
      if (activas.length === 0) {
        preciosTexto = `Por combinación (${combinaciones.length} total / 0 activas) — precio libre o por fila`
      } else {
        const detalle = activas
          .map((c) => {
            const mon = buscarPor(monedas, c.monedaId)
            const combo = (c.partes || []).map((p) => p.valor).join(' × ') || 'Base'
            return `${combo}: ${formatear5Decimales(c.precio || 0)} ${mon?.codigo || ''}/${c.unidadCobro || 'metro'}`
          })
          .join(' | ')
        preciosTexto = `Por combinación (${activas.length}/${combinaciones.length} activas): ${detalle}`
      }
    }

    const excepcionTexto =
      estado.permitirExcepcionPedido !== false
        ? 'Sí, se permite editar precio por fila en el pedido'
        : 'No, precio bloqueado a la configuración'

    return {
      relacion: `${provActual ? provActual.nombre : 'Sin proveedor'} + ${
        telaActual ? telaActual.nombre : 'Sin tela'
      } (Ref. rollo: ${metrajeStr})`,
      instanciasTotal: `${instancias.length} instancia(s) configurada(s)`,
      generalesTexto,
      columnasTexto,
      preciosTexto,
      excepcionTexto,
    }
  }, [
    estado.metrajeReferencia,
    estado.modalidadPrecio,
    estado.precioUnico,
    estado.permitirExcepcionPedido,
    generales,
    columnasResumen,
    combinaciones,
    unidades,
    monedas,
    provActual,
    telaActual,
    instancias.length,
  ])

  const patchInstancia = (instanciaId, patch) => {
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.map((i) => (i.instanciaId === instanciaId ? { ...i, ...patch } : i)),
    }))
  }

  const agregarInstancia = () => {
    const varId = variableSeleccionada
    if (!varId) {
      toast.warning('Seleccione una variable del catálogo antes de presionar «Agregar relación».')
      return
    }
    const varCat = buscarPor(variables, varId)
    if (!varCat) return
    setEstado((prev) => {
      const previas = prev.instancias
      const repeticiones = previas.filter((x) => String(x.variableId) === String(varId)).length + 1
      const etiquetaInstancia = repeticiones > 1 ? `${varCat.nombre} ${repeticiones}` : `${varCat.nombre}`
      const maxOrdGen = previas
        .filter((x) => x.esGeneral && x.ordenGeneral)
        .reduce((m, x) => Math.max(m, Number(x.ordenGeneral) || 0), 0)
      const maxOrdCol = previas
        .filter((x) => x.esOrdenable && x.orden)
        .reduce((m, x) => Math.max(m, Number(x.orden) || 0), 0)
      const nombreLower = String(varCat.nombre || '').toLowerCase()
      const esPrecio = nombreLower.includes('precio')
      const esAltura = nombreLower.includes('altura')
      const esRollo = nombreLower.includes('rollo')
      const esGeneral = esAltura || esPrecio
      const esOrdenable = !esAltura || esPrecio
      const nueva = {
        instanciaId: uidAleatorio('inst'),
        variableId: String(varCat.id),
        nombreBase: varCat.nombre,
        etiquetaInstancia,
        esGeneral,
        esOrdenable,
        ordenGeneral: esGeneral ? maxOrdGen + 1 : null,
        orden: esOrdenable ? maxOrdCol + 1 : null,
        mostrarPresupuesto: esRollo ? false : true,
        valores: [],
      }
      return { ...prev, instancias: [...previas, nueva] }
    })
  }

  const quitarInstancia = async (inst) => {
    const tieneHistorial = (inst.valores || []).some((v) => v.usadoEnHistorial)
    if (tieneHistorial) {
      const ok = await confirm({
        title: 'Quitar variable con historial',
        message: `Advertencia: "${inst.etiquetaInstancia}" tiene pedidos relacionados. ¿Seguro que desea quitarla?`,
        type: 'warning',
        confirmText: 'Quitar',
        cancelText: 'Cancelar',
      })
      if (!ok) return
    }
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.filter((i) => i.instanciaId !== inst.instanciaId),
    }))
  }

  const actualizarEtiqueta = (instanciaId, texto) => {
    patchInstancia(instanciaId, { etiquetaInstancia: texto })
  }

  const toggleRolVariable = (instanciaId, rol, checked) => {
    const inst = instancias.find((i) => i.instanciaId === instanciaId)
    if (!inst) return
    const otroCampo = rol === 'general' ? 'esOrdenable' : 'esGeneral'
    if (!checked && !inst[otroCampo]) {
      toast.warning('La variable debe pertenecer al menos a General o a Ordenable; se mantiene activa.')
      return
    }
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.map((i) => {
        if (i.instanciaId !== instanciaId) return i
        const next = { ...i }
        if (rol === 'general') {
          next.esGeneral = Boolean(checked)
          if (next.esGeneral) {
            const maxGen = prev.instancias
              .filter((x) => x.esGeneral && x.instanciaId !== instanciaId)
              .reduce((m, x) => Math.max(m, Number(x.ordenGeneral) || 0), 0)
            next.ordenGeneral = maxGen + 1
            if (!next.valores || next.valores.length === 0) {
              next.valores = [nuevoValor()]
            }
          } else {
            next.ordenGeneral = null
          }
        } else {
          next.esOrdenable = Boolean(checked)
          if (next.esOrdenable) {
            const maxOrd = prev.instancias
              .filter((x) => x.esOrdenable && x.instanciaId !== instanciaId)
              .reduce((m, x) => Math.max(m, Number(x.orden) || 0), 0)
            next.orden = maxOrd + 1
          } else {
            next.orden = null
          }
        }
        return next
      }),
    }))
  }

  const agregarValor = (instanciaId) => {
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.map((i) =>
        i.instanciaId === instanciaId ? { ...i, valores: [...(i.valores || []), nuevoValor()] } : i
      ),
    }))
  }

  const eliminarValor = (instanciaId, valorId) => {
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.map((i) =>
        i.instanciaId === instanciaId
          ? { ...i, valores: (i.valores || []).filter((v) => v.id !== valorId) }
          : i
      ),
    }))
  }

  const actualizarValor = (instanciaId, valorId, texto) => {
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.map((i) =>
        i.instanciaId === instanciaId
          ? {
              ...i,
              valores: (i.valores || []).map((v) => (v.id === valorId ? { ...v, valor: texto } : v)),
            }
          : i
      ),
    }))
  }

  const cambiarUnidadValor = (instanciaId, valorId, unidadId) => {
    setEstado((prev) => ({
      ...prev,
      instancias: prev.instancias.map((i) =>
        i.instanciaId === instanciaId
          ? {
              ...i,
              valores: (i.valores || []).map((v) =>
                v.id === valorId ? { ...v, unidadId: unidadId ? String(unidadId) : null } : v
              ),
            }
          : i
      ),
    }))
  }

  const actualizarOrdenGeneral = (instanciaId, valor) => {
    patchInstancia(instanciaId, { ordenGeneral: Math.max(1, parseInt(valor, 10) || 1) })
  }

  const actualizarOrdenColumna = (instanciaId, valor) => {
    patchInstancia(instanciaId, { orden: Math.max(1, parseInt(valor, 10) || 1) })
  }

  const actualizarMostrarPresupuesto = (instanciaId, valor) => {
    patchInstancia(instanciaId, { mostrarPresupuesto: Boolean(valor) })
  }

  const cambiarModalidad = (modalidad) => {
    setEstado((prev) => ({ ...prev, modalidadPrecio: modalidad }))
  }

  const setPrecioUnico = (campo, valor) => {
    setEstado((prev) => ({ ...prev, precioUnico: { ...prev.precioUnico, [campo]: valor } }))
  }

  const actualizarCombinacion = (clave, campo, valor) => {
    setEstado((prev) => {
      const idx = prev.combinacionesPrevias.findIndex((c) => c.clave === clave)
      if (idx >= 0) {
        return {
          ...prev,
          combinacionesPrevias: prev.combinacionesPrevias.map((c, i) =>
            i === idx ? { ...c, [campo]: valor } : c
          ),
        }
      }
      return { ...prev, combinacionesPrevias: [...prev.combinacionesPrevias, { clave, [campo]: valor }] }
    })
  }

  const guardar = async () => {
    const proveedorId = String(estado.proveedorId || '')
    const telaId = String(estado.telaId || '')
    if (!proveedorId || !telaId) {
      setError('Debe seleccionar un Proveedor y un Tipo de Tela en la Sección 1.')
      return
    }
    if ((estado.instancias || []).length === 0) {
      setError('Debe agregar al menos una variable relacionada en la Sección 2.')
      return
    }
    setError('')
    setSaving(true)
    try {
      const prov = buscarPor(proveedores, proveedorId)
      const tela = buscarPor(telas, telaId)
      const registroLabel = `Prov ${prov?.nombre || 'Proveedor'} + Tela ${tela?.nombre || 'Tela'}`

      const otras = (relacionesActuales || []).filter(
        (r) => !estado.esEdicion || String(r.id) !== String(estado.id)
      )
      const duplicada = obtenerRelacionPTV(otras, proveedorId, telaId)
      if (duplicada) {
        const ok = await confirm({
          title: 'Relación duplicada',
          message: `Ya existe una relación para el proveedor "${prov?.nombre || 'N/A'}" y la tela "${
            tela?.nombre || 'N/A'
          }". ¿Desea guardar esta configuración de todas formas?`,
          type: 'warning',
          confirmText: 'Guardar de todas formas',
          cancelText: 'Cancelar',
        })
        if (!ok) return
      }

      const instanciasDoc = estado.instancias.map((i) => ({
        instanciaId: i.instanciaId,
        variableId: i.variableId,
        nombreBase: i.nombreBase,
        etiquetaInstancia: String(i.etiquetaInstancia || '').trim() || i.nombreBase,
        esGeneral: Boolean(i.esGeneral),
        esOrdenable: Boolean(i.esOrdenable),
        ordenGeneral: i.esGeneral ? Math.max(1, parseInt(i.ordenGeneral, 10) || 1) : null,
        orden: i.esOrdenable ? Math.max(1, parseInt(i.orden, 10) || 1) : null,
        mostrarPresupuesto: i.mostrarPresupuesto !== false,
        valores: (i.valores || []).map((v) => ({
          id: v.id,
          valor: String(v.valor ?? ''),
          unidadId: v.unidadId ?? null,
          usadoEnHistorial: Boolean(v.usadoEnHistorial),
        })),
      }))
      const combinacionesDoc = combinaciones.map((c) => ({
        clave: c.clave,
        partes: c.partes,
        activa: c.activa !== false,
        precio: redondearMax5(parseFloat(c.precio) || 0),
        monedaId: c.monedaId || null,
        unidadCobro: c.unidadCobro || 'metro',
      }))
      const doc = {
        proveedorId,
        telaId,
        metrajeReferencia: redondearMax5(parseFloat(estado.metrajeReferencia) || 0),
        modalidadPrecio: estado.modalidadPrecio === 'unico' ? 'unico' : 'combinacion',
        permitirExcepcionPedido: Boolean(estado.permitirExcepcionPedido),
        precioUnico: {
          precio: redondearMax5(parseFloat(estado.precioUnico?.precio) || 0),
          monedaId: estado.precioUnico?.monedaId || monedaDefaultId || null,
          unidadCobro: estado.precioUnico?.unidadCobro || 'metro',
        },
        instanciasVariables: instanciasDoc,
        combinacionesPrecios: combinacionesDoc,
      }

      if (estado.esEdicion) {
        const antes = resumenRelacion(
          {
            proveedorId: estadoInicial.proveedorId,
            telaId: estadoInicial.telaId,
            metrajeReferencia: estadoInicial.metrajeReferencia,
            modalidadPrecio: estadoInicial.modalidadPrecio,
            permitirExcepcionPedido: estadoInicial.permitirExcepcionPedido,
            precioUnico: estadoInicial.precioUnico,
            instanciasVariables: estadoInicial.instancias,
            combinacionesPrecios: estadoInicial.combinacionesPrevias,
          },
          catalogos
        )
        const despues = resumenRelacion(doc, catalogos)
        const diferencias = diferenciasEntre(antes, despues, Object.keys(ETIQUETAS_AUDITORIA)).map((d) => ({
          campo: ETIQUETAS_AUDITORIA[d.campo] || d.campo,
          antes: d.antes,
          despues: d.despues,
        }))
        await editarTextil(envId, TEXTIL_COLS.provTelaVariable, estado.id, doc, {
          actor,
          companyId,
          registroLabel,
          diferencias,
        })
        toast.success('Relación actualizada.')
      } else {
        await crearTextil(envId, TEXTIL_COLS.provTelaVariable, companyId, doc, {
          actor,
          companyId,
          registroLabel,
        })
        toast.success('Relación creada.')
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar la configuración.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <button type="button" className="btn btn-outline" onClick={onCancel} disabled={saving}>
          ← Volver al Listado
        </button>
        <button type="button" className="btn btn-primary" onClick={guardar} disabled={saving}>
          {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar Configuración
        </button>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert" style={{ marginTop: 4 }}>
          <Icon name="alert" size={16} /> {error}
        </div>
      ) : null}

      <div className="textil-cards">
        {/* ------------------------------------------------ SECCIÓN 1 */}
        <section className="textil-card">
          <h3>1. Información de la Relación</h3>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 15,
              marginTop: 10,
            }}
          >
            <Field label="Proveedor" required htmlFor="ptv-proveedor">
              <select
                id="ptv-proveedor"
                className="select"
                value={estado.proveedorId}
                onChange={(e) => setEstado((p) => ({ ...p, proveedorId: e.target.value }))}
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
            <Field label="Tipo de Tela" required htmlFor="ptv-tela">
              <select
                id="ptv-tela"
                className="select"
                value={estado.telaId}
                onChange={(e) => setEstado((p) => ({ ...p, telaId: e.target.value }))}
              >
                <option value="">-- Seleccione Tipo de Tela --</option>
                {telas.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.codigo ? `${t.codigo} - ` : ''}
                    {t.nombre}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Valor de Referencia (Opcional)"
              htmlFor="ptv-metraje"
              hint="Metraje de referencia del rollo, en metros (ej. 50)."
            >
              <input
                id="ptv-metraje"
                type="number"
                step="any"
                min="0"
                className="input"
                value={estado.metrajeReferencia}
                onChange={(e) => setEstado((p) => ({ ...p, metrajeReferencia: e.target.value }))}
              />
            </Field>
          </div>
        </section>

        {/* ------------------------------------------------ SECCIÓN 2 */}
        <section className="textil-card">
          <h3>2. Variables Relacionadas (Instancias Repetibles)</h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
            Cada instancia puede ser General (subtítulo), Ordenable (columna) o ambas, y se puede repetir
            (ej. dos alturas).
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '10px 0 14px' }}>
            <select
              className="select"
              style={{ flex: 1, minWidth: 220 }}
              value={variableSeleccionada}
              onChange={(e) => setVariableSeleccionada(e.target.value)}
              aria-label="Variable del catálogo"
            >
              <option value="">-- Seleccione una variable del catálogo para agregar --</option>
              {variables.map((v) => (
                <option key={v.id} value={String(v.id)}>
                  {v.nombre}
                  {v.descripcion ? ` — ${v.descripcion}` : ''}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-primary" onClick={agregarInstancia}>
              <Icon name="plus" size={16} /> Agregar relación
            </button>
          </div>

          {/* VISTA WEB: TABLA */}
          <div className="table-wrap ptv-desktop-only">
            <table className="table" aria-label="Instancias de variables de la relación">
              <thead>
                <tr>
                  <th>Variable Catálogo</th>
                  <th>Nombre de Instancia</th>
                  <th>Comportamiento (Puede marcar ambos)</th>
                  <th className="cell-actions">Acción</th>
                </tr>
              </thead>
              <tbody>
                {instancias.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      Aún no hay variables relacionadas. Agregue las variables que usa esta tela.
                    </td>
                  </tr>
                ) : (
                  instancias.map((inst) => (
                    <tr key={inst.instanciaId}>
                      <td className="cell-main">{inst.nombreBase}</td>
                      <td>
                        <input
                          className="input"
                          value={inst.etiquetaInstancia}
                          onChange={(e) => actualizarEtiqueta(inst.instanciaId, e.target.value)}
                          aria-label={`Nombre de instancia de ${inst.nombreBase}`}
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                          <Checkbox
                            checked={Boolean(inst.esGeneral)}
                            onChange={(v) => toggleRolVariable(inst.instanciaId, 'general', v)}
                            label="General (Subtítulo / Variante)"
                          />
                          <Checkbox
                            checked={Boolean(inst.esOrdenable)}
                            onChange={(v) => toggleRolVariable(inst.instanciaId, 'ordenable', v)}
                            label="Ordenable (Columna en tabla)"
                          />
                        </div>
                      </td>
                      <td className="cell-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => quitarInstancia(inst)}
                        >
                          <Icon name="trash" size={14} /> Quitar
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* VISTA CELULAR / ANDROID: CARDS COMPACTAS */}
          <div className="ptv-mobile-only" aria-label="Instancias de variables de la relación">
            {instancias.length === 0 ? (
              <span className="cell-sub">
                Aún no hay variables relacionadas. Agregue las variables que usa esta tela.
              </span>
            ) : (
              instancias.map((inst) => (
                <div key={inst.instanciaId} className="ptv-item-card">
                  <div className="ptv-item-head">
                    <strong style={{ fontSize: '0.88rem' }}>{inst.nombreBase}</strong>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft"
                      onClick={() => quitarInstancia(inst)}
                      aria-label={`Quitar ${inst.etiquetaInstancia}`}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                  <div className="ptv-item-field">
                    <span>Nombre de instancia</span>
                    <input
                      className="input"
                      value={inst.etiquetaInstancia}
                      onChange={(e) => actualizarEtiqueta(inst.instanciaId, e.target.value)}
                      aria-label={`Nombre de instancia de ${inst.nombreBase}`}
                    />
                  </div>
                  <div className="ptv-item-row">
                    <Checkbox
                      checked={Boolean(inst.esGeneral)}
                      onChange={(v) => toggleRolVariable(inst.instanciaId, 'general', v)}
                      label="General"
                    />
                    <Checkbox
                      checked={Boolean(inst.esOrdenable)}
                      onChange={(v) => toggleRolVariable(inst.instanciaId, 'ordenable', v)}
                      label="Ordenable"
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* ------------------------------------------------ SECCIÓN 3 */}
        <section className="textil-card">
          <h3>3. Configuración y Orden de Variables Generales</h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
            Define el orden en el que aparecerán en el subtítulo y sus opciones posibles (ej. 2 alturas, 2
            calidades).
          </p>
          {generales.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              No hay variables marcadas como <strong>General</strong>.
            </p>
          ) : (
            <>
              {/* VISTA WEB: TABLA DE ORDEN */}
              <div className="table-wrap ptv-desktop-only" style={{ marginBottom: 14 }}>
                <table className="table" aria-label="Orden de variables generales">
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>Orden Subtítulo</th>
                      <th>Instancia General</th>
                      <th>Variable Base</th>
                      <th>También en Tabla</th>
                    </tr>
                  </thead>
                  <tbody>
                    {generales.map((g) => (
                      <tr key={g.instanciaId}>
                        <td>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className="input mini-input"
                            value={g.ordenGeneral || 1}
                            onChange={(e) => actualizarOrdenGeneral(g.instanciaId, e.target.value)}
                            aria-label={`Orden en subtítulo de ${g.etiquetaInstancia}`}
                          />
                        </td>
                        <td className="cell-main">{g.etiquetaInstancia}</td>
                        <td>{g.nombreBase}</td>
                        <td>
                          {g.esOrdenable ? (
                            <span className="var-badge">Sí (Editable por fila)</span>
                          ) : (
                            <span className="chip">Solo subtítulo</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* VISTA CELULAR / ANDROID: CARDS DE ORDEN */}
              <div className="ptv-mobile-only" style={{ marginBottom: 12 }}>
                {generales.map((g) => (
                  <div key={`ord-${g.instanciaId}`} className="ptv-item-card">
                    <div className="ptv-item-head">
                      <strong style={{ fontSize: '0.88rem' }}>{g.etiquetaInstancia}</strong>
                      <span className="chip">{g.nombreBase}</span>
                    </div>
                    <div className="ptv-item-row">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
                        <span>Orden:</span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="input mini-input"
                          value={g.ordenGeneral || 1}
                          onChange={(e) => actualizarOrdenGeneral(g.instanciaId, e.target.value)}
                          aria-label={`Orden en subtítulo de ${g.etiquetaInstancia}`}
                        />
                      </label>
                      {g.esOrdenable ? (
                        <span className="var-badge">Sí (Editable por fila)</span>
                      ) : (
                        <span className="chip">Solo subtítulo</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {generales.map((g) => (
                <div
                  key={`card-${g.instanciaId}`}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 12,
                    marginBottom: 12,
                    background: 'var(--surface-2)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>
                        #{g.ordenGeneral} {g.etiquetaInstancia}
                      </strong>
                      <span className="chip">{g.nombreBase}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => agregarValor(g.instanciaId)}
                    >
                      <Icon name="plus" size={14} /> Agregar opción
                    </button>
                  </div>
                  {(g.valores || []).length === 0 ? (
                    <p style={{ color: 'var(--text-muted)', fontSize: 12.5, margin: 0 }}>
                      Sin opciones predefinidas (se podrá escribir libremente en el pedido).
                    </p>
                  ) : (
                    (g.valores || []).map((v) => (
                      <div
                        key={v.id}
                        style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}
                      >
                        <input
                          className="input"
                          style={{ flex: 2, minWidth: 140 }}
                          placeholder="Valor (ej. 1.50, 1.30, 1ra Calidad)"
                          value={v.valor}
                          onChange={(e) => actualizarValor(g.instanciaId, v.id, e.target.value)}
                          aria-label={`Valor de ${g.etiquetaInstancia}`}
                        />
                        <select
                          className="select"
                          style={{ flex: 1.2, minWidth: 120 }}
                          value={v.unidadId == null ? '' : String(v.unidadId)}
                          onChange={(e) => cambiarUnidadValor(g.instanciaId, v.id, e.target.value)}
                          aria-label={`Unidad del valor de ${g.etiquetaInstancia}`}
                        >
                          <option value="">Sin unidad</option>
                          {unidades.map((u) => (
                            <option key={u.id} value={String(u.id)}>
                              {u.nombre} ({u.abreviatura})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-soft"
                          onClick={() => eliminarValor(g.instanciaId, v.id)}
                          aria-label={`Quitar valor de ${g.etiquetaInstancia}`}
                        >
                          <Icon name="x" size={14} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ))}
            </>
          )}
        </section>

        {/* ------------------------------------------------ SECCIÓN 4 */}
        <section className="textil-card">
          <h3>4. Configuración y Orden de Variables Ordenables</h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>
            Todas las variables marcadas como ordenables aparecerán como columnas en este exacto orden en
            Presupuesto, Pedido y Revisión.
          </p>
          {ordenables.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              No hay variables ordenables configuradas.
            </p>
          ) : (
            <>
              {/* VISTA WEB: TABLA */}
              <div className="table-wrap ptv-desktop-only">
                <table className="table" aria-label="Variables ordenables">
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>Orden Columna</th>
                      <th>Instancia de Variable</th>
                      <th>Variable Base</th>
                      <th>Opciones Sugeridas (Opcional)</th>
                      <th style={{ width: 180 }}>Mostrar en Presupuesto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordenables.map((o) => (
                      <tr key={o.instanciaId}>
                        <td>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className="input mini-input"
                            value={o.orden || 1}
                            onChange={(e) => actualizarOrdenColumna(o.instanciaId, e.target.value)}
                            aria-label={`Orden de columna de ${o.etiquetaInstancia}`}
                          />
                        </td>
                        <td className="cell-main">
                          {o.etiquetaInstancia} {o.esGeneral ? <span className="chip">También General</span> : null}
                        </td>
                        <td>{o.nombreBase}</td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                            {(o.valores || []).map((v) => (
                              <div key={v.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                <input
                                  className="input"
                                  style={{ width: 110 }}
                                  placeholder="Opción..."
                                  value={v.valor}
                                  onChange={(e) => actualizarValor(o.instanciaId, v.id, e.target.value)}
                                  aria-label={`Opción sugerida de ${o.etiquetaInstancia}`}
                                />
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger-soft"
                                  onClick={() => eliminarValor(o.instanciaId, v.id)}
                                  aria-label={`Quitar opción de ${o.etiquetaInstancia}`}
                                >
                                  <Icon name="x" size={14} />
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => agregarValor(o.instanciaId)}
                            >
                              <Icon name="plus" size={14} /> Opción select
                            </button>
                          </div>
                        </td>
                        <td>
                          <Checkbox
                            checked={o.mostrarPresupuesto !== false}
                            onChange={(v) => actualizarMostrarPresupuesto(o.instanciaId, v)}
                            label={o.mostrarPresupuesto !== false ? 'Sí (Visible)' : 'No (Oculta)'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* VISTA CELULAR / ANDROID: CARDS COMPACTAS */}
              <div className="ptv-mobile-only" aria-label="Variables ordenables">
                {ordenables.map((o) => (
                  <div key={o.instanciaId} className="ptv-item-card">
                    <div className="ptv-item-head">
                      <div>
                        <strong style={{ fontSize: '0.88rem' }}>{o.etiquetaInstancia}</strong>{' '}
                        <span className="cell-sub">({o.nombreBase})</span>
                      </div>
                      {o.esGeneral ? <span className="chip">General</span> : null}
                    </div>

                    <div className="ptv-item-row">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
                        <span>Orden:</span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="input mini-input"
                          value={o.orden || 1}
                          onChange={(e) => actualizarOrdenColumna(o.instanciaId, e.target.value)}
                          aria-label={`Orden de columna de ${o.etiquetaInstancia}`}
                        />
                      </label>
                      <Checkbox
                        checked={o.mostrarPresupuesto !== false}
                        onChange={(v) => actualizarMostrarPresupuesto(o.instanciaId, v)}
                        label={o.mostrarPresupuesto !== false ? 'Presup.: Sí' : 'Presup.: No'}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {(o.valores || []).map((v) => (
                        <div key={v.id} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <input
                            className="input"
                            style={{ flex: 1 }}
                            placeholder="Opción..."
                            value={v.valor}
                            onChange={(e) => actualizarValor(o.instanciaId, v.id, e.target.value)}
                            aria-label={`Opción sugerida de ${o.etiquetaInstancia}`}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-soft"
                            onClick={() => eliminarValor(o.instanciaId, v.id)}
                            aria-label={`Quitar opción de ${o.etiquetaInstancia}`}
                          >
                            <Icon name="x" size={14} />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => agregarValor(o.instanciaId)}
                      >
                        <Icon name="plus" size={14} /> Opción select
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* ------------------------------------------------ SECCIÓN 5 */}
        <section className="textil-card">
          <h3>5. Configuración de Precios y Moneda</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '10px 0' }}>
            <label style={RADIO_LABEL}>
              <input
                type="radio"
                name="ptv-modalidad-precio"
                checked={estado.modalidadPrecio === 'combinacion'}
                onChange={() => cambiarModalidad('combinacion')}
                style={{ accentColor: 'var(--primary)' }}
              />
              Precio por combinación de variables generales
            </label>
            <label style={RADIO_LABEL}>
              <input
                type="radio"
                name="ptv-modalidad-precio"
                checked={estado.modalidadPrecio === 'unico'}
                onChange={() => cambiarModalidad('unico')}
                style={{ accentColor: 'var(--primary)' }}
              />
              Precio único para todas las combinaciones
            </label>
          </div>

          {estado.modalidadPrecio === 'unico' ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 12,
                padding: 14,
                borderRadius: 6,
                border: '1px solid var(--border)',
                background: 'var(--surface-2)',
              }}
            >
              <Field label="Precio Sugerido / Base" htmlFor="ptv-precio-unico">
                <input
                  id="ptv-precio-unico"
                  type="number"
                  step="0.00001"
                  min="0"
                  className="input"
                  value={estado.precioUnico.precio}
                  onChange={(e) => setPrecioUnico('precio', e.target.value)}
                />
              </Field>
              <Field label="Moneda" htmlFor="ptv-moneda-unico">
                <select
                  id="ptv-moneda-unico"
                  className="select"
                  value={estado.precioUnico.monedaId}
                  onChange={(e) => setPrecioUnico('monedaId', e.target.value)}
                >
                  {monedas.length === 0 ? <option value="">Sin monedas</option> : null}
                  {monedas.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.nombre} ({m.codigo})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Unidad de Cobro" htmlFor="ptv-cobro-unico">
                <select
                  id="ptv-cobro-unico"
                  className="select"
                  value={estado.precioUnico.unidadCobro}
                  onChange={(e) => setPrecioUnico('unidadCobro', e.target.value)}
                >
                  <option value="metro">Por Metro</option>
                  <option value="rollo">Por Rollo</option>
                </select>
              </Field>
            </div>
          ) : combinaciones.length === 0 ? (
            <div
              style={{
                padding: 12,
                background: 'var(--surface-2)',
                borderLeft: '4px solid var(--border-strong)',
                color: 'var(--text)',
                borderRadius: 4,
                fontSize: 13,
              }}
            >
              Sin combinaciones predefinidas en variables generales (se usará una configuración base o el
              precio editable por fila).
            </div>
          ) : (
            <>
              {/* VISTA WEB: TABLA DE COMBINACIONES */}
              <div className="table-wrap ptv-desktop-only">
                <table className="table" aria-label="Combinaciones de precios">
                  <thead>
                    <tr>
                      <th style={{ width: 60 }}>Válida</th>
                      <th>Combinación de Variables Generales</th>
                      <th style={{ width: 130 }}>Precio Sugerido</th>
                      <th style={{ width: 130 }}>Moneda</th>
                      <th style={{ width: 140 }}>Cobro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {combinaciones.map((c) => (
                      <tr
                        key={c.clave}
                        style={c.activa ? undefined : { opacity: 0.5, background: 'var(--surface-2)' }}
                      >
                        <td>
                          <Checkbox
                            checked={c.activa}
                            onChange={(v) => actualizarCombinacion(c.clave, 'activa', v)}
                          />
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {c.partes.map((p) => (
                              <span key={`${p.instanciaId}-${p.valorId}`} className="chip">
                                {p.texto}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.00001"
                            min="0"
                            className="input"
                            style={{ width: 110 }}
                            value={c.precio}
                            disabled={!c.activa}
                            onChange={(e) => actualizarCombinacion(c.clave, 'precio', e.target.value)}
                            aria-label="Precio de la combinación"
                          />
                        </td>
                        <td>
                          <select
                            className="select"
                            style={{ width: 120 }}
                            value={c.monedaId}
                            disabled={!c.activa}
                            onChange={(e) => actualizarCombinacion(c.clave, 'monedaId', e.target.value)}
                            aria-label="Moneda de la combinación"
                          >
                            {monedas.length === 0 ? <option value="">Sin monedas</option> : null}
                            {monedas.map((m) => (
                              <option key={m.id} value={String(m.id)}>
                                {m.codigo}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            className="select"
                            style={{ width: 130 }}
                            value={c.unidadCobro}
                            disabled={!c.activa}
                            onChange={(e) => actualizarCombinacion(c.clave, 'unidadCobro', e.target.value)}
                            aria-label="Unidad de cobro de la combinación"
                          >
                            <option value="metro">Por Metro</option>
                            <option value="rollo">Por Rollo</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* VISTA CELULAR / ANDROID: CARDS DE COMBINACIONES */}
              <div className="ptv-mobile-only" aria-label="Combinaciones de precios">
                {combinaciones.map((c) => (
                  <div
                    key={c.clave}
                    className="ptv-item-card"
                    style={c.activa ? undefined : { opacity: 0.55 }}
                  >
                    <div className="ptv-item-head">
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, flex: 1 }}>
                        {c.partes.map((p) => (
                          <span key={`${p.instanciaId}-${p.valorId}`} className="chip">
                            {p.texto}
                          </span>
                        ))}
                      </div>
                      <Checkbox
                        checked={c.activa}
                        onChange={(v) => actualizarCombinacion(c.clave, 'activa', v)}
                        label="Válida"
                      />
                    </div>

                    <div className="ptv-item-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                      <div className="ptv-item-field">
                        <span>Precio</span>
                        <input
                          type="number"
                          step="0.00001"
                          min="0"
                          className="input"
                          value={c.precio}
                          disabled={!c.activa}
                          onChange={(e) => actualizarCombinacion(c.clave, 'precio', e.target.value)}
                          aria-label="Precio de la combinación"
                        />
                      </div>
                      <div className="ptv-item-field">
                        <span>Moneda</span>
                        <select
                          className="select"
                          value={c.monedaId}
                          disabled={!c.activa}
                          onChange={(e) => actualizarCombinacion(c.clave, 'monedaId', e.target.value)}
                          aria-label="Moneda de la combinación"
                        >
                          {monedas.length === 0 ? <option value="">Sin monedas</option> : null}
                          {monedas.map((m) => (
                            <option key={m.id} value={String(m.id)}>
                              {m.codigo}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="ptv-item-field">
                        <span>Cobro</span>
                        <select
                          className="select"
                          value={c.unidadCobro}
                          disabled={!c.activa}
                          onChange={(e) => actualizarCombinacion(c.clave, 'unidadCobro', e.target.value)}
                          aria-label="Unidad de cobro de la combinación"
                        >
                          <option value="metro">Por Metro</option>
                          <option value="rollo">Por Rollo</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div style={{ marginTop: 12 }}>
            <Checkbox
              checked={estado.permitirExcepcionPedido}
              onChange={(v) => setEstado((p) => ({ ...p, permitirExcepcionPedido: v }))}
              label="Permitir modificar precio por fila en el pedido"
            />
          </div>
        </section>

        {/* ------------------------------------------------ SECCIÓN 6 */}
        <section className="textil-card">
          <h3>6. Resumen de la Configuración</h3>
          <ul style={{ paddingLeft: 18, lineHeight: 1.65, fontSize: '0.88rem', margin: 0 }}>
            <li>
              <strong>Relación y metraje:</strong> {resumenTexto.relacion} · {resumenTexto.instanciasTotal}.
            </li>
            <li>
              <strong>Subtítulo (Generales en orden):</strong> {resumenTexto.generalesTexto}.
            </li>
            <li>
              <strong>Columnas (Ordenables en orden):</strong> {resumenTexto.columnasTexto}.
            </li>
            <li>
              <strong>Esquema de precios:</strong> {resumenTexto.preciosTexto}.
            </li>
            <li>
              <strong>Excepción en pedido:</strong> {resumenTexto.excepcionTexto}.
            </li>
          </ul>
        </section>
      </div>
    </div>
  )
}