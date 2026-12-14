import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '../../../shared/components/Modal'
import { Icon } from '../../../shared/components/Icon'

/**
 * Tutorial guiado del sistema (paso a paso).
 * Se abre desde la pantalla de inicio mediante el botón «Tutorial» y
 * explica los entornos, credenciales de prueba, módulos y el flujo de ventas.
 */
export function TutorialModal({ open, onClose }) {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)

  // Reinicia al primer paso cada vez que se abre
  useEffect(() => {
    if (open) setStep(0)
  }, [open])

  const steps = useMemo(
    () => [
      {
        icon: 'sparkles',
        accent: 'var(--primary)',
        title: 'Bienvenido al Sistema Modular',
        intro: 'Una plataforma integral para gestionar toda la empresa desde un solo lugar.',
        bullets: [
          'Menús dinámicos: cada usuario ve solo los módulos de su rol.',
          'Roles y permisos granulares por módulo y acción.',
          'Diseñado para el rubro textil (Telas Olimpo) pero adaptable a cualquier negocio.',
        ],
      },
      {
        icon: 'globe',
        accent: 'var(--info)',
        title: 'Entornos HELP y PROD',
        intro: 'El sistema trabaja con espacios de datos completamente aislados.',
        bullets: [
          'HELP: entorno de pruebas con datos de demostración.',
          'PROD: entorno de producción con datos reales.',
          'Cambia de entorno con el selector de la esquina superior izquierda en la pantalla de acceso.',
        ],
      },
      {
        icon: 'key',
        accent: 'var(--warning)',
        title: 'Credenciales de prueba',
        intro: 'Explora el sistema completo con el usuario demo del entorno HELP.',
        credential: { user: 'admin', pass: '123456' },
        bullets: [
          'El rol SUPERADMIN accede a todos los módulos sin restricciones.',
          'También puedes registrarte con una cuenta nueva y asignarle permisos.',
        ],
      },
      {
        icon: 'layers',
        accent: 'var(--primary)',
        title: 'Módulos del sistema',
        intro: 'Cuatro grandes módulos organizan toda la operación.',
        bullets: [
          'Panel de control: métricas generales de la empresa.',
          'Administración: usuarios, roles, menús, submenús, permisos e invitaciones.',
          'Organización: empresas, sucursales, almacenes y usuarios por ubicación.',
          'Textil: catálogos, proveedores, stock, presupuestos, gastos y auditoría.',
        ],
      },
      {
        icon: 'coins',
        accent: 'var(--success)',
        title: 'Flujo de ventas',
        intro: 'La jerarquía financiera se bloquea en cascada, de arriba hacia abajo.',
        flow: ['Bóveda', 'Jornada', 'Cajas', 'POS', 'Arqueo'],
        bullets: [
          'La bóveda es el nivel más alto (solo ADMIN_EMPRESA) y consolida el dinero de las cajas.',
          'Cada día se abre una jornada por sucursal y, dentro de ella, cajas individuales.',
          'El POS vende rollos cerrados o metros sueltos; las ventas anuladas nunca se borran.',
          'Al cerrar la caja se realiza el arqueo con cortes bolivianos y pagos QR/banco.',
        ],
      },
      {
        icon: 'check-circle',
        accent: 'var(--primary)',
        title: 'Listo para empezar',
        intro: 'Ya sabes cómo funciona el sistema. ¡Explora libremente!',
        bullets: [
          'Descarga el código fuente en ZIP desde la pantalla de inicio si deseas instalarlo.',
          'Ingresa con admin / 123456 en el entorno HELP.',
          'Navega con el menú lateral: cada módulo muestra su descripción en el encabezado.',
        ],
      },
    ],
    []
  )

  const total = steps.length
  const current = steps[step]
  const isLast = step === total - 1

  const goNext = () => setStep((s) => Math.min(s + 1, total - 1))
  const goPrev = () => setStep((s) => Math.max(s - 1, 0))
  const goLogin = () => {
    onClose?.()
    navigate('/login')
  }

  return (
    <Modal open={open} onClose={onClose} title="Tutorial del sistema" size="lg">
      <div className="tutorial" role="region" aria-label="Tutorial del sistema">
        {/* Indicador de progreso */}
        <div className="tutorial-progress" aria-hidden="true">
          <div className="tutorial-dots">
            {steps.map((s, i) => (
              <button
                key={s.title}
                type="button"
                className={`tutorial-dot${i === step ? ' active' : ''}${i < step ? ' done' : ''}`}
                onClick={() => setStep(i)}
                aria-label={`Ir al paso ${i + 1}: ${s.title}`}
              />
            ))}
          </div>
          <span className="tutorial-count">
            Paso {step + 1} de {total}
          </span>
        </div>

        {/* Contenido del paso */}
        <div className="tutorial-step" key={step}>
          <span className="tutorial-icon" style={{ color: current.accent }}>
            <Icon name={current.icon} size={26} />
          </span>
          <h4 className="tutorial-title">{current.title}</h4>
          <p className="tutorial-intro">{current.intro}</p>

          {current.credential ? (
            <div className="tutorial-credential">
              <div className="cred-row">
                <span className="cred-label">Usuario</span>
                <code>{current.credential.user}</code>
              </div>
              <div className="cred-row">
                <span className="cred-label">Contraseña</span>
                <code>{current.credential.pass}</code>
              </div>
            </div>
          ) : null}

          {current.flow ? (
            <div className="tutorial-flow" aria-label="Jerarquía del flujo de ventas">
              {current.flow.map((item, i) => (
                <span key={item} className="tutorial-flow-item-wrap">
                  {i > 0 ? <Icon name="chevron-right" size={14} className="flow-arrow" /> : null}
                  <span className="tutorial-flow-item">{item}</span>
                </span>
              ))}
            </div>
          ) : null}

          <ul className="tutorial-bullets">
            {current.bullets.map((b) => (
              <li key={b}>
                <Icon name="check-circle" size={15} />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Navegación */}
        <div className="tutorial-nav">
          {!isLast ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Saltar tutorial
            </button>
          ) : (
            <span />
          )}
          <div className="tutorial-nav-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={goPrev} disabled={step === 0}>
              <Icon name="arrow-left" size={15} />
              Anterior
            </button>
            {isLast ? (
              <>
                <button type="button" className="btn btn-outline btn-sm" onClick={goLogin}>
                  Explorar por mi cuenta
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={goLogin}>
                  <Icon name="play" size={15} />
                  Ir a la aplicación
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={goNext}>
                Siguiente
                <Icon name="chevron-right" size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
