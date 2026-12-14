// ============================================================================
// PANTALLA: TEXTIL → PEDIDOS → PRESUPUESTOS
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState, Field } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import ResponsableField from '../../../shared/components/textil/ResponsableField'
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
  registrarHistorial,
  siguienteCodigoPresupuesto,
  siguienteCodigoPedido,
  hoyISO,
  formatear5Decimales,
  redondearMax5,
  uidAleatorio,
  obtenerPrecioEfectivoRollo,
  obtenerMetrajeRollo,
  debeMostrarColumnaMetraje,
} from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_presupuestos'

// ---------------------------------------------------------------------------
// UTILIDADES COMPARTIDAS DE LA PANTALLA
// ---------------------------------------------------------------------------

const deepClone = (x) => JSON.parse(JSON.stringify(x))
const porId = (lista, id) => (lista || []).find((x) => String(x.id ?? '') === String(id ?? '')) || null
const esColPrecio = (col) => String(col?.nombreBase || '').toLowerCase().includes('precio')
const nombreDeActor = (actor) => actor?.usuarioNombre || actor?.usuarioUsername || 'Usuario de sesión'

function normalizarEnteroCantidad(valor, fallback = 1) {
  if (valor === '' || valor === null || valor === undefined) return fallback
  const n = parseInt(String(valor).replace(/[^\d-]/g, ''), 10)
  return Number.isFinite(n) && n >= 1 ? n : fallback
}

function resolverResponsableInicial(initial, actor, usuarios) {
  if (initial?.responsable) {
    return normalizeResponsable(initial.responsable)
  }

  const actorUid = String(actor?.usuarioId || actor?.uid || actor?.id || '').trim()
  const actorEmail = String(actor?.usuarioEmail || actor?.email || '').trim().toLowerCase()
  const actorUsername = String(actor?.usuarioUsername || actor?.username || '').trim().toLowerCase()
  const actorNombre = String(actor?.usuarioNombre || actor?.nombre || actor?.displayName || '').trim()

  const usuarioMatch = (usuarios || []).find((u) => {
    const uid = String(u.id || u.uid || u.usuarioId || '').trim()
    const email = String(u.email || u.usuarioEmail || '').trim().toLowerCase()
    const username = String(u.username || u.usuarioUsername || '').trim().toLowerCase()
    const nombre = String(u.nombre || u.name || u.displayName || '').trim().toLowerCase()
    return (
      (actorUid && uid === actorUid) ||
      (actorEmail && email === actorEmail) ||
      (actorUsername && username === actorUsername) ||
      (actorNombre && nombre === actorNombre.toLowerCase())
    )
  })

  if (usuarioMatch) {
    return normalizeResponsable({
      tipo: 'usuario',
      usuarioId: usuarioMatch.id || usuarioMatch.uid || usuarioMatch.usuarioId || actorUid,
      nombre:
        usuarioMatch.nombre ||
        usuarioMatch.name ||
        usuarioMatch.displayName ||
        usuarioMatch.username ||
        actorNombre ||
        'Usuario',
    })
  }

  if (actorUid || actorNombre) {
    return normalizeResponsable({
      tipo: 'usuario',
      usuarioId: actorUid,
      nombre: actorNombre || actor?.usuarioUsername || 'Usuario de sesión',
    })
  }

  return normalizeResponsable({ tipo: 'usuario', usuarioId: '', nombre: '' })
}

function totalesPedidoMap(ped, relaciones) {
  const rel = obtenerRelacionPTV(relaciones, ped?.proveedorId, ped?.telaId)
  const columnas = obtenerColumnasDinamicas(rel, false)
  return calcularTotalesPedidoPorMoneda({ ...ped, columnasCache: columnas })
}

function totalesPresupuestoMap(pres, relaciones) {
  const totales = {}
  ;(pres?.pedidos || []).forEach((ped) => {
    Object.entries(totalesPedidoMap(ped, relaciones)).forEach(([monId, monto]) => {
      totales[monId] = redondearMax5((totales[monId] || 0) + Number(monto || 0))
    })
  })
  return totales
}

function aplicarCampoRollo(rol, key, valor, esDinamico, columnas, { commitFinal = false } = {}) {
  const rolx = { ...rol, valoresDinamicos: { ...(rol.valoresDinamicos || {}) } }
  if (esDinamico) {
    rolx.valoresDinamicos[key] = valor
    const col = (columnas || []).find((c) => String(c.instanciaId) === String(key))
    if (col) {
      const base = String(col.nombreBase || '').toLowerCase()
      if (base.includes('metraje')) rolx.metraje = parseFloat(valor || 0) || 0
      if (base.includes('rollo')) rolx.numeroRollo = valor
      if (base === 'color') rolx.colorId = valor || null
      if (base.includes('precio')) rolx.precioPersonalizado = redondearMax5(valor || 0)
    }
  } else if (key === 'cantidad') {
    if (valor === '' && !commitFinal) {
      rolx.cantidad = ''
    } else {
      rolx.cantidad = normalizarEnteroCantidad(valor, 1)
    }
  } else if (key === 'colorId') {
    rolx.colorId = valor || null
  } else if (key === 'metraje') {
    rolx.metraje = Math.max(0, parseFloat(valor || 0) || 0)
  } else if (key === 'precioPersonalizado') {
    rolx.precioPersonalizado = redondearMax5(Math.max(0, parseFloat(valor || 0) || 0))
  }
  return rolx
}

function normalizarCantidadesParaGuardar(configuraciones) {
  return (configuraciones || []).map((cfg) => ({
    ...cfg,
    rollos: (cfg.rollos || []).map((r) => ({
      ...r,
      cantidad: normalizarEnteroCantidad(r.cantidad, 1),
    })),
  }))
}

// ---------------------------------------------------------------------------
// ESTILOS RESPONSIVOS COMPARTIDOS (WEB TABLA NATIVA + MÓVIL MINI-CARDS)
// ---------------------------------------------------------------------------

function PresupuestosResponsivoStyles() {
  return (
    <style>{`
      .pres-screen {
        width: 100%;
        max-width: 100%;
        min-width: 0;
      }
      .pres-desktop-only { display: block; }
      .pres-mobile-only { display: none; }

      /* Blindaje de tabla y scroll exclusivo de PresupuestosScreen */
      .pres-screen .pres-table-wrap {
        display: block;
        width: 100%;
        max-width: 100%;
        min-width: 0;
        position: relative;
        overflow-x: auto !important;
        overflow-y: visible !important;
        -webkit-overflow-scrolling: touch;
      }
      .pres-screen .pres-table {
        width: 100%;
        min-width: 980px;
        table-layout: fixed;
        border-collapse: collapse;
      }
      .pres-screen .pres-table th,
      .pres-screen .pres-table td {
        box-sizing: border-box;
        vertical-align: middle;
      }
      .pres-screen .pres-td-strong {
        font-weight: 600;
        color: var(--text);
      }
      .pres-screen .pres-td-nowrap {
        white-space: nowrap;
      }
      .pres-screen .pres-td-resp {
        min-width: 170px;
        max-width: 230px;
      }
      .pres-screen .pres-resp-stack {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
      }
      .pres-screen .pres-td-desc {
        min-width: 150px;
        max-width: 240px;
        white-space: normal;
        word-break: break-word;
        overflow-wrap: anywhere;
      }
      .pres-screen .pres-td-actions {
        text-align: right;
        white-space: nowrap;
      }
      .pres-screen .pres-actions-group {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        flex-wrap: nowrap;
      }

      /* Selector de Color flotante sobre todo y con búsqueda rápida */
      .pres-color-picker {
        position: relative;
        width: 100%;
        min-width: 185px;
      }
      .pres-color-trigger {
        width: 100%;
        min-height: 36px;
        padding: 6px 10px;
        border: 1px solid var(--border-strong, #cbd5e1);
        border-radius: 8px;
        background: var(--surface, #ffffff);
        color: var(--text, #0f172a);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        font-size: 0.875rem;
        text-align: left;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      .pres-color-trigger:hover:not(:disabled) {
        border-color: var(--primary, #059669);
      }
      .pres-color-trigger[aria-expanded="true"] {
        border-color: var(--primary, #059669);
        box-shadow: 0 0 0 3px rgba(5, 150, 105, 0.14);
      }
      .pres-color-trigger:disabled {
        opacity: 0.6;
        cursor: not-allowed;
        background: var(--surface-2, #f8fafc);
      }
      .pres-color-trigger-label {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .pres-color-swatch {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        flex-shrink: 0;
        border: 1px solid rgba(15, 23, 42, 0.25);
      }
      .pres-color-caret {
        font-size: 0.68rem;
        color: var(--text-muted, #64748b);
        flex-shrink: 0;
        transition: transform 0.15s ease;
      }
      .pres-color-trigger[aria-expanded="true"] .pres-color-caret {
        transform: rotate(180deg);
      }
      .pres-color-popover-portal {
        position: fixed;
        z-index: 9999;
        background: var(--surface, #ffffff);
        border: 1px solid var(--border-strong, #cbd5e1);
        border-radius: 10px;
        box-shadow: 0 14px 32px rgba(15, 23, 42, 0.18);
        padding: 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .pres-color-search {
        width: 100%;
        padding: 7px 10px;
        border: 1.5px solid var(--primary, #059669);
        border-radius: 8px;
        font-size: 0.85rem;
        outline: none;
        background: var(--surface, #ffffff);
        color: var(--text, #0f172a);
        box-sizing: border-box;
      }
      .pres-color-list {
        max-height: 220px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pres-color-option {
        width: 100%;
        border: none;
        background: transparent;
        padding: 7px 9px;
        border-radius: 7px;
        display: flex;
        align-items: center;
        gap: 9px;
        cursor: pointer;
        text-align: left;
        font-size: 0.86rem;
        color: var(--text, #0f172a);
        box-sizing: border-box;
      }
      .pres-color-option:hover,
      .pres-color-option.is-active {
        background: var(--surface-2, #f1f5f9);
      }
      .pres-color-option.is-selected {
        background: var(--primary-soft, #ecfdf5);
        font-weight: 700;
      }
      .pres-color-empty {
        padding: 8px;
        font-size: 0.8rem;
        color: var(--text-muted, #64748b);
        text-align: center;
      }

      @media (max-width: 720px) {
        .pres-screen .toolbar {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
        }
        .pres-screen .toolbar .search,
        .pres-screen .toolbar .select,
        .pres-screen .toolbar .btn {
          width: 100%;
          max-width: none;
        }
        .pres-screen .list-count {
          text-align: right;
          font-size: 0.82rem;
        }
        .pres-desktop-only { display: none !important; }
        .pres-mobile-only {
          display: flex !important;
          flex-direction: column;
          gap: 10px;
          width: 100%;
          max-width: 100%;
          min-width: 0;
        }
        .pres-screen .form-grid {
          grid-template-columns: minmax(0, 1fr) !important;
          gap: 12px;
        }
        .pres-screen .form-grid .span-2 {
          grid-column: span 1 !important;
        }
        .pres-screen .modal-footer {
          display: flex;
          flex-direction: column-reverse;
          gap: 8px;
        }
        .pres-screen .modal-footer .btn {
          width: 100%;
          justify-content: center;
        }
        .pres-color-picker {
          min-width: 0;
        }
      }

      /* Card compacta para cada presupuesto en celular */
      .pres-mini-card {
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 10px;
        padding: 12px;
        background: var(--surface, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 7px;
        width: 100%;
        max-width: 100%;
        min-width: 0;
      }
      .pres-mini-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .pres-mini-code {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .pres-mini-title {
        font-weight: 600;
        font-size: 0.92rem;
        line-height: 1.3;
        word-break: break-word;
        overflow-wrap: anywhere;
      }
      .pres-mini-sub {
        font-size: 0.8rem;
        color: var(--text-muted, #64748b);
        word-break: break-word;
        overflow-wrap: anywhere;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
      }
      .pres-mini-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.82rem;
      }
      .pres-mini-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 6px;
        padding-top: 7px;
        border-top: 1px solid var(--border, #f1f5f9);
      }
      .pres-mini-actions .btn-icon-sm {
        padding: 6px;
        min-width: 32px;
        height: 32px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      /* Card compacta para cada rollo dentro de una configuración en celular */
      .pres-rollo-card {
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 8px;
        padding: 10px;
        background: var(--surface, #ffffff);
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 100%;
        max-width: 100%;
        min-width: 0;
      }
      .pres-rollo-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .pres-rollo-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }
      .pres-rollo-field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 0.74rem;
        color: var(--text-muted, #64748b);
        min-width: 0;
      }
      .pres-rollo-field .input,
      .pres-rollo-field .select {
        width: 100%;
        min-width: 0;
        max-width: none;
        padding: 6px 8px;
        font-size: 0.84rem;
      }
      .pres-rollo-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.82rem;
        padding-top: 4px;
        border-top: 1px dashed var(--border, #e2e8f0);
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
    <span className={`badge ${ESTADO_BADGE[estado] || 'badge-muted'}`} style={{ whiteSpace: 'nowrap' }}>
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
        <span key={`${parte}-${i}`} className="price-pill" style={{ whiteSpace: 'nowrap' }}>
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
      <span className="color-dot" style={{ backgroundColor: color.hex || '#cbd5e1', flexShrink: 0 }} aria-hidden="true" />
      <span>{color.nombre}</span>
      {color.codigo ? <span className="cell-sub">({color.codigo})</span> : null}
    </span>
  )
}

function ColorSelect({ value, colores, onChange, disabled, style }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 240 })

  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const searchInputRef = useRef(null)

  const selectedColor = porId(colores, value)

  const opcionesColor = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = [...(colores || [])]
      .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'))
      .filter(
        (c) =>
          !q ||
          String(c.nombre || '').toLowerCase().includes(q) ||
          String(c.codigo || '').toLowerCase().includes(q)
      )
      .map((c) => ({
        id: String(c.id),
        nombre: c.nombre,
        codigo: c.codigo || '',
        hex: c.hex || '#cbd5e1',
        esLimpiar: false,
      }))

    if (value && !q) {
      return [
        { id: '', nombre: 'Sin color', codigo: '', hex: 'transparent', esLimpiar: true },
        ...base,
      ]
    }
    return base
  }, [colores, query, value])

  const posicionarPopover = () => {
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const width = Math.max(rect.width, 230)
    const maxAllowedW = Math.max(180, viewportW - 16)
    const finalW = Math.min(width, maxAllowedW)

    let left = rect.left
    if (left + finalW > viewportW - 8) {
      left = Math.max(8, viewportW - finalW - 8)
    }

    const popoverH = 276
    const espacioAbajo = viewportH - rect.bottom - 8
    const top =
      espacioAbajo < popoverH && rect.top > popoverH + 8
        ? Math.max(8, rect.top - popoverH - 4)
        : Math.min(viewportH - 8, rect.bottom + 4)

    setCoords({ top, left, width: finalW })
  }

  useEffect(() => {
    if (!open) return undefined
    posicionarPopover()
    setActiveIdx(0)

    const handleOutside = (e) => {
      const target = e.target
      const enTrigger = triggerRef.current && triggerRef.current.contains(target)
      const enPopover = popoverRef.current && popoverRef.current.contains(target)
      if (!enTrigger && !enPopover) {
        setOpen(false)
        setQuery('')
      }
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        setQuery('')
      }
    }
    const handleReposition = () => posicionarPopover()

    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('touchstart', handleOutside)
    document.addEventListener('keydown', handleEsc)
    window.addEventListener('scroll', handleReposition, true)
    window.addEventListener('resize', handleReposition)

    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('touchstart', handleOutside)
      document.removeEventListener('keydown', handleEsc)
      window.removeEventListener('scroll', handleReposition, true)
      window.removeEventListener('resize', handleReposition)
    }
  }, [open])

  useEffect(() => {
    if (open && searchInputRef.current) {
      searchInputRef.current.focus()
    }
  }, [open])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  const handleSelect = (id) => {
    onChange(id)
    setOpen(false)
    setQuery('')
  }

  const handleSearchKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((prev) => (opcionesColor.length ? (prev + 1) % opcionesColor.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((prev) =>
        opcionesColor.length ? (prev - 1 + opcionesColor.length) % opcionesColor.length : 0
      )
    } else if (e.key === 'Enter' && opcionesColor[activeIdx]) {
      e.preventDefault()
      handleSelect(opcionesColor[activeIdx].id)
    }
  }

  return (
    <div className="pres-color-picker" style={style}>
      <button
        ref={triggerRef}
        type="button"
        className="pres-color-trigger"
        onClick={() => !disabled && setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Color del rollo"
      >
        <span className="pres-color-trigger-label">
          <span
            className="pres-color-swatch"
            style={{ backgroundColor: selectedColor?.hex || '#cbd5e1' }}
            aria-hidden="true"
          />
          <span>
            {selectedColor
              ? `${selectedColor.nombre}${selectedColor.codigo ? ` (${selectedColor.codigo})` : ''}`
              : '-- Buscar o elegir color --'}
          </span>
        </span>
        <span className="pres-color-caret" aria-hidden="true">▼</span>
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              className="pres-color-popover-portal"
              style={{ top: coords.top, left: coords.left, width: coords.width }}
              role="listbox"
              aria-label="Catálogo de colores"
            >
              <input
                ref={searchInputRef}
                type="text"
                className="pres-color-search"
                placeholder="Escribe para buscar color..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                aria-label="Buscar color"
              />
              <div className="pres-color-list">
                {opcionesColor.length === 0 ? (
                  <div className="pres-color-empty">Sin coincidencias</div>
                ) : (
                  opcionesColor.map((c, idx) => {
                    const isSelected = !c.esLimpiar && String(c.id) === String(value ?? '')
                    const isActive = idx === activeIdx
                    return (
                      <button
                        key={c.esLimpiar ? 'clear-color' : c.id}
                        type="button"
                        className={`pres-color-option${isSelected ? ' is-selected' : ''}${isActive ? ' is-active' : ''}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => handleSelect(c.id)}
                        role="option"
                        aria-selected={isSelected}
                      >
                        <span
                          className="pres-color-swatch"
                          style={{
                            backgroundColor: c.hex,
                            borderStyle: c.esLimpiar ? 'dashed' : 'solid',
                          }}
                          aria-hidden="true"
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.esLimpiar ? (
                            <span className="cell-sub">{c.nombre}</span>
                          ) : (
                            <>
                              {c.nombre}
                              {c.codigo ? <span className="cell-sub"> ({c.codigo})</span> : null}
                            </>
                          )}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}

function CantidadInput({ value, onChange, onCommit, inmediato, className = 'input mini-input', ariaLabel, style }) {
  const [local, setLocal] = useState(() => (value === '' || value === null || value === undefined ? '' : String(value)))

  useEffect(() => {
    setLocal(value === '' || value === null || value === undefined ? '' : String(value))
  }, [value])

  const handleChange = (e) => {
    const raw = e.target.value.replace(/[^\d]/g, '')
    setLocal(raw)
    if (inmediato && onChange) {
      onChange(raw)
    }
  }

  const handleBlur = () => {
    const limpio = normalizarEnteroCantidad(local, 1)
    setLocal(String(limpio))
    if (onCommit) {
      onCommit(limpio)
    } else if (onChange) {
      onChange(limpio)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleBlur()
    }
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      className={className}
      style={style}
      value={local}
      placeholder="1"
      aria-label={ariaLabel}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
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
        style={compact ? { width: '100%' } : { minWidth: 185 }}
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
  inmediato,
  onCampo,
  onAgregarFila,
  onQuitarFila,
  onQuitarTabla,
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
        <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
          {editable && onAgregarFila ? (
            <button type="button" className="btn btn-sm btn-outline" onClick={onAgregarFila}>
              <Icon name="plus" size={14} /> Agregar Fila
            </button>
          ) : null}
          {editable && onQuitarTabla ? (
            <button type="button" className="btn btn-sm btn-danger-soft" onClick={onQuitarTabla}>
              <Icon name="trash" size={14} /> Quitar Tabla
            </button>
          ) : null}
        </div>
      </div>

      {/* VISTA WEB: TABLA */}
      <div className="table-wrap pres-table-wrap pres-desktop-only">
        <table className="table pres-table" style={{ minWidth: 720, tableLayout: 'auto' }} aria-label={`Configuración ${cfg.etiqueta}`}>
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
              {editable ? <th style={{ textAlign: 'right' }}>Quitar</th> : null}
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
                const rolCalc = { ...rol, cantidad: normalizarEnteroCantidad(rol.cantidad, 1) }
                const sub = calcularSubtotalRollo(rolCalc, cfg, colsRender)
                const precioEf = obtenerPrecioEfectivoRollo(rolCalc, cfg)
                const metVal = obtenerMetrajeRollo(rolCalc, cfg, colsRender)
                return (
                  <tr key={rol.id}>
                    {!tieneColColor ? (
                      <td style={{ minWidth: 205 }}>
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
                          inmediato={inmediato}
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
                            inmediato={inmediato}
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
                          inmediato={inmediato}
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
                        <CantidadInput
                          value={rol.cantidad}
                          inmediato={inmediato}
                          ariaLabel="Cantidad"
                          onChange={(v) => onCampo(rol, 'cantidad', v, false, false)}
                          onCommit={(v) => onCampo(rol, 'cantidad', v, false, true)}
                        />
                      ) : (
                        <span className="cell-sub">{normalizarEnteroCantidad(rol.cantidad, 1)}</span>
                      )}
                    </td>
                    <td>
                      <span className="price-pill" style={{ whiteSpace: 'nowrap' }}>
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
                      <td className="pres-td-actions">
                        <div className="pres-actions-group">
                          <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => onQuitarFila(rol)} aria-label="Quitar fila">
                            <Icon name="x" size={14} />
                          </button>
                        </div>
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
      <div className="pres-mobile-only" aria-label={`Rollos de ${cfg.etiqueta}`}>
        {rollos.length === 0 ? (
          <span className="cell-sub">Sin filas</span>
        ) : (
          rollos.map((rol) => {
            const rolCalc = { ...rol, cantidad: normalizarEnteroCantidad(rol.cantidad, 1) }
            const sub = calcularSubtotalRollo(rolCalc, cfg, colsRender)
            const precioEf = obtenerPrecioEfectivoRollo(rolCalc, cfg)
            const metVal = obtenerMetrajeRollo(rolCalc, cfg, colsRender)
            return (
              <div key={rol.id} className="pres-rollo-card">
                <div className="pres-rollo-head">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {!tieneColColor ? (
                      editable ? (
                        <ColorSelect
                          value={rol.colorId}
                          colores={colores}
                          onChange={(v) => onCampo(rol, 'colorId', v, false)}
                          style={{ width: '100%' }}
                        />
                      ) : (
                        <ColorEstatico colorId={rol.colorId} colores={colores} />
                      )
                    ) : (
                      <span className="cell-sub">Rollo #{rol.numeroRollo || String(rol.id).slice(-4)}</span>
                    )}
                  </div>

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
                  <div className="pres-rollo-grid" style={{ gridTemplateColumns: colsRender.length === 1 ? '1fr' : 'repeat(2, minmax(0, 1fr))' }}>
                    {colsRender.map((col) => (
                      <div key={col.instanciaId} className="pres-rollo-field">
                        <span>{col.etiquetaInstancia}</span>
                        <CeldaDinamica
                          col={col}
                          rol={rol}
                          cfg={cfg}
                          colores={colores}
                          editable={editable}
                          inmediato={inmediato}
                          compact
                          onCommit={(v) => onCampo(rol, col.instanciaId, v, true)}
                        />
                      </div>
                    ))}
                  </div>
                ) : null}

                <div
                  className="pres-rollo-grid"
                  style={{ gridTemplateColumns: mostrarMetraje ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))' }}
                >
                  {mostrarMetraje ? (
                    <div className="pres-rollo-field">
                      <span>Metraje</span>
                      {editable ? (
                        <InputCelda
                          value={metVal}
                          onCommit={(v) => onCampo(rol, 'metraje', v, false)}
                          inmediato={inmediato}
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

                  <div className="pres-rollo-field">
                    <span>Precio {monCod ? `(${monCod})` : ''}</span>
                    {editable ? (
                      <InputCelda
                        value={precioEf}
                        onCommit={(v) => onCampo(rol, 'precioPersonalizado', v, false)}
                        inmediato={inmediato}
                        type="number"
                        min={0}
                        className="input"
                        ariaLabel="Precio efectivo"
                      />
                    ) : (
                      <strong style={{ color: 'inherit' }}>{formatear5Decimales(precioEf)}</strong>
                    )}
                  </div>

                  <div className="pres-rollo-field">
                    <span>Cantidad</span>
                    {editable ? (
                      <CantidadInput
                        value={rol.cantidad}
                        inmediato={inmediato}
                        className="input"
                        ariaLabel="Cantidad"
                        onChange={(v) => onCampo(rol, 'cantidad', v, false, false)}
                        onCommit={(v) => onCampo(rol, 'cantidad', v, false, true)}
                      />
                    ) : (
                      <strong style={{ color: 'inherit' }}>{normalizarEnteroCantidad(rol.cantidad, 1)}</strong>
                    )}
                  </div>
                </div>

                <div className="pres-rollo-foot">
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

export default function PresupuestosScreen() {
  const { envId } = useEnvironment()
  const { user, isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [formModal, setFormModal] = useState(null)
  const [view, setView] = useState({ mode: 'list' })

  const canCreate = can(MODULE_KEY, 'create')
  const canEdit = can(MODULE_KEY, 'edit')
  const canDelete = can(MODULE_KEY, 'delete')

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
      const [presupuestos, proveedores, monedas, relaciones, usuarios, colores, telas, variables] = await Promise.all([
        listarTextil(envId, TEXTIL_COLS.presupuestos, companyId),
        listarTextil(envId, TEXTIL_COLS.proveedores, companyId),
        listarTextil(envId, TEXTIL_COLS.monedas, companyId),
        listarTextil(envId, TEXTIL_COLS.provTelaVariable, companyId),
        listarUsuariosDeEmpresa(envId, companyId),
        listarTextil(envId, TEXTIL_COLS.colores, companyId),
        listarTextil(envId, TEXTIL_COLS.tiposTela, companyId),
        listarTextil(envId, TEXTIL_COLS.variables, companyId),
      ])
      presupuestos.sort(
        (a, b) =>
          String(b.fechaCreacion || '').localeCompare(String(a.fechaCreacion || '')) ||
          String(b.codigo || '').localeCompare(String(a.codigo || ''), 'es')
      )
      setData({ presupuestos, proveedores, monedas, relaciones, usuarios, colores, telas, variables })
    } catch {
      setData({ presupuestos: [], proveedores: [], monedas: [], relaciones: [], usuarios: [], colores: [], telas: [], variables: [] })
      toast.error('No se pudo cargar los presupuestos.')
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

  const filtered = useMemo(() => {
    if (!data) return null
    const q = search.trim().toLowerCase()
    let list = data.presupuestos
    if (q) {
      list = list.filter((p) => {
        const empresa = p.empresaId ? porId(data.proveedores, p.empresaId) : null
        return [p.codigo, p.descripcion, responsableNombre(p.responsable), empresa?.nombre].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      })
    }
    return list
  }, [data, search])

  const filtersActive = Boolean(search.trim())
  const hayAcciones = canEdit || canDelete
  const totalCols = hayAcciones ? 9 : 8

  const handleDelete = async (pres) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar el presupuesto "${pres.codigo}"${
        (pres.pedidos || []).length ? ` y sus ${(pres.pedidos || []).length} pedido(s) embebidos` : ''
      }? Se realizará una eliminación lógica y dejará de estar disponible en las consultas normales.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await eliminarTextil(envId, TEXTIL_COLS.presupuestos, pres.id, {
        actor,
        companyId,
        registroLabel: pres.codigo,
      })
      toast.success('Presupuesto eliminado (eliminación lógica).')
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo eliminar el presupuesto.')
    }
  }

  if (!companyId) {
    return (
      <div className="pres-screen">
        <PresupuestosResponsivoStyles />
        <PageHeader icon="list" title="Presupuestos (Textil)" description="Presupuestos por lote con pedidos y avance de estados." />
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
          icon="list"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo flujo textil desea administrar.'
              : 'Active una empresa en la barra de contexto para administrar sus presupuestos.'
          }
        />
      </div>
    )
  }

  if (view.mode === 'detalle') {
    const presAbierto =
      view.pres && data ? data.presupuestos.find((p) => String(p.id) === String(view.pres.id)) || null : null
    if (presAbierto) {
      return (
        <div className="pres-screen">
          <PresupuestosResponsivoStyles />
          <PresupuestoDetalle
            pres={presAbierto}
            data={data}
            actor={actor}
            companyId={companyId}
            envId={envId}
            canEdit={canEdit}
            canCreate={canCreate}
            onVolver={() => setView({ mode: 'list' })}
            onReload={load}
          />
        </div>
      )
    }
    return (
      <div className="pres-screen">
        <PresupuestosResponsivoStyles />
        <PageHeader icon="list" title="Pedidos del presupuesto" description="El presupuesto solicitado no está disponible." />
        <EmptyState
          icon="alert"
          title="Presupuesto no encontrado"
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
    <div className="pres-screen">
      <PresupuestosResponsivoStyles />
      <PageHeader
        icon="list"
        title="Presupuestos (Textil)"
        description="Administra presupuestos por lote, asigna responsable y fecha, y prepara pedidos hasta el estado Presupuesto."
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
            placeholder="Buscar por código, descripción, responsable o empresa…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar presupuestos"
          />
        </div>

        <span className="list-count">{filtered ? `${filtered.length} presupuesto(s)` : ''}</span>

        {canCreate ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ initial: null })}>
            <Icon name="plus" size={16} /> Nuevo presupuesto
          </button>
        ) : null}
      </div>

      {/* VISTA WEB: TABLA ORDENADA */}
      <div className="table-wrap pres-table-wrap pres-desktop-only">
        <table className="table pres-table" style={{ tableLayout: 'auto' }} aria-label="Presupuestos de la empresa">
          <thead>
            <tr>
              <th>Código</th>
              <th>Empresa / Lote</th>
              <th>Responsable</th>
              <th>Fecha</th>
              <th>Descripción</th>
              <th>Pedidos</th>
              <th>Totales por Moneda</th>
              <th>Estado</th>
              {hayAcciones ? <th style={{ textAlign: 'right' }}>Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={totalCols}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={totalCols}>
                  <EmptyState
                    icon="list"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay presupuestos'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda para encontrar presupuestos.'
                        : 'Cree el primer presupuesto de la empresa con el botón «Nuevo presupuesto».'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((pres) => {
                const empresa = pres.empresaId ? porId(data.proveedores, pres.empresaId) : null
                const estadoPres = evaluarEstadoPresupuesto(pres)
                const resp = normalizeResponsable(pres.responsable)
                return (
                  <tr key={pres.id}>
                    <td className="pres-td-nowrap">
                      <span className="chip">{pres.codigo}</span>
                    </td>
                    <td className="pres-td-strong pres-td-nowrap">{empresa ? empresa.nombre : 'General'}</td>
                    <td className="pres-td-resp">
                      <div className="pres-resp-stack">
                        <span className="pres-td-strong">{resp.nombre || '-'}</span>
                        <span className="badge badge-soft">{resp.tipo === 'usuario' ? 'Usuario' : 'Manual'}</span>
                      </div>
                    </td>
                    <td className="pres-td-nowrap">
                      <span className="cell-sub">{pres.fechaCreacion || '-'}</span>
                    </td>
                    <td className="pres-td-desc">
                      <span className="cell-sub">{pres.descripcion || '-'}</span>
                    </td>
                    <td className="pres-td-strong pres-td-nowrap">{(pres.pedidos || []).length}</td>
                    <td className="pres-td-nowrap">
                      <PricePills mapa={totalesPresupuestoMap(pres, data.relaciones)} monedas={data.monedas} />
                    </td>
                    <td className="pres-td-nowrap">
                      <EstadoBadge estado={estadoPres} />
                    </td>
                    {hayAcciones ? (
                      <td className="pres-td-actions">
                        <div className="pres-actions-group">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => setView({ mode: 'detalle', pres })}
                            title="Ver pedidos del presupuesto"
                          >
                            <Icon name="eye" size={14} /> Ver / Pedidos
                          </button>
                          {canEdit && estadoPres === 'Borrador' ? (
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setFormModal({ initial: pres })}>
                              <Icon name="pencil" size={14} /> Editar
                            </button>
                          ) : null}
                          {canDelete && estadoPres === 'Borrador' ? (
                            <button type="button" className="btn btn-sm btn-danger-soft" onClick={() => handleDelete(pres)}>
                              <Icon name="trash" size={14} /> Eliminar
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* VISTA CELULAR: CARDS COMPACTAS */}
      <div className="pres-mobile-only" aria-label="Presupuestos de la empresa">
        {!filtered ? (
          <TableLoading />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="list"
            title={filtersActive ? 'Sin resultados' : 'Aún no hay presupuestos'}
            description={
              filtersActive
                ? 'Ajuste la búsqueda para encontrar presupuestos.'
                : 'Cree el primer presupuesto de la empresa con el botón «Nuevo presupuesto».'
            }
          />
        ) : (
          filtered.map((pres) => {
            const empresa = pres.empresaId ? porId(data.proveedores, pres.empresaId) : null
            const estadoPres = evaluarEstadoPresupuesto(pres)
            const resp = normalizeResponsable(pres.responsable)
            return (
              <div key={pres.id} className="pres-mini-card">
                <div className="pres-mini-top">
                  <div className="pres-mini-code">
                    <span className="chip">{pres.codigo}</span>
                    <span className="badge badge-soft">{(pres.pedidos || []).length} ped.</span>
                  </div>
                  <EstadoBadge estado={estadoPres} />
                </div>

                <div className="pres-mini-title">
                  {empresa ? empresa.nombre : 'General'}
                  {pres.descripcion ? <span className="cell-sub"> · {pres.descripcion}</span> : null}
                </div>

                <div className="pres-mini-sub">
                  <span>
                    Resp: <strong>{resp.nombre || '-'}</strong>
                  </span>
                  <span className="badge badge-soft">{resp.tipo === 'usuario' ? 'Usuario' : 'Manual'}</span>
                  <span>· {pres.fechaCreacion || '-'}</span>
                </div>

                <div className="pres-mini-meta">
                  <PricePills mapa={totalesPresupuestoMap(pres, data.relaciones)} monedas={data.monedas} />
                </div>

                {hayAcciones ? (
                  <div className="pres-mini-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => setView({ mode: 'detalle', pres })}
                      title="Ver pedidos del presupuesto"
                    >
                      <Icon name="eye" size={14} /> Pedidos
                    </button>
                    {canEdit && estadoPres === 'Borrador' ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline btn-icon-sm"
                        onClick={() => setFormModal({ initial: pres })}
                        title="Editar"
                        aria-label={`Editar ${pres.codigo}`}
                      >
                        <Icon name="pencil" size={14} />
                      </button>
                    ) : null}
                    {canDelete && estadoPres === 'Borrador' ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-soft btn-icon-sm"
                        onClick={() => handleDelete(pres)}
                        title="Eliminar"
                        aria-label={`Eliminar ${pres.codigo}`}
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
        <PresupuestoFormModal
          initial={formModal.initial}
          proveedores={data?.proveedores || []}
          usuarios={data?.usuarios || []}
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

// ---------------------------------------------------------------------------
// MODAL DE CREACIÓN / EDICIÓN DEL PRESUPUESTO
// ---------------------------------------------------------------------------

function PresupuestoFormModal({ initial, proveedores, usuarios, actor, companyId, envId, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(initial)
  const [form, setForm] = useState(() => ({
    empresaId: initial?.empresaId != null && initial.empresaId !== '' ? String(initial.empresaId) : '',
    responsable: resolverResponsableInicial(initial, actor, usuarios),
    fechaCreacion: initial?.fechaCreacion || hoyISO(),
    descripcion: initial?.descripcion || '',
  }))
  const [codigo, setCodigo] = useState(initial?.codigo || '')
  const [calculando, setCalculando] = useState(!isEdit)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isEdit) return
    setForm((prev) => {
      if (prev.responsable?.tipo === 'usuario' && prev.responsable?.usuarioId) return prev
      const resolved = resolverResponsableInicial(null, actor, usuarios)
      if (!resolved.usuarioId && !resolved.nombre) return prev
      return { ...prev, responsable: resolved }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarios, isEdit])

  useEffect(() => {
    if (isEdit) return undefined
    let vivo = true
    const anio = Number(String(form.fechaCreacion || '').slice(0, 4)) || new Date().getFullYear()
    setCalculando(true)
    siguienteCodigoPresupuesto(envId, companyId, anio)
      .then((cod) => {
        if (vivo) {
          setCodigo(cod)
          setCalculando(false)
        }
      })
      .catch(() => {
        if (vivo) setCalculando(false)
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId, form.fechaCreacion, isEdit])

  const submit = async (e) => {
    e.preventDefault()
    const descripcion = form.descripcion.trim()
    const resp = normalizeResponsable(form.responsable)
    if (!resp.nombre.trim()) {
      setError('El responsable es obligatorio.')
      return
    }
    if (!form.fechaCreacion) {
      setError('La fecha de creación es obligatoria.')
      return
    }
    if (!descripcion) {
      setError('La descripción o referencia es obligatoria.')
      return
    }
    setSaving(true)
    try {
      if (isEdit) {
        const cambios = { responsable: resp, fechaCreacion: form.fechaCreacion, descripcion }
        const diferencias = diferenciasEntre(initial, cambios, ['responsable', 'fechaCreacion', 'descripcion'])
        await editarTextil(envId, TEXTIL_COLS.presupuestos, initial.id, cambios, {
          actor,
          companyId,
          registroLabel: initial.codigo || '',
          diferencias,
        })
        toast.success('Presupuesto actualizado.')
      } else {
        const doc = {
          codigo,
          empresaId: form.empresaId || null,
          responsable: resp,
          fechaCreacion: form.fechaCreacion,
          descripcion,
          estado: 'Borrador',
          pedidos: [],
        }
        await crearTextil(envId, TEXTIL_COLS.presupuestos, companyId, doc, {
          actor,
          companyId,
          registroLabel: codigo,
          responsable: doc.responsable,
        })
        toast.success(`Presupuesto ${codigo} creado.`)
      }
      onSaved()
    } catch (err) {
      setError(err.message || 'No se pudo guardar el presupuesto.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={isEdit ? `Editar presupuesto ${initial?.codigo || ''}` : 'Nuevo presupuesto'} onClose={onClose} size="lg">
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field
          label="Código de Presupuesto (autogenerado)"
          htmlFor="pres-codigo"
          hint={calculando ? 'Calculando código correlativo…' : 'Correlativo único por empresa y año (PRES-AAAA-NNN).'}
        >
          <input id="pres-codigo" className="input" type="text" value={calculando ? '…' : codigo} readOnly aria-readonly="true" />
        </Field>

        <Field label={`Empresa / Proveedor del Lote${isEdit ? ' (no editable)' : ''}`} htmlFor="pres-empresa">
          <select
            id="pres-empresa"
            className="select"
            value={form.empresaId}
            onChange={(e) => setForm({ ...form, empresaId: e.target.value })}
            disabled={isEdit}
          >
            <option value="">-- Lote General / Varios --</option>
            {proveedores.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.codigo} — {p.nombre}
              </option>
            ))}
          </select>
        </Field>

        <ResponsableField
          label="Responsable"
          required
          users={usuarios}
          value={form.responsable}
          onChange={(resp) => setForm({ ...form, responsable: resp })}
          idPrefix="pres-resp"
        />

        <Field label="Fecha de Creación" required htmlFor="pres-fecha">
          <input
            id="pres-fecha"
            className="input"
            type="date"
            value={form.fechaCreacion}
            onChange={(e) => setForm({ ...form, fechaCreacion: e.target.value })}
          />
        </Field>

        <Field label="Descripción o Referencia" required htmlFor="pres-desc" className="span-2">
          <input
            id="pres-desc"
            className="input"
            type="text"
            placeholder="Ej: Presupuesto de compra"
            value={form.descripcion}
            onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
            autoFocus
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
          <button type="submit" className="btn btn-primary" disabled={saving || calculando}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// SUBVISTA: PEDIDOS DEL PRESUPUESTO (constructor + pedidos guardados)
// ---------------------------------------------------------------------------

function PresupuestoDetalle({ pres, data, actor, companyId, envId, canEdit, canCreate, onVolver, onReload }) {
  const toast = useToast()
  const [borrador, setBorrador] = useState(null)
  const [selOpcion, setSelOpcion] = useState('')
  const [avanzarModal, setAvanzarModal] = useState(null)
  const [guardando, setGuardando] = useState(false)

  const { relaciones, proveedores, telas, monedas, colores, usuarios, variables, presupuestos } = data
  const estadoPres = evaluarEstadoPresupuesto(pres)
  const puedeAgregar = estadoPres === 'Borrador'
  const empresa = pres.empresaId ? porId(proveedores, pres.empresaId) : null
  const totalesPres = totalesPresupuestoMap(pres, relaciones)

  const iniciarConstructor = () => {
    if (evaluarEstadoPresupuesto(pres) !== 'Borrador') {
      toast.error('Solo se pueden agregar pedidos cuando el presupuesto está en estado Borrador.')
      return
    }
    setSelOpcion('')
    setBorrador({
      presupuestoId: pres.id,
      proveedorId: pres.empresaId || '',
      telaId: '',
      configuraciones: [],
    })
  }

  const cambiarProvTela = (proveedorId, telaId) => {
    setSelOpcion('')
    setBorrador((prev) => {
      if (!prev) return prev
      const base = { ...prev, proveedorId: proveedorId || '', telaId: telaId || '', configuraciones: [] }
      if (proveedorId && telaId) {
        const rel = obtenerRelacionPTV(relaciones, proveedorId, telaId)
        if (rel) {
          const opciones = obtenerOpcionesGenerales(rel, { monedas, monedaDefaultId: monedas[0]?.id ?? null })
          if (opciones.length === 1) {
            const op = opciones[0]
            const cfg = {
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
            base.configuraciones = [cfg]
          }
        }
      }
      return base
    })
  }

  const relBorrador =
    borrador && borrador.proveedorId && borrador.telaId
      ? obtenerRelacionPTV(relaciones, borrador.proveedorId, borrador.telaId)
      : null
  const opcionesGenerales = borrador
    ? relBorrador
      ? obtenerOpcionesGenerales(relBorrador, { monedas, monedaDefaultId: monedas[0]?.id ?? null })
      : []
    : []
  const restantes = opcionesGenerales.filter(
    (op) => !borrador.configuraciones.some((c) => String(c.clave) === String(op.clave))
  )
  const colsBorrador = relBorrador ? obtenerColumnasDinamicas(relBorrador, true).filter((c) => !esColPrecio(c)) : []
  const columnasBorrador = relBorrador ? normalizarInstancias(relBorrador.instanciasVariables || []) : []

  const agregarCfgBorrador = () => {
    if (!borrador || !relBorrador) return
    if (!selOpcion) {
      toast.error('Selecciona una opción de variable general.')
      return
    }
    if (borrador.configuraciones.some((c) => String(c.clave) === String(selOpcion))) {
      toast.error('Esta configuración general ya fue agregada.')
      return
    }
    const op = opcionesGenerales.find((o) => String(o.clave) === String(selOpcion))
    if (!op) return
    const nuevaCfg = {
      id: uidAleatorio('cfg'),
      clave: op.clave,
      etiqueta: op.etiqueta,
      precio: op.precio,
      monedaId: op.monedaId,
      unidadCobro: op.unidadCobro,
      valoresGenerales: op.valoresGenerales,
      permiteExcepcion: Boolean(relBorrador.permitirExcepcionPedido),
      rollos: [crearFilaRollo(relBorrador, op, nombreDeActor(actor))],
    }
    setBorrador((prev) => (prev ? { ...prev, configuraciones: [...prev.configuraciones, nuevaCfg] } : prev))
    setSelOpcion('')
  }

  const quitarCfgBorrador = (cfgId) => {
    setBorrador((prev) =>
      prev ? { ...prev, configuraciones: prev.configuraciones.filter((c) => String(c.id) !== String(cfgId)) } : prev
    )
  }

  const agregarRolloBorrador = (cfgId) => {
    setBorrador((prev) => {
      if (!prev) return prev
      const rel = obtenerRelacionPTV(relaciones, prev.proveedorId, prev.telaId)
      return {
        ...prev,
        configuraciones: prev.configuraciones.map((cfg) => {
          if (String(cfg.id) !== String(cfgId)) return cfg
          return { ...cfg, rollos: [...(cfg.rollos || []), crearFilaRollo(rel, cfg, nombreDeActor(actor))] }
        }),
      }
    })
  }

  const quitarRolloBorrador = (cfgId, rolId) => {
    setBorrador((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        configuraciones: prev.configuraciones.map((cfg) => {
          if (String(cfg.id) !== String(cfgId)) return cfg
          return { ...cfg, rollos: (cfg.rollos || []).filter((r) => String(r.id) !== String(rolId)) }
        }),
      }
    })
  }

  const actualizarBorradorCampo = (cfgId, rolId, key, valor, esDinamico, commitFinal = false) => {
    setBorrador((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        configuraciones: prev.configuraciones.map((cfg) => {
          if (String(cfg.id) !== String(cfgId)) return cfg
          return {
            ...cfg,
            rollos: (cfg.rollos || []).map((r) => {
              if (String(r.id) !== String(rolId)) return r
              return aplicarCampoRollo(r, key, valor, esDinamico, columnasBorrador, { commitFinal })
            }),
          }
        }),
      }
    })
  }

  const guardarPedidoBorrador = async () => {
    if (!borrador) return
    if (evaluarEstadoPresupuesto(pres) !== 'Borrador') {
      toast.error('Solo se pueden guardar pedidos cuando el presupuesto está en estado Borrador.')
      return
    }
    if (!borrador.proveedorId || !borrador.telaId) {
      toast.error('Selecciona Proveedor y Tipo de Tela.')
      return
    }
    if (!borrador.configuraciones.length) {
      toast.error('Agrega al menos una configuración general.')
      return
    }
    setGuardando(true)
    try {
      const codigo = await siguienteCodigoPedido(envId, companyId)
      const presClone = deepClone(pres)
      const resp = normalizeResponsable(presClone.responsable)
      const configsLimpias = normalizarCantidadesParaGuardar(deepClone(borrador.configuraciones))
      const pedido = {
        id: uidAleatorio('ped'),
        codigo,
        presupuestoId: presClone.id,
        origenCompra: 'extranjero',
        proveedorId: borrador.proveedorId,
        telaId: borrador.telaId,
        estado: 'Borrador',
        responsable: resp,
        fechaEstado: hoyISO(),
        configuraciones: configsLimpias,
        historial: [],
      }
      registrarHistorial(pedido, {
        de: null,
        a: 'Borrador',
        responsable: resp,
        observacion: `Creado en presupuesto ${presClone.codigo}.`,
        actor,
      })
      presClone.pedidos = [...(presClone.pedidos || []), pedido]
      await editarTextil(envId, TEXTIL_COLS.presupuestos, presClone.id, { pedidos: presClone.pedidos }, {
        actor,
        companyId,
        operacion: 'crear_pedido',
        registroLabel: `${presClone.codigo} — ${codigo}`,
      })
      toast.success(`Pedido ${codigo} guardado en borrador dentro del presupuesto ${presClone.codigo}.`)
      setBorrador(null)
      onReload()
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar el pedido.')
    } finally {
      setGuardando(false)
    }
  }

  const actualizarCampoRolloPedido = async (pedido, cfg, rol, key, valor, esDinamico) => {
    const editable = pedido.estado === 'Borrador' && evaluarEstadoPresupuesto(pres) === 'Borrador'
    if (!editable) return
    try {
      const rel = obtenerRelacionPTV(relaciones, pedido.proveedorId, pedido.telaId)
      const presClone = deepClone(pres)
      const ped = (presClone.pedidos || []).find((x) => String(x.id) === String(pedido.id))
      const cfgA = (ped?.configuraciones || []).find((c) => String(c.id) === String(cfg.id))
      const rolA = (cfgA?.rollos || []).find((r) => String(r.id) === String(rol.id))
      if (!ped || !cfgA || !rolA) return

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
        antes = String(normalizarEnteroCantidad(rolA.cantidad, 1))
        rolA.cantidad = normalizarEnteroCantidad(valor, 1)
        despues = String(rolA.cantidad)
      } else if (key === 'colorId') {
        etiquetaCampo = 'Color'
        antes = porId(colores, rolA.colorId)?.nombre || String(rolA.colorId ?? '(vacío)')
        rolA.colorId = valor || null
        despues = porId(colores, rolA.colorId)?.nombre || String(rolA.colorId ?? '(vacío)')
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
        return
      }

      if (String(antes) === String(despues)) return

      rolA.modificadoPor = nombreDeActor(actor)
      rolA.fechaModificacion = hoy

      registrarHistorial(ped, {
        de: ped.estado,
        a: ped.estado,
        responsable: ped.responsable,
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

      await editarTextil(envId, TEXTIL_COLS.presupuestos, presClone.id, { pedidos: presClone.pedidos }, {
        actor,
        companyId,
        operacion: 'editar',
        registroLabel: `${presClone.codigo} — ${ped.codigo}`,
      })
      onReload()
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar el cambio del rollo.')
    }
  }

  const agregarRolloPedido = async (pedido, cfg) => {
    const editable = pedido.estado === 'Borrador' && evaluarEstadoPresupuesto(pres) === 'Borrador'
    if (!editable) return
    try {
      const rel = obtenerRelacionPTV(relaciones, pedido.proveedorId, pedido.telaId)
      const presClone = deepClone(pres)
      const ped = (presClone.pedidos || []).find((x) => String(x.id) === String(pedido.id))
      const cfgA = (ped?.configuraciones || []).find((c) => String(c.id) === String(cfg.id))
      if (!ped || !cfgA) return
      const nuevo = crearFilaRollo(rel, cfgA, nombreDeActor(actor))
      cfgA.rollos = [...(cfgA.rollos || []), nuevo]
      registrarHistorial(ped, {
        de: ped.estado,
        a: ped.estado,
        responsable: ped.responsable,
        fecha: hoyISO(),
        observacion: `Agregada fila en ${cfgA.etiqueta} (Borrador).`,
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
      await editarTextil(envId, TEXTIL_COLS.presupuestos, presClone.id, { pedidos: presClone.pedidos }, {
        actor,
        companyId,
        operacion: 'editar',
        registroLabel: `${presClone.codigo} — ${ped.codigo}`,
      })
      onReload()
    } catch (err) {
      toast.error(err.message || 'No se pudo agregar la fila.')
    }
  }

  const quitarRolloPedido = async (pedido, cfg, rol) => {
    const editable = pedido.estado === 'Borrador' && evaluarEstadoPresupuesto(pres) === 'Borrador'
    if (!editable) return
    try {
      const presClone = deepClone(pres)
      const ped = (presClone.pedidos || []).find((x) => String(x.id) === String(pedido.id))
      const cfgA = (ped?.configuraciones || []).find((c) => String(c.id) === String(cfg.id))
      const rolA = (cfgA?.rollos || []).find((r) => String(r.id) === String(rol.id))
      if (!ped || !cfgA || !rolA) return
      cfgA.rollos = (cfgA.rollos || []).filter((r) => String(r.id) !== String(rol.id))
      registrarHistorial(ped, {
        de: ped.estado,
        a: ped.estado,
        responsable: ped.responsable,
        fecha: hoyISO(),
        observacion: `Quitada fila de ${cfgA.etiqueta} (Borrador).`,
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
      await editarTextil(envId, TEXTIL_COLS.presupuestos, presClone.id, { pedidos: presClone.pedidos }, {
        actor,
        companyId,
        operacion: 'editar',
        registroLabel: `${presClone.codigo} — ${ped.codigo}`,
      })
      onReload()
    } catch (err) {
      toast.error(err.message || 'No se pudo quitar la fila.')
    }
  }

  const cuerpoConstructor = !borrador
    ? null
    : !borrador.proveedorId || !borrador.telaId
    ? (
        <p className="cell-sub" style={{ marginTop: 10 }}>
          Seleccione <strong>Proveedor</strong> y <strong>Tipo de Tela</strong>.
        </p>
      )
    : !relBorrador
    ? (
    <div
      role="alert"
      style={{
        marginTop: 10,
        padding: '10px 12px',
        background: '#fef2f2',
        borderLeft: '4px solid #ef4444',
        color: '#991b1b',
        borderRadius: 6,
        fontSize: 13,
      }}
    >
      <Icon name="alert" size={14} /> No existe configuración en Prov + Tela + Variable para esta relación.
    </div>
  ) : (
    <>
      {restantes.length > 0 ? (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '12px 0', flexWrap: 'wrap' }}>
          <select
            className="select"
            style={{ flex: 1, minWidth: 220 }}
            value={selOpcion}
            onChange={(e) => setSelOpcion(e.target.value)}
            aria-label="Seleccionar variante o configuración general"
          >
            <option value="">-- Seleccionar variante / configuración general --</option>
            {restantes.map((op) => {
              const mon = porId(monedas, op.monedaId)
              return (
                <option key={op.clave} value={op.clave}>
                  {op.etiqueta} (Sugerido: {formatear5Decimales(op.precio)} {mon?.codigo || ''} / {op.unidadCobro})
                </option>
              )
            })}
          </select>
          <button type="button" className="btn btn-primary" onClick={agregarCfgBorrador}>
            <Icon name="plus" size={16} /> Agregar
          </button>
        </div>
      ) : null}

      {borrador.configuraciones.length === 0 ? (
        <p className="cell-sub">
          Seleccione una variable general arriba y presione <strong>+ Agregar</strong> para abrir su tabla.
        </p>
      ) : (
        <div className="textil-cards">
          {borrador.configuraciones.map((cfg) => (
            <TablaConfiguracion
              key={cfg.id}
              cfg={cfg}
              colsRender={colsBorrador}
              colores={colores}
              monedas={monedas}
              editable
              inmediato
              variables={variables}
              onCampo={(rol, key, valor, esDin, commitFinal) =>
                actualizarBorradorCampo(cfg.id, rol.id, key, valor, esDin, commitFinal)
              }
              onAgregarFila={() => agregarRolloBorrador(cfg.id)}
              onQuitarFila={(rol) => quitarRolloBorrador(cfg.id, rol.id)}
              onQuitarTabla={() => quitarCfgBorrador(cfg.id)}
            />
          ))}
        </div>
      )}

      <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-outline" onClick={() => setBorrador(null)} disabled={guardando}>
          <Icon name="x" size={16} /> Cancelar
        </button>
        <button type="button" className="btn btn-primary" onClick={guardarPedidoBorrador} disabled={guardando}>
          {guardando ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar en Borrador
        </button>
      </div>
    </>
  )

  return (
    <div>
      <div className="subview-breadcrumb">
        <button type="button" className="crumb-link" onClick={onVolver}>
          <Icon name="list" size={13} /> Presupuestos
        </button>
        <span className="crumb-sep">/</span>
        <span className="crumb-current">{pres.codigo}</span>
      </div>

      <PageHeader
        icon="list"
        title={`Pedidos del presupuesto ${pres.codigo}`}
        description={
          <>
            Empresa / Lote: <strong>{empresa ? empresa.nombre : 'General'}</strong> · Estado: <strong>{estadoPres}</strong> ·
            Totales: <PricePills mapa={totalesPres} monedas={monedas} />
          </>
        }
        actions={
          <>
            <button type="button" className="btn btn-outline" onClick={onVolver}>
              <Icon name="x" size={16} /> Volver
            </button>
            {puedeAgregar && canCreate ? (
              <button type="button" className="btn btn-primary" onClick={iniciarConstructor}>
                <Icon name="plus" size={16} /> Agregar Pedido
              </button>
            ) : null}
          </>
        }
      />

      {borrador ? (
        <div className="textil-card" style={{ borderLeft: '4px solid var(--primary)' }}>
          <h3>Nuevo Pedido en Presupuesto</h3>
          <div className="form-grid">
            <Field label="Proveedor" required htmlFor="ctor-prov">
              <select
                id="ctor-prov"
                className="select"
                value={borrador.proveedorId || ''}
                onChange={(e) => cambiarProvTela(e.target.value, borrador.telaId)}
              >
                <option value="">-- Proveedor --</option>
                {proveedores.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.codigo} — {p.nombre}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tipo de Tela" required htmlFor="ctor-tela">
              <select
                id="ctor-tela"
                className="select"
                value={borrador.telaId || ''}
                onChange={(e) => cambiarProvTela(borrador.proveedorId, e.target.value)}
              >
                <option value="">-- Tela --</option>
                {telas.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.codigo} — {t.nombre}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {cuerpoConstructor}
        </div>
      ) : null}

      {(pres.pedidos || []).length === 0 ? (
        <div className="textil-card">
          <EmptyState
            icon="boxes"
            title="No hay pedidos en este presupuesto"
            description={
              puedeAgregar && canCreate
                ? 'Use «Agregar Pedido» para construir el primer pedido (Prov + Tela + configuraciones generales).'
                : 'Los pedidos se crean cuando el presupuesto está en estado Borrador.'
            }
          />
        </div>
      ) : (
        <div className="textil-cards">
          {(pres.pedidos || []).map((ped) => {
            const relPed = obtenerRelacionPTV(relaciones, ped.proveedorId, ped.telaId)
            const colsPed = obtenerColumnasDinamicas(relPed, true).filter((c) => !esColPrecio(c))
            const editablePed = canEdit && ped.estado === 'Borrador' && estadoPres === 'Borrador'
            const prov = porId(proveedores, ped.proveedorId)
            const tela = porId(telas, ped.telaId)
            const totPed = totalesPedidoMap(ped, relaciones)
            return (
              <article className="textil-card" key={ped.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
                  <div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="chip">{ped.codigo}</span>
                      <EstadoBadge estado={ped.estado} />
                      <span className="cell-sub">
                        {prov?.nombre || '-'} / {tela?.nombre || '-'}
                      </span>
                    </div>
                    <div className="cell-sub" style={{ marginTop: 4 }}>
                      Responsable: <strong>{responsableNombre(ped.responsable)}</strong> · Fecha: <strong>{ped.fechaEstado || '-'}</strong> ·
                      Total: <PricePills mapa={totPed} monedas={monedas} />
                    </div>
                  </div>
                  {editablePed ? (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => setAvanzarModal({ pedido: ped })}>
                      <Icon name="send" size={14} /> Avanzar a Presupuesto &gt;
                    </button>
                  ) : (
                    <span className="badge badge-soft">Estado: {ped.estado} (gestionable en Pedido)</span>
                  )}
                </div>
                <div className="textil-cards">
                  {(ped.configuraciones || []).map((cfg) => (
                    <TablaConfiguracion
                      key={cfg.id}
                      cfg={cfg}
                      colsRender={colsPed}
                      colores={colores}
                      monedas={monedas}
                      editable={editablePed}
                      inmediato={false}
                      variables={variables}
                      onCampo={(rol, key, valor, esDin) => actualizarCampoRolloPedido(ped, cfg, rol, key, valor, esDin)}
                      onAgregarFila={() => agregarRolloPedido(ped, cfg)}
                      onQuitarFila={(rol) => quitarRolloPedido(ped, cfg, rol)}
                    />
                  ))}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {avanzarModal ? (
        <AvanzarPedidoModal
          pedido={avanzarModal.pedido}
          pres={pres}
          presupuestos={presupuestos}
          usuarios={usuarios}
          actor={actor}
          companyId={companyId}
          envId={envId}
          onClose={() => setAvanzarModal(null)}
          onDone={() => {
            setAvanzarModal(null)
            onReload()
          }}
        />
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// MODAL: AVANCE DE PEDIDO «BORRADOR → PRESUPUESTO»
// ---------------------------------------------------------------------------

function AvanzarPedidoModal({ pedido, pres, presupuestos, usuarios, actor, companyId, envId, onClose, onDone }) {
  const toast = useToast()
  const [responsable, setResponsable] = useState(normalizeResponsable(pedido.responsable))
  const [fecha, setFecha] = useState(hoyISO())
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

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
      const presClone = deepClone(pres)
      const ped = (presClone.pedidos || []).find((x) => String(x.id) === String(pedido.id))
      if (!ped) throw new Error('No se encontró el pedido dentro del presupuesto.')

      const anioFecha = Number(String(fecha).slice(0, 4)) || new Date().getFullYear()
      const codigoActual = String(presClone.codigo || '').trim()
      const duplicado = (presupuestos || []).some(
        (p) =>
          String(p.id) !== String(presClone.id) &&
          String(p.codigo || '').trim().toUpperCase() === codigoActual.toUpperCase()
      )
      let observacion = 'Avance de Borrador a Presupuesto.'
      if (!codigoActual || duplicado) {
        const nuevoCodigo = await siguienteCodigoPresupuesto(envId, companyId, anioFecha)
        const motivo = codigoActual
          ? `el código "${codigoActual}" ya existe en otro presupuesto`
          : 'el presupuesto no tenía un código asignado'
        presClone.codigo = nuevoCodigo
        observacion = `Avance de Borrador a Presupuesto. Código actualizado a ${nuevoCodigo} (${motivo}).`
        toast.warning(
          `Numeración correlativa: el código del presupuesto cambió de "${codigoActual || '(sin código)'}" a "${nuevoCodigo}" porque ${motivo}.`
        )
      }

      ped.estado = 'Presupuesto'
      ped.responsable = resp
      ped.fechaEstado = fecha.trim()
      registrarHistorial(ped, {
        de: 'Borrador',
        a: 'Presupuesto',
        responsable: resp,
        fecha: fecha.trim(),
        observacion,
        actor,
      })

      const estadoEval = evaluarEstadoPresupuesto(presClone)
      await editarTextil(
        envId,
        TEXTIL_COLS.presupuestos,
        presClone.id,
        { codigo: presClone.codigo, estado: estadoEval, pedidos: presClone.pedidos },
        { actor, companyId, operacion: 'avanzar', registroLabel: `${presClone.codigo} — ${ped.codigo}` }
      )
      toast.success(`Pedido ${ped.codigo} avanzado a Presupuesto.`)
      onDone()
    } catch (err) {
      setError(err.message || 'No se pudo avanzar el pedido.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open title={`Avanzar ${pedido.codigo} a Presupuesto`} onClose={onClose} size="lg">
      <form className="form-grid" onSubmit={submit} noValidate>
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
        <div className="span-2">
          <p className="field-hint">
            El pedido pasará de <strong>Borrador</strong> a <strong>Presupuesto</strong>; dejará de ser editable aquí y se
            gestiona en el módulo Pedido. Si el código del presupuesto estuviera vacío o duplicado se renumerará de forma
            correlativa (se avisará en una notificación).
          </p>
        </div>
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
            {saving ? <Spinner size={16} /> : <Icon name="send" size={16} />} Avanzar a Presupuesto
          </button>
        </div>
      </form>
    </Modal>
  )
}