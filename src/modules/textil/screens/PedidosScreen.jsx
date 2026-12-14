// ============================================================================
// PANTALLA: TEXTIL → PEDIDOS → PEDIDO
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import ResponsableField from '../../../shared/components/textil/ResponsableField'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import {
  TEXTIL_COLS,
  listarTextil,
  crearTextil,
  editarTextil,
  actorFromSession,
  listarUsuariosDeEmpresa,
  normalizarInstancias,
  normalizeResponsable,
  responsableNombre,
  obtenerRelacionPTV,
  obtenerColumnasDinamicas,
  obtenerOpcionesGenerales,
  crearFilaRollo,
  calcularSubtotalRollo,
  calcularTotalesPedidoPorMoneda,
  formatearMapaMonedas,
  evaluarEstadoPresupuesto,
  siguienteEstadoPedido,
  registrarHistorial,
  siguienteCodigoPedido,
  hoyISO,
  formatear5Decimales,
  redondearMax5,
  uidAleatorio,
  obtenerPrecioEfectivoRollo,
  obtenerMetrajeRollo,
  debeMostrarColumnaMetraje,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_pedidos'

// ---------------------------------------------------------------------------
// UTILIDADES COMPARTIDAS DE LA PANTALLA
// ---------------------------------------------------------------------------

const deepClone = (x) => JSON.parse(JSON.stringify(x))
const porId = (lista, id) => (lista || []).find((x) => String(x.id ?? '') === String(id ?? '')) || null
const esColPrecio = (col) => String(col?.nombreBase || '').toLowerCase().includes('precio')
const nombreDeActor = (actor) => actor?.usuarioNombre || actor?.usuarioUsername || 'Usuario de sesión'

const esEstadoEditable = (estado) => estado === 'Borrador' || estado === 'Presupuesto' || estado === 'Tránsito'
const puedeAvanzarEstado = (estado) => estado === 'Borrador' || estado === 'Presupuesto' || estado === 'Tránsito'

function totalesPedidoMap(ped, relaciones) {
  const rel = obtenerRelacionPTV(relaciones, ped?.proveedorId, ped?.telaId)
  const columnas = obtenerColumnasDinamicas(rel, false)
  return calcularTotalesPedidoPorMoneda({ ...ped, columnasCache: columnas })
}

const textoOrigen = (origenCompra) =>
  origenCompra === 'bolivia' ? 'Bolivia' : origenCompra === 'chile' ? 'Chile' : 'Extranjero'

// ---------------------------------------------------------------------------
// ESTILOS RESPONSIVOS COMPARTIDOS (WEB TABLA + MÓVIL MINI-CARDS)
// ---------------------------------------------------------------------------

function PedidosResponsivoStyles() {
  return (
    <style>{`
      .ped-desktop-only { display: block; }
      .ped-mobile-only { display: none; }

      @media (max-width: 720px) {
        .ped-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .ped-screen .toolbar .search,
        .ped-screen .toolbar .select,
        .ped-screen .toolbar .btn {
          width: 100%;
        }
        .ped-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .ped-desktop-only { display: none; }
        .ped-mobile-only {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
      }

      /* Card compacta para cada pedido en celular */
      .ped-mini-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 10px;
        padding: 10px 12px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ped-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ped-mini-code {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .ped-mini-title {
        font-weight: 600;
        font-size: 0.9rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ped-mini-sub {
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
        word-break: break-word;
      }
      .ped-mini-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.8rem;
      }
      .ped-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 5px;
        padding-top: 5px;
        border-top: 1px solid var(--border-subtle, #f1f5f9);
      }
      .ped-mini-actions .btn-icon-sm {
        padding: 6px;
        min-width: 30px;
        height: 30px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      /* Card compacta para cada rollo dentro de una configuración en celular */
      .ped-rollo-card {
        border: 1px solid var(--border-color, #e2e8f0);
        border-radius: 8px;
        padding: 8px 10px;
        background: var(--surface-card, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ped-rollo-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .ped-rollo-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .ped-rollo-field {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.72rem;
        color: var(--text-muted, #64748b);
      }
      .ped-rollo-field .input,
      .ped-rollo-field .select {
        width: 100%;
        min-width: 0;
        max-width: none;
        padding: 5px 7px;
        font-size: 0.82rem;
      }
      .ped-rollo-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.8rem;
      }
    `}</style>
  )
}

// ---------------------------------------------------------------------------
// ÁTOMOS VISUALES
// ---------------------------------------------------------------------------

const ESTADO_BADGE = {
  Borrador: 'badge-muted',
  Presupuesto: 'badge-soft',
  Compra: 'badge-warning',
  'Tránsito': 'badge-warning',
  'Revisión': 'badge-warning',
  'Almacén': 'badge-soft',
  Finalizado: 'badge-success',
}

function EstadoBadge({ estado }) {
  return (
    <span className={`badge ${ESTADO_BADGE[estado] || 'badge-muted'}`}>
      <span className="dot" /> {estado}
    </span>
  )
}

function PricePills({ mapa, monedas }) {
  const texto = formatearMapaMonedas(mapa, monedas)
  if (!texto || texto === '0') return <span className="cell-sub">0</span>
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
      {texto.split(' · ').map((parte, i) => (
        <span key={`${parte}-${i}`} className="price-pill">
          {parte}
        </span>
      ))}
    </span>
  )
}

function ColorEstatico({ colorId, colores }) {
  const color = porId(colores, colorId)
  if (!color) return <span className="cell-sub">-</span>
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span className="color-dot" style={{ backgroundColor: color.hex || '#cbd5e1' }} aria-hidden="true" />
      <span>{color.nombre}</span>
      {color.codigo ? <span className="cell-sub">({color.codigo})</span> : null}
    </span>
  )
}

function ColorSelect({ value, colores, onChange, disabled, style }) {
  const color = porId(colores, value)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
      <span className="color-dot" style={{ backgroundColor: color?.hex || '#cbd5e1', flexShrink: 0 }} aria-hidden="true" />
      <select
        className="select"
        style={{ maxWidth: 160, ...(style || {}) }}
        value={value != null && value !== '' ? String(value) : ''}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label="Color del rollo"
      >
        <option value="">-- Color --</option>
        {(colores || []).map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.nombre}
            {c.codigo ? ` (${c.codigo})` : ''}
          </option>
        ))}
      </select>
    </span>
  )
}

function CommitInput({ value, onCommit, type = 'text', className = 'input', placeholder, min, step, disabled, ariaLabel, style }) {
  const inicial = () => (value === null || value === undefined ? '' : String(value))
  const [local, setLocal] = useState(inicial)

  useEffect(() => {
    setLocal(value === null || value === undefined ? '' : String(value))
  }, [value])

  const commit = () => {
    if (String(local) !== String(inicial())) onCommit(local)
  }

  return (
    <input
      type={type}
      className={className}
      style={style}
      value={local}
      placeholder={placeholder}
      min={min}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        }
      }}
    />
  )
}

function InputCelda({ value, onCommit, inmediato, type = 'text', className = 'input mini-input', placeholder, min, step, ariaLabel, style }) {
  if (inmediato) {
    return (
      <input
        type={type}
        className={className}
        style={style}
        value={value ?? ''}
        placeholder={placeholder}
        min={min}
        step={step}
        aria-label={ariaLabel}
        onChange={(e) => onCommit(e.target.value)}
      />
    )
  }
  return (
    <CommitInput
      value={value}
      onCommit={onCommit}
      type={type}
      className={className}
      style={style}
      placeholder={placeholder}
      min={min}
      step={step}
      ariaLabel={ariaLabel}
    />
  )
}

function CeldaDinamica({ col, rol, cfg, colores, editable, inmediato, onCommit, compact = false }) {
  const base = String(col.nombreBase || '').toLowerCase()
  const valRaw = rol.valoresDinamicos?.[col.instanciaId]
  const valActual =
    valRaw !== undefined
      ? valRaw
      : base.includes('rollo')
        ? rol.numeroRollo ?? ''
        : base === 'color'
          ? (rol.colorId ?? (colores?.[0]?.id ?? ''))
          : base.includes('metraje')
            ? (rol.metraje ?? '')
            : base.includes('precio')
              ? (rol.precioPersonalizado !== null && rol.precioPersonalizado !== undefined ? rol.precioPersonalizado : (cfg?.precio ?? 0))
              : ''

  if (base === 'color') {
    if (!editable) return <ColorEstatico colorId={rol.colorId} colores={colores} />
    return (
      <ColorSelect
        value={rol.colorId ?? valActual ?? ''}
        colores={colores}
        onChange={(v) => onCommit(v)}
        style={compact ? { maxWidth: 'none', width: '100%' } : undefined}
      />
    )
  }

  if (!editable) {
    const txt = valActual !== '' && valActual !== null && valActual !== undefined ? String(valActual) : '-'
    return base.includes('precio') ? (
      <span className="price-pill">{formatear5Decimales(txt)}</span>
    ) : (
      <span className="cell-sub">{txt}</span>
    )
  }

  const opciones = (col.valores || []).filter((v) => String(v.valor || '').trim() !== '')
  const inputType = base.includes('metraje') || base.includes('precio') ? 'number' : 'text'
  const step = inputType === 'number' ? 'any' : undefined
  const inputCls = compact ? 'input' : 'input mini-input'

  if (opciones.length > 1) {
    return (
      <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', width: compact ? '100%' : undefined }}>
        <select
          className="select"
          style={{ maxWidth: compact ? 'none' : 120, flex: compact ? 1 : undefined }}
          value={opciones.some((o) => String(o.valor) === String(valActual)) ? String(valActual) : ''}
          onChange={(e) => {
            if (e.target.value !== '') onCommit(e.target.value)
          }}
          aria-label={col.etiquetaInstancia}
        >
          <option value="">--</option>
          {opciones.map((o) => (
            <option key={o.id || o.valor} value={String(o.valor)}>
              {o.valor}
            </option>
          ))}
        </select>
        <InputCelda
          value={valActual}
          onCommit={onCommit}
          inmediato={inmediato}
          type={inputType}
          className={inputCls}
          placeholder="Otro..."
          ariaLabel={`${col.etiquetaInstancia} (otro)`}
        />
      </span>
    )
  }

  return (
    <InputCelda
      value={valActual}
      onCommit={onCommit}
      inmediato={inmediato}
      type={inputType}
      step={step}
      className={inputCls}
      ariaLabel={col.etiquetaInstancia}
    />
  )
}

function TablaConfiguracion({
  cfg,
  colsRender,
  colores,
  monedas,
  editable,
  onCampo,
  onAgregarFila,
  onQuitarFila,
  mostrarModificadoPor,
  variables = [],
}) {
  const mon = porId(monedas, cfg.monedaId)
  const monCod = mon?.codigo || ''
  const tieneColColor = colsRender.some((c) => String(c.nombreBase || '').toLowerCase() === 'color')
  const mostrarMetraje = debeMostrarColumnaMetraje(cfg, colsRender)
  const rollos = cfg.rollos || []
  const totalCols =
    (tieneColColor ? 0 : 1) +
    colsRender.length +
    (mostrarMetraje ? 1 : 0) +
    3 +
    (mostrarModificadoPor ? 1 : 0) +
    (editable ? 1 : 0)

  return (
    <section className="textil-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong>{cfg.etiqueta}</strong>
          <span className="price-pill">
            Precio base: {formatear5Decimales(cfg.precio)} {monCod} / {cfg.unidadCobro || 'metro'}
          </span>
        </div>
        {editable && onAgregarFila ? (
          <button type="button" className="btn btn-sm btn-outline" onClick={onAgregarFila}>
            <Icon name="plus" size={14} /> Agregar Fila
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap ped-desktop-only">
        <table className="table" aria-label={`Configuración ${cfg.etiqueta}`}>
          <thead>
            <tr>
              {!tieneColColor ? <th>Color</th> : null}
              {colsRender.map((c) => (
                <th key={c.instanciaId} title={porId(variables, c.variableId)?.descripcion || undefined}>
                  {c.etiquetaInstancia}
                </th>
              ))}
              {mostrarMetraje ? <th>Metraje</th> : null}
              <th>Precio {monCod ? `(${monCod})` : ''}</th>
              <th>Cantidad</th>
              <th>Subtotal {monCod ? `(${monCod})` : ''}</th>
              {mostrarModificadoPor ? <th>Modificado por</th> : null}
              {editable ? <th className="cell-actions">Quitar</th> : null}
            </tr>
          </thead>
          <tbody>
            {rollos.length === 0 ? (
              <tr>
                <td colSpan={totalCols}>
                  <span className="cell-sub">Sin filas</span>
                </td>
              </tr>
            ) : (
              rollos.map((rol) => {
                const sub = calcularSubtotalRollo(rol, cfg, colsRender)
                const precioEf = obtenerPrecioEfectivoRollo(rol, cfg)
                const metVal = obtenerMetrajeRollo(rol, cfg, colsRender)
                return (
                  <tr key={rol.id}>
                    {!tieneColColor ? (
                      <td>
                        {editable ? (
                          <ColorSelect value={rol.colorId} colores={colores} onChange={(v) => onCampo(rol, 'colorId', v, false)} />
                        ) : (
                          <ColorEstatico colorId={rol.colorId} colores={colores} />
                        )}
                      </td>
                    ) : null}
                    {colsRender.map((col) => (
                      <td key={col.instanciaId}>
                        <CeldaDinamica
                          col={col}
                          rol={rol}
                          cfg={cfg}
                          colores={colores}
                          editable={editable}
                          inmediato={false}
                          onCommit={(v) => onCampo(rol, col.instanciaId, v, true)}
                        />
                      </td>
                    ))}
                    {mostrarMetraje ? (
                      <td>
                        {editable ? (
                          <InputCelda
                            value={metVal}
                            onCommit={(v) => onCampo(rol, 'metraje', v, false)}
                            inmediato={false}
                            type="number"
                            min={0}
                            ariaLabel="Metraje"
                          />
                        ) : (
                          <span className="cell-sub">{formatear5Decimales(metVal)}</span>
                        )}
                      </td>
                    ) : null}
                    <td>
                      {editable ? (
                        <InputCelda
                          value={precioEf}
                          onCommit={(v) => onCampo(rol, 'precioPersonalizado', v, false)}
                          inmediato={false}
                          type="number"
                          min={0}
                          ariaLabel="Precio efectivo"
                        />
                      ) : (
                        <span className="price-pill">
                          {formatear5Decimales(precioEf)} {monCod}
                        </span>
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <InputCelda
                          value={rol.cantidad}
                          onCommit={(v) => onCampo(rol, 'cantidad', v, false)}
                          inmediato={false}
                          type="number"
                          min={1}
                          ariaLabel="Cantidad"
                        />
                      ) : (
                        <span className="cell-sub">{rol.cantidad}</span>
                      )}
                    </td>
                    <td>
                      <span className="price-pill">
                        {formatear5Decimales(sub)} {monCod}
                      </span>
                    </td>
                    {mostrarModificadoPor ? (
                      <td className="cell-sub">
                        {rol.modificadoPor || '-'}
                        {rol.fechaModificacion ? (
                          <>
                            <br />
                            {rol.fechaModificacion}
                          </>
                        ) : null}
                      </td>
                    ) : null}
                    {editable ? (
                      <td className="cell-actions">
                        <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => onQuitarFila(rol)} aria-label="Quitar fila">
                          <Icon name="x" size={14} />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* VISTA CELULAR: MINI-CARDS POR ROLLO */}
      <div className="ped-mobile-only" aria-label={`Rollos de ${cfg.etiqueta}`}>
        {rollos.length === 0 ? (
          <span className="cell-sub">Sin filas</span>
        ) : (
          rollos.map((rol) => {
            const sub = calcularSubtotalRollo(rol, cfg, colsRender)
            const precioEf = obtenerPrecioEfectivoRollo(rol, cfg)
            const metVal = obtenerMetrajeRollo(rol, cfg, colsRender)
            return (
              <div key={rol.id} className="ped-rollo-card">
                <div className="ped-rollo-head">
                  {!tieneColColor ? (
                    editable ? (
                      <ColorSelect
                        value={rol.colorId}
                        colores={colores}
                        onChange={(v) => onCampo(rol, 'colorId', v, false)}
                        style={{ maxWidth: 'none', width: '100%' }}
                      />
                    ) : (
                      <ColorEstatico colorId={rol.colorId} colores={colores} />
                    )
                  ) : (
                    <span className="cell-sub">Rollo #{rol.numeroRollo || String(rol.id).slice(-4)}</span>
                  )}

                  {editable ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-soft"
                      onClick={() => onQuitarFila(rol)}
                      aria-label="Quitar fila"
                    >
                      <Icon name="x" size={14} />
                    </button>
                  ) : null}
                </div>

                {colsRender.length > 0 ? (
                  <div className="ped-rollo-grid" style={{ gridTemplateColumns: colsRender.length === 1 ? '1fr' : 'repeat(2, 1fr)' }}>
                    {colsRender.map((col) => (
                      <div key={col.instanciaId} className="ped-rollo-field">
                        <span>{col.etiquetaInstancia}</span>
                        <CeldaDinamica
                          col={col}
                          rol={rol}
                          cfg={cfg}
                          colores={colores}
                          editable={editable}
                          inmediato={false}
                          compact
                          onCommit={(v) => onCampo(rol, col.instanciaId, v, true)}
                        />
                      </div>
                    ))}
                  </div>
                ) : null}

                <div
                  className="ped-rollo-grid"
                  style={{ gridTemplateColumns: mostrarMetraje ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)' }}
                >
                  {mostrarMetraje ? (
                    <div className="ped-rollo-field">
                      <span>Metraje</span>
                      {editable ? (
                        <InputCelda
                          value={metVal}
                          onCommit={(v) => onCampo(rol, 'metraje', v, false)}
                          inmediato={false}
                          type="number"
                          min={0}
                          className="input"
                          ariaLabel="Metraje"
                        />
                      ) : (
                        <strong style={{ color: 'inherit' }}>{formatear5Decimales(metVal)}</strong>
                      )}
                    </div>
                  ) : null}

                  <div className="ped-rollo-field">
                    <span>Precio {monCod ? `(${monCod})` : ''}</span>
                    {editable ? (
                      <InputCelda
                        value={precioEf}
                        onCommit={(v) => onCampo(rol, 'precioPersonalizado', v, false)}
                        inmediato={false}
                        type="number"
                        min={0}
                        className="input"
                        ariaLabel="Precio efectivo"
                      />
                    ) : (
                      <strong style={{ color: 'inherit' }}>{formatear5Decimales(precioEf)}</strong>
                    )}
                  </div>

                  <div className="ped-rollo-field">
                    <span>Cantidad</span>
                    {editable ? (
                      <InputCelda
                        value={rol.cantidad}
                        onCommit={(v) => onCampo(rol, 'cantidad', v, false)}
                        inmediato={false}
                        type="number"
                        min={1}
                        className="input"
                        ariaLabel="Cantidad"
                      />
                    ) : (
                      <strong style={{ color: 'inherit' }}>{rol.cantidad}</strong>
                    )}
                  </div>
                </div>

                <div className="ped-rollo-foot">
                  <span>
                    Subtotal:{' '}
                    <span className="price-pill">
                      {formatear5Decimales(sub)} {monCod}
                    </span>
                  </span>
                  {mostrarModificadoPor && (rol.modificadoPor || rol.fechaModificacion) ? (
                    <span className="cell-sub">
                      {rol.modificadoPor || '-'} {rol.fechaModificacion ? `· ${rol.fechaModificacion}` : ''}
                    </span>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}

// ============================================================================
// PANTALLA PRINCIPAL
// ============================================================================

export default function PedidosScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [view, setView] = useState({ mode: 'list' })
  const [avanzarModal, setAvanzarModal] = useState(null)
  const [devolverModal, setDevolverModal] = useState(null)

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')

  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null
  const actor = actorFromSession(user, company)

  const load = async () => {
    if (!companyId) {
      setData(null)
      return
    }
    try {
      const [presupuestos, pedidos, proveedores, telas, monedas, colores, relaciones, usuarios] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
        listarTextil(envId, TEXTIL_COLS.pedidos, companyId),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
        listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId),
        listarUsuariosDeEmpresa(envId, companyId),
      ])
      setData({ presupuestos, pedidos, proveedores, telas, monedas, colores, relaciones, usuarios })
    } catch {
      setData({ presupuestos: [], pedidos: [], proveedores: [], telas: [], monedas: [], colores: [], relaciones: [], usuarios: [] })
      toast.error('No se pudo cargar los pedidos.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
    setView({ mode: 'list' })
  }, [envId])

  useEffect(() => {
    setView({ mode: 'list' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  const todos = useMemo(() => {
    if (!data) return null
    const resultado = []
    ;(data.presupuestos || []).forEach((pres) => {
      ;(pres.pedidos || []).forEach((ped) => {
        resultado.push({
          ...ped,
          origenAlmacenamiento: 'presupuesto',
          presupuestoId: pres.id,
          presupuestoCodigo: pres.codigo,
          presupuestoEstado: evaluarEstadoPresupuesto(pres),
        })
      })
    })
    ;(data.pedidos || []).forEach((ped) => {
      const presVinc = ped.presupuestoId ? porId(data.presupuestos, ped.presupuestoId) : null
      resultado.push({
        ...ped,
        origenAlmacenamiento: 'independiente',
        presupuestoCodigo: presVinc ? presVinc.codigo : 'Sin presupuesto',
        presupuestoEstado: presVinc ? evaluarEstadoPresupuesto(presVinc) : null,
      })
    })
    return resultado
  }, [data])

  const localizar = (target) => {
    if (!data || !target) return { pres: null, ped: null }
    if (target.origenAlm === 'presupuesto') {
      const pres = data.presupuestos.find((p) => String(p.id) === String(target.presId)) || null
      const ped = pres?.pedidos?.find((x) => String(x.id) === String(target.pedidoId)) || null
      return { pres, ped }
    }
    const ped = data.pedidos.find((x) => String(x.id) === String(target.pedidoId)) || null
    const pres = ped?.presupuestoId ? porId(data.presupuestos, ped.presupuestoId) : null
    return { pres, ped }
  }

  const guardarPedidoDoc = async (target, mutar, { operacion = 'editar', registroLabel = '' } = {}) => {
    if (!data) throw new Error('Los datos aún no terminaron de cargar.')
    if (target.origenAlm === 'presupuesto') {
      const presOriginal = data.presupuestos.find((p) => String(p.id) === String(target.presId))
      if (!presOriginal) throw new Error('No se encontró el presupuesto del pedido.')
      const presClone = deepClone(presOriginal)
      const ped = (presClone.pedidos || []).find((x) => String(x.id) === String(target.pedidoId))
      if (!ped) throw new Error('No se encontró el pedido dentro del presupuesto.')
      const aplicar = mutar(ped, presClone)
      if (aplicar === false) return false
      await editarTextil(
        envId,
        TEXTIL_COLS.presupuestos,
        presClone.id,
        { codigo: presClone.codigo, estado: evaluarEstadoPresupuesto(presClone), pedidos: presClone.pedidos },
        { actor, companyId, operacion, registroLabel: registroLabel || ped.codigo }
      )
      return true
    }
    const pedOriginal = data.pedidos.find((x) => String(x.id) === String(target.pedidoId))
    if (!pedOriginal) throw new Error('No se encontró el pedido.')
    const ped = deepClone(pedOriginal)
    const aplicar = mutar(ped, null)
    if (aplicar === false) return false
    await editarTextil(
      envId,
      TEXTIL_COLS.pedidos,
      ped.id,
      {
        estado: ped.estado,
        responsable: ped.responsable,
        fechaEstado: ped.fechaEstado,
        configuraciones: ped.configuraciones,
        historial: ped.historial,
      },
      { actor, companyId, operacion, registroLabel: registroLabel || ped.codigo }
    )
    return true
  }

  const handleCampoRollo = async (target, cfg, rol, key, valor, esDinamico) => {
    const { ped } = localizar(target)
    if (!ped || !esEstadoEditable(ped.estado)) return
    const rel = obtenerRelacionPTV(data.relaciones, ped.proveedorId, ped.telaId)
    try {
      const aplicado = await guardarPedidoDoc(target, (pedx) => {
        const cfgA = (pedx.configuraciones || []).find((c) => String(c.id) === String(cfg.id))
        const rolA = (cfgA?.rollos || []).find((r) => String(r.id) === String(rol.id))
        if (!cfgA || !rolA) return false

        const hoy = hoyISO()
        let etiquetaCampo = String(key)
        let antes = ''
        let despues = ''

        if (esDinamico) {
          const col = normalizarInstancias(rel?.instanciasVariables || []).find((c) => String(c.instanciaId) === String(key))
          etiquetaCampo = col?.etiquetaInstancia || String(key)
          antes = String(rolA.valoresDinamicos?.[key] ?? '(vacío)')
          despues = String(valor ?? '(vacío)')
          rolA.valoresDinamicos = { ...(rolA.valoresDinamicos || {}), [key]: valor }
          if (col) {
            const base = String(col.nombreBase || '').toLowerCase()
            if (base.includes('metraje')) rolA.metraje = parseFloat(valor || 0) || 0
            if (base.includes('rollo')) rolA.numeroRollo = valor
            if (base === 'color') rolA.colorId = valor || null
            if (base.includes('precio')) rolA.precioPersonalizado = redondearMax5(valor || 0)
          }
        } else if (key === 'cantidad') {
          etiquetaCampo = 'Cantidad'
          antes = String(rolA.cantidad ?? 1)
          rolA.cantidad = Math.max(1, parseInt(valor || 1, 10) || 1)
          despues = String(rolA.cantidad)
        } else if (key === 'colorId') {
          etiquetaCampo = 'Color'
          antes = porId(data.colores, rolA.colorId)?.nombre || String(rolA.colorId ?? '(vacío)')
          rolA.colorId = valor || null
          despues = porId(data.colores, rolA.colorId)?.nombre || String(rolA.colorId ?? '(vacío)')
        } else if (key === 'metraje') {
          etiquetaCampo = 'Metraje'
          antes = formatear5Decimales(rolA.metraje ?? 0)
          rolA.metraje = Math.max(0, parseFloat(valor || 0) || 0)
          despues = formatear5Decimales(rolA.metraje)
        } else if (key === 'precioPersonalizado') {
          etiquetaCampo = 'Precio'
          antes = formatear5Decimales(obtenerPrecioEfectivoRollo(rolA, cfgA))
          rolA.precioPersonalizado = redondearMax5(Math.max(0, parseFloat(valor || 0) || 0))
          despues = formatear5Decimales(rolA.precioPersonalizado)
        } else {
          return false
        }

        if (String(antes) === String(despues)) return false

        rolA.modificadoPor = nombreDeActor(actor)
        rolA.fechaModificacion = hoy
        registrarHistorial(pedx, {
          de: pedx.estado,
          a: pedx.estado,
          responsable: pedx.responsable,
          fecha: hoy,
          observacion: `Modificación en ${cfgA.etiqueta}: ${etiquetaCampo}`,
          cambiosGit: [
            {
              tipo: 'modificado',
              rolloRef: rolA.numeroRollo || rolA.id,
              configuracion: cfgA.etiqueta,
              campo: etiquetaCampo,
              antes,
              despues,
            },
          ],
          actor,
        })
        return true
      }, { operacion: 'editar', registroLabel: ped.codigo })
      if (aplicado) load()
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar el cambio del rollo.')
    }
  }

  const handleAgregarRollo = async (target, cfg) => {
    const { ped } = localizar(target)
    if (!ped || !esEstadoEditable(ped.estado)) return
    const rel = obtenerRelacionPTV(data.relaciones, ped.proveedorId, ped.telaId)
    try {
      const aplicado = await guardarPedidoDoc(target, (pedx) => {
        const cfgA = (pedx.configuraciones || []).find((c) => String(c.id) === String(cfg.id))
        if (!cfgA) return false
        const nuevo = crearFilaRollo(rel, cfgA, nombreDeActor(actor))
        cfgA.rollos = [...(cfgA.rollos || []), nuevo]
        registrarHistorial(pedx, {
          de: pedx.estado,
          a: pedx.estado,
          responsable: pedx.responsable,
          fecha: hoyISO(),
          observacion: `Agregado rollo/fila en ${cfgA.etiqueta}.`,
          cambiosGit: [
            {
              tipo: 'agregado',
              rolloRef: nuevo.numeroRollo || nuevo.id,
              configuracion: cfgA.etiqueta,
              campo: 'Fila / Rollo',
              antes: '(no existía)',
              despues: `Cantidad: ${nuevo.cantidad}`,
            },
          ],
          actor,
        })
        return true
      }, { operacion: 'editar', registroLabel: ped.codigo })
      if (aplicado) load()
    } catch (err) {
      toast.error(err.message || 'No se pudo agregar la fila.')
    }
  }

  const handleQuitarRollo = async (target, cfg, rol) => {
    const { ped } = localizar(target)
    if (!ped || !esEstadoEditable(ped.estado)) return
    try {
      const aplicado = await guardarPedidoDoc(target, (pedx) => {
        const cfgA = (pedx.configuraciones || []).find((c) => String(c.id) === String(cfg.id))
        const rolA = (cfgA?.rollos || []).find((r) => String(r.id) === String(rol.id))
        if (!cfgA || !rolA) return false
        cfgA.rollos = (cfgA.rollos || []).filter((r) => String(r.id) !== String(rol.id))
        registrarHistorial(pedx, {
          de: pedx.estado,
          a: pedx.estado,
          responsable: pedx.responsable,
          fecha: hoyISO(),
          observacion: `Quitada fila/rollo de ${cfgA.etiqueta}.`,
          cambiosGit: [
            {
              tipo: 'eliminado',
              rolloRef: rolA.numeroRollo || rolA.id,
              configuracion: cfgA.etiqueta,
              campo: 'Fila / Rollo',
              antes: `Cantidad: ${rolA.cantidad}`,
              despues: '(quitado)',
            },
          ],
          actor,
        })
        return true
      }, { operacion: 'editar', registroLabel: ped.codigo })
      if (aplicado) load()
    } catch (err) {
      toast.error(err.message || 'No se pudo quitar la fila.')
    }
  }

  const handleAgregarCfg = async (target, claveSel) => {
    const { ped } = localizar(target)
    if (!ped || !esEstadoEditable(ped.estado)) return
    if (!claveSel) {
      toast.error('Selecciona una opción general para agregar.')
      return
    }
    if ((ped.configuraciones || []).some((c) => String(c.clave) === String(claveSel))) {
      toast.error('Esa configuración general ya existe en este pedido.')
      return
    }
    const rel = obtenerRelacionPTV(data.relaciones, ped.proveedorId, ped.telaId)
    if (!rel) {
      toast.error('No existe configuración en Prov + Tela + Variable para este pedido.')
      return
    }
    const opciones = obtenerOpcionesGenerales(rel, { monedas: data.monedas, monedaDefaultId: data.monedas[0]?.id ?? null })
    const op = opciones.find((o) => String(o.clave) === String(claveSel))
    if (!op) return
    try {
      const aplicado = await guardarPedidoDoc(target, (pedx) => {
        const nuevaCfg = {
          id: uidAleatorio('cfg'),
          clave: op.clave,
          etiqueta: op.etiqueta,
          precio: op.precio,
          monedaId: op.monedaId,
          unidadCobro: op.unidadCobro,
          valoresGenerales: op.valoresGenerales,
          permiteExcepcion: Boolean(rel.permitirExcepcionPedido),
          rollos: [crearFilaRollo(rel, op, nombreDeActor(actor))],
        }
        registrarHistorial(pedx, {
          de: pedx.estado,
          a: pedx.estado,
          responsable: pedx.responsable,
          fecha: hoyISO(),
          observacion: `Agregada nueva configuración general (${op.etiqueta}) en estado ${pedx.estado}.`,
          cambiosGit: [
            {
              tipo: 'agregado',
              rolloRef: nuevaCfg.rollos[0].id,
              configuracion: op.etiqueta,
              campo: 'Configuración General',
              antes: '(no existía en el pedido)',
              despues: op.etiqueta,
            },
          ],
          actor,
        })
        pedx.configuraciones = [...(pedx.configuraciones || []), nuevaCfg]
        return true
      }, { operacion: 'editar', registroLabel: ped.codigo })
      if (aplicado) {
        toast.success(`Configuración «${op.etiqueta}» agregada.`)
        load()
      }
    } catch (err) {
      toast.error(err.message || 'No se pudo agregar la configuración.')
    }
  }

  const handleCrearVar = async (target, { etiqueta, precio }) => {
    const { ped } = localizar(target)
    if (!ped || !esEstadoEditable(ped.estado)) return false
    const rel = obtenerRelacionPTV(data.relaciones, ped.proveedorId, ped.telaId)
    try {
      const aplicado = await guardarPedidoDoc(target, (pedx) => {
        const nuevaCfg = {
          id: uidAleatorio('cfg'),
          clave: 'custom_' + Date.now(),
          etiqueta,
          precio: redondearMax5(precio),
          monedaId: (pedx.configuraciones || [])[0]?.monedaId ?? (data.monedas[0]?.id ?? null),
          unidadCobro: (pedx.configuraciones || [])[0]?.unidadCobro || 'metro',
          permiteExcepcion: true,
          rollos: [crearFilaRollo(rel, { precio }, nombreDeActor(actor))],
        }
        registrarHistorial(pedx, {
          de: pedx.estado,
          a: pedx.estado,
          responsable: pedx.responsable,
          fecha: hoyISO(),
          observacion: `Creada configuración general al vuelo (${etiqueta}) en ${pedx.estado}.`,
          cambiosGit: [
            {
              tipo: 'agregado',
              rolloRef: nuevaCfg.rollos[0].id,
              configuracion: etiqueta,
              campo: 'Nueva Variable General',
              antes: '(no existía)',
              despues: `${etiqueta} (Precio: ${formatear5Decimales(precio)})`,
            },
          ],
          actor,
        })
        pedx.configuraciones = [...(pedx.configuraciones || []), nuevaCfg]
        return true
      }, { operacion: 'editar', registroLabel: ped.codigo })
      if (aplicado) load()
      return Boolean(aplicado)
    } catch (err) {
      toast.error(err.message || 'No se pudo crear la variable general.')
      return false
    }
  }

  const abrirAvanzar = (target) => {
    const { ped } = localizar(target)
    if (!ped || !puedeAvanzarEstado(ped.estado) || siguienteEstadoPedido(ped) === null) return
    setAvanzarModal({ target, ped })
  }

  const ejecutarAvance = async (target, { responsable, fecha, observacion }) => {
    const { ped } = localizar(target)
    if (!ped) throw new Error('No se encontró el pedido.')
    const siguiente = siguienteEstadoPedido(ped)
    if (!siguiente) throw new Error('Este pedido ya se encuentra en su etapa final.')
    const anterior = ped.estado
    const ok = await guardarPedidoDoc(
      target,
      (pedx) => {
        pedx.estado = siguiente
        pedx.responsable = responsable
        pedx.fechaEstado = fecha
        registrarHistorial(pedx, {
          de: anterior,
          a: siguiente,
          responsable,
          fecha,
          observacion: `Avance de ${anterior} a ${siguiente}.` + (observacion ? ` ${observacion}` : ''),
          actor,
        })
        return true
      },
      { operacion: 'avanzar', registroLabel: ped.codigo }
    )
    return ok ? siguiente : null
  }

  const validarDevolucion = (pres) => {
    if (!pres) return { ok: false, motivo: 'Este pedido no está enlazado a ningún presupuesto para devolverlo a Borrador.' }
    const enlazados = pres.pedidos || []
    if (enlazados.length === 0) return { ok: false, motivo: `El presupuesto ${pres.codigo} no tiene pedidos enlazados.` }
    const fuera = enlazados.filter((p) => p.estado !== 'Presupuesto')
    if (fuera.length > 0) {
      const detalle = fuera.map((p) => `${p.codigo || `PED-${p.id}`}: estado actual "${p.estado}"`).join(' · ')
      return {
        ok: false,
        motivo: `No se puede devolver el presupuesto ${pres.codigo} a Borrador porque existen pedidos enlazados en otro estado (${detalle}). Primero devuelve todos esos pedidos al estado "Presupuesto".`,
      }
    }
    return { ok: true }
  }

  const abrirDevolver = (target) => {
    const { ped, pres } = localizar(target)
    if (!ped || ped.estado !== 'Presupuesto') {
      toast.error('Solo se puede devolver desde el estado "Presupuesto".')
      return
    }
    const validacion = validarDevolucion(pres)
    if (!validacion.ok) {
      toast.error(validacion.motivo)
      return
    }
    setDevolverModal({ target, ped, pres })
  }

  const ejecutarDevolver = async (target, { responsable, fecha, motivo }) => {
    const { ped, pres } = localizar(target)
    if (!ped || ped.estado !== 'Presupuesto') throw new Error('Solo se puede devolver desde "Presupuesto".')
    const validacion = validarDevolucion(pres)
    if (!validacion.ok) throw new Error(validacion.motivo)
    const presClone = deepClone(pres)
    const obs =
      `Devuelto de Presupuesto a Borrador (todos los pedidos de ${presClone.codigo}).` +
      (motivo ? ` Motivo: ${motivo}` : '')
    ;(presClone.pedidos || []).forEach((pEnl) => {
      pEnl.estado = 'Borrador'
      pEnl.responsable = responsable
      pEnl.fechaEstado = fecha
      registrarHistorial(pEnl, { de: 'Presupuesto', a: 'Borrador', responsable, fecha, observacion: obs, actor })
    })
    presClone.estado = 'Borrador'
    await editarTextil(
      envId,
      TEXTIL_COLS.presupuestos,
      presClone.id,
      { pedidos: presClone.pedidos, estado: 'Borrador' },
      { actor, companyId, operacion: 'devolver', registroLabel: presClone.codigo }
    )
  }

  if (!companyId) {
    return (
      <div className="ped-screen">
        <PedidosResponsivoStyles />
        <PageHeader icon="send" title="Pedido (Textil)" description="Pedidos del presupuesto e independientes con historial tipo Git." />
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
          icon="send"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo flujo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar sus pedidos.'
          }
        />
      </div>
    )
  }

  if (view.mode === 'nuevo' && data) {
    return (
      <div className="ped-screen">
        <PedidosResponsivoStyles />
        <NuevoPedidoView
          data={data}
          actor={actor}
          companyId={companyId}
          envId={envId}
          onVolver={() => setView({ mode: 'list' })}
          onDone={() => {
            setView({ mode: 'list' })
            load()
          }}
        />
      </div>
    )
  }

  if (view.mode === 'editor' && data) {
    const { pres, ped } = localizar(view.target)
    if (!ped) {
      return (
        <div className="ped-screen">
          <PedidosResponsivoStyles />
          <PageHeader icon="send" title="Detalle del pedido" description="El pedido solicitado no está disponible." />
          <EmptyState
            icon="alert"
            title="Pedido no encontrado"
            description="Puede que haya sido eliminado o pertenezca a otra empresa."
            action={
              <button type="button" className="btn btn-outline" onClick={() => setView({ mode: 'list' })}>
                <Icon name="x" size={16} /> Volver
              </button>
            }
          />
        </div>
      )
    }
    return (
      <div className="ped-screen">
        <PedidosResponsivoStyles />
        <EditorPedidoView
          target={view.target}
          ped={ped}
          pres={pres}
          data={data}
          actor={actor}
          companyId={companyId}
          envId={envId}
          canEdit={canEdit}
          api={{
            agregarCfg: handleAgregarCfg,
            crearVar: handleCrearVar,
            campoRollo: handleCampoRollo,
            agregarRollo: handleAgregarRollo,
            quitarRollo: handleQuitarRollo,
          }}
          onVolver={() => setView({ mode: 'list' })}
          onAvanzar={abrirAvanzar}
          onDevolver={abrirDevolver}
        />
      </div>
    )
  }

  if (view.mode === 'historial' && data) {
    const { ped } = localizar(view.target)
    if (!ped) {
      return (
        <div className="ped-screen">
          <PedidosResponsivoStyles />
          <PageHeader icon="history" title="Historial del pedido" description="El pedido solicitado no está disponible." />
          <EmptyState
            icon="alert"
            title="Pedido no encontrado"
            description="Puede que haya sido eliminado o pertenezca a otra empresa."
            action={
              <button type="button" className="btn btn-outline" onClick={() => setView({ mode: 'list' })}>
                <Icon name="x" size={16} /> Volver
              </button>
            }
          />
        </div>
      )
    }
    return (
      <div className="ped-screen">
        <PedidosResponsivoStyles />
        <HistorialPedidoView ped={ped} onVolver={() => setView({ mode: 'list' })} />
      </div>
    )
  }

  const q = search.trim().toLowerCase()
  const filtrados =
    todos &&
    [...todos]
      .filter((ped) => {
        if (!q) return true
        const prov = porId(data.proveedores, ped.proveedorId)
        const tela = porId(data.telas, ped.telaId)
        return [ped.codigo, ped.presupuestoCodigo, prov?.nombre, tela?.nombre, responsableNombre(ped.responsable)].some(
          (v) => String(v || '').toLowerCase().includes(q)
        )
      })
      .sort((a, b) => String(b.codigo || '').localeCompare(String(a.codigo || '')))

  const filtersActive = Boolean(q)

  return (
    <div className="ped-screen">
      <PedidosResponsivoStyles />
      <PageHeader
        icon="send"
        title="Pedido (Textil)"
        description="Edita colores/rollos en los estados editables, consulta el historial tipo Git o crea pedidos independientes (Bolivia / Chile)."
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
            placeholder="Buscar por código, presupuesto, proveedor, tela o responsable…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar pedidos"
          />
        </div>

        <span className="list-count">{filtrados ? `${filtrados.length} pedido(s)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setView({ mode: 'nuevo' })}>
            <Icon name="plus" size={16} /> Nuevo Pedido
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap ped-desktop-only">
        <table className="table" aria-label="Todos los pedidos de la empresa">
          <thead>
            <tr>
              <th>Código</th>
              <th>Presupuesto</th>
              <th>Origen</th>
              <th>Proveedor</th>
              <th>Tela</th>
              <th>Responsable</th>
              <th>Fecha</th>
              <th>Estado</th>
              <th>Total</th>
              <th className="cell-actions">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {!filtrados ? (
              <tr>
                <td colSpan={10}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtrados.length === 0 ? (
              <tr>
                <td colSpan={10}>
                  <EmptyState
                    icon="send"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay pedidos'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda para encontrar pedidos.'
                        : 'Los pedidos nacen en los presupuestos o créelos de forma independiente con «Nuevo Pedido».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtrados.map((ped) => {
                const target = {
                  origenAlm: ped.origenAlmacenamiento,
                  presId: ped.origenAlmacenamiento === 'presupuesto' ? ped.presupuestoId : null,
                  pedidoId: ped.id,
                }
                const prov = porId(data.proveedores, ped.proveedorId)
                const tela = porId(data.telas, ped.telaId)
                const resp = normalizeResponsable(ped.responsable)
                const usernameUsuario =
                  resp.tipo === 'usuario' ? porId(data.usuarios, resp.usuarioId)?.username || null : null
                const editable = esEstadoEditable(ped.estado)
                const puedeAvanzar =
                  canEdit && puedeAvanzarEstado(ped.estado) && siguienteEstadoPedido(ped) !== null
                const puedeDevolver = canEdit && ped.estado === 'Presupuesto' && Boolean(ped.presupuestoId)
                return (
                  <tr key={`${ped.origenAlmacenamiento}-${ped.id}`}>
                    <td>
                      <span className="chip">{ped.codigo}</span>
                      {ped.esEntradaDirecta ? (
                        <>
                          {' '}
                          <span className="badge badge-warning">Entrada directa</span>
                        </>
                      ) : null}
                    </td>
                    <td className="cell-sub">{ped.presupuestoCodigo || 'Sin presupuesto'}</td>
                    <td>
                      <span className="badge badge-soft">{textoOrigen(ped.origenCompra)}</span>
                    </td>
                    <td className="cell-main">{prov?.nombre || '-'}</td>
                    <td className="cell-sub">{tela?.nombre || '-'}</td>
                    <td>
                      <span className="cell-main">{resp.nombre || '-'}</span>
                      {usernameUsuario ? (
                        <>
                          {' '}
                          <span className="badge badge-soft">@{usernameUsuario}</span>
                        </>
                      ) : null}
                    </td>
                    <td className="cell-sub">{ped.fechaEstado || '-'}</td>
                    <td>
                      <EstadoBadge estado={ped.estado} />
                    </td>
                    <td>
                      <PricePills mapa={totalesPedidoMap(ped, data.relaciones)} monedas={data.monedas} />
                    </td>
                    <td className="cell-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setView({ mode: 'editor', target })}
                        title={editable ? 'Editar pedido' : 'Ver pedido'}
                      >
                        <Icon name={editable ? 'pencil' : 'eye'} size={14} /> {editable ? 'Editar' : 'Ver'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setView({ mode: 'historial', target })}
                        title="Historial tipo Git"
                      >
                        <Icon name="history" size={14} /> Historial
                      </button>
                      {puedeDevolver ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-warning-soft"
                          onClick={() => abrirDevolver(target)}
                          title="Devolver el presupuesto completo a Borrador"
                        >
                          <Icon name="clock" size={14} /> ← Borrador
                        </button>
                      ) : null}
                      {puedeAvanzar ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => abrirAvanzar(target)}
                          title={`Avanzar a ${siguienteEstadoPedido(ped)}`}
                        >
                          <Icon name="send" size={14} /> Avanzar &gt;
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

      {/* VISTA CELULAR: CARDS COMPACTAS */}
      <div className="ped-mobile-only" aria-label="Todos los pedidos de la empresa">
        {!filtrados ? (
          <TableLoading />
        ) : filtrados.length === 0 ? (
          <EmptyState
            icon="send"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay pedidos'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda para encontrar pedidos.'
                : 'Los pedidos nacen en los presupuestos o créelos de forma independiente con «Nuevo Pedido».'
            }
          />
        ) : (
          filtrados.map((ped) => {
            const target = {
              origenAlm: ped.origenAlmacenamiento,
              presId: ped.origenAlmacenamiento === 'presupuesto' ? ped.presupuestoId : null,
              pedidoId: ped.id,
            }
            const prov = porId(data.proveedores, ped.proveedorId)
            const tela = porId(data.telas, ped.telaId)
            const resp = normalizeResponsable(ped.responsable)
            const usernameUsuario =
              resp.tipo === 'usuario' ? porId(data.usuarios, resp.usuarioId)?.username || null : null
            const editable = esEstadoEditable(ped.estado)
            const puedeAvanzar =
              canEdit && puedeAvanzarEstado(ped.estado) && siguienteEstadoPedido(ped) !== null
            const puedeDevolver = canEdit && ped.estado === 'Presupuesto' && Boolean(ped.presupuestoId)
            return (
              <div key={`${ped.origenAlmacenamiento}-${ped.id}`} className="ped-mini-card">
                <div className="ped-mini-top">
                  <div className="ped-mini-code">
                    <span className="chip">{ped.codigo}</span>
                    <span className="badge badge-soft">{textoOrigen(ped.origenCompra)}</span>
                    {ped.esEntradaDirecta ? <span className="badge badge-warning">Directa</span> : null}
                  </div>
                  <EstadoBadge estado={ped.estado} />
                </div>

                <div className="ped-mini-title">
                  {prov?.nombre || '-'} · <span className="cell-sub">{tela?.nombre || '-'}</span>
                </div>

                <div className="ped-mini-sub">
                  Resp: <strong>{resp.nombre || '-'}</strong>
                  {usernameUsuario ? ` (@${usernameUsuario})` : ''} · {ped.presupuestoCodigo || 'Sin presupuesto'} ·{' '}
                  {ped.fechaEstado || '-'}
                </div>

                <div className="ped-mini-meta">
                  <PricePills mapa={totalesPedidoMap(ped, data.relaciones)} monedas={data.monedas} />
                </div>

                <div className="ped-mini-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline btn-icon-sm"
                    onClick={() => setView({ mode: 'editor', target })}
                    title={editable ? 'Editar pedido' : 'Ver pedido'}
                    aria-label={`${editable ? 'Editar' : 'Ver'} ${ped.codigo}`}
                  >
                    <Icon name={editable ? 'pencil' : 'eye'} size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline btn-icon-sm"
                    onClick={() => setView({ mode: 'historial', target })}
                    title="Historial tipo Git"
                    aria-label={`Historial de ${ped.codigo}`}
                  >
                    <Icon name="history" size={14} />
                  </button>
                  {puedeDevolver ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-warning-soft"
                      onClick={() => abrirDevolver(target)}
                      title="Devolver a Borrador"
                    >
                      ← Borrador
                    </button>
                  ) : null}
                  {puedeAvanzar ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => abrirAvanzar(target)}
                      title={`Avanzar a ${siguienteEstadoPedido(ped)}`}
                    >
                      Avanzar &gt;
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>

      {avanzarModal ? (
        <AvanzarEstadoModal
          target={avanzarModal.target}
          ped={avanzarModal.ped}
          usuarios={data?.usuarios || []}
          onConfirm={(payload) => ejecutarAvance(avanzarModal.target, payload)}
          onClose={() => setAvanzarModal(null)}
          onDone={() => {
            setAvanzarModal(null)
            setView({ mode: 'list' })
            load()
          }}
        />
      ) : null}

      {devolverModal ? (
        <DevolverModal
          target={devolverModal.target}
          ped={devolverModal.ped}
          pres={devolverModal.pres}
          usuarios={data?.usuarios || []}
          onConfirm={(payload) => ejecutarDevolver(devolverModal.target, payload)}
          onClose={() => setDevolverModal(null)}
          onDone={() => {
            setDevolverModal(null)
            setView({ mode: 'list' })
            load()
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// SUBVISTA: NUEVO PEDIDO INDEPENDIENTE (Bolivia / Chile)
// ---------------------------------------------------------------------------

function NuevoPedidoView({ data, actor, companyId, envId, onVolver, onDone }) {
  const toast = useToast()
  const { relaciones, proveedores, telas, monedas, colores, usuarios } = data
  const [form, setForm] = useState({
    origenCompra: 'bolivia',
    proveedorId: '',
    telaId: '',
    responsable: { tipo: 'manual', usuarioId: null, nombre: '' },
    fechaCreacion: hoyISO(),
    colorId: colores[0]?.id != null ? String(colores[0].id) : '',
    cantidad: 1,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const resp = normalizeResponsable(form.responsable)
    if (!form.proveedorId || !form.telaId) {
      setError('Seleccione Proveedor y Tipo de Tela.')
      return
    }
    if (!resp.nombre.trim()) {
      setError('El responsable es obligatorio.')
      return
    }
    if (!form.fechaCreacion) {
      setError('La fecha es obligatoria.')
      return
    }
    setSaving(true)
    try {
      const rel = obtenerRelacionPTV(relaciones, form.proveedorId, form.telaId)
      const opciones = rel
        ? obtenerOpcionesGenerales(rel, { monedas, monedaDefaultId: monedas[0]?.id ?? null })
        : []
      const op =
        opciones[0] || {
          clave: 'directo',
          etiqueta: 'Configuración General',
          precio: 0,
          monedaId: monedas[0]?.id ?? null,
          unidadCobro: 'metro',
          valoresGenerales: {},
        }
      const fila = crearFilaRollo(rel, op, resp.nombre, { colorInicial: form.colorId || null })
      fila.colorId = form.colorId || null
      fila.cantidad = Math.max(1, parseInt(form.cantidad || 1, 10) || 1)

      const codigo = await siguienteCodigoPedido(envId, companyId)
      const nuevoPed = {
        id: uidAleatorio('ped'),
        codigo,
        presupuestoId: null,
        origenCompra: form.origenCompra,
        proveedorId: form.proveedorId,
        telaId: form.telaId,
        estado: 'Borrador',
        responsable: resp,
        fechaEstado: form.fechaCreacion,
        configuraciones: [
          {
            id: uidAleatorio('cfg'),
            clave: op.clave,
            etiqueta: op.etiqueta,
            precio: op.precio,
            monedaId: op.monedaId,
            unidadCobro: op.unidadCobro,
            valoresGenerales: op.valoresGenerales || {},
            permiteExcepcion: Boolean(rel?.permitirExcepcionPedido),
            rollos: [fila],
          },
        ],
        historial: [],
      }
      registrarHistorial(nuevoPed, {
        de: null,
        a: 'Borrador',
        responsable: resp,
        fecha: form.fechaCreacion,
        observacion: 'Pedido independiente creado.',
        actor,
      })
      await crearTextil(envId, TEXTIL_COLS.pedidos, companyId, nuevoPed, {
        actor,
        companyId,
        registroLabel: codigo,
        responsable: nuevoPed.responsable,
      })
      toast.success(`Pedido ${codigo} creado.`)
      onDone()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el pedido.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div className="subview-breadcrumb">
        <button type="button" className="crumb-link" onClick={onVolver}>
          <Icon name="send" size={13} /> Pedido
        </button>
        <span className="crumb-sep">/</span>
        <span className="crumb-current">Nuevo pedido independiente</span>
      </div>

      <PageHeader
        icon="send"
        title="Nuevo Pedido Independiente"
        description="Compras directas (Bolivia / Chile) sin presupuesto; nace en estado Borrador con una fila inicial."
        actions={
          <button type="button" className="btn btn-outline" onClick={onVolver}>
            <Icon name="x" size={16} /> Volver
          </button>
        }
      />

      <div className="textil-card">
        <form className="form-grid" onSubmit={submit} noValidate>
          <Field label="Origen" htmlFor="np-origen">
            <select
              id="np-origen"
              className="select"
              value={form.origenCompra}
              onChange={(e) => setForm({ ...form, origenCompra: e.target.value })}
            >
              <option value="bolivia">Bolivia</option>
              <option value="chile">Chile</option>
            </select>
          </Field>
          <Field label="Proveedor" required htmlFor="np-prov">
            <select
              id="np-prov"
              className="select"
              value={form.proveedorId}
              onChange={(e) => setForm({ ...form, proveedorId: e.target.value })}
            >
              <option value="">-- Proveedor --</option>
              {proveedores.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.codigo} — {p.nombre}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tipo de Tela" required htmlFor="np-tela">
            <select
              id="np-tela"
              className="select"
              value={form.telaId}
              onChange={(e) => setForm({ ...form, telaId: e.target.value })}
            >
              <option value="">-- Tela --</option>
              {telas.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.codigo} — {t.nombre}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha" required htmlFor="np-fecha">
            <input
              id="np-fecha"
              className="input"
              type="date"
              value={form.fechaCreacion}
              onChange={(e) => setForm({ ...form, fechaCreacion: e.target.value })}
            />
          </Field>
          <Field label="Color" htmlFor="np-color">
            <ColorSelect value={form.colorId} colores={colores} onChange={(v) => setForm({ ...form, colorId: v })} />
          </Field>
          <Field label="Cantidad" htmlFor="np-cantidad">
            <input
              id="np-cantidad"
              className="input"
              type="number"
              min={1}
              value={form.cantidad}
              onChange={(e) => setForm({ ...form, cantidad: e.target.value })}
            />
          </Field>
          <ResponsableField
            label="Responsable"
            required
            users={usuarios}
            value={form.responsable}
            onChange={(resp) => setForm({ ...form, responsable: resp })}
            idPrefix="np-resp"
          />
          {error ? (
            <p className="field-error span-2" role="alert">
              <Icon name="alert" size={13} /> {error}
            </p>
          ) : null}
          <div className="modal-footer span-2">
            <button type="button" className="btn btn-outline" onClick={onVolver} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar Pedido
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// SUBVISTA: EDITOR DE PEDIDO
// ---------------------------------------------------------------------------

function EditorPedidoView({ target, ped, pres, data, canEdit, api, onVolver, onAvanzar, onDevolver }) {
  const { relaciones, proveedores, telas, monedas, colores } = data
  const [selGeneral, setSelGeneral] = useState('')
  const [nuevaVarModal, setNuevaVarModal] = useState(false)

  const prov = porId(proveedores, ped.proveedorId)
  const tela = porId(telas, ped.telaId)
  const rel = obtenerRelacionPTV(relaciones, ped.proveedorId, ped.telaId)
  const editable = canEdit && esEstadoEditable(ped.estado)
  const puedeAvanzar = canEdit && puedeAvanzarEstado(ped.estado) && siguienteEstadoPedido(ped) !== null
  const puedeDevolver = canEdit && ped.estado === 'Presupuesto' && Boolean(pres)
  const colsRender = rel ? obtenerColumnasDinamicas(rel, false).filter((c) => !esColPrecio(c)) : []
  const todasOpciones = rel
    ? obtenerOpcionesGenerales(rel, { monedas, monedaDefaultId: monedas[0]?.id ?? null })
    : []
  const restantes = todasOpciones.filter(
    (op) => !(ped.configuraciones || []).some((c) => String(c.clave) === String(op.clave))
  )
  const totPed = totalesPedidoMap(ped, relaciones)

  return (
    <div>
      <div className="subview-breadcrumb">
        <button type="button" className="crumb-link" onClick={onVolver}>
          <Icon name="send" size={13} /> Pedido
        </button>
        <span className="crumb-sep">/</span>
        <span className="crumb-current">{ped.codigo}</span>
        <span className="crumb-sep">/</span>
        <span className="crumb-current">{editable ? 'Editor' : 'Detalle'}</span>
      </div>

      <PageHeader
        icon="send"
        title={editable ? `Detalle / Edición de Pedido: ${ped.codigo}` : `Ver Pedido: ${ped.codigo}`}
        description={
          <>
            {prov?.nombre || '-'} · {tela?.nombre || '-'} · Estado: <strong>{ped.estado}</strong> · Total:{' '}
            <PricePills mapa={totPed} monedas={monedas} />
          </>
        }
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={onVolver}>
              <Icon name="x" size={16} /> Volver
            </button>
            {puedeDevolver ? (
              <button type="button" className="btn btn-warning-soft" onClick={() => onDevolver(target)}>
                <Icon name="clock" size={16} /> Devolver a Borrador
              </button>
            ) : null}
            {puedeAvanzar ? (
              <button type="button" className="btn btn-primary" onClick={() => onAvanzar(target)}>
                <Icon name="send" size={16} /> Avanzar &gt;
              </button>
            ) : null}
          </>
        }
      />

      <div className="textil-card">
        {editable ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {!rel ? (
              <span className="badge badge-warning">
                <Icon name="alert" size={12} /> No existe configuración en Prov + Tela + Variable
              </span>
            ) : restantes.length > 0 ? (
              <>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 220 }}
                  value={selGeneral}
                  onChange={(e) => setSelGeneral(e.target.value)}
                  aria-label="Agregar otra configuración general de esta tela"
                >
                  <option value="">-- Agregar otra configuración general de esta tela --</option>
                  {restantes.map((op) => (
                    <option key={op.clave} value={op.clave}>
                      {op.etiqueta}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    api.agregarCfg(target, selGeneral)
                    setSelGeneral('')
                  }}
                >
                  <Icon name="plus" size={16} /> Agregar Tabla
                </button>
              </>
            ) : null}
            <button type="button" className="btn btn-outline" onClick={() => setNuevaVarModal(true)}>
              <Icon name="plus" size={16} /> Crear Nueva Variable General
            </button>
          </div>
        ) : (
          <span className="badge badge-muted">Solo lectura — Pedido en estado {ped.estado}</span>
        )}
      </div>

      {(ped.configuraciones || []).length === 0 ? (
        <div className="textil-card">
          <EmptyState
            icon="boxes"
            title="Sin configuraciones"
            description={editable ? 'Agregue una configuración general de la relación o cree una nueva variable general.' : 'Este pedido no tiene configuraciones registradas.'}
          />
        </div>
      ) : (
        <div className="textil-cards">
          {(ped.configuraciones || []).map((cfg) => (
            <TablaConfiguracion
              key={cfg.id}
              cfg={cfg}
              colsRender={colsRender}
              colores={colores}
              monedas={monedas}
              editable={editable}
              onCampo={(rol, key, valor, esDin) => api.campoRollo(target, cfg, rol, key, valor, esDin)}
              onAgregarFila={() => api.agregarRollo(target, cfg)}
              onQuitarFila={(rol) => api.quitarRollo(target, cfg, rol)}
            />
          ))}
        </div>
      )}

      {nuevaVarModal ? (
        <NuevaVarGeneralModal
          onClose={() => setNuevaVarModal(false)}
          onConfirm={async ({ etiqueta, precio }) => {
            const ok = await api.crearVar(target, { etiqueta, precio })
            if (ok) setNuevaVarModal(false)
            return ok
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// MODAL: CREAR NUEVA VARIABLE GENERAL «AL VUELO»
// ---------------------------------------------------------------------------

function NuevaVarGeneralModal({ onConfirm, onClose }) {
  const toast = useToast()
  const [etiqueta, setEtiqueta] = useState('')
  const [precio, setPrecio] = useState('0')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const etiq = etiqueta.trim()
    const precioNum = redondearMax5(Math.max(0, parseFloat(precio || 0) || 0))
    if (!etiq) {
      setError('Escriba el subtítulo de la nueva variable general.')
      return
    }
    setSaving(true)
    try {
      const ok = await onConfirm({ etiqueta: etiq, precio: precioNum })
      if (ok) toast.success(`Variable general «${etiq}» creada.`)
    } catch (err) {
      setError(err.message || 'No se pudo crear la variable general.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title="Crear Nueva Variable General" onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field
          label="Subtítulo de la variable general"
          required
          htmlFor="nv-etiqueta"
          hint="Ej: Calidad: 2da Calidad · Altura: 1.50 m"
        >
          <input
            id="nv-etiqueta"
            className="input"
            type="text"
            value={etiqueta}
            onChange={(e) => setEtiqueta(e.target.value)}
            autoFocus
          />
        </Field>
        <Field label="Precio sugerido" required htmlFor="nv-precio">
          <input
            id="nv-precio"
            className="input"
            type="number"
            min={0}
            step="any"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
          />
        </Field>
        {error ? (
          <p className="field-error span-2" role="alert">
            <Icon name="alert" size={13} /> {error}
          </p>
        ) : null}
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="plus" size={16} />} Crear Variable
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// SUBVISTA: HISTORIAL TIPO GIT
// ---------------------------------------------------------------------------

function HistorialPedidoView({ ped, onVolver }) {
  const historial = ped.historial || []
  return (
    <div>
      <div className="subview-breadcrumb">
        <button type="button" className="crumb-link" onClick={onVolver}>
          <Icon name="send" size={13} /> Pedido
        </button>
        <span className="crumb-sep">/</span>
        <span className="crumb-current">{ped.codigo}</span>
        <span className="crumb-sep">/</span>
        <span className="crumb-current">Historial</span>
      </div>

      <PageHeader
        icon="history"
        title={`Historial tipo Git — Pedido ${ped.codigo}`}
        description="Comparación de cambios (antes → después) en todas las etapas."
        actions={
          <button type="button" className="btn btn-outline" onClick={onVolver}>
            <Icon name="x" size={16} /> Volver
          </button>
        }
      />

      <div className="textil-card">
        {historial.length === 0 ? (
          <EmptyState icon="history" title="Sin registros en el historial" description="Este pedido aún no tiene entradas registradas." />
        ) : (
          [...historial].reverse().map((h, i) => {
            const n = historial.length - i
            return (
              <div className="git-entry" key={`${n}-${h.fecha}-${i}`}>
                <div style={{ fontSize: 13 }}>
                  <code>commit #{n}</code> · <strong>{h.fecha || '-'}</strong>
                  {h.hora ? <> · {h.hora}</> : null} · Estado: <strong>{h.de || 'Inicio'} → {h.a}</strong>
                </div>
                <div style={{ fontSize: 12.5, marginTop: 2 }}>
                  Autor: <strong>{h.responsable || 'Responsable no especificado'}</strong>
                  {h.responsableTipo ? (
                    <>
                      {' '}
                      <span className="badge badge-soft">{h.responsableTipo === 'usuario' ? 'Usuario' : 'Manual'}</span>
                    </>
                  ) : null}
                </div>
                <div style={{ fontSize: 12.5, marginTop: 2 }}>
                  Ejecutó: <strong>{h.usuarioNombre || '—'}</strong>
                </div>
                {h.observacion ? (
                  <p style={{ margin: '4px 0 0', fontSize: 12.5 }}>{h.observacion}</p>
                ) : null}
                {(h.cambiosGit || []).map((c, j) => (
                  <div className="git-diff" key={j}>
                    <span className="var-badge">{c.tipo}</span> <strong>{c.configuracion || ''}</strong> ·{' '}
                    <strong>{c.campo}</strong>
                    <div style={{ color: '#b91c1c' }}>- antes: {c.antes}</div>
                    <div style={{ color: '#15803d' }}>+ después: {c.despues}</div>
                  </div>
                ))}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// MODAL: AVANZAR ESTADO
// ---------------------------------------------------------------------------

function AvanzarEstadoModal({ ped, usuarios, onConfirm, onClose, onDone }) {
  const toast = useToast()
  const siguiente = siguienteEstadoPedido(ped)
  const [responsable, setResponsable] = useState(normalizeResponsable(ped.responsable))
  const [fecha, setFecha] = useState(hoyISO())
  const [observacion, setObservacion] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  if (!siguiente) return null

  const submit = async (e) => {
    e.preventDefault()
    const resp = normalizeResponsable(responsable)
    if (!resp.nombre.trim()) {
      setError('Debe indicar el responsable del avance.')
      return
    }
    if (!fecha.trim()) {
      setError('Debe indicar la fecha del avance.')
      return
    }
    setSaving(true)
    try {
      await onConfirm({ responsable: resp, fecha: fecha.trim(), observacion: observacion.trim() })
      toast.success(`Pedido ${ped.codigo} avanzado a ${siguiente}.`)
      onDone()
    } catch (err) {
      setError(err.message || 'No se pudo avanzar el pedido.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Avanzar de ${ped.estado} a ${siguiente}`} onClose={onClose} size="lg">
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2">
          <p className="field-hint">
            Pedido <strong>{ped.codigo}</strong>: la secuencia depende del origen ({textoOrigen(ped.origenCompra)} →{' '}
            {ped.origenCompra === 'bolivia' ? 'Borrador, Compra, Almacén' : 'Borrador, Presupuesto, Compra, Tránsito, Revisión, Almacén, Finalizado'}).
          </p>
        </div>
        <ResponsableField
          label="Responsable del avance"
          required
          users={usuarios}
          value={responsable}
          onChange={setResponsable}
          idPrefix="avz"
        />
        <Field label="Fecha del avance" required htmlFor="avz-fecha">
          <input id="avz-fecha" className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Field>
        <Field label="Observación" htmlFor="avz-obs">
          <input
            id="avz-obs"
            className="input"
            type="text"
            placeholder="Ej: confirmado por el cliente"
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
          />
        </Field>
        {error ? (
          <p className="field-error span-2" role="alert">
            <Icon name="alert" size={13} /> {error}
          </p>
        ) : null}
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="send" size={16} />} Avanzar a {siguiente}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// MODAL: DEVOLVER PRESUPUESTO A BORRADOR
// ---------------------------------------------------------------------------

function DevolverModal({ ped, pres, usuarios, onConfirm, onClose, onDone }) {
  const toast = useToast()
  const [responsable, setResponsable] = useState(normalizeResponsable(ped.responsable))
  const [fecha, setFecha] = useState(hoyISO())
  const [motivo, setMotivo] = useState('Reajuste solicitado en Presupuesto')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    const resp = normalizeResponsable(responsable)
    if (!resp.nombre.trim()) {
      setError('Debe indicar el responsable de la devolución.')
      return
    }
    if (!fecha.trim()) {
      setError('Debe indicar la fecha de la devolución.')
      return
    }
    setSaving(true)
    try {
      await onConfirm({ responsable: resp, fecha: fecha.trim(), motivo: motivo.trim() })
      toast.success(`Presupuesto ${pres?.codigo || ''} devuelto a Borrador (todos sus pedidos).`)
      onDone()
    } catch (err) {
      setError(err.message || 'No se pudo devolver el presupuesto.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Devolver presupuesto ${pres?.codigo || ''} a Borrador`} onClose={onClose} size="lg">
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2">
          <p className="field-hint">
            Se devolverán TODOS los pedidos del presupuesto <strong>{pres?.codigo}</strong> de «Presupuesto» a «Borrador»
            (presupuesto incluido) y se registrará el historial de cada uno. El pedido <strong>{ped.codigo}</strong> se
            encuentra en «{ped.estado}».
          </p>
        </div>
        <ResponsableField
          label="Responsable de la devolución"
          required
          users={usuarios}
          value={responsable}
          onChange={setResponsable}
          idPrefix="dev"
        />
        <Field label="Fecha de devolución" required htmlFor="dev-fecha">
          <input id="dev-fecha" className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Field>
        <Field label="Motivo de la devolución" htmlFor="dev-motivo">
          <input
            id="dev-motivo"
            className="input"
            type="text"
            placeholder="Ej: Reajuste solicitado en Presupuesto"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </Field>
        {error ? (
          <p className="field-error span-2" role="alert">
            <Icon name="alert" size={13} /> {error}
          </p>
        ) : null}
        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="clock" size={16} />} Devolver a Borrador
          </button>
        </div>
      </form>
    </Modal>
  )
}