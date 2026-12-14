// ============================================================================
// REPORTEGENÉRICO — Motor genérico de reportes (PDF + EXCEL) — CLASE NUEVA
// ============================================================================
// Motor independiente para construir reportes "estilo Excel" sin tocar las
// clases existentes. Se le mandan los datos DIRECTOS:
//
//   import { ReporteGenerico } from '../../../shared/utils/reportesGenericos'
//
//   const reporte = new ReporteGenerico({
//     titulo: 'VENTAS DEL DÍA POR USUARIO',
//     empresa: 'Mi Empresa S.A.',
//     usuario: 'Juan Pérez',              // quién saca el reporte
//     fechaOperativa: '2025-01-15',       // opcional
//     pie: 'Ventas del día',              // opcional (pie de página PDF)
//   })
//     .agregarDatos([{ label: 'Sucursal', value: 'Central' }])
//     .agregarResumen([
//       { label: 'Total vendido', valor: '12.345,67 Bs', color: '#059669' },
//     ])
//     .agregarSeccion({
//       subtitulo: 'DETALLE DE VENDEDORES',
//       nota: 'Texto opcional bajo el subtítulo',
//       tabla: {
//         columnas: [
//           { key: 'vendedor', label: 'Vendedor', align: 'left' },
//           { key: 'ventas', label: 'Ventas', align: 'right', tipo: 'numero' },
//           { key: 'total', label: 'Total Bs', align: 'right', tipo: 'moneda' },
//         ],
//         filas: [
//           // Celda simple:
//           { vendedor: 'Ana López', ventas: 8, total: 4520.5 },
//           // Celda con ESTILO (como en Excel: color de texto, fondo, negrita):
//           { vendedor: 'Luis', ventas: 2,
//             total: { v: 300.25, bg: '#FEE2E2', color: '#B91C1C', bold: true } },
//           // Fila TOTAL (fondo y negrita automáticos) — marcador esTotal:
//           { esTotal: true, vendedor: 'TOTAL GENERAL', ventas: 10, total: 4820.75 },
//         ],
//       },
//     })
//     .agregarNota('Las ventas anuladas no se suman al total.')
//
//   const { blob, fileName } = reporte.generarPdf('ventas')      // ver con PdfViewer
//   reporte.descargarExcel('ventas-2025-01-15.xls')              // Excel real
//
// Soporta: título, usuario que genera, varias secciones/tablas con subtítulo,
// estilos por CELDA (bg, color, bold, align), filas de total, bloques de
// datos (label: value), resúmenes tipo tarjeta y notas. Cero dependencias.
// ============================================================================

// ---------------------------------------------------------------------------
// PALETA POR DEFECTO (personalizable por reporte)
// ---------------------------------------------------------------------------
export const PALETA_REPORTE = {
  primario: '#1E3A5F',
  secundario: '#0F766E',
  encabezadoTabla: '#1E3A5F',
  textoEncabezado: '#FFFFFF',
  filaPar: '#F8FAFC',
  filaImpar: '#FFFFFF',
  filaTotal: '#DBEAFE',
  borde: '#CBD5E1',
  bordeFuerte: '#94A3B8',
  texto: '#0F172A',
  textoSuave: '#475569',
  blanco: '#FFFFFF',
}

const fmtNumero = (n, decimales = 2) => {
  const num = Number(n) || 0
  return num.toLocaleString('es-BO', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  })
}

const formatearValor = (valor, tipo) => {
  if (tipo === 'numero') return fmtNumero(valor, 0)
  if (tipo === 'moneda') return fmtNumero(valor, 2)
  if (tipo === 'metros') return `${fmtNumero(valor, 2)} m`
  return String(valor ?? '')
}

const esTipoNumerico = (tipo) => tipo === 'numero' || tipo === 'moneda' || tipo === 'metros'

/** Normaliza una celda: acepta valor simple u objeto { v, bg, color, bold, align } */
function normalizarCelda(valor, col = {}) {
  const esObjeto = valor !== null && typeof valor === 'object' && !Array.isArray(valor)
  const v = esObjeto ? valor.v : valor
  const tipo = (esObjeto && valor.tipo) || col.tipo || 'texto'
  const numerico = esTipoNumerico(tipo)

  return {
    v,
    tipo,
    numerico,
    numero: numerico ? Number(v) || 0 : null,
    texto: numerico ? formatearValor(v, tipo) : String(esObjeto ? (v ?? '') : (valor ?? '')),
    bg: (esObjeto && valor.bg) || null,
    color: (esObjeto && valor.color) || null,
    bold: Boolean(esObjeto && valor.bold),
    align: (esObjeto && valor.align) || col.align || (numerico ? 'right' : 'left'),
  }
}

// ---------------------------------------------------------------------------
// MEDICIÓN DE TEXTO (Helvetica / WinAnsi) — para alinear y ajustar columnas
// ---------------------------------------------------------------------------
function medirTexto(texto, size) {
  const limpio = String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  let unidades = 0
  for (let i = 0; i < limpio.length; i++) {
    const ch = limpio[i]
    if (ch === ' ') unidades += 278
    else if ('ilIjtfr1.,;:|!'.includes(ch)) unidades += 278
    else if ('mwMW@#%'.includes(ch)) unidades += 833
    else if (ch === ch.toUpperCase() && /[A-Z]/.test(ch)) unidades += 660
    else unidades += 540
  }
  return (unidades / 1000) * size
}

/** Corta un texto en líneas que caben en maxWidth (medido con Helvetica) */
function ajustarTexto(texto, size, maxWidth) {
  const raw = String(texto ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return ['']
  if (medirTexto(raw, size) <= maxWidth) return [raw]

  const palabras = raw.split(' ')
  const lineas = []
  let actual = ''

  const cabe = (s) => medirTexto(s, size) <= maxWidth

  for (const palabra of palabras) {
    const candidato = actual ? `${actual} ${palabra}` : palabra
    if (cabe(candidato)) {
      actual = candidato
      continue
    }
    if (actual) lineas.push(actual)
    if (cabe(palabra)) {
      actual = palabra
    } else {
      // Palabra más ancha que la columna: se corta por caracteres
      let pedazo = ''
      for (const ch of palabra) {
        if (cabe(pedazo + ch)) pedazo += ch
        else {
          lineas.push(pedazo)
          pedazo = ch
        }
      }
      actual = pedazo
    }
  }
  if (actual) lineas.push(actual)
  return lineas.length ? lineas : ['']
}

// ---------------------------------------------------------------------------
// CODIFICACIÓN WinAnsi (cp1252) — permite acentos reales en el PDF
// ---------------------------------------------------------------------------
const MAPA_CP1252 = {
  0x20ac: 128, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148,
  0x2022: 149, 0x2013: 150, 0x2014: 151, 0x2026: 133,
}

function escaparPdfTexto(texto) {
  let out = ''
  for (const ch of String(texto ?? '')) {
    const code = ch.codePointAt(0)

    if (code === 0x5c || code === 0x28 || code === 0x29) {
      out += `\\${ch}`
      continue
    }
    if (code >= 32 && code <= 126) {
      out += ch
      continue
    }
    if (MAPA_CP1252[code] !== undefined) {
      out += `\\${MAPA_CP1252[code].toString(8)}`
      continue
    }
    if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8)}`
      continue
    }
    out += '?'
  }
  return out
}

/** #RRGGBB → "r g b" (0..1) para operadores rg/RG de PDF */
function hexRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`
}

// ---------------------------------------------------------------------------
// ENSAMBLADO DE PDF 1.4 (A4) — igual esquema probado del sistema, autónomo
// ---------------------------------------------------------------------------
function construirPdfDesdePaginas(paginasStreams) {
  const ancho = 595
  const alto = 842

  const objetos = []
  const agregar = (contenido) => {
    objetos.push(contenido)
    return objetos.length
  }

  const catalogoId = agregar('')
  const paginasId = agregar('')
  const fuenteNormalId = agregar(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  )
  const fuenteBoldId = agregar(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  )

  const referencias = []
  for (const stream of paginasStreams) {
    const streamId = agregar(
      `<< /Length ${new TextEncoder().encode(stream).length} >>\nstream\n${stream}endstream`
    )
    const pageId = agregar(
      `<< /Type /Page /Parent ${paginasId} 0 R ` +
        `/MediaBox [0 0 ${ancho} ${alto}] ` +
        `/Resources << /Font << /F1 ${fuenteNormalId} 0 R /F2 ${fuenteBoldId} 0 R >> >> ` +
        `/Contents ${streamId} 0 R >>`
    )
    referencias.push(`${pageId} 0 R`)
  }

  objetos[catalogoId - 1] = `<< /Type /Catalog /Pages ${paginasId} 0 R >>`
  objetos[paginasId - 1] =
    `<< /Type /Pages /Kids [${referencias.join(' ')}] /Count ${referencias.length} >>`

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objetos.forEach((obj, index) => {
    offsets.push(new TextEncoder().encode(pdf).length)
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`
  })

  const xref = new TextEncoder().encode(pdf).length
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objetos.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf +=
    `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogoId} 0 R >>\n` +
    `startxref\n${xref}\n%%EOF`

  return new Blob([new TextEncoder().encode(pdf)], { type: 'application/pdf' })
}

/** Lienzo de página: rectángulos con relleno, líneas y texto alineado */
function crearLienzoPagina() {
  const ancho = 595
  const alto = 842
  const margenX = 36
  const anchoUtil = ancho - margenX * 2

  let ops = ''
  const setFill = (hex) => {
    ops += `${hexRgb(hex)} rg\n`
  }
  const setStroke = (hex) => {
    ops += `${hexRgb(hex)} RG\n`
  }

  const rect = (x, yTop, w, h, { fillHex, strokeHex, lineWidth = 0.6 } = {}) => {
    const yPdf = alto - yTop - h
    ops += `${lineWidth} w\n`
    if (fillHex) setFill(fillHex)
    if (strokeHex) setStroke(strokeHex)
    if (fillHex && strokeHex) {
      ops += `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B\n`
    } else if (fillHex) {
      ops += `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`
    } else if (strokeHex) {
      ops += `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S\n`
    }
  }

  const lineaHorizontal = (x1, x2, yTop, colorHex = PALETA_REPORTE.borde, width = 0.7) => {
    const yPdf = alto - yTop
    setStroke(colorHex)
    ops += `${width} w ${x1.toFixed(2)} ${yPdf.toFixed(2)} m ${x2.toFixed(2)} ${yPdf.toFixed(2)} l S\n`
  }

  const texto = (raw, x, yTop, { size = 9, bold = false, colorHex = PALETA_REPORTE.texto, align = 'left' } = {}) => {
    const contenido = escaparPdfTexto(raw)
    const anchoTexto = medirTexto(String(raw ?? ''), size)
    let posX = x
    if (align === 'center') posX = x - anchoTexto / 2
    else if (align === 'right') posX = x - anchoTexto

    const yPdf = alto - yTop - size * 0.78
    setFill(colorHex)
    ops += `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${posX.toFixed(2)} ${yPdf.toFixed(2)} Td (${contenido}) Tj ET\n`
  }

  return { ancho, alto, margenX, anchoUtil, rect, lineaHorizontal, texto, obtenerStream: () => ops }
}

// ---------------------------------------------------------------------------
// CLASE PRINCIPAL
// ---------------------------------------------------------------------------
export class ReporteGenerico {
  /**
   * @param {object} p
   * @param {string} p.titulo           Título principal del reporte
   * @param {string} [p.empresa]        Nombre de la empresa
   * @param {string} [p.usuario]        Usuario que saca el reporte
   * @param {string} [p.fechaOperativa] Fecha operativa del reporte
   * @param {string} [p.pie]            Texto del pie de página PDF
   * @param {object} [p.paleta]         Overrides de color
   */
  constructor({ titulo, empresa = '', usuario = '', fechaOperativa = '', pie = 'Sistema de gestión textil', paleta = {} } = {}) {
    this.titulo = String(titulo || 'REPORTE')
    this.empresa = String(empresa || '')
    this.usuario = String(usuario || '')
    this.fechaOperativa = String(fechaOperativa || '')
    this.pie = String(pie || 'Sistema de gestión textil')
    this.paleta = { ...PALETA_REPORTE, ...paleta }
    this.secciones = []
  }

  /** Bloque de datos iniciales: [{ label, value }] */
  agregarDatos(items = []) {
    if (items.length) this.secciones.push({ tipo: 'datos', items: items.filter(Boolean) })
    return this
  }

  /** Resumen tipo tarjetas: [{ label, valor, color? }] */
  agregarResumen(items = []) {
    if (items.length) this.secciones.push({ tipo: 'resumen', items: items.filter(Boolean) })
    return this
  }

  /** Sección con subtítulo y tabla (varias secciones = varias tablas) */
  agregarSeccion({ subtitulo = '', nota = '', tabla = null, color = null } = {}) {
    if (!tabla) return this
    this.secciones.push({ tipo: 'tabla', subtitulo: String(subtitulo || ''), nota: String(nota || ''), tabla, color: color || null })
    return this
  }

  /** Alias directo para agregar una tabla con su subtítulo */
  agregarTabla({ subtitulo = '', nota = '', columnas = [], filas = [], color = null } = {}) {
    return this.agregarSeccion({ subtitulo, nota, tabla: { columnas, filas }, color })
  }

  /** Línea de texto libre al final o entre secciones */
  agregarNota(texto = '') {
    if (String(texto || '').trim()) this.secciones.push({ tipo: 'nota', texto: String(texto).trim() })
    return this
  }

  /** Nombre base de archivo sugerido */
  nombreArchivo(base = 'reporte') {
    const slug = String(base || 'reporte')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9-_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
    const fecha = this.fechaOperativa || new Date().toISOString().slice(0, 10)
    return `${slug || 'reporte'}-${fecha}`
  }

  // -----------------------------------------------------------------------
  // EXPORTACIÓN EXCEL (SpreadsheetML 2003 — .xls que Excel abre con estilos)
  // -----------------------------------------------------------------------
  descargarExcel(nombreBase = 'reporte') {
    const blob = this.generarExcelBlob()
    const nombre = `${this.nombreArchivo(nombreBase)}.xls`
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nombre
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    return nombre
  }

  generarExcelBlob() {
    const escaparXml = (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')

    // --- Registro de estilos deduplicados ---
    const estilos = new Map()
    const idEstilo = (def) => {
      const key = JSON.stringify(def)
      if (estilos.has(key)) return estilos.get(key)
      const id = `st${estilos.size + 1}`
      estilos.set(key, id)
      return id
    }

    const estiloBase = idEstilo({ base: true })

    const construirStyle = (id, def) => {
      const partes = []
      if (def.bold || def.color || def.size) {
        partes.push(
          `<Font ss:FontName="Calibri" ss:Size="${def.size || 11}"${def.bold ? ' ss:Bold="1"' : ''}` +
            `${def.color ? ` ss:Color="${def.color}"` : ''}/>`
        )
      }
      if (def.bg) {
        partes.push(`<Interior ss:Color="${def.bg}" ss:Pattern="Solid"/>`)
      }
      if (def.align) {
        partes.push(`<Alignment ss:Horizontal="${def.align}" ss:Vertical="Center" ss:WrapText="1"/>`)
      } else {
        partes.push('<Alignment ss:Vertical="Center" ss:WrapText="1"/>')
      }
      if (def.formato) {
        partes.push(`<NumberFormat ss:Format="${def.formato}"/>`)
      }
      if (def.borde) {
        partes.push(
          `<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${def.borde}"/>` +
            `<Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${def.borde}"/>` +
            `<Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${def.borde}"/>` +
            `<Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${def.borde}"/></Borders>`
        )
      }
      return `<Style ss:ID="${id}">${partes.join('')}</Style>`
    }

    const formatoDeTipo = (tipo) =>
      tipo === 'moneda'
        ? '&quot;Bs&quot; #,##0.00'
        : tipo === 'metros'
          ? '#,##0.00 &quot;m&quot;'
          : tipo === 'numero'
            ? '#,##0'
            : null

    const estiloDeCelda = (celda, esTotal) => {
      const formato = formatoDeTipo(celda.tipo)
      return idEstilo({
        base: false,
        bold: celda.bold || esTotal,
        color: celda.color || undefined,
        bg: celda.bg || undefined,
        align: celda.align === 'left' || celda.align === 'center' || celda.align === 'right' ? celda.align : undefined,
        formato,
        borde: 'D9E2EC',
      })
    }

    const filasXml = []
    const anchos = new Map() // columnIndex -> maxLen

    const registrarAncho = (idx, texto) => {
      const len = String(texto ?? '').length
      anchos.set(idx, Math.max(anchos.get(idx) || 0, Math.min(len, 45)))
    }

    const celdaXml = (idx, celda, esTotal = false, mergeAcross = null) => {
      const styleId = esTotal && !celda.bg ? idEstilo({ base: false, bold: true, color: this.paleta.primario, bg: this.paleta.filaTotal, formato: formatoDeTipo(celda.tipo), borde: '94A3B8' }) : estiloDeCelda(celda, false)
      const tipoDato = celda.numerico ? 'Number' : 'String'
      const valor = celda.numerico ? String(celda.numero) : escaparXml(celda.texto)
      const merge = mergeAcross && mergeAcross > 0 ? ` ss:MergeAcross="${mergeAcross}"` : ''
      registrarAncho(idx, celda.texto)
      return `<Cell ss:StyleID="${styleId}"${merge}><Data ss:Type="${tipoDato}">${valor}</Data></Cell>`
    }

    const filaXml = (celdas) => `<Row>${celdas.join('')}</Row>`

    const celdaTextoSimple = (idx, texto, styleId, mergeAcross = null) => {
      const merge = mergeAcross && mergeAcross > 0 ? ` ss:MergeAcross="${mergeAcross}"` : ''
      registrarAncho(idx, texto)
      return `<Cell ss:StyleID="${styleId}"${merge}><Data ss:Type="String">${escaparXml(texto)}</Data></Cell>`
    }

    // --- Cabecera del reporte ---
    const idTitulo = idEstilo({ base: false, bold: true, size: 15, color: this.paleta.primario })
    const idSub = idEstilo({ base: false, bold: true, size: 10, color: this.paleta.textoSuave })
    const idMetaLabel = idEstilo({ base: false, bold: true, color: this.paleta.textoSuave })
    const idMetaValue = idEstilo({ base: false })
    const idSubtitulo = idEstilo({ base: false, bold: true, size: 11, color: this.paleta.textoEncabezado, bg: this.paleta.secundario })
    const idNota = idEstilo({ base: false, size: 9, color: this.paleta.textoSuave })
    const idCabeceraTabla = (align) =>
      idEstilo({ base: false, bold: true, color: this.paleta.textoEncabezado, bg: this.paleta.encabezadoTabla, align })

    const generadoEn = new Date().toLocaleString('es-BO')

    // Título + meta
    filasXml.push(filaXml([celdaTextoSimple(0, this.titulo, idTitulo)]))
    if (this.empresa) filasXml.push(filaXml([celdaTextoSimple(0, `Empresa: ${this.empresa}`, idSub)]))
    filasXml.push(filaXml([celdaTextoSimple(0, `Generado: ${generadoEn}`, idSub)]))
    if (this.usuario) filasXml.push(filaXml([celdaTextoSimple(0, `Reporte generado por: ${this.usuario}`, idSub)]))
    if (this.fechaOperativa) filasXml.push(filaXml([celdaTextoSimple(0, `Fecha operativa: ${this.fechaOperativa}`, idSub)]))
    filasXml.push('<Row/>')

    // --- Secciones ---
    for (const seccion of this.secciones) {
      if (seccion.tipo === 'datos') {
        for (const item of seccion.items) {
          filasXml.push(filaXml([celdaTextoSimple(0, `${item.label}:`, idMetaLabel), celdaTextoSimple(1, item.value, idMetaValue)]))
        }
        filasXml.push('<Row/>')
      } else if (seccion.tipo === 'resumen') {
        for (const item of seccion.items) {
          const idR = idEstilo({ base: false, bold: true, color: item.color || this.paleta.primario, bg: this.paleta.filaPar })
          filasXml.push(filaXml([celdaTextoSimple(0, item.label, idMetaLabel), celdaTextoSimple(1, String(item.valor ?? ''), idR)]))
        }
        filasXml.push('<Row/>')
      } else if (seccion.tipo === 'nota') {
        filasXml.push(filaXml([celdaTextoSimple(0, seccion.texto, idNota)]))
        filasXml.push('<Row/>')
      } else if (seccion.tipo === 'tabla') {
        const { columnas = [], filas = [] } = seccion.tabla || {}
        const nCols = Math.max(1, columnas.length)

        if (seccion.subtitulo) {
          filasXml.push(filaXml([celdaTextoSimple(0, seccion.subtitulo, idSubtitulo, nCols - 1)]))
        }
        if (seccion.nota) {
          filasXml.push(filaXml([celdaTextoSimple(0, seccion.nota, idNota, nCols - 1)]))
        }

        // Cabecera de tabla
        filasXml.push(
          filaXml(
            columnas.map((col, i) => {
              const c = normalizarCelda(col.label, { ...col, tipo: 'texto' })
              return celdaXml(i, { ...c, bold: true }, false)
            })
          )
        )

        // Filas de datos
        for (const fila of filas) {
          const esTotal = Boolean(fila && fila.total === true)
          const celdas = columnas.map((col, i) => {
            const celda = normalizarCelda(fila?.[col.key], col)
            if (esTotal) {
              celda.bg = celda.bg || this.paleta.filaTotal
              celda.color = celda.color || this.paleta.primario
              celda.bold = true
            }
            return celdaXml(i, celda, esTotal)
          })
          filasXml.push(filaXml(celdas))
        }
        filasXml.push('<Row/>')
      }
    }

    // --- Anchos de columna (unidades Excel ≈ caracteres) ---
    const columnasAncho = []
    const nColsMax = Math.max(2, ...[...anchos.keys()].map((k) => k + 1))
    for (let i = 0; i < nColsMax; i++) {
      const len = anchos.get(i) || 12
      columnasAncho.push(`<Column ss:AutoFitWidth="0" ss:Width="${Math.min(60, Math.max(10, len + 6))}"/>`)
    }

    const estilosXml = [...estilos.entries()].map(([def, id]) => construirStyle(id, JSON.parse(def))).join('')

    const xml =
      `<?xml version="1.0"?>\n` +
      `<?mso-application progid="Excel.Sheet"?>\n` +
      `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
      `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
      `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
      `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" ` +
      `xmlns:html="http://www.w3.org/TR/REC-html40">\n` +
      `<Styles>${estilosXml}</Styles>\n` +
      `<Worksheet ss:Name="Reporte">\n` +
      `<Table>${columnasAncho.join('')}${filasXml.join('\n')}</Table>\n` +
      `<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">` +
      `<PageSetup><Layout x:Orientation="Landscape"/></PageSetup>` +
      `</WorksheetOptions>\n` +
      `</Worksheet>\n</Workbook>`

    return new Blob(['\ufeff', xml], { type: 'application/vnd.ms-excel;charset=utf-8' })
  }

  // -----------------------------------------------------------------------
  // EXPORTACIÓN PDF (motor propio, con colores por celda y paginación)
  // -----------------------------------------------------------------------
  /**
   * @param {string} nombreBase  Base del nombre de archivo
   * @returns {{ blob: Blob, fileName: string }}
   */
  generarPdf(nombreBase = 'reporte') {
    const P = this.paleta
    const LIMITE_Y = 786
    const paginas = []
    let lienzo = crearLienzoPagina()
    let y = 30

    const nuevaPagina = (esContinuacion) => {
      paginas.push(lienzo.obtenerStream())
      lienzo = crearLienzoPagina()
      y = 30
      dibujarCabecera(esContinuacion)
    }

    const asegurarEspacio = (altoNecesario, alSaltar = null) => {
      if (y + altoNecesario > LIMITE_Y) {
        nuevaPagina(true)
        if (typeof alSaltar === 'function') alSaltar()
      }
    }

    const dibujarCabecera = (esContinuacion = false) => {
      lienzo.texto(`Generado: ${new Date().toLocaleString('es-BO')}`, lienzo.ancho - lienzo.margenX, y, {
        size: 8.5,
        colorHex: P.textoSuave,
        align: 'right',
      })
      if (this.usuario) {
        lienzo.texto(`Usuario: ${this.usuario}`, lienzo.ancho - lienzo.margenX, y + 12, {
          size: 8.5,
          bold: true,
          colorHex: P.textoSuave,
          align: 'right',
        })
        y += 12
      }
      y += 16

      const titulo = esContinuacion ? `${this.titulo} (continuación)` : this.titulo
      lienzo.texto(titulo, lienzo.ancho / 2, y, { size: 15, bold: true, colorHex: P.primario, align: 'center' })
      y += 19

      if (this.empresa) {
        lienzo.texto(`Empresa: ${this.empresa}`, lienzo.ancho / 2, y, { size: 9.5, bold: true, colorHex: P.textoSuave, align: 'center' })
        y += 15
      }
      if (this.fechaOperativa) {
        lienzo.texto(`Fecha operativa: ${this.fechaOperativa}`, lienzo.ancho / 2, y, { size: 9, colorHex: P.textoSuave, align: 'center' })
        y += 14
      }

      lienzo.lineaHorizontal(lienzo.margenX, lienzo.ancho - lienzo.margenX, y, P.primario, 1.2)
      y += 14
    }

    dibujarCabecera(false)

    // ---------- Bloque de datos (label: value) ----------
    const dibujarDatos = (items) => {
      for (const item of items) {
        asegurarEspacio(16)
        lienzo.texto(`${item.label}:`, lienzo.margenX + 4, y, { size: 9, bold: true, colorHex: P.textoSuave })
        lienzo.texto(String(item.value ?? ''), lienzo.margenX + 130, y, { size: 9, colorHex: P.texto })
        y += 15
      }
      y += 6
    }

    // ---------- Resumen (tarjetas de 2 columnas) ----------
    const dibujarResumen = (items) => {
      const alto = 30
      const anchoTarjeta = (lienzo.anchoUtil - 10) / 2
      for (let i = 0; i < items.length; i += 2) {
        asegurarEspacio(alto + 6)
        const par = items.slice(i, i + 2)
        par.forEach((item, j) => {
          const x = lienzo.margenX + j * (anchoTarjeta + 10)
          lienzo.rect(x, y, anchoTarjeta, alto, { fillHex: P.filaPar, strokeHex: P.borde, lineWidth: 0.6 })
          lienzo.texto(String(item.label ?? ''), x + 10, y + 5, { size: 7.5, colorHex: P.textoSuave })
          lienzo.texto(String(item.valor ?? ''), x + 10, y + 14, {
            size: 10.5,
            bold: true,
            colorHex: item.color || P.primario,
          })
        })
        y += alto + 6
      }
      y += 4
    }

    // ---------- Subtítulo de sección ----------
    const dibujarSubtitulo = (texto, colorOverride) => {
      asegurarEspacio(30)
      lienzo.rect(lienzo.margenX, y, lienzo.anchoUtil, 20, {
        fillHex: colorOverride || P.secundario,
        strokeHex: colorOverride || P.secundario,
        lineWidth: 0.8,
      })
      lienzo.texto(texto, lienzo.margenX + 10, y + 6, { size: 10, bold: true, colorHex: P.textoEncabezado })
      y += 20
    }

    // ---------- Tabla con estilos por celda ----------
    const resolverAnchos = (columnas, filas) => {
      const n = Math.max(1, columnas.length)
      const definidos = columnas.map((c) => Number(c.width) || 0)
      const sumaDefinidos = definidos.reduce((a, b) => a + b, 0)

      if (sumaDefinidos > 0 && definidos.every((w) => w > 0)) {
        const escala = lienzo.anchoUtil / sumaDefinidos
        return definidos.map((w) => w * escala)
      }

      const pesos = columnas.map((col, i) => {
        const size = 8.5
        let maxLen = medirTexto(col.label || '', size) + 18
        for (const fila of filas) {
          const celda = normalizarCelda(fila?.[col.key], col)
          maxLen = Math.max(maxLen, medirTexto(celda.texto, size) + 16)
        }
        return Math.max(52, maxLen)
      })
      const sumaPesos = pesos.reduce((a, b) => a + b, 0)
      return pesos.map((w) => (w / sumaPesos) * lienzo.anchoUtil)
    }

    const dibujarTabla = (seccion) => {
      const { columnas = [], filas = [] } = seccion.tabla || {}
      if (columnas.length === 0) return

      const anchos = resolverAnchos(columnas, filas)
      const altoHeader = 20

      const dibujarHeader = () => {
        let x = lienzo.margenX
        columnas.forEach((col, i) => {
          const w = anchos[i]
          lienzo.rect(x, y, w, altoHeader, { fillHex: P.encabezadoTabla, strokeHex: P.bordeFuerte, lineWidth: 0.6 })
          const celda = normalizarCelda(col.label, { ...col, tipo: 'texto', bold: true })
          const lineas = ajustarTexto(celda.texto, 8.5, w - 12)
          const yTexto = y + (altoHeader - lineas.length * 9) / 2 + 2
          lineas.forEach((ln, k) => {
            let tx = x + 6
            if (celda.align === 'center') tx = x + w / 2
            else if (celda.align === 'right') tx = x + w - 6
            lienzo.texto(ln, tx, yTexto + k * 9, { size: 8.5, bold: true, colorHex: P.textoEncabezado, align: celda.align })
          })
          x += w
        })
        y += altoHeader
      }

      dibujarSubtitulo(seccion.subtitulo || 'DETALLE', seccion.color)
      if (seccion.nota) {
        asegurarEspacio(14)
        lienzo.texto(seccion.nota, lienzo.margenX + 4, y, { size: 8, colorHex: P.textoSuave })
        y += 13
      }

      asegurarEspacio(altoHeader + 20, null)
      dibujarHeader()

      filas.forEach((fila, idx) => {
        const esTotal = Boolean(fila && (fila.esTotal === true))
        const celdas = columnas.map((col) => {
          const celda = normalizarCelda(fila?.[col.key], col)
          if (esTotal) {
            celda.bg = celda.bg || P.filaTotal
            celda.color = celda.color || P.primario
            celda.bold = true
          }
          return celda
        })

        // Alto de fila según líneas envueltas
        const lineasPorCelda = celdas.map((celda, i) => ajustarTexto(celda.texto, 8.5, anchos[i] - 12))
        const maxLineas = Math.max(1, ...lineasPorCelda.map((l) => l.length))
        const altoFila = Math.max(17, maxLineas * 9.5 + 7)

        const repetirHeader = () => dibujarHeader()
        asegurarEspacio(altoFila, repetirHeader)

        const fillFila = celdas.find((c) => c.bg)?.bg || (esTotal ? P.filaTotal : idx % 2 === 0 ? P.filaImpar : P.filaPar)

        let x = lienzo.margenX
        celdas.forEach((celda, i) => {
          const w = anchos[i]
          lienzo.rect(x, y, w, altoFila, {
            fillHex: celda.bg || fillFila,
            strokeHex: esTotal ? P.bordeFuerte : P.borde,
            lineWidth: esTotal ? 0.8 : 0.5,
          })
          const lineas = lineasPorCelda[i]
          const yTexto = y + (altoFila - lineas.length * 9) / 2 + 2
          lineas.forEach((ln, k) => {
            let tx = x + 6
            if (celda.align === 'center') tx = x + w / 2
            else if (celda.align === 'right') tx = x + w - 6
            lienzo.texto(ln, tx, yTexto + k * 9, {
              size: 8.5,
              bold: celda.bold,
              colorHex: celda.color || P.texto,
              align: celda.align,
            })
          })
          x += w
        })
        y += altoFila
      })

      y += 12
    }

    // ---------- Recorrido de secciones ----------
    for (const seccion of this.secciones) {
      if (seccion.tipo === 'datos') dibujarDatos(seccion.items)
      else if (seccion.tipo === 'resumen') dibujarResumen(seccion.items)
      else if (seccion.tipo === 'nota') {
        asegurarEspacio(16)
        lienzo.texto(seccion.texto, lienzo.margenX + 4, y, { size: 8, colorHex: P.textoSuave })
        y += 14
      } else if (seccion.tipo === 'tabla') dibujarTabla(seccion)
    }

    paginas.push(lienzo.obtenerStream())

    // ---------- Pie de página en todas las páginas ----------
    const totalPaginas = paginas.length
    const paginasFinales = paginas.map((streamBase, index) => {
      const pie = crearLienzoPagina()
      pie.lineaHorizontal(pie.margenX, pie.ancho - pie.margenX, 800, P.bordeFuerte, 0.7)
      pie.texto(this.pie, pie.margenX, 808, { size: 8, colorHex: P.textoSuave })
      pie.texto(`Página ${index + 1} de ${totalPaginas}`, pie.ancho - pie.margenX, 808, {
        size: 8,
        bold: true,
        colorHex: P.primario,
        align: 'right',
      })
      return `${streamBase}\n${pie.obtenerStream()}`
    })

    const blob = construirPdfDesdePaginas(paginasFinales)
    return { blob, fileName: `${this.nombreArchivo(nombreBase)}.pdf` }
  }
}

export default ReporteGenerico
