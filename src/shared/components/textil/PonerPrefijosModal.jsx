// ============================================================================
// MODAL "PONER CÓDIGOS DE TIENDA" (correlativo independiente por prefijo)
// ============================================================================
// Se abre desde Stock actual con el botón "Poner prefijos" de cada grupo
// (proveedor + tipo de tela + color). Permite asignar, corregir o limpiar el
// código único de tienda de cada rollo CERRADO del grupo.
//
// Reglas:
//  - Cada prefijo lleva su propio correlativo de 1 a N (P1, P2..., R1, R2...,
//    M1, M2...): Autocompletar sugiere máximo usado de ESE prefijo + 1.
//  - Un código ya ocupado por otro rollo del mismo prefijo NO se puede usar.
//  - Si el rollo viene de un traspaso (mismo origenTraspasoId / traspasoId /
//    codigoTrans / docId de la cadena), NO se bloquea como duplicado externo.
//  - Si el número salta (ej. máximo 3 y se teclea 6, o vacío y se teclea 3)
//    se avisa y se ofrece [Aceptar N] o [Usar siguiente].
//  - Completar un hueco histórico libre NO genera advertencia.
//  - El guardado usa una transacción de Firestore que revalida todo.
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../Modal'
import { Icon } from '../Icon'
import { Spinner } from '../Spinner'
import { useToast } from '../../contexts/ToastContext'
import {
  normalizarPrefijoTela,
  numerosUsadosCodigoTienda,
  analizarNumeroCodigoTienda,
  guardarCodigosTiendaTransaccion,
  registrarAuditoria,
} from '../../services/textilService'

function formatearMetraje(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return '—'
  return `${Math.round(n * 100) / 100} m`
}

function parsearHexRgb(hexRaw) {
  let hex = String(hexRaw ?? '').trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    hex = hex
      .split('')
      .map((ch) => ch + ch)
      .join('')
  }
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  }
}

/**
 * Calcula luminancia relativa (WCAG) y devuelve '#0f172a' (oscuro) o '#ffffff' (blanco)
 * para garantizar legibilidad automática sobre cualquier color hexadecimal.
 */
function colorTextoLegibleParaFondo(hexRaw) {
  const rgb = parsearHexRgb(hexRaw)
  if (!rgb) return null

  const canalLineal = (c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }

  const lum =
    0.2126 * canalLineal(rgb.r) +
    0.7152 * canalLineal(rgb.g) +
    0.0722 * canalLineal(rgb.b)

  return lum > 0.24 ? '#0f172a' : '#ffffff'
}

function recolectarClavesTraspasoDoc(doc = {}) {
  const claves = new Set()
  const add = (val) => {
    if (val === null || val === undefined) return
    const s = String(val).trim()
    if (s) claves.add(s)
  }
  add(doc.id)
  add(doc.docId)
  add(doc.origenTraspasoId)
  add(doc.traspasoId)
  add(doc.pedidoId)
  add(doc.codigoTrans)
  add(doc.codigoEnvio)
  return claves
}

/**
 * Arma la lista de filas del modal a partir de los documentos del grupo.
 * Cada documento con cantidadRollos === 1 es una fila (un rollo real).
 * Un documento con cantidadRollos > 1 es un lote: al asignarle código, la
 * transacción separa 1 rollo del lote y a ese rollo individual se le asigna
 * el código (el lote queda con N-1).
 */
export function construirFilasCodigos(grupo) {
  const filas = []
  let idx = 0
  for (const doc of grupo?.documentos || []) {
    const cant = Math.max(0, Number(doc.cantidadRollos) || 0)
    if (cant <= 0 || doc.esRolloAbierto) continue
    idx += 1
    const esLote = cant > 1
    filas.push({
      docId: String(doc.id),
      etiqueta:
        !esLote && doc.numeroRollo
          ? String(doc.numeroRollo)
          : esLote
            ? `Lote · ${doc.numeroRollo || `R-${idx}`}`
            : `Rollo #${idx}`,
      esLote,
      cantidad: cant,
      metraje: doc.metrajeResuelto ?? doc.metrajePorRollo ?? null,
      codigoActual: !esLote ? doc.codigoTienda || '' : '',
      numeroActual: !esLote ? Number(doc.codigoTiendaNumero) || null : null,
      numeroInicial: !esLote ? String(doc.codigoTiendaNumero ?? '') : '',
      fechaIngreso: doc.fechaIngreso || '',
      referencia: doc.pedidoCodigo || doc.presupuestoCodigo || doc.codigoEnvio || '',
      clavesTraspaso: recolectarClavesTraspasoDoc(doc),
    })
  }
  return filas
}

export function PonerPrefijosModal({ open, envId, companyId, grupo, tipoTela, actor, onClose, onDone }) {
  const toast = useToast()
  const [filas, setFilas] = useState([])
  const [usados, setUsados] = useState(() => new Map())
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [errorGeneral, setErrorGeneral] = useState('')
  const [saltosAceptados, setSaltosAceptados] = useState(() => new Set())

  const prefijoTela = normalizarPrefijoTela(tipoTela?.prefijo || '')
  const colorNombre = String(grupo?.colorNombre || '').trim()
  const colorHex = String(grupo?.colorHex || '').trim()
  const codigoColorProveedor = String(grupo?.codigoColorProveedor || '').trim()
  const textoSobreColor = colorTextoLegibleParaFondo(colorHex)
  const tieneFondoColor = Boolean(parsearHexRgb(colorHex) && textoSobreColor)

  // Carga inicial: filas + números usados SOLO para este prefijo
  useEffect(() => {
    if (!open || !envId) return undefined
    let vivo = true
    setCargando(true)
    setErrorGeneral('')
    setSaltosAceptados(new Set())
    setFilas(construirFilasCodigos(grupo))
    if (!prefijoTela) {
      setUsados(new Map())
      setCargando(false)
      return undefined
    }
    numerosUsadosCodigoTienda(envId, [], prefijoTela)
      .then((mapa) => {
        if (vivo) setUsados(mapa)
      })
      .catch(() => {
        if (vivo) setUsados(new Map())
      })
      .finally(() => {
        if (vivo) setCargando(false)
      })
    return () => {
      vivo = false
    }
  }, [open, envId, grupo, prefijoTela])

  const { docIdsDelGrupo, clavesTraspasoGrupo } = useMemo(() => {
    const ids = new Set()
    const claves = new Set()
    for (const d of grupo?.documentos || []) {
      if (d?.id !== undefined && d?.id !== null) ids.add(String(d.id))
      for (const k of recolectarClavesTraspasoDoc(d)) claves.add(k)
    }
    return { docIdsDelGrupo: ids, clavesTraspasoGrupo: claves }
  }, [grupo])

  // Números ocupados por OTROS rollos del mismo prefijo (excluyendo el grupo
  // y cualquier documento que pertenezca a la misma cadena de traspaso)
  const usadosExternos = useMemo(() => {
    const mapa = new Map()
    for (const [n, info] of usados.entries()) {
      if (!info) continue
      const infoDocId = String(info.docId ?? '')
      if (docIdsDelGrupo.has(infoDocId)) continue

      const clavesInfo = recolectarClavesTraspasoDoc(info)
      let esMismoRolloPorTraspaso = false
      for (const k of clavesInfo) {
        if (clavesTraspasoGrupo.has(k)) {
          esMismoRolloPorTraspaso = true
          break
        }
      }
      if (esMismoRolloPorTraspaso) continue

      mapa.set(n, info)
    }
    return mapa
  }, [usados, docIdsDelGrupo, clavesTraspasoGrupo])

  const siguienteNumero = useMemo(() => {
    let max = 0
    for (const n of usadosExternos.keys()) if (n > max) max = n
    return max + 1
  }, [usadosExternos])

  // Duplicados dentro del modal (dos filas con el mismo número)
  const duplicadosEnModal = useMemo(() => {
    const conteo = new Map()
    for (const f of filas) {
      const n = Math.floor(Number(f.numeroInicial) || 0)
      if (n > 0) conteo.set(n, (conteo.get(n) || 0) + 1)
    }
    return new Set([...conteo.entries()].filter(([, c]) => c > 1).map(([n]) => n))
  }, [filas])

  // Análisis por fila: ocupado / salto / ok
  const analisisPorFila = useMemo(() => {
    const resultado = new Map()

    // Mapa base con los números ya asignados en filas del modal para no reportar
    // falsos saltos entre filas consecutivas de la misma tanda.
    const mapaConFilas = new Map(usadosExternos)
    for (const f of filas) {
      const n = Math.floor(Number(f.numeroInicial) || 0)
      if (n > 0 && !mapaConFilas.has(n)) {
        mapaConFilas.set(n, { docId: f.docId, codigo: `${prefijoTela}${n}` })
      }
    }

    for (const f of filas) {
      const n = Math.floor(Number(f.numeroInicial) || 0)
      if (!n || n <= 0) {
        resultado.set(f.docId, { estado: 'vacio' })
        continue
      }
      if (duplicadosEnModal.has(n)) {
        resultado.set(f.docId, {
          estado: 'error',
          mensaje: `El número ${n} está asignado a más de un rollo en esta pantalla.`,
        })
        continue
      }
      const externo = usadosExternos.get(n)
      if (externo && String(externo.docId) !== f.docId) {
        const clavesExterno = recolectarClavesTraspasoDoc(externo)
        const mismaCadena =
          [...(f.clavesTraspaso || [])].some((k) => clavesExterno.has(k)) ||
          (f.codigoActual &&
            externo.codigo &&
            String(f.codigoActual).trim().toUpperCase() ===
              String(externo.codigo).trim().toUpperCase() &&
            grupo?.telaNombre &&
            externo.telaNombre &&
            String(grupo.telaNombre).trim().toLowerCase() ===
              String(externo.telaNombre).trim().toLowerCase())

        if (!mismaCadena) {
          resultado.set(f.docId, {
            estado: 'error',
            mensaje: `El código ${prefijoTela}${n} ya está ocupado por "${externo.codigo}" (${
              externo.telaNombre || 'otra tela'
            }).`,
          })
          continue
        }
      }

      const mapaParaFila = new Map(mapaConFilas)
      if (mapaParaFila.get(n)?.docId === f.docId) {
        mapaParaFila.delete(n)
      }

      const an = analizarNumeroCodigoTienda(n, mapaParaFila)
      if (an.salto) {
        resultado.set(f.docId, {
          estado: 'salto',
          faltantes: an.faltantes,
          mensaje: `Se saltó el número ${prefijoTela || ''}${an.faltantes.join(`, ${prefijoTela || ''}`)}.`,
        })
        continue
      }
      resultado.set(f.docId, { estado: 'ok' })
    }
    return resultado
  }, [filas, duplicadosEnModal, usadosExternos, prefijoTela, grupo?.telaNombre])

  const hayErrores = [...analisisPorFila.values()].some((a) => a.estado === 'error')
  const haySaltosSinAceptar = filas.some(
    (f) =>
      analisisPorFila.get(f.docId)?.estado === 'salto' && !saltosAceptados.has(f.docId)
  )

  const cambiarNumeroFila = (docId, valor) => {
    const limpio = String(valor ?? '').replace(/[^0-9]/g, '').slice(0, 6)
    setFilas((prev) => prev.map((f) => (f.docId === docId ? { ...f, numeroInicial: limpio } : f)))
    setSaltosAceptados((prev) => {
      const next = new Set(prev)
      next.delete(docId)
      return next
    })
    if (errorGeneral) setErrorGeneral('')
  }

  // AUTOCOMPLETAR: asigna correlativos consecutivos (7, 8, 9...) evitando ocupados
  const autocompletar = () => {
    if (!prefijoTela) {
      setErrorGeneral(
        `El tipo de tela "${tipoTela?.nombre || '—'}" no tiene prefijo definido. Defínalo primero en Tipos de Tela.`
      )
      return
    }
    setErrorGeneral('')

    const ocupados = new Set(usadosExternos.keys())
    for (const f of filas) {
      const n = Math.floor(Number(f.numeroInicial) || 0)
      if (n > 0) ocupados.add(n)
    }

    let contador = Math.max(1, siguienteNumero)
    const primerAsignadoRef = { value: null }

    setFilas((prev) =>
      prev.map((f) => {
        const actual = Math.floor(Number(f.numeroInicial) || 0)
        if (actual > 0) return f

        while (ocupados.has(contador)) {
          contador += 1
        }
        const asignado = contador
        ocupados.add(asignado)
        if (primerAsignadoRef.value === null) primerAsignadoRef.value = asignado
        contador += 1
        return { ...f, numeroInicial: String(asignado) }
      })
    )

    setSaltosAceptados(new Set())
    const inicio = primerAsignadoRef.value ?? siguienteNumero
    toast.success(`Sugerido: ${prefijoTela}${inicio} en adelante (prefijo ${prefijoTela}).`)
  }

  // VERIFICAR: revisa todas las filas y avisa saltos / ocupados
  const verificar = () => {
    const problemas = []
    for (const f of filas) {
      const a = analisisPorFila.get(f.docId)
      if (a?.estado === 'error') problemas.push(`${f.etiqueta}: ${a.mensaje}`)
      if (a?.estado === 'salto') problemas.push(`${f.etiqueta}: ${a.mensaje}`)
    }
    if (problemas.length === 0) {
      toast.success('Verificación OK: ningún número repetido. Los saltos aceptados se mantienen.')
    } else {
      setErrorGeneral(problemas.join(' · '))
    }
  }

  const usarSugerido = (docId) => {
    const a = analisisPorFila.get(docId)
    const sugerido = a?.faltantes?.[0]
    if (!sugerido) return
    cambiarNumeroFila(docId, String(sugerido))
    toast.success(`Se usó el número ${prefijoTela || ''}${sugerido}.`)
  }

  const aceptarSalto = (docId) => {
    setSaltosAceptados((prev) => new Set([...prev, docId]))
  }

  const limpiarCodigoFila = (docId) => {
    cambiarNumeroFila(docId, '')
  }

  const guardar = async () => {
    setErrorGeneral('')

    if (!prefijoTela) {
      setErrorGeneral(
        `El tipo de tela "${tipoTela?.nombre || '—'}" no tiene prefijo definido. Defínalo primero en Tipos de Tela.`
      )
      return
    }
    if (hayErrores) {
      setErrorGeneral('Corrija los números en rojo antes de guardar (ya están ocupados).')
      return
    }
    if (haySaltosSinAceptar) {
      setErrorGeneral(
        'Hay saltos de numeración sin resolver: use [Usar X] para completar el hueco o [Aceptar X] si desea mantener el salto.'
      )
      return
    }

    const cambios = filas
      .map((f) => {
        const n = Math.floor(Number(f.numeroInicial) || 0)
        return { docId: f.docId, prefijo: prefijoTela, numero: n > 0 ? n : null }
      })
      .filter((c) => {
        const f = filas.find((x) => x.docId === c.docId)
        if (!f) return false
        if (c.numero === null) return Boolean(f.codigoActual)
        return String(f.numeroActual ?? '') !== String(c.numero) || f.esLote
      })

    if (cambios.length === 0) {
      toast.info('No hay cambios de códigos para guardar.')
      return
    }

    setGuardando(true)
    try {
      const res = await guardarCodigosTiendaTransaccion(envId, companyId, cambios, actor)

      for (const c of res.codigos || []) {
        const fila = filas.find((f) => f.docId === c.docId)
        const operacion = c.codigoTienda
          ? c.codigoPrevio
            ? 'corregir_codigo_tienda'
            : 'asignar_codigo_tienda'
          : 'limpiar_codigo_tienda'
        await registrarAuditoria(envId, {
          actor,
          companyId,
          operacion,
          coleccion: 'textil_stock',
          registroId: c.docId,
          registroLabel: `${fila?.etiqueta || c.docId} → ${c.codigoTienda || '(sin código)'}`,
          diferencias: [
            { campo: 'codigoTienda', antes: c.codigoPrevio || '(vacío)', despues: c.codigoTienda || '(vacío)' },
          ],
        }).catch(() => {})
      }

      toast.success(`Códigos de tienda guardados (${res.guardados} rollo(s)).`)
      onDone?.()
    } catch (e) {
      setErrorGeneral(e?.message || 'No se pudo guardar los códigos de tienda.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={guardando ? undefined : onClose}
      title="Poner códigos de tienda (prefijos)"
      size="lg"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          className="card"
          style={{
            padding: 10,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'center',
            ...(tieneFondoColor
              ? {
                  backgroundColor: colorHex,
                  color: textoSobreColor,
                  borderColor:
                    textoSobreColor === '#ffffff'
                      ? 'rgba(255, 255, 255, 0.25)'
                      : 'rgba(15, 23, 42, 0.18)',
                }
              : null),
          }}
        >
          <span style={{ fontWeight: 700 }}>{grupo?.telaNombre || '—'}</span>
          <span
            className={tieneFondoColor ? undefined : 'cell-sub'}
            style={
              tieneFondoColor
                ? {
                    color: textoSobreColor,
                    opacity: textoSobreColor === '#ffffff' ? 0.9 : 0.85,
                  }
                : null
            }
          >
            · {grupo?.proveedorNombre || '—'}
          </span>
          <span
            className={tieneFondoColor ? undefined : 'cell-sub'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              ...(tieneFondoColor
                ? {
                    color: textoSobreColor,
                    opacity: textoSobreColor === '#ffffff' ? 0.95 : 0.9,
                  }
                : null),
            }}
          >
            <span>·</span>
            <span>{colorNombre || '—'}</span>
            {codigoColorProveedor ? <strong>({codigoColorProveedor})</strong> : null}
          </span>
          <span
            className={tieneFondoColor ? undefined : 'cell-sub'}
            style={
              tieneFondoColor
                ? {
                    color: textoSobreColor,
                    opacity: textoSobreColor === '#ffffff' ? 0.9 : 0.85,
                  }
                : null
            }
          >
            · {grupo?.ubicacionNombre || '—'}
          </span>
          <span style={{ marginLeft: 'auto' }}>
            {prefijoTela ? (
              <span
                className="chip"
                title="Prefijo del tipo de tela"
                style={
                  tieneFondoColor
                    ? {
                        backgroundColor:
                          textoSobreColor === '#ffffff'
                            ? 'rgba(255, 255, 255, 0.16)'
                            : 'rgba(255, 255, 255, 0.78)',
                        color: textoSobreColor,
                        borderColor:
                          textoSobreColor === '#ffffff'
                            ? 'rgba(255, 255, 255, 0.35)'
                            : 'rgba(15, 23, 42, 0.2)',
                      }
                    : null
                }
              >
                Prefijo: <strong>{prefijoTela}</strong>
              </span>
            ) : (
              <span
                style={{
                  fontSize: '0.8rem',
                  color: '#b91c1c',
                  background: '#ffe4e6',
                  border: '1px solid #fda4af',
                  borderRadius: 8,
                  padding: '4px 8px',
                }}
              >
                Sin prefijo — defínalo en Tipos de Tela
              </span>
            )}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={autocompletar} disabled={cargando || guardando || !prefijoTela}>
            <Icon name="wand" size={15} /> Autocompletar
          </button>
          <button type="button" className="btn btn-outline" onClick={verificar} disabled={cargando || guardando}>
            <Icon name="check" size={15} /> Verificar
          </button>
          <span className="cell-sub">
            Correlativo del prefijo <strong>{prefijoTela || '—'}</strong> — siguiente número libre:{' '}
            <strong>{prefijoTela}{siguienteNumero}</strong>
          </span>
        </div>

        {errorGeneral ? (
          <div
            role="alert"
            style={{
              fontSize: '0.84rem',
              color: '#b91c1c',
              background: '#ffe4e6',
              border: '1px solid #fda4af',
              borderRadius: 8,
              padding: '8px 10px',
            }}
          >
            {errorGeneral}
          </div>
        ) : null}

        {cargando ? (
          <div style={{ padding: 24, textAlign: 'center' }}>
            <Spinner size={22} /> <span className="cell-sub">Cargando números usados…</span>
          </div>
        ) : filas.length === 0 ? (
          <p className="field-hint" style={{ margin: 0 }}>
            Este grupo no tiene rollos cerrados para codificar.
          </p>
        ) : (
          <div className="table-wrap" style={{ maxHeight: '52vh', overflowY: 'auto' }}>
            <table className="table" aria-label="Rollos del grupo para asignar códigos de tienda">
              <thead>
                <tr>
                  <th>Rollo</th>
                  <th>Metraje</th>
                  <th>Código actual</th>
                  <th style={{ width: 190 }}>Número ({prefijoTela || 'P'}+N)</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const a = analisisPorFila.get(f.docId) || { estado: 'ok' }
                  const saltoAceptado = saltosAceptados.has(f.docId)
                  const modificado = String(f.numeroActual ?? '') !== String(f.numeroInicial ?? '')
                  return (
                    <tr key={f.docId} className={f.codigoActual ? '' : 'rollo-sin-codigo'}>
                      <td>
                        <div className="cell-main">
                          {f.etiqueta}
                          {f.esLote ? (
                            <span className="cell-sub"> · lote de {f.cantidad} (se separa 1 rollo)</span>
                          ) : null}
                        </div>
                        {f.referencia ? <div className="cell-sub">{f.referencia}</div> : null}
                      </td>
                      <td>{formatearMetraje(f.metraje)}</td>
                      <td>
                        {f.codigoActual ? (
                          <span className="chip">{f.codigoActual}</span>
                        ) : (
                          <span className="cell-sub">Sin código</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <span className="cell-sub" style={{ fontWeight: 700 }}>{prefijoTela || 'P'}</span>
                          <input
                            className="input mini-input"
                            inputMode="numeric"
                            placeholder={String(f.numeroActual ?? '') || 'Nº'}
                            value={f.numeroInicial}
                            onChange={(e) => cambiarNumeroFila(f.docId, e.target.value)}
                            disabled={guardando || !prefijoTela}
                            aria-label={`Número de código para ${f.etiqueta}`}
                            style={{ maxWidth: 110 }}
                          />
                          {f.numeroInicial && modificado ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger-soft"
                              onClick={() => limpiarCodigoFila(f.docId)}
                              disabled={guardando}
                              title="Vaciar este número"
                              aria-label={`Vaciar número de ${f.etiqueta}`}
                            >
                              <Icon name="x" size={13} />
                            </button>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        {a.estado === 'vacio' ? (
                          <span className="cell-sub">—</span>
                        ) : null}
                        {a.estado === 'ok' ? (
                          <span style={{ color: '#15803d', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Icon name="check" size={13} /> {saltoAceptado ? 'Salto aceptado' : 'OK'}
                          </span>
                        ) : null}
                        {a.estado === 'error' ? (
                          <span style={{ color: '#b91c1c', fontSize: '0.8rem' }}>{a.mensaje}</span>
                        ) : null}
                        {a.estado === 'salto' && !saltoAceptado ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ color: '#92400e', fontSize: '0.8rem' }}>{a.mensaje}</span>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={() => aceptarSalto(f.docId)}
                                disabled={guardando}
                              >
                                Aceptar {prefijoTela}{Math.floor(Number(f.numeroInicial) || 0)}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => usarSugerido(f.docId)}
                                disabled={guardando}
                              >
                                Usar {prefijoTela}{a.faltantes?.[0]}
                              </button>
                            </div>
                          </div>
                        ) : null}
                        {a.estado === 'salto' && saltoAceptado ? (
                          <span style={{ color: '#15803d', fontSize: '0.8rem' }}>
                            Salto aceptado ({prefijoTela}{Math.floor(Number(f.numeroInicial) || 0)})
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={guardando}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={guardar}
            disabled={cargando || guardando || !prefijoTela}
          >
            {guardando ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar códigos
          </button>
        </div>
      </div>
    </Modal>
  )
}