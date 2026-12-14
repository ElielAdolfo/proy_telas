const limpiarTexto = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')

const money = (value) => `${(Number(value) || 0).toFixed(2)} Bs`

const numero = (value) => Number(value || 0)

const metrosStr = (value) => `${numero(value).toFixed(2)} m`

/**
 * Ancho aproximado en puntos tipográficos para Helvetica estándar (WinAnsi).
 * Permite centrar y alinear a la derecha con precisión en PDF 1.4.
 */
const medirTexto = (texto, size) => {
  const limpio = String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')

  let unidades = 0
  for (let i = 0; i < limpio.length; i++) {
    const ch = limpio[i]
    if (ch === ' ') unidades += 278
    else if ('ilIjtfr1.,;:|!'.includes(ch)) unidades += 278
    else if ('mwMW@#%'.includes(ch)) unidades += 833
    else if (ch === ch.toUpperCase() && /[A-Z]/.test(ch)) unidades += 640
    else unidades += 520
  }

  return (unidades / 1000) * size
}

const truncarTexto = (texto, size, maxWidth) => {
  const raw = String(texto ?? '').trim()
  if (!raw) return ''
  if (medirTexto(raw, size) <= maxWidth) return raw

  const sufijo = '...'
  const maxSinPuntos = Math.max(0, maxWidth - medirTexto(sufijo, size))
  let out = ''

  for (let i = 0; i < raw.length; i++) {
    const candidato = out + raw[i]
    if (medirTexto(candidato, size) > maxSinPuntos) break
    out = candidato
  }

  return `${out.trimEnd()}${sufijo}`
}

/**
 * Convierte un color hexadecimal (#RRGGBB) a tripleta RGB normalizada (0..1)
 * para operadores rg / RG de PDF.
 */
const hexRgb = (hex) => {
  const clean = String(hex || '#000000').replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`
}

const PALETA = {
  primario: '#1E3A5F',      // Azul marino institucional
  secundario: '#0F766E',    // Verde azulado para acentos / totales
  encabezadoTabla: '#1E3A5F',
  filaPar: '#F8FAFC',
  filaImpar: '#FFFFFF',
  filaTotalSucursal: '#E0F2FE',
  filaTotalGeneral: '#DBEAFE',
  borde: '#CBD5E1',
  bordeFuerte: '#94A3B8',
  texto: '#0F172A',
  textoSuave: '#475569',
  blanco: '#FFFFFF',
  vacioBg: '#FFFBEB',
  vacioBorde: '#FDE68A',
  vacioTexto: '#92400E',
}

/**
 * Motor PDF autónomo A4 (595 x 842 pt) con soporte de tablas,
 * colores RGB, alineación izquierda / centro / derecha y paginación.
 */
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
  pdf += `xref\n0 ${objetos.length + 1}\n`
  pdf += '0000000000 65535 f \n'

  for (let i = 1; i <= objetos.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }

  pdf +=
    `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogoId} 0 R >>\n` +
    `startxref\n${xref}\n%%EOF`

  return new Blob([new TextEncoder().encode(pdf)], { type: 'application/pdf' })
}

/**
 * Helper de dibujo de alto nivel sobre un stream de página.
 */
function crearLienzoPagina() {
  const ancho = 595
  const alto = 842
  const margenX = 36
  const anchoUtil = ancho - margenX * 2 // 523 pt

  let ops = ''

  const setFillHex = (hex) => {
    ops += `${hexRgb(hex)} rg\n`
  }

  const setStrokeHex = (hex) => {
    ops += `${hexRgb(hex)} RG\n`
  }

  const rect = (x, yTop, w, h, { fillHex, strokeHex, lineWidth = 0.6 } = {}) => {
    const yPdf = alto - yTop - h
    ops += `${lineWidth} w\n`
    if (fillHex) setFillHex(fillHex)
    if (strokeHex) setStrokeHex(strokeHex)

    if (fillHex && strokeHex) {
      ops += `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B\n`
    } else if (fillHex) {
      ops += `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`
    } else if (strokeHex) {
      ops += `${x.toFixed(2)} ${yPdf.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S\n`
    }
  }

  const lineaHorizontal = (x1, x2, yTop, colorHex = PALETA.borde, width = 0.7) => {
    const yPdf = alto - yTop
    setStrokeHex(colorHex)
    ops += `${width} w ${x1.toFixed(2)} ${yPdf.toFixed(2)} m ${x2.toFixed(2)} ${yPdf.toFixed(2)} l S\n`
  }

  /**
   * Dibuja texto usando coordenada Y desde el borde superior (yTop).
   * align: 'left' | 'center' | 'right'
   */
  const texto = (
    raw,
    x,
    yTop,
    {
      size = 9,
      bold = false,
      colorHex = PALETA.texto,
      align = 'left',
      maxWidth = null,
    } = {}
  ) => {
    const contenido = maxWidth ? truncarTexto(raw, size, maxWidth) : String(raw ?? '')
    const anchoTexto = medirTexto(contenido, size)

    let posX = x
    if (align === 'center') posX = x - anchoTexto / 2
    else if (align === 'right') posX = x - anchoTexto

    const yPdf = alto - yTop - size * 0.78
    const fontKey = bold ? 'F2' : 'F1'

    setFillHex(colorHex)
    ops += `BT /${fontKey} ${size} Tf ${posX.toFixed(2)} ${yPdf.toFixed(2)} Td (${limpiarTexto(contenido)}) Tj ET\n`
  }

  return {
    ancho,
    alto,
    margenX,
    anchoUtil,
    rect,
    lineaHorizontal,
    texto,
    obtenerStream: () => ops,
  }
}

/**
 * Generador PDF legado para reportes lineales simples.
 */
function generarDocumentoPdf({ titulo, subtitulo, lineas }) {
  const porPagina = 46
  const paginas = []

  for (let i = 0; i < lineas.length; i += porPagina) {
    paginas.push(lineas.slice(i, i + porPagina))
  }
  if (!paginas.length) paginas.push([])

  const streams = paginas.map((lineasPagina, indice) => {
    const c = crearLienzoPagina()
    let yTop = 36

    c.texto(titulo, c.margenX, yTop, { size: 16, bold: true, colorHex: PALETA.primario })
    c.texto(subtitulo, c.ancho - c.margenX, yTop + 4, {
      size: 8.5,
      colorHex: PALETA.textoSuave,
      align: 'right',
    })

    yTop += 26
    c.lineaHorizontal(c.margenX, c.ancho - c.margenX, yTop, PALETA.bordeFuerte, 0.8)
    yTop += 14

    for (const linea of lineasPagina) {
      if (linea.tipo === 'titulo') {
        c.texto(linea.texto, c.margenX, yTop, { size: 11, bold: true, colorHex: PALETA.primario })
        yTop += 18
      } else if (linea.tipo === 'separador') {
        c.lineaHorizontal(c.margenX, c.ancho - c.margenX, yTop, PALETA.borde, 0.6)
        yTop += 10
      } else {
        c.texto(linea.texto, linea.x || c.margenX, yTop, {
          size: linea.size || 8.5,
          bold: Boolean(linea.bold),
        })
        yTop += linea.salto || 14
      }
    }

    c.lineaHorizontal(c.margenX, c.ancho - c.margenX, 804, PALETA.borde, 0.6)
    c.texto(
      `Sistema de gestion textil - Pagina ${indice + 1} de ${paginas.length}`,
      c.ancho / 2,
      812,
      { size: 8, colorHex: PALETA.textoSuave, align: 'center' }
    )

    return c.obtenerStream()
  })

  return construirPdfDesdePaginas(streams)
}

/**
 * REPORTE 1: Ventas del día por usuario.
 */
export function crearPdfVentasDiaPorUsuario({
  empresaNombre,
  fecha,
  sucursalNombre,
  usuarios = [],
  total = {},
}) {
  const lineas = [
    { tipo: 'titulo', texto: 'RESUMEN DE VENTAS POR USUARIO' },
    { texto: `Empresa: ${empresaNombre}` },
    { texto: `Fecha operativa: ${fecha}` },
    { texto: `Sucursal: ${sucursalNombre}` },
    { tipo: 'separador' },
    { texto: 'DETALLE DE VENDEDORES', bold: true },
    { tipo: 'separador' },
  ]

  for (const usuario of usuarios) {
    lineas.push(
      { tipo: 'titulo', texto: usuario.usuarioNombre },
      { texto: `Usuario: ${usuario.usuarioUsername || usuario.usuarioId}` },
      { texto: `Sucursales: ${(usuario.sucursales || []).join(', ')}` },
      { texto: `Ventas completadas: ${usuario.cantidadVentas}` },
      { texto: `Total vendido: ${money(usuario.totalBs)}` },
      { texto: `Ventas anuladas: ${usuario.cantidadAnuladas}` },
      { texto: `Monto anulado: ${money(usuario.anuladasBs)}` },
      { tipo: 'separador' },
    )
  }

  lineas.push(
    { tipo: 'titulo', texto: 'TOTALES GENERALES' },
    { texto: `Cantidad de ventas: ${numero(total.cantidadVentas)}` },
    { texto: `Total vendido: ${money(total.totalBs)}` },
    { texto: `Cantidad anuladas: ${numero(total.cantidadAnuladas)}` },
    { texto: `Monto anulado: ${money(total.anuladasBs)}` },
  )

  return generarDocumentoPdf({
    titulo: 'VENTAS DEL DIA POR USUARIO',
    subtitulo: `Generado: ${new Date().toLocaleString('es-BO')}`,
    lineas,
  })
}

/**
 * REPORTE 2: Stock actual por sucursal.
 * - "Generado: ..." alineado a la derecha arriba.
 * - Debajo, centrado: nombre del reporte y empresa.
 * - Tablas estilizadas con colores, alineaciones correctas y totales claros.
 */
export function crearPdfStockActualPorSucursal({
  empresaNombre,
  generadoEn,
  sucursales = [],
}) {
  const LIMITE_Y = 788 // Espacio reservado para pie de página

  // Definición de columnas de tabla (suma = 523 pt)
  const COLS = [
    { key: 'producto', label: 'Proveedor / Tela / Color', width: 253, align: 'left' },
    { key: 'cerrados', label: 'Cerrados', width: 80, align: 'center' },
    { key: 'abiertos', label: 'Abiertos', width: 80, align: 'center' },
    { key: 'metros', label: 'Metros disp.', width: 110, align: 'right' },
  ]

  const paginasComandos = []
  let lienzo = crearLienzoPagina()
  let y = 32

  const dibujarEncabezadoPagina = (esContinuacion = false) => {
    lienzo = crearLienzoPagina()
    y = 30

    // 1. "Generado: ..." alineado a la derecha en la parte superior
    lienzo.texto(
      `Generado: ${generadoEn || new Date().toLocaleString('es-BO')}`,
      lienzo.ancho - lienzo.margenX,
      y,
      {
        size: 8.5,
        bold: true,
        colorHex: PALETA.textoSuave,
        align: 'right',
      }
    )

    y += 18

    // 2. Debajo, centrado: nombre del reporte y empresa
    lienzo.texto(
      esContinuacion
        ? 'STOCK ACTUAL POR SUCURSAL (CONTINUACION)'
        : 'STOCK ACTUAL POR SUCURSAL',
      lienzo.ancho / 2,
      y,
      {
        size: 15,
        bold: true,
        colorHex: PALETA.primario,
        align: 'center',
      }
    )

    y += 19

    lienzo.texto(
      `Empresa: ${empresaNombre || '-'}`,
      lienzo.ancho / 2,
      y,
      {
        size: 9.5,
        bold: true,
        colorHex: PALETA.textoSuave,
        align: 'center',
      }
    )

    y += 15
    lienzo.lineaHorizontal(
      lienzo.margenX,
      lienzo.ancho - lienzo.margenX,
      y,
      PALETA.primario,
      1.2
    )
    y += 14
  }

  const asegurarEspacio = (altoNecesario, contextFn = null) => {
    if (y + altoNecesario > LIMITE_Y) {
      paginasComandos.push(lienzo.obtenerStream())
      dibujarEncabezadoPagina(true)
      if (typeof contextFn === 'function') {
        contextFn()
      }
    }
  }

  const dibujarCabeceraSucursal = (sucursal, esContinuacion = false) => {
    const altoBanner = 24
    lienzo.rect(lienzo.margenX, y, lienzo.anchoUtil, altoBanner, {
      fillHex: PALETA.primario,
      strokeHex: PALETA.primario,
      lineWidth: 0.8,
    })

    const tituloSuc = esContinuacion
      ? `${sucursal.branchNombre} (cont.)`
      : sucursal.branchNombre

    lienzo.texto(tituloSuc, lienzo.margenX + 10, y + 7, {
      size: 10,
      bold: true,
      colorHex: PALETA.blanco,
      align: 'left',
      maxWidth: 350,
    })

    lienzo.texto(
      `${(sucursal.productos || []).length} productos`,
      lienzo.ancho - lienzo.margenX - 10,
      y + 8,
      {
        size: 8.5,
        bold: true,
        colorHex: PALETA.blanco,
        align: 'right',
      }
    )

    y += altoBanner
  }

  const dibujarCabeceraTabla = () => {
    const altoHeader = 22
    let xCursor = lienzo.margenX

    for (const col of COLS) {
      lienzo.rect(xCursor, y, col.width, altoHeader, {
        fillHex: '#E2E8F0',
        strokeHex: PALETA.bordeFuerte,
        lineWidth: 0.6,
      })

      let textX = xCursor + 8
      if (col.align === 'center') textX = xCursor + col.width / 2
      else if (col.align === 'right') textX = xCursor + col.width - 8

      lienzo.texto(col.label, textX, y + 6.5, {
        size: 8.5,
        bold: true,
        colorHex: PALETA.primario,
        align: col.align,
        maxWidth: col.width - 14,
      })

      xCursor += col.width
    }

    y += altoHeader
  }

  const dibujarFilaTabla = (
    valores,
    {
      fillHex = PALETA.blanco,
      bold = false,
      colorHex = PALETA.texto,
      altoFila = 24,
      subtituloFila = '',
      esTotal = false,
    } = {}
  ) => {
    let xCursor = lienzo.margenX

    for (let i = 0; i < COLS.length; i++) {
      const col = COLS[i]
      lienzo.rect(xCursor, y, col.width, altoFila, {
        fillHex,
        strokeHex: esTotal ? PALETA.bordeFuerte : PALETA.borde,
        lineWidth: esTotal ? 0.8 : 0.5,
      })

      let textX = xCursor + 8
      if (col.align === 'center') textX = xCursor + col.width / 2
      else if (col.align === 'right') textX = xCursor + col.width - 8

      if (i === 0 && subtituloFila) {
        lienzo.texto(valores[i], textX, y + 4, {
          size: 8.5,
          bold: true,
          colorHex,
          align: 'left',
          maxWidth: col.width - 14,
        })
        lienzo.texto(subtituloFila, textX, y + 14, {
          size: 7.5,
          bold: false,
          colorHex: PALETA.textoSuave,
          align: 'left',
          maxWidth: col.width - 14,
        })
      } else {
        const yTexto = subtituloFila ? y + 8 : y + (altoFila - 8.5) / 2
        lienzo.texto(valores[i], textX, yTexto, {
          size: esTotal ? 8.8 : 8.5,
          bold: bold || esTotal,
          colorHex,
          align: col.align,
          maxWidth: col.width - 14,
        })
      }

      xCursor += col.width
    }

    y += altoFila
  }

  const dibujarSubfilaRollo = (rollo) => {
    const altoRollo = 16
    lienzo.rect(lienzo.margenX, y, lienzo.anchoUtil, altoRollo, {
      fillHex: '#F1F5F9',
      strokeHex: PALETA.borde,
      lineWidth: 0.4,
    })

    lienzo.texto(
      `  -> Rollo #${rollo.numeroRollo || rollo.id || '-'}`,
      lienzo.margenX + 16,
      y + 4.5,
      {
        size: 7.5,
        colorHex: PALETA.textoSuave,
        align: 'left',
        maxWidth: 320,
      }
    )

    lienzo.texto(
      metrosStr(rollo.metrosDisponibles),
      lienzo.ancho - lienzo.margenX - 8,
      y + 4.5,
      {
        size: 7.5,
        bold: true,
        colorHex: PALETA.secundario,
        align: 'right',
        maxWidth: 100,
      }
    )

    y += altoRollo
  }

  // --- Inicio del documento ---
  dibujarEncabezadoPagina(false)

  let totalGeneralCerrados = 0
  let totalGeneralAbiertos = 0
  let totalGeneralMetros = 0

  for (const sucursal of sucursales) {
    const cerradosSuc = numero(sucursal.totalRollosCerrados)
    const abiertosSuc = numero(sucursal.totalRollosAbiertos)
    const metrosSuc = numero(sucursal.totalMetrosAbiertos)

    totalGeneralCerrados += cerradosSuc
    totalGeneralAbiertos += abiertosSuc
    totalGeneralMetros += metrosSuc

    const productos = sucursal.productos || []

    asegurarEspacio(72)
    dibujarCabeceraSucursal(sucursal, false)

    if (productos.length === 0) {
      lienzo.rect(lienzo.margenX, y, lienzo.anchoUtil, 24, {
        fillHex: PALETA.vacioBg,
        strokeHex: PALETA.vacioBorde,
        lineWidth: 0.6,
      })
      lienzo.texto(
        'Esta sucursal no registra stock disponible.',
        lienzo.ancho / 2,
        y + 8,
        {
          size: 8.5,
          bold: true,
          colorHex: PALETA.vacioTexto,
          align: 'center',
        }
      )
      y += 24
    } else {
      dibujarCabeceraTabla()

      const repetirCabeceraEnSalto = () => {
        dibujarCabeceraSucursal(sucursal, true)
        dibujarCabeceraTabla()
      }

      productos.forEach((producto, idx) => {
        const rollosAbiertos = producto.rollosAbiertos || []
        const altoFila = 25
        const altoExtraRollos = rollosAbiertos.length * 16

        asegurarEspacio(altoFila + altoExtraRollos, repetirCabeceraEnSalto)

        const detalleTelaColor = [producto.telaNombre, producto.colorNombre]
          .filter(Boolean)
          .join(' · ')

        dibujarFilaTabla(
          [
            producto.proveedorNombre || 'Proveedor',
            String(numero(producto.rollosCerrados)),
            String(numero(producto.cantidadRollosAbiertos)),
            metrosStr(producto.metrosAbiertos),
          ],
          {
            fillHex: idx % 2 === 0 ? PALETA.filaImpar : PALETA.filaPar,
            subtituloFila: detalleTelaColor || '-',
            altoFila,
          }
        )

        for (const rollo of rollosAbiertos) {
          dibujarSubfilaRollo(rollo)
        }
      })

      asegurarEspacio(24, repetirCabeceraEnSalto)

      // Fila de totales de la sucursal
      dibujarFilaTabla(
        [
          `TOTAL ${String(sucursal.branchNombre || 'SUCURSAL').toUpperCase()}`,
          String(cerradosSuc),
          String(abiertosSuc),
          metrosStr(metrosSuc),
        ],
        {
          fillHex: PALETA.filaTotalSucursal,
          colorHex: PALETA.primario,
          altoFila: 22,
          esTotal: true,
        }
      )
    }

    y += 14
  }

  // --- Bloque de Totales Generales ---
  asegurarEspacio(84)

  lienzo.rect(lienzo.margenX, y, lienzo.anchoUtil, 22, {
    fillHex: PALETA.secundario,
    strokeHex: PALETA.secundario,
    lineWidth: 0.8,
  })
  lienzo.texto('TOTALES GENERALES DEL INVENTARIO', lienzo.ancho / 2, y + 7, {
    size: 9.5,
    bold: true,
    colorHex: PALETA.blanco,
    align: 'center',
  })
  y += 22

  dibujarFilaTabla(
    [
      `Total (${sucursales.length} sucursales)`,
      String(totalGeneralCerrados),
      String(totalGeneralAbiertos),
      metrosStr(totalGeneralMetros),
    ],
    {
      fillHex: PALETA.filaTotalGeneral,
      colorHex: PALETA.primario,
      altoFila: 24,
      esTotal: true,
    }
  )

  paginasComandos.push(lienzo.obtenerStream())

  // Pie de página con número total real de páginas
  const totalPaginas = paginasComandos.length
  const paginasFinales = paginasComandos.map((streamBase, index) => {
    const pie = crearLienzoPagina()
    pie.lineaHorizontal(
      pie.margenX,
      pie.ancho - pie.margenX,
      802,
      PALETA.bordeFuerte,
      0.7
    )
    pie.texto(
      'Sistema de gestion textil - Stock actual por sucursal',
      pie.margenX,
      810,
      {
        size: 8,
        colorHex: PALETA.textoSuave,
        align: 'left',
      }
    )
    pie.texto(
      `Pagina ${index + 1} de ${totalPaginas}`,
      pie.ancho - pie.margenX,
      810,
      {
        size: 8,
        bold: true,
        colorHex: PALETA.primario,
        align: 'right',
      }
    )
    return `${streamBase}\n${pie.obtenerStream()}`
  })

  return construirPdfDesdePaginas(paginasFinales)
}