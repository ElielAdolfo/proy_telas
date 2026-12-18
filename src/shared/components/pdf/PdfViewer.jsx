
import { useEffect, useRef, useState, useCallback } from 'react'
import { Icon } from '../Icon'
import {
  registrarModalAbierto,
  desregistrarModalAbierto,
} from '../../services/botonAtrasService'

import * as pdfjsLib from 'pdfjs-dist'
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { Share } from '@capacitor/share'
import { Filesystem, Directory } from '@capacitor/filesystem'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker

// Convertir un archivo a Base64 para compartirlo en Android.
async function fileToBase64(file) {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)

  let binary = ''
  const chunkSize = 8192

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    )
  }

  return btoa(binary)
}

// Calcular distancia entre dos dedos.
function getTouchDistance(touches) {
  if (touches.length < 2) return 0

  const dx = touches[0].clientX - touches[1].clientX
  const dy = touches[0].clientY - touches[1].clientY

  return Math.sqrt(dx * dx + dy * dy)
}

export default function PdfViewer({
  file,
  fileName = 'reporte.pdf',
  onClose,
}) {
  const [pdfDocument, setPdfDocument] = useState(null)
  const [numPages, setNumPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [error, setError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [downloadUrl, setDownloadUrl] = useState('')
  const [zoom, setZoom] = useState(1)
  const [sharing, setSharing] = useState(false)

  const containerRef = useRef(null)
  const canvasRefs = useRef([])
  const renderTasksRef = useRef([])

  const pinchStartDistance = useRef(0)
  const pinchStartZoom = useRef(1)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // El visor PDF participa en la misma pila global que los modales.
  // Así, Atrás cierra primero el PDF antes de navegar a otra pantalla.
  useEffect(() => {
    if (!file) return undefined

    const id = registrarModalAbierto(() => onCloseRef.current?.())
    return () => desregistrarModalAbierto(id)
  }, [file])

  // 1. Configurar barra de estado de Android.
  useEffect(() => {
    async function configureStatusBar() {
      if (!Capacitor.isNativePlatform()) return

      try {
        await StatusBar.setOverlaysWebView({
          overlay: false,
        })

        await StatusBar.setBackgroundColor({
          color: '#64748b',
        })

        await StatusBar.setStyle({
          style: Style.Light,
        })
      } catch (err) {
        console.warn('No se pudo configurar StatusBar:', err)
      }
    }

    configureStatusBar()
  }, [])

  // 2. Crear URL temporal del PDF.
  useEffect(() => {
    if (!file) return undefined

    const url = URL.createObjectURL(file)

    setDownloadUrl(url)

    return () => {
      URL.revokeObjectURL(url)
    }
  }, [file])

  // 3. Cargar documento PDF.
  useEffect(() => {
    let cancelled = false
    let loadingTask = null

    async function loadPdf() {
      try {
        setLoading(true)
        setError('')
        setPdfDocument(null)
        setNumPages(0)
        setZoom(1)

        if (!file) {
          setLoading(false)
          return
        }

        const buffer = await file.arrayBuffer()

        if (cancelled) return

        loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(buffer),
        })

        const document = await loadingTask.promise

        if (cancelled) {
          await document.destroy()
          return
        }

        setPdfDocument(document)
        setNumPages(document.numPages)
      } catch (err) {
        if (!cancelled) {
          console.error('Error al cargar PDF:', err)

          setError(
            'No se pudo abrir el PDF. Intenta generar nuevamente el reporte.'
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    loadPdf()

    return () => {
      cancelled = true

      if (loadingTask) {
        loadingTask.destroy()
      }
    }
  }, [file])

  // 4. Renderizar las páginas y aplicar el zoom.
  useEffect(() => {
    if (!pdfDocument || !numPages) return undefined

    let cancelled = false

    async function renderPages() {
      try {
        setRendering(true)
        setError('')

        const container = containerRef.current

        if (!container) return

        const availableWidth = Math.max(
          280,
          container.clientWidth - 24
        )

        const pixelRatio = Math.min(
          window.devicePixelRatio || 1,
          2
        )

        for (
          let pageNumber = 1;
          pageNumber <= numPages;
          pageNumber++
        ) {
          if (cancelled) return

          const canvas = canvasRefs.current[pageNumber - 1]

          if (!canvas) continue

          const page = await pdfDocument.getPage(pageNumber)

          if (cancelled) return

          const originalViewport = page.getViewport({
            scale: 1,
          })

          // Zoom 1 = ajustar al ancho disponible.
          // Zoom 3 = tres veces el tamaño inicial.
          const baseScale =
            availableWidth / originalViewport.width

          const finalScale = baseScale * zoom

          const viewport = page.getViewport({
            scale: finalScale,
          })

          canvas.width = Math.floor(
            viewport.width * pixelRatio
          )

          canvas.height = Math.floor(
            viewport.height * pixelRatio
          )

          canvas.style.width = `${viewport.width}px`
          canvas.style.height = `${viewport.height}px`

          const context = canvas.getContext('2d')

          if (!context) {
            throw new Error('No se pudo crear Canvas.')
          }

          const renderTask = page.render({
            canvasContext: context,
            viewport,
            transform: [
              pixelRatio,
              0,
              0,
              pixelRatio,
              0,
              0,
            ],
          })

          renderTasksRef.current.push(renderTask)

          await renderTask.promise

          if (cancelled) return
        }
      } catch (err) {
        if (
          !cancelled &&
          err?.name !== 'RenderingCancelledException'
        ) {
          console.error('Error al renderizar:', err)

          setError(
            'Ocurrió un error al mostrar las páginas del PDF.'
          )
        }
      } finally {
        if (!cancelled) {
          setRendering(false)
        }
      }
    }

    renderPages()

    return () => {
      cancelled = true

      renderTasksRef.current.forEach((task) => {
        try {
          task.cancel()
        } catch {
          // La tarea puede haber terminado.
        }
      })

      renderTasksRef.current = []
    }
  }, [pdfDocument, numPages, zoom])

  // 5. Zoom mediante dos dedos.
  const handleTouchStart = useCallback((event) => {
    if (event.touches.length === 2) {
      pinchStartDistance.current =
        getTouchDistance(event.touches)

      pinchStartZoom.current = zoom
    }
  }, [zoom])

  const handleTouchMove = useCallback((event) => {
    if (
      event.touches.length === 2 &&
      pinchStartDistance.current > 0
    ) {
      event.preventDefault()

      const currentDistance = getTouchDistance(
        event.touches
      )

      const ratio =
        currentDistance / pinchStartDistance.current

      const newZoom = Math.min(
        3,
        Math.max(1, pinchStartZoom.current * ratio)
      )

      setZoom(Number(newZoom.toFixed(2)))
    }
  }, [])

  const handleTouchEnd = useCallback((event) => {
    if (event.touches.length < 2) {
      pinchStartDistance.current = 0
    }
  }, [])

  // 6. Descargar PDF.
  const descargarPdf = () => {
    if (!downloadUrl) return

    const link = document.createElement('a')

    link.href = downloadUrl
    link.download = fileName

    document.body.appendChild(link)
    link.click()
    link.remove()

    setMenuOpen(false)
  }

  // 7. Compartir PDF.
  const compartirPdf = async () => {
    if (!file || sharing) return

    try {
      setSharing(true)

      // Android: compartir mediante el menú nativo.
      if (Capacitor.isNativePlatform()) {
        const base64 = await fileToBase64(file)

        const safeFileName = fileName.replace(
          /[\\/:*?"<>|]/g,
          '_'
        )

        const result = await Filesystem.writeFile({
          path: safeFileName,
          data: base64,
          directory: Directory.Cache,
          recursive: true,
        })

        await Share.share({
          title: 'Compartir reporte',
          text: 'Te comparto el reporte en formato PDF.',
          files: [result.uri],
          dialogTitle: 'Compartir reporte',
        })

        setMenuOpen(false)
        return
      }

      // Navegador web compatible con compartir archivos.
      const pdfFile = new File(
        [file],
        fileName,
        { type: 'application/pdf' }
      )

      if (
        navigator.share &&
        navigator.canShare?.({ files: [pdfFile] })
      ) {
        await navigator.share({
          title: 'Reporte PDF',
          files: [pdfFile],
        })

        setMenuOpen(false)
      } else {
        // Alternativa si el navegador no permite compartir.
        descargarPdf()
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.error('Error al compartir PDF:', err)

        // Si falla compartir, el usuario todavía puede descargar.
        alert(
          'No se pudo compartir el PDF. Intenta descargarlo.'
        )
      }
    } finally {
      setSharing(false)
    }
  }

  // 8. Cerrar con Escape.
  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (menuOpen) {
          setMenuOpen(false)
        } else {
          onClose?.()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen, onClose])

  if (!file) return null

  return (
    <div className="pdfv-overlay">

      <style>{`
        .pdfv-overlay {
          position: fixed;
          inset: 0;
          z-index: 10000;
          display: flex;
          flex-direction: column;
          background: #64748b;
          overflow: hidden;
          font-family: Arial, sans-serif;
        }

        .pdfv-document {
          flex: 1;
          width: 100%;
          min-height: 0;
          overflow: auto;
          padding: 12px 12px 110px;
          box-sizing: border-box;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          touch-action: pan-x pan-y;
        }

        .pdfv-pages {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 14px;
          width: 100%;
          min-width: 100%;
        }

        .pdfv-page {
          display: block;
          flex-shrink: 0;
          max-width: none;
          height: auto;
          background: #fff;
          box-shadow: 0 2px 10px rgba(0,0,0,.25);
          border-radius: 2px;
        }

        .pdfv-status {
          color: white;
          text-align: center;
          padding: 20px;
          font-size: 14px;
        }

        .pdfv-error {
          margin: 20px;
          padding: 16px;
          background: white;
          color: #b91c1c;
          border-radius: 10px;
          text-align: center;
          font-size: 14px;
        }

        .pdfv-fab-container {
          position: fixed;
          right: 20px;
          bottom: calc(20px + env(safe-area-inset-bottom, 0px));
          z-index: 10002;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 12px;
        }

        .pdfv-fab-main {
          width: 58px;
          height: 58px;
          border: none;
          border-radius: 50%;
          background: #2563eb;
          color: white;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 5px 18px rgba(0,0,0,.35);
          transition: transform .2s, background .2s;
          -webkit-tap-highlight-color: transparent;
        }

        .pdfv-fab-main:active {
          transform: scale(.93);
        }

        .pdfv-fab-main.open {
          background: #1e40af;
          transform: rotate(90deg);
        }

        .pdfv-fab-actions {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 10px;
        }

        .pdfv-fab-action {
          display: flex;
          align-items: center;
          gap: 12px;
          border: none;
          border-radius: 30px;
          padding: 10px 17px;
          background: white;
          color: #172033;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          box-shadow: 0 3px 12px rgba(0,0,0,.25);
          min-height: 44px;
          -webkit-tap-highlight-color: transparent;
        }

        .pdfv-fab-action:active {
          transform: scale(.96);
        }

        .pdfv-fab-action.close {
          color: #dc2626;
        }

        .pdfv-fab-action:disabled {
          opacity: .6;
          cursor: wait;
        }

        .pdfv-page-counter {
          position: fixed;
          bottom: calc(30px + env(safe-area-inset-bottom, 0px));
          left: 16px;
          z-index: 10001;
          color: white;
          background: rgba(15,23,42,.75);
          padding: 7px 12px;
          border-radius: 20px;
          font-size: 12px;
          pointer-events: none;
        }

        @media(max-width: 600px) {
          .pdfv-document {
            padding: 8px 5px 100px;
          }

          .pdfv-fab-container {
            right: 15px;
            bottom: calc(15px + env(safe-area-inset-bottom, 0px));
          }

          .pdfv-fab-main {
            width: 54px;
            height: 54px;
          }

          .pdfv-page-counter {
            bottom: calc(25px + env(safe-area-inset-bottom, 0px));
            left: 10px;
          }
        }
      `}</style>

      {/* Visor del PDF */}
      <div
        className="pdfv-document"
        ref={containerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {loading && (
          <div className="pdfv-status">
            Cargando documento PDF...
          </div>
        )}

        {!loading && error && (
          <div className="pdfv-error">
            {error}
          </div>
        )}

        {!loading && !error && pdfDocument && (
          <div className="pdfv-pages">
            {Array.from(
              { length: numPages },
              (_, index) => (
                <canvas
                  key={index}
                  ref={(element) => {
                    canvasRefs.current[index] = element
                  }}
                  className="pdfv-page"
                />
              )
            )}
          </div>
        )}

        {rendering && (
          <div className="pdfv-status">
            Preparando páginas...
          </div>
        )}
      </div>

      {/* Información de páginas y zoom */}
      {pdfDocument && !loading && (
        <div className="pdfv-page-counter">
          {numPages} páginas · {Math.round(zoom * 100)}%
        </div>
      )}

      {/* Menú flotante */}
      <div className="pdfv-fab-container">

        {menuOpen && (
          <div className="pdfv-fab-actions">

            <button
              type="button"
              className="pdfv-fab-action"
              onClick={compartirPdf}
              disabled={sharing}
            >
              <Icon name="share-2" size={19} />
              {sharing ? 'Preparando...' : 'Compartir PDF'}
            </button>

            <button
              type="button"
              className="pdfv-fab-action"
              onClick={descargarPdf}
              disabled={!downloadUrl}
            >
              <Icon name="download" size={19} />
              Descargar PDF
            </button>

            <button
              type="button"
              className="pdfv-fab-action close"
              onClick={onClose}
            >
              <Icon name="x" size={19} />
              Cerrar visor
            </button>

          </div>
        )}

        <button
          type="button"
          className={`pdfv-fab-main ${menuOpen ? 'open' : ''}`}
          onClick={() => setMenuOpen((previous) => !previous)}
          aria-label={menuOpen ? 'Cerrar acciones' : 'Abrir acciones'}
          aria-expanded={menuOpen}
        >
          <Icon
            name={menuOpen ? 'x' : 'menu'}
            size={25}
          />
        </button>

      </div>

    </div>
  )
}
