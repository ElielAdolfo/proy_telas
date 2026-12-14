// ============================================================================
// <AbrirRolloModal /> — LISTA DE ROLLOS CERRADOS + AVISO SI YA HAY UNO ABIERTO
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../Modal'
import { Icon } from '../Icon'
import { Field } from '../Common'
import { Spinner } from '../Spinner'
import { useToast } from '../../contexts/ToastContext'
import {
  abrirRollo,
  cerrarRolloSinVentas,
  metrosDisponiblesDe,
} from '../../services/ventas/inventarioService'
import { formatMetros } from '../../services/ventas/arqueo'

function redondearArriba2(valor) {
  const n = Number(valor)
  if (!Number.isFinite(n) || n <= 0) return 0
  const escalado = Number((n * 100).toFixed(7))
  return Math.ceil(escalado) / 100
}

export function AbrirRolloModal({
  open,
  onClose,
  envId,
  modo = 'abrir', // 'abrir' | 'cerrar'
  producto,
  actor,
  onDone,
}) {
  const toast = useToast()
  const esApertura = modo === 'abrir'

  const rollosAbiertosActuales = useMemo(() => {
    const desdeInv = Array.isArray(producto?.rollosAbiertos)
      ? producto.rollosAbiertos.filter((r) => {
          const est = String(r?.estado || '').toUpperCase()
          return est === 'ABIERTO' || (!est && metrosDisponiblesDe(r) > 0)
        })
      : []

    if (desdeInv.length > 0) return desdeInv

    const desdeStock = Array.isArray(producto?.rollosAbiertosStock)
      ? producto.rollosAbiertosStock
      : []
    return desdeStock.map((s, i) => ({
      id: s.id || `abierto_stk_${i + 1}`,
      origenNumeroRollo: s.numeroRollo || s.etiqueta || `Rollo abierto #${i + 1}`,
      metrajeInicial: redondearArriba2(s.metrajeActual ?? s.metrajePorRollo ?? s.metraje),
      metrosVendidos: 0,
      estado: 'ABIERTO',
    }))
  }, [producto])

  const tieneRolloAbierto = rollosAbiertosActuales.length > 0

  const idsYaAbiertos = useMemo(() => {
    const setIds = new Set()
    for (const ra of rollosAbiertosActuales) {
      if (ra?.origenStockId) setIds.add(String(ra.origenStockId))
    }
    return setIds
  }, [rollosAbiertosActuales])

  const listaRollosCerrados = useMemo(() => {
    const rawList = Array.isArray(producto?.rollosCerrados) ? producto.rollosCerrados : []
    const limpios = rawList.filter((r) => {
      if (!r || r.esRolloAbierto || r.rolloAbierto) return false
      if (r.stockDocId && idsYaAbiertos.has(String(r.stockDocId))) return false
      return true
    })

    if (limpios.length > 0) {
      return limpios.map((r) => ({
        ...r,
        metraje: Number(r.metraje) > 0 ? redondearArriba2(r.metraje) : 0,
      }))
    }

    const topeCerrados =
      producto?.rollosCerradosCount != null && Number.isFinite(Number(producto.rollosCerradosCount))
        ? Math.max(0, Number(producto.rollosCerradosCount))
        : typeof producto?.rollosCerrados === 'number'
          ? Math.max(0, Number(producto.rollosCerrados))
          : 0

    const metBase = redondearArriba2(producto?.metraje)
    return Array.from({ length: topeCerrados }, (_, i) => ({
      id: `${producto?.inventarioDocId || 'inv'}__cerrado_${i + 1}`,
      stockDocId: producto?.origenStockId || null,
      indice: i + 1,
      etiqueta: `Rollo cerrado #${i + 1}`,
      referencia: producto?.proveedorNombre || '',
      numeroRollo: `Rollo #${i + 1}`,
      metraje: metBase,
    }))
  }, [producto, idsYaAbiertos])

  const [selectedRolloId, setSelectedRolloId] = useState('')
  const [metraje, setMetraje] = useState('')
  const [confirmarExtraAbierto, setConfirmarExtraAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const rolloElegido = useMemo(() => {
    if (!listaRollosCerrados.length) return null
    return (
      listaRollosCerrados.find((r) => String(r.id) === String(selectedRolloId)) ||
      listaRollosCerrados[0]
    )
  }, [listaRollosCerrados, selectedRolloId])

  useEffect(() => {
    if (!open) return
    setError('')
    setMotivo('')
    setConfirmarExtraAbierto(false)
    if (esApertura) {
      const primero = listaRollosCerrados[0] || null
      setSelectedRolloId(primero ? String(primero.id) : '')
      const metInicial = primero?.metraje ?? producto?.metraje ?? ''
      setMetraje(
        metInicial !== '' && metInicial !== null && Number(metInicial) > 0
          ? String(redondearArriba2(metInicial))
          : ''
      )
    }
  }, [open, esApertura, listaRollosCerrados, producto])

  const seleccionarEnLista = (rollo) => {
    setSelectedRolloId(String(rollo.id))
    setError('')
    setConfirmarExtraAbierto(false)
    if (Number(rollo.metraje) > 0) {
      setMetraje(String(redondearArriba2(rollo.metraje)))
    }
  }

  const metrosRollo = esApertura
    ? redondearArriba2(
        Number(metraje) || Number(rolloElegido?.metraje) || Number(producto?.metraje) || 0
      )
    : redondearArriba2(
        metrosDisponiblesDe({
          metrajeInicial: producto?.metrajeInicial,
          metrosVendidos: producto?.metrosVendidos,
        })
      )

  const submit = async (e) => {
    e.preventDefault()
    setError('')

    if (esApertura) {
      if (!rolloElegido && listaRollosCerrados.length > 0) {
        setError('Seleccione un rollo cerrado de la lista para abrir.')
        return
      }
      const m = redondearArriba2(
        Number(metraje) > 0
          ? Number(metraje)
          : Number(rolloElegido?.metraje) || Number(producto?.metraje) || 0
      )
      if (m <= 0) {
        setError('El metraje del rollo es obligatorio (mayor a 0 metros).')
        return
      }

      if (tieneRolloAbierto && !confirmarExtraAbierto) {
        setError(
          'Ya existe al menos un rollo abierto para este producto. Marque la confirmación de apertura adicional para continuar.'
        )
        return
      }

      setSaving(true)
      try {
        await abrirRollo(envId, {
          ...producto,
          metraje: m,
          origenStockId: rolloElegido?.stockDocId ?? producto?.origenStockId ?? null,
          origenNumeroRollo:
            rolloElegido?.numeroRollo ||
            rolloElegido?.etiqueta ||
            producto?.origenNumeroRollo ||
            '',
          costoFinalPorRollo:
            rolloElegido?.costoBase ?? producto?.costoFinalPorRollo ?? 0,
          motivo: motivo.trim() || 'Apertura de rollo para venta por metros',
          actor,
        })
        toast.success('Rollo abierto con trazabilidad registrada.')
        await onDone?.()
        onClose?.()
      } catch (err) {
        setError(err?.message || 'No se pudo abrir el rollo.')
      } finally {
        setSaving(false)
      }
      return
    }

    setSaving(true)
    try {
      await cerrarRolloSinVentas(envId, {
        companyId: producto.companyId,
        branchId: producto.branchId,
        branchNombre: producto.branchNombre,
        inventarioDocId: producto.inventarioDocId,
        rolloId: producto.rolloId,
        motivo,
        actor,
      })
      toast.success('Apertura revertida: el rollo volvió a CERRADO y quedó registrado en la auditoría.')
      await onDone?.()
      onClose?.()
    } catch (err) {
      setError(err?.message || 'No se pudo completar la operación.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={esApertura ? 'Abrir rollo desde Stock actual' : 'Cerrar rollo (revertir apertura)'}
      size="md"
    >
      <form onSubmit={submit} className="form-grid" noValidate>
        {esApertura ? (
          <>
            <div className="span-2" style={{ fontSize: '0.88rem' }}>
              Producto: <strong>{producto?.proveedorNombre}</strong> ·{' '}
              <strong>{producto?.telaNombre}</strong> · <strong>{producto?.colorNombre}</strong>
            </div>

            {tieneRolloAbierto ? (
              <div
                className="alert alert-warning span-2"
                style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <Icon name="alert" size={16} />
                  <div>
                    <strong>¿Está seguro de abrir uno más?</strong> Ya tiene{' '}
                    <strong>{rollosAbiertosActuales.length}</strong> rollo(s) abierto(s) de este producto
                    (generalmente solo debería haber uno abierto):
                    <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                      {rollosAbiertosActuales.map((ra, idx) => (
                        <li key={ra.id || idx}>
                          {ra.origenNumeroRollo || ra.id} —{' '}
                          <strong>{formatMetros(metrosDisponiblesDe(ra))} m</strong> disponibles
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={confirmarExtraAbierto}
                    onChange={(e) => {
                      setConfirmarExtraAbierto(e.target.checked)
                      if (e.target.checked) setError('')
                    }}
                  />
                  Sí, estoy seguro de abrir un rollo abierto adicional
                </label>
              </div>
            ) : null}

            <div className="span-2">
              <div style={{ fontWeight: 600, marginBottom: 6, fontSize: '0.88rem' }}>
                Seleccione el rollo cerrado a abrir ({listaRollosCerrados.length} disponible
                {listaRollosCerrados.length === 1 ? '' : 's'})
              </div>
              <div
                role="listbox"
                aria-label="Lista de rollos cerrados"
                style={{
                  border: '1px solid var(--border, #d1d5db)',
                  borderRadius: 8,
                  maxHeight: 220,
                  overflowY: 'auto',
                }}
              >
                {listaRollosCerrados.length === 0 ? (
                  <div style={{ padding: '12px', fontSize: '0.84rem', color: 'var(--text-muted, #64748b)' }}>
                    No quedan rollos cerrados disponibles para abrir.
                  </div>
                ) : (
                  listaRollosCerrados.map((r) => {
                    const isSelected = String(r.id) === String(rolloElegido?.id)
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => seleccionarEnLista(r)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 12px',
                          textAlign: 'left',
                          border: 'none',
                          borderBottom: '1px solid var(--border, #e5e7eb)',
                          background: isSelected
                            ? 'var(--bg-selected, rgba(37, 99, 235, 0.08))'
                            : 'transparent',
                          cursor: 'pointer',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: isSelected ? 700 : 500 }}>
                            {isSelected ? '● ' : '○ '}
                            {r.etiqueta}
                          </div>
                          {r.referencia ? (
                            <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                              {r.referencia}
                            </div>
                          ) : null}
                        </div>
                        <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                          {Number(r.metraje) > 0 ? `${formatMetros(r.metraje)} m` : 'Sin metraje'}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>

            <Field
              label="Metraje del rollo al abrirse (m)"
              required
              hint="Precargado del rollo seleccionado en la lista; puede ajustarlo si hace falta."
            >
              <input
                className="input"
                inputMode="decimal"
                value={metraje}
                onChange={(e) => setMetraje(e.target.value.replace(/[^\d.]/g, ''))}
                placeholder="Ej: 50.00"
              />
            </Field>
          </>
        ) : (
          <>
            <div className="alert alert-warning">
              <Icon name="alert" size={15} />
              <span>
                Revertir la apertura del rollo{' '}
                <strong>{producto?.origenNumeroRollo || producto?.rolloId}</strong> (
                <strong>{producto?.telaNombre}</strong> · <strong>{producto?.colorNombre}</strong> ·{' '}
                {formatMetros(metrosRollo)} m sin ventas). El rollo volverá a{' '}
                <strong>ROLLOS CERRADOS</strong> y la acción quedará{' '}
                <strong>registrada en auditoría_rollos</strong>.
              </span>
            </div>
            <Field
              label="Motivo de la reversión"
              required
              hint="Mínimo 5 caracteres. Ej: apertura por error de dedo, rollo equivocado."
            >
              <textarea
                className="textarea"
                rows={3}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Explique por qué se revierte la apertura del rollo…"
                autoFocus
              />
            </Field>
            {producto?.abiertoPor ? (
              <p className="text-muted" style={{ fontSize: '0.82rem' }}>
                Apertura original: <strong>{producto.abiertoPor?.usuarioNombre || '—'}</strong>
                {producto.abiertoFecha ? ` el ${producto.abiertoFecha}` : ''}
              </p>
            ) : null}
          </>
        )}

        {error ? (
          <div className="alert alert-error span-2">
            <Icon name="alert" size={15} /> {error}
          </div>
        ) : null}

        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            className={`btn ${esApertura ? 'btn-primary' : 'btn-danger'}`}
            disabled={saving || (esApertura && listaRollosCerrados.length === 0)}
          >
            {saving ? (
              <Spinner size={16} />
            ) : (
              <Icon name={esApertura ? 'layers' : 'refresh'} size={16} />
            )}
            {esApertura ? 'Sí, abrir rollo' : 'Sí, revertir apertura'}
          </button>
        </div>
      </form>
    </Modal>
  )
}