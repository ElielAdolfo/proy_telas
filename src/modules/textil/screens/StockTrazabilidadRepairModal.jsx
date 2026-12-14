import { useEffect, useMemo, useState } from 'react'
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { getDbInstance } from '../../../config/firebase'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { actorFromSession } from '../../../shared/services/textilService'
import { listAll } from '../../../shared/services/firestoreService'

const COL_TRAZABILIDAD = 'inventario_trazabilidad'

function fechaCorta(value) {
  if (!value) return ''
  if (typeof value === 'string') return value.slice(0, 10)
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10)
  return ''
}

function nombreResponsable(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  return String(value.nombre || value.usuarioNombre || value.fullName || value.email || '')
}

function costoDesdeFuente({ item, recepcionItem, stockDoc }) {
  const directo = Number(item?.costoUnitario ?? item?.costoPorRollo)
  if (Number.isFinite(directo) && directo > 0) return directo
  const unitarioOrigen = Number(stockDoc?.costoBaseUnitario)
  if (Number.isFinite(unitarioOrigen) && unitarioOrigen > 0) return unitarioOrigen

  const cantidadRecibida = Number(recepcionItem?.cantidadRecibida || item?.cantidadRollos || 0)
  const totalRecepcion = Number(recepcionItem?.costoBaseItem)
  if (Number.isFinite(totalRecepcion) && totalRecepcion > 0 && cantidadRecibida > 0) {
    return totalRecepcion / cantidadRecibida
  }

  const totalOrigen = Number(stockDoc?.costoTelaBase)
  const cantidadOrigen = Number(stockDoc?.cantidadRollosOriginal) || Number(stockDoc?.cantidadRollos) || Number(item?.cantidadRollos) || 0
  if (Number.isFinite(totalOrigen) && totalOrigen > 0 && cantidadOrigen > 0) {
    return totalOrigen / cantidadOrigen
  }

  return ''
}

function prepararCandidato(traspaso, item, itemIndex, stockOrigen) {
  const recepcionItem = (traspaso.recepcion?.cerrados || []).find(
    (r) => Number(r.index) === Number(itemIndex)
  )
  const stockDoc = (stockOrigen || []).find(
    (r) => String(r.id) === String(item.origenStockId || '')
  )
  return {
    traspaso,
    item,
    itemIndex,
    recepcionItem,
    stockDoc,
    label: `${traspaso.codigo || traspaso.id} · ${traspaso.origenNombre || 'Origen'} → ${traspaso.destinoNombre || 'Sucursal'} · ${fechaCorta(traspaso.recepcion?.fecha) || 'sin fecha'}`,
  }
}

function datosCandidato(candidato) {
  if (!candidato) return { costo: '', fecha: '', responsable: '', monedaId: '' }
  const { traspaso, item, recepcionItem, stockDoc } = candidato
  const fecha =
    fechaCorta(traspaso.recepcion?.fecha) ||
    fechaCorta(item.fechaIngreso) ||
    fechaCorta(stockDoc?.fechaIngreso)
  const responsable =
    traspaso.recepcion?.usuarioNombre ||
    item.responsableIngreso ||
    nombreResponsable(stockDoc?.responsable)
  return {
    costo: costoDesdeFuente({ item, recepcionItem, stockDoc }),
    fecha,
    responsable,
    monedaId: item.monedaId || stockDoc?.monedaId || '',
  }
}

function construirPendientes(inventarios = []) {
  const pendientes = []
  for (const inv of inventarios) {
    const cerrados = Math.max(0, Number(inv.rollosCerrados) || 0)
    const trazasCerradas = (inv.rollosTrazabilidad || []).filter((r) => r.estado === 'CERRADO')
    const porSlot = new Map()

    // Las fichas creadas por versiones anteriores no tenían slotNumero.
    // Se les asigna un slot virtual estable por orden para no duplicarlas.
    for (const traza of trazasCerradas) {
      const slot = Number(traza.slotNumero)
      if (Number.isInteger(slot) && slot > 0 && slot <= cerrados && !porSlot.has(slot)) {
        porSlot.set(slot, traza)
      }
    }
    let cursorVirtual = 1
    for (const traza of trazasCerradas) {
      const slot = Number(traza.slotNumero)
      if (Number.isInteger(slot) && slot > 0 && slot <= cerrados) continue
      while (porSlot.has(cursorVirtual) && cursorVirtual <= cerrados) cursorVirtual += 1
      if (cursorVirtual <= cerrados) porSlot.set(cursorVirtual, traza)
      cursorVirtual += 1
    }

    for (let slot = 1; slot <= cerrados; slot += 1) {
      const traza = porSlot.get(slot) || null
      if (traza) {
        const incompleta =
          traza.costoBaseUnitario === null || traza.costoBaseUnitario === undefined ||
          Number(traza.costoBaseUnitario) <= 0 || !traza.fechaIngreso || !traza.responsableIngreso
        if (incompleta) {
          pendientes.push({
            key: `${inv.id}__existente__${traza.id}`,
            inventario: inv,
            existente: traza,
            slotNumero: slot,
            secuencia: traza.numeroRollo || `R-${String(slot).padStart(3, '0')}`,
          })
        }
      } else {
        pendientes.push({
          key: `${inv.id}__nuevo__slot_${slot}`,
          inventario: inv,
          existente: null,
          slotNumero: slot,
          secuencia: `R-${String(slot).padStart(3, '0')}`,
        })
      }
    }
  }
  return pendientes
}

export default function StockTrazabilidadRepairModal({
  envId,
  companyId,
  companyName = '',
  inventarios = [],
  stockOrigen = [],
  onClose,
  onSaved,
}) {
  const { user, profile } = useAuth()
  const [traspasos, setTraspasos] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [index, setIndex] = useState(0)
  const [sourceId, setSourceId] = useState('')
  const [costo, setCosto] = useState('')
  const [fecha, setFecha] = useState('')
  const [responsable, setResponsable] = useState('')
  const [error, setError] = useState('')
  const [guardados, setGuardados] = useState(0)
  const [omitidos, setOmitidos] = useState(0)

  const actor = useMemo(
    () => actorFromSession(user || profile || {}, { id: companyId, name: companyName }),
    [user, profile, companyId, companyName]
  )

  const pendientes = useMemo(() => construirPendientes(inventarios), [inventarios])
  const actual = pendientes[index] || null

  useEffect(() => {
    let activo = true
    setLoading(true)
    listAll(envId, 'traspasos')
      .then((docs) => {
        if (activo) {
          setTraspasos((docs || []).filter(
            (t) => String(t.companyId) === String(companyId) &&
              String(t.estado || '').toUpperCase() === 'RECIBIDO' && !t.deleted
          ))
        }
      })
      .catch((e) => {
        if (activo) setError(e?.message || 'No se pudieron analizar los traspasos.')
      })
      .finally(() => {
        if (activo) setLoading(false)
      })
    return () => { activo = false }
  }, [envId, companyId])

  const candidatos = useMemo(() => {
    if (!actual) return []
    const inv = actual.inventario
    const lista = []
    for (const traspaso of traspasos) {
      if (String(traspaso.destinoId) !== String(inv.branchId)) continue
      ;(traspaso.items || []).forEach((item, itemIndex) => {
        const coincide =
          String(item.proveedorId || '') === String(inv.proveedorId || '') &&
          String(item.telaId || '') === String(inv.telaId || '') &&
          String(item.colorId || '') === String(inv.colorId || '') &&
          item.tipo === 'ROLLO_CERRADO'
        if (coincide) lista.push(prepararCandidato(traspaso, item, itemIndex, stockOrigen))
      })
    }
    return lista.sort((a, b) =>
      String(b.traspaso.recepcion?.fecha || '').localeCompare(String(a.traspaso.recepcion?.fecha || ''))
    )
  }, [actual, traspasos, stockOrigen])

  useEffect(() => {
    if (!actual) {
      setSourceId('')
      setCosto('')
      setFecha('')
      setResponsable('')
      return
    }
    const source = actual.existente?.sourceTransferId
      ? candidatos.find((c) => String(c.traspaso.id) === String(actual.existente.sourceTransferId))
      : candidatos[0]
    setSourceId(source ? `${source.traspaso.id}::${source.itemIndex}` : '')
    const fromSource = datosCandidato(source)
    setCosto(actual.existente?.costoBaseUnitario ?? fromSource.costo ?? '')
    setFecha(actual.existente?.fechaIngreso || fromSource.fecha || '')
    setResponsable(actual.existente?.responsableIngreso || fromSource.responsable || '')
    setError('')
  }, [actual, candidatos])

  const candidatoSeleccionado = candidatos.find(
    (c) => `${c.traspaso.id}::${c.itemIndex}` === sourceId
  ) || null

  const seleccionarFuente = (value) => {
    setSourceId(value)
    const candidate = candidatos.find((c) => `${c.traspaso.id}::${c.itemIndex}` === value)
    const datos = datosCandidato(candidate)
    setCosto(datos.costo === '' ? '' : String(datos.costo))
    setFecha(datos.fecha)
    setResponsable(datos.responsable)
  }

  const avanzar = () => {
    setIndex((prev) => Math.min(prev + 1, pendientes.length))
    setError('')
  }

  const guardarActual = async () => {
    if (!actual) return
    const costoNumero = Number(costo)
    if (costo === '' || !Number.isFinite(costoNumero) || costoNumero < 0) {
      setError('Ingrese el costo de compra por rollo. Si no lo conoce, déjelo pendiente y continúe con el siguiente.')
      return
    }
    if (!fecha) {
      setError('Seleccione la fecha de ingreso o recepción.')
      return
    }
    if (!responsable.trim()) {
      setError('Indique quién recibió el rollo. Si el dato no existe, puede dejarlo pendiente.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const inv = actual.inventario
      const candidate = candidatoSeleccionado
      const existing = actual.existente
      const trazaId = existing?.id ||
        `${inv.id}__manual__slot_${actual.slotNumero}`
      const ref = doc(getDbInstance(envId), `environments/${envId}/${COL_TRAZABILIDAD}`, trazaId)
      const payload = {
        id: trazaId,
        companyId,
        branchId: inv.branchId,
        branchNombre: inv.branchNombre || '',
        inventarioId: inv.id,
        proveedorId: inv.proveedorId || '',
        proveedorNombre: inv.proveedorNombre || '',
        telaId: inv.telaId || '',
        telaNombre: inv.telaNombre || '',
        colorId: inv.colorId || '',
        colorNombre: inv.colorNombre || '',
        numeroRollo: existing?.numeroRollo || actual.secuencia,
        slotNumero: actual.slotNumero,
        metrajePorRollo: Number(candidate?.item?.metrajePorRollo || inv.metrajeEstandar) || 0,
        costoBaseUnitario: costoNumero,
        fechaIngreso: fecha,
        responsableIngreso: responsable.trim(),
        responsableIngresoUsuarioId: candidate?.traspaso?.recepcion?.usuarioId || null,
        monedaId: candidate?.item?.monedaId || candidate?.stockDoc?.monedaId || existing?.monedaId || null,
        sourceTransferId: candidate?.traspaso?.id || existing?.sourceTransferId || null,
        sourceTransferCode: candidate?.traspaso?.codigo || existing?.sourceTransferCode || '',
        sourceItemIndex: candidate?.itemIndex ?? existing?.sourceItemIndex ?? null,
        sourceStockId: candidate?.item?.origenStockId || existing?.sourceStockId || null,
        origen: candidate?.item?.esIngresoDirecto ? 'ENTRADA_DIRECTA' : (candidate ? 'TRASPASO' : (existing?.origen || 'CORRECCION_MANUAL')),
        estado: 'CERRADO',
        actorUid: existing?.actorUid || actor.usuarioId || '',
        actorNombre: existing?.actorNombre || actor.usuarioNombre || '',
        updatedAt: serverTimestamp(),
        reparadoAt: serverTimestamp(),
        reparadoPorUid: actor.usuarioId || '',
        reparadoPorNombre: actor.usuarioNombre || '',
      }
      if (!existing) payload.createdAt = serverTimestamp()

      await runTransaction(getDbInstance(envId), async (tx) => {
        const snap = await tx.get(ref)
        if (existing && !snap.exists()) {
          throw new Error('El registro que iba a corregir ya no existe. Cierre y vuelva a abrir la herramienta.')
        }
        if (!existing && snap.exists()) {
          throw new Error('Este rollo ya fue registrado por otra operación. Actualice Stock actual antes de continuar.')
        }
        tx.set(ref, payload, { merge: Boolean(existing) })
      })

      setGuardados((n) => n + 1)
      avanzar()
    } catch (e) {
      setError(e?.message || 'No se pudo guardar la trazabilidad de este rollo.')
    } finally {
      setSaving(false)
    }
  }

  const total = pendientes.length
  const terminado = !loading && index >= total
  const cerrarModal = async () => {
    if (guardados > 0 && onSaved) await onSaved()
    onClose?.()
  }

  return (
    <div style={styles.backdrop} role="presentation">
      <section style={styles.modal} role="dialog" aria-modal="true" aria-labelledby="stock-traza-title">
        <header style={styles.header}>
          <div>
            <h2 id="stock-traza-title" style={styles.title}>Revisión manual de stock</h2>
            <p style={styles.subtitle}>Se revisa un rollo por vez. No se suman ni descuentan cantidades del inventario.</p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={cerrarModal} disabled={saving}>Cerrar</button>
        </header>

        {loading ? (
          <div style={styles.notice}>Analizando inventarios y traspasos recibidos…</div>
        ) : terminado ? (
          <div style={styles.done}>
            <strong>Terminó esta ronda de revisión.</strong>
            <p>Guardados: {guardados}. Dejados pendientes: {omitidos}. Los pendientes seguirán disponibles cuando vuelva a abrir esta herramienta. No se modificaron las cantidades de stock.</p>
            <button type="button" className="btn btn-primary" onClick={cerrarModal}>Finalizar</button>
          </div>
        ) : actual ? (
          <>
            <div style={styles.progressRow}>
              <strong>Rollo {index + 1} de {total}</strong>
              <span>{guardados} guardado(s) en esta sesión</span>
            </div>
            <div style={styles.progress}><div style={{ ...styles.progressFill, width: `${Math.min(100, ((index + 1) / total) * 100)}%` }} /></div>

            <div style={styles.product}>
              <strong>{actual.inventario.proveedorNombre || 'Proveedor'} · {actual.inventario.telaNombre || 'Tela'}</strong>
              <span>{actual.inventario.colorNombre || 'Color'} · {actual.inventario.branchNombre || 'Sucursal'}</span>
              <span><b>Identificador:</b> {actual.secuencia}</span>
              {actual.existente ? <small>Este registro ya existía, pero tenía datos incompletos.</small> : <small>Rollo sin ficha individual; se creará solo la ficha de trazabilidad.</small>}
            </div>

            <label style={styles.label}>Traspaso / entrada de origen (si se identifica)</label>
            <select style={styles.input} value={sourceId} onChange={(e) => seleccionarFuente(e.target.value)}>
              <option value="">No encuentro el traspaso / ingresar manualmente</option>
              {candidatos.map((c) => (
                <option key={`${c.traspaso.id}::${c.itemIndex}`} value={`${c.traspaso.id}::${c.itemIndex}`}>{c.label}</option>
              ))}
            </select>

            {candidatoSeleccionado ? (
              <div style={styles.sourceInfo}>
                <span>Origen: {candidatoSeleccionado.traspaso.origenNombre || '—'}</span>
                <span>Recepción: {fechaCorta(candidatoSeleccionado.traspaso.recepcion?.fecha) || 'Sin fecha'}</span>
                <span>Recibió: {candidatoSeleccionado.traspaso.recepcion?.usuarioNombre || 'Sin responsable registrado'}</span>
                <span>El costo sugerido se obtiene del traspaso o del registro original de entrada directa, cuando existe.</span>
              </div>
            ) : null}

            <div style={styles.grid}>
              <div>
                <label style={styles.label}>Costo base de compra por rollo (Bs / moneda de compra)</label>
                <input style={styles.input} type="number" min="0" step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} placeholder="Ej. 353.00" />
              </div>
              <div>
                <label style={styles.label}>Fecha de ingreso / recepción</label>
                <input style={styles.input} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={styles.label}>Responsable que aceptó el ingreso</label>
                <input style={styles.input} type="text" value={responsable} onChange={(e) => setResponsable(e.target.value)} placeholder="Nombre de quien recibió físicamente el rollo" />
              </div>
            </div>

            {error ? <div style={styles.error}>{error}</div> : null}
            <div style={styles.footer}>
              <button type="button" className="btn btn-outline" onClick={() => { setOmitidos((n) => n + 1); avanzar() }} disabled={saving}>Dejar pendiente y seguir</button>
              <button type="button" className="btn btn-primary" onClick={guardarActual} disabled={saving}>{saving ? 'Guardando…' : 'Guardar este rollo y continuar'}</button>
            </div>
          </>
        ) : null}
      </section>
    </div>
  )
}

const styles = {
  backdrop: { position: 'fixed', inset: 0, zIndex: 1500, background: 'rgba(15,23,42,.58)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modal: { width: 'min(680px, 100%)', maxHeight: '92vh', overflowY: 'auto', background: 'var(--surface, #fff)', color: 'var(--text, #0f172a)', borderRadius: 14, padding: 20, boxShadow: '0 24px 80px rgba(0,0,0,.25)' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 18 },
  title: { margin: 0, fontSize: 18 },
  subtitle: { margin: '5px 0 0', color: 'var(--text-muted, #64748b)', fontSize: 13 },
  notice: { padding: 24, textAlign: 'center' },
  done: { padding: 20, background: 'var(--surface-subtle, #f8fafc)', borderRadius: 10, display: 'grid', gap: 12 },
  progressRow: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, marginBottom: 7 },
  progress: { height: 6, background: 'var(--border, #e2e8f0)', borderRadius: 99, overflow: 'hidden', marginBottom: 16 },
  progressFill: { height: '100%', background: 'var(--primary, #059669)', transition: 'width .2s' },
  product: { display: 'grid', gap: 4, padding: 12, border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, marginBottom: 16, fontSize: 13 },
  label: { display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--text-muted, #475569)' },
  input: { width: '100%', minHeight: 40, border: '1px solid var(--border, #cbd5e1)', borderRadius: 8, padding: '8px 10px', background: 'var(--surface, #fff)', color: 'var(--text, #0f172a)', boxSizing: 'border-box' },
  sourceInfo: { display: 'grid', gap: 4, padding: 10, marginTop: 8, marginBottom: 14, background: 'var(--surface-subtle, #f8fafc)', borderRadius: 8, fontSize: 12, color: 'var(--text-muted, #475569)' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 },
  error: { marginTop: 14, padding: 10, borderRadius: 8, color: '#b91c1c', background: '#fef2f2', fontSize: 13 },
  footer: { display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 18, flexWrap: 'wrap' },
}
