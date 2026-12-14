
import { useEffect, useState } from 'react'
import { Icon } from '../Icon'

export default function PdfViewer({
  file,
  fileName = 'reporte.pdf',
  onClose,
}) {
  const [url, setUrl] = useState('')

  useEffect(() => {
    if (!file) {
      setUrl('')
      return undefined
    }

    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)

    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  if (!file || !url) return null

  return (
    <div className="pdfv-overlay">
      <style>{`
        .pdfv-overlay {
          position: fixed;
          inset: 0;
          z-index: 10000;
          background: rgba(15,23,42,.85);
          display: flex;
          flex-direction: column;
        }
        .pdfv-header {
          min-height: 56px;
          padding: 9px 14px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          background: #fff;
          color: #172033;
        }
        .pdfv-title {
          font-size: 13px;
          font-weight: 700;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .pdfv-actions {
          display: flex;
          gap: 8px;
          flex-shrink: 0;
        }
        .pdfv-actions button, .pdfv-actions a {
          border: 1px solid #dbe2ea;
          border-radius: 7px;
          padding: 8px 11px;
          background: white;
          color: #172033;
          cursor: pointer;
          text-decoration: none;
          font-size: 12px;
        }
        .pdfv-frame {
          flex: 1;
          width: 100%;
          min-height: 0;
          border: 0;
          background: #64748b;
        }
        @media(max-width:600px) {
          .pdfv-header { padding: 8px; }
          .pdfv-title { max-width: 110px; }
          .pdfv-actions button, .pdfv-actions a {
            padding: 8px;
            font-size: 11px;
          }
        }
      `}</style>

      <header className="pdfv-header">
        <div className="pdfv-title">{fileName}</div>

        <div className="pdfv-actions">
          <a href={url} download={fileName}>
            <Icon name="download" size={14} /> Descargar
          </a>

          <button type="button" onClick={onClose}>
            <Icon name="x" size={15} /> Cerrar
          </button>
        </div>
      </header>

      <iframe
        className="pdfv-frame"
        src={url}
        title={`Visor ${fileName}`}
      />
    </div>
  )
}
