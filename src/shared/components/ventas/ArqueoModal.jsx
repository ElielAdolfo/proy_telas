// ============================================================================
// <ArqueoModal /> — COMPONENTE COMPARTIDO DE ARQUEO (apertura/cierre)
// ============================================================================
// Usado por: Bóveda, Jornada Diaria (apertura/cierre) y Cajas Individuales
// (apertura/cierre). Implementa EXACTAMENTE la prioridad de conteo definida:
//
//   1. PRIORIDAD POR CORTES (efectivo boliviano):
//        Billetes: 200 · 100 · 50 · 20 · 10 Bs
//        Monedas : 5 · 2 · 1 · 0.50 · 0.20 · 0.10 Bs
//      Calcula automáticamente cantidad × denominación y suma el total.
//
//   2. SWITCH "Ingresar monto total directamente": pestaña alternativa donde
//      el usuario escribe el total global del efectivo sin desglosar cortes.
//
//   3. MÚLTIPLES QRs / BANCOS (dinámico): filas "+ Agregar cuenta QR/Banco"
//      con nombre y monto (Zaz, Yape, BNB, Banco Unión, etc.).
//
// Propiedades:
//   open, onClose, modo ('apertura'|'cierre'), titulo, descripcion,
//   inicial (arqueo previo para precargar), cuentasSugeridas (para QRs),
//   teoricoBs (referencia para cierre), submitText, onSubmit(arqueo normalizado)
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../Modal'
import { Icon } from '../Icon'
import { Field } from '../Common'
import { Spinner } from '../Spinner'
import {
  DENOMINACIONES_BILLETES,
  DENOMINACIONES_MONEDAS,
  calcularEfectivoTotal,
  calcularTotalCuentas,
  cortesVacios,
  nuevaCuentaId,
  formatBs,
  normalizarArqueo,
} from '../../services/ventas/arqueo'

function cantidadDesdeArqueo(arqueo, key) {
  return Number(arqueo?.cortes?.[key]) || 0
}

export function ArqueoModal({
  open,
  onClose,
  modo = 'apertura', // 'apertura' | 'cierre' | 'edicion'
  titulo,
  descripcion,
  inicial = null,
  cuentasSugeridas, // SIN default []: un array literal crearía una identidad nueva en cada render y provocaría un bucle infinito en el efecto de reset
  teoricoBs = null,
  submitText,
  onSubmit,
}) {
  // Identidad estable de las cuentas sugeridas (evita reinicios del formulario)
  const cuentasSugeridasEstables = useMemo(() => cuentasSugeridas || [], [cuentasSugeridas])
  const [tab, setTab] = useState('cortes') // 'cortes' | 'total'
  const [cortes, setCortes] = useState(cortesVacios())
  const [totalDirecto, setTotalDirecto] = useState('')
  const [cuentas, setCuentas] = useState([])
  const [aplicadoMixto, setAplicadoMixto] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      setAplicadoMixto(false)
      return
    }
    const modoIni = inicial?.modo === 'total' ? 'total' : 'cortes'
    setTab(modoIni)
    setCortes({ ...cortesVacios(), ...(inicial?.cortes || {}) })
    setTotalDirecto(modoIni === 'total' ? String(inicial?.efectivoTotal ?? '') : '')
    const sug = (inicial?.cuentas && inicial.cuentas.length > 0 ? inicial.cuentas : cuentasSugeridasEstables) || []
    setCuentas(sug.map((c) => ({ id: c.id || nuevaCuentaId(), nombre: c.nombre || '', tipo: c.tipo || 'qr', monto: Number(c.monto) || 0 })))
    setAplicadoMixto(false)
    setError('')
  }, [open, inicial, cuentasSugeridasEstables])

  useEffect(() => {
    if (!open || tab !== 'cortes' || !inicial?._mixtoCortes || aplicadoMixto) return
    setCortes({ ...cortesVacios(), ...(inicial._mixtoCortes.cortes || {}) })
    setCuentas(
      (inicial._mixtoCortes.cuentas || []).map((c) => ({
        id: c.id || nuevaCuentaId(),
        nombre: c.nombre || '',
        tipo: c.tipo || 'qr',
        monto: Number(c.monto) || 0, 
      }))
    )
    setAplicadoMixto(true)
  }, [open, tab, inicial, aplicadoMixto]) 

  const efectivoTotal = useMemo(() => {
    if (tab === 'total') return Number(totalDirecto) || 0
    return calcularEfectivoTotal({ modo: 'cortes', cortes })
  }, [tab, totalDirecto, cortes])

  const totalCuentas = useMemo(() => calcularTotalCuentas({ cuentas }), [cuentas])
  const totalGeneral = Number((efectivoTotal + totalCuentas).toFixed(2))

  const setCantidad = (key, value) => {
    const v = String(value).replace(/[^\d]/g, '')
    setCortes((prev) => ({ ...prev, [key]: v === '' ? 0 : Number(v) }))
  }

  const agregarCuenta = () => setCuentas((prev) => [...prev, { id: nuevaCuentaId(), nombre: '', tipo: 'qr', monto: 0 }])
  const quitarCuenta = (id) => setCuentas((prev) => prev.filter((c) => c.id !== id))
  const editarCuenta = (id, campo, valor) =>
    setCuentas((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c
        if (campo === 'monto') return { ...c, monto: valor === '' ? 0 : Number(String(valor).replace(/[^\d.]/g, '')) || 0 }
        return { ...c, [campo]: valor }
      })
    )
  
    const limpiarTodo = () => {
    setCortes(cortesVacios())
    setTotalDirecto('')
    setCuentas([])
    setAplicadoMixto(true)
    setError('')
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const arqueo = normalizarArqueo({
      modo: tab === 'total' ? 'total' : 'cortes',
      cortes,
      efectivoTotal: tab === 'total' ? Number(totalDirecto) || 0 : efectivoTotal,
      cuentas,
    })
    const cuentasValidas = cuentas.filter((c) => String(c.nombre).trim() !== '')
    for (const c of cuentasValidas) {
      if (!(Number(c.monto) >= 0)) {
        setError(`La cuenta "${c.nombre}" tiene un monto inválido.`)
        return
      }
    }
    setSaving(true)
    try {
      await onSubmit({ ...arqueo, cuentas: cuentasValidas.map((c, i) => ({ ...c, id: c.id || `cuenta_${i + 1}` })) })
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el arqueo.')
    } finally {
      setSaving(false)
    }
  }

  const detalleTeorico =
    modo === 'cierre' && teoricoBs !== null ? (
      <div className="alert alert-info arqueo-teorico">
        <Icon name="info" size={15} />
        <span>
          Monto teórico esperado al cierre (apertura + ventas − anuladas): <strong>{formatBs(teoricoBs)} Bs</strong>. El sistema
          calculará automáticamente si el conteo está <strong>cuadrado</strong>, tiene <strong>sobrante</strong> o <strong>faltante</strong>.
        </span>
      </div>
    ) : null

  return (
    <Modal open={open} onClose={onClose} title={titulo || (modo === 'cierre' ? 'Arqueo de cierre' : 'Arqueo de apertura')} size="lg">
      <form onSubmit={submit} className="arqueo-modal" noValidate>
        {descripcion ? <p className="arqueo-desc">{descripcion}</p> : null}
        {detalleTeorico}

        {/* Pestañas: prioridad por cortes vs. monto total directo */}
        <div className="arqueo-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'cortes'} className={`arqueo-tab ${tab === 'cortes' ? 'active' : ''}`} onClick={() => setTab('cortes')}>
            <Icon name="coins" size={15} /> Conteo por cortes
          </button>
          <button type="button" role="tab" aria-selected={tab === 'total'} className={`arqueo-tab ${tab === 'total' ? 'active' : ''}`} onClick={() => setTab('total')}>
            <Icon name="pencil" size={15} /> Ingresar monto total directamente
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={limpiarTodo} style={{ marginLeft: 'auto' }}>
            <Icon name="trash" size={14} /> Limpiar
          </button>
        </div>

        {tab === 'cortes' ? (
          <>
            <div className="arqueo-grupo-titulo">Billetes</div>
            <div className="arqueo-grid">
              {DENOMINACIONES_BILLETES.map((d) => (
                <div key={d.key} className="arqueo-item">
                  <span className="arqueo-denom">{d.etiqueta}</span>
                  <input
                    className="input arqueo-input"
                    inputMode="numeric"
                    placeholder="0"
                    value={cantidadDesdeArqueo({ cortes }, d.key) || ''}
                    onChange={(e) => setCantidad(d.key, e.target.value)}
                    aria-label={`Cantidad de billetes de ${d.etiqueta}`}
                  />
                  <span className="arqueo-subtotal">{formatBs((Number(cortes[d.key]) || 0) * d.valor)}</span>
                </div>
              ))}
            </div>
            <div className="arqueo-grupo-titulo">Monedas</div>
            <div className="arqueo-grid">
              {DENOMINACIONES_MONEDAS.map((d) => (
                <div key={d.key} className="arqueo-item">
                  <span className="arqueo-denom">{d.etiqueta}</span>
                  <input
                    className="input arqueo-input"
                    inputMode="numeric"
                    placeholder="0"
                    value={Number(cortes[d.key]) || ''}
                    onChange={(e) => setCantidad(d.key, e.target.value)}
                    aria-label={`Cantidad de monedas de ${d.etiqueta}`}
                  />
                  <span className="arqueo-subtotal">{formatBs((Number(cortes[d.key]) || 0) * d.valor)}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <Field label="Monto total del efectivo (Bs)" required>
            <input
              className="input"
              inputMode="decimal"
              placeholder="Ej: 1250.00"
              value={totalDirecto}
              onChange={(e) => setTotalDirecto(e.target.value.replace(/[^\d.]/g, ''))}
              autoFocus
            />
          </Field>
        )}

        {/* Cuentas QR / bancos (dinámicas) */}
        <div className="arqueo-grupo-titulo arqueo-grupo-cuentas">
          Cuentas QR / Bancos
          <button type="button" className="btn btn-sm btn-outline" onClick={agregarCuenta}>
            <Icon name="plus" size={14} /> Agregar cuenta QR/Banco
          </button>
        </div>
        {cuentas.length === 0 ? (
          <p className="arqueo-sin-cuentas">Sin cuentas QR/banco registradas. Puede agregarlas con el botón de arriba.</p>
        ) : (
          <div className="arqueo-cuentas">
            {cuentas.map((c) => (
              <div key={c.id} className="arqueo-cuenta-fila">
                <input
                  className="input"
                  placeholder="Ej: Zaz, Yape, BNB, Banco Unión…"
                  value={c.nombre}
                  onChange={(e) => editarCuenta(c.id, 'nombre', e.target.value)}
                  aria-label="Nombre de la cuenta"
                />
                <select className="select" value={c.tipo} onChange={(e) => editarCuenta(c.id, 'tipo', e.target.value)} aria-label="Tipo de cuenta">
                  <option value="qr">QR</option>
                  <option value="banco">Banco</option>
                </select>
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={c.monto || ''}
                  onChange={(e) => editarCuenta(c.id, 'monto', e.target.value)}
                  aria-label="Monto de la cuenta"
                />
                <button type="button" className="icon-btn" onClick={() => quitarCuenta(c.id)} aria-label="Quitar cuenta">
                  <Icon name="trash" size={15} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Resumen en vivo */}
        <div className="arqueo-resumen">
          <div>
            <span>Efectivo</span>
            <strong>{formatBs(efectivoTotal)} Bs</strong>
          </div>
          <div>
            <span>QR / Bancos</span>
            <strong>{formatBs(totalCuentas)} Bs</strong>
          </div>
          <div className="arqueo-resumen-total">
            <span>TOTAL</span>
            <strong>{formatBs(totalGeneral)} Bs</strong>
          </div>
        </div>

        {error ? (
          <div className="alert alert-error">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

        <div className="modal-footer">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} {submitText || (modo === 'cierre' ? 'Confirmar cierre' : 'Confirmar apertura')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
