import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../../../shared/components/Icon'
import { Spinner } from '../../../shared/components/Spinner'
import { TutorialModal } from '../components/TutorialModal'

const MODULES = [
  {
    icon: 'gauge',
    name: 'Panel de control',
    desc: 'Métricas generales de la empresa: usuarios, empresas, sucursales y actividad reciente.',
  },
  {
    icon: 'shield',
    name: 'Administración',
    desc: 'Usuarios, roles, menús y submenús dinámicos, permisos por módulo e invitaciones.',
  },
  {
    icon: 'building',
    name: 'Organización',
    desc: 'Empresas, sucursales, almacenes y usuarios asignados a cada ubicación.',
  },
  {
    icon: 'boxes',
    name: 'Textil',
    desc: 'Catálogos (colores, telas, unidades), proveedores, stock, presupuestos y auditoría.',
  },
  {
    icon: 'coins',
    name: 'Ventas',
    desc: 'Bóveda, jornadas, cajas individuales, POS textil, arqueos, rollos y traspasos.',
  },
  {
    icon: 'history',
    name: 'Auditoría',
    desc: 'Registro de operaciones y trazabilidad completa de las acciones del sistema.',
  },
]

const ZIP_CONTENT = [
  'src/',
  'public/',
  'docs/',
  'scripts/',
  'index.html',
  'package.json',
  'vite.config.js',
  'firestore.rules',
]

/**
 * Pantalla pública de bienvenida (se muestra en «/» cuando no hay sesión).
 * Ofrece las 3 acciones principales:
 *  1. Descargar ZIP: descarga las carpetas del proyecto en un archivo .zip
 *  2. Ver aplicación: entra a la aplicación para probarla (login)
 *  3. Tutorial: guía paso a paso del sistema
 */
export default function LandingScreen() {
  const navigate = useNavigate()
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const [zipBusy, setZipBusy] = useState(false)

  // Descarga el ZIP mostrando estado de ocupado mientras el navegador recibe el archivo
  const startZipFeedback = () => {
    setZipBusy(true)
    // El navegador mantiene la descarga en segundo plano; liberamos el estado
    // al razonablemente haber comenzado la transferencia.
    window.setTimeout(() => setZipBusy(false), 2500)
  }

  return (
    <div className="landing">
      <header className="landing-topbar">
        <div className="landing-brand">
          <span className="landing-brand-logo">
            <Icon name="boxes" size={20} />
          </span>
          <span className="landing-brand-name">Sistema Modular</span>
          <span className="landing-brand-chip">Telas Olimpo</span>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/login')}>
          <Icon name="log-out" size={15} />
          Iniciar sesión
        </button>
      </header>

      <main className="landing-main">
        {/* Hero con las 3 acciones */}
        <section className="landing-hero">
          <span className="landing-badge">
            <Icon name="sparkles" size={14} />
            Demo interactiva · Entorno HELP
          </span>
          <h1 className="landing-title">
            Sistema Modular de <em>Gestión</em>
          </h1>
          <p className="landing-subtitle">
            React + Vite + Firebase con menús dinámicos, roles y permisos. Explora la demostración,
            aprende con el tutorial o descarga el código fuente del proyecto.
          </p>

          <div className="landing-actions">
            {/* 1. Descargar ZIP del proyecto */}
            <a
              className={`landing-action landing-action-primary${zipBusy ? ' busy' : ''}`}
              href="/api/project-zip"
              download="mi-sistema-web.zip"
              onClick={startZipFeedback}
              aria-label="Descargar el proyecto en ZIP"
            >
              <span className="landing-action-icon">
                {zipBusy ? <Spinner size={22} /> : <Icon name="download" size={22} />}
              </span>
              <span className="landing-action-text">
                <strong>{zipBusy ? 'Preparando descarga…' : 'Descargar ZIP'}</strong>
                <small>Descarga las carpetas del proyecto (src, public, docs, scripts y configuración).</small>
              </span>
              <Icon name="chevron-right" size={18} className="landing-action-arrow" />
            </a>

            {/* 2. Ver / entrar a la aplicación para probar */}
            <button type="button" className="landing-action" onClick={() => navigate('/login')}>
              <span className="landing-action-icon icon-emerald">
                <Icon name="play" size={22} />
              </span>
              <span className="landing-action-text">
                <strong>Ver aplicación</strong>
                <small>Entra a la aplicación para probar el sistema completo con datos de demostración.</small>
              </span>
              <Icon name="chevron-right" size={18} className="landing-action-arrow" />
            </button>

            {/* 3. Tutorial guiado */}
            <button type="button" className="landing-action" onClick={() => setTutorialOpen(true)}>
              <span className="landing-action-icon icon-amber">
                <Icon name="book" size={22} />
              </span>
              <span className="landing-action-text">
                <strong>Tutorial</strong>
                <small>Aprende a usar el sistema con una guía paso a paso en 6 lecciones.</small>
              </span>
              <Icon name="chevron-right" size={18} className="landing-action-arrow" />
            </button>
          </div>

          {/* Contenido del ZIP */}
          <div className="landing-zip-hint" aria-label="Contenido de la descarga ZIP">
            <span className="zip-hint-title">
              <Icon name="info" size={14} />
              Contenido de la descarga:
            </span>
            <div className="zip-hint-chips">
              {ZIP_CONTENT.map((item) => (
                <code key={item}>{item}</code>
              ))}
              <code>+ configuración</code>
            </div>
          </div>
        </section>

        {/* Módulos del sistema */}
        <section className="landing-section" aria-label="Módulos del sistema">
          <h2 className="landing-section-title">Módulos del sistema</h2>
          <p className="landing-section-sub">
            Todo lo que necesitas para operar la empresa, con seguridad por roles y permisos.
          </p>
          <div className="landing-grid">
            {MODULES.map((m) => (
              <article key={m.name} className="landing-card">
                <span className="landing-card-icon">
                  <Icon name={m.icon} size={20} />
                </span>
                <h3>{m.name}</h3>
                <p>{m.desc}</p>
              </article>
            ))}
          </div>
        </section>

        {/* CTA inferior */}
        <section className="landing-cta">
          <div>
            <h2>¿Listo para probarlo?</h2>
            <p>
              Ingresa con el usuario <code>admin</code> y la contraseña <code>123456</code> en el entorno HELP.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/login')}>
            <Icon name="play" size={16} />
            Entrar a la aplicación
          </button>
        </section>
      </main>

      <footer className="landing-footer">
        <span>Sistema Modular · React + Vite + Firebase</span>
        <span className="landing-footer-sep" aria-hidden="true">
          ·
        </span>
        <span>Demostración Telas Olimpo</span>
      </footer>

      <TutorialModal open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  )
}
