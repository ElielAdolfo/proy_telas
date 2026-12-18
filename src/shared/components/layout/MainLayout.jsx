import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { FullLoading } from '../Spinner'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirm } from '../../contexts/ConfirmContext'
import { useToast } from '../../contexts/ToastContext'
import { useEnvironment } from '../../contexts/EnvironmentContext'
import { logout } from '../../services/authService'

/**
 * Layout principal del sistema (usuarios autenticados).
 * Sidebar dinámico + header + contenido, responsive (requerimiento 7).
 * @param {object} props
 * @param {import('react').ReactNode} [props.children] - Contenido alternativo al <Outlet /> (usado por la ruta de entrada)
 */
export function MainLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { pathname } = useLocation()
  const { user } = useAuth()
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const toast = useToast()

  // Cierra el drawer móvil cada vez que cambia la pantalla.
  useEffect(() => setSidebarOpen(false), [pathname])

  if (!user) return null

  const handleLogout = async () => {
    const ok = await confirm({
      title: 'Cerrar sesión',
      message: '¿Está seguro de que desea cerrar la sesión actual?',
      type: 'warning',
      confirmText: 'Cerrar sesión',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await logout(envId)
      toast.info('Sesión cerrada correctamente')
    } catch {
      toast.error('No se pudo cerrar la sesión. Inténtelo de nuevo.')
    }
  }

  return (
    <div className="app-shell">
      {sidebarOpen ? (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Cerrar menú"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="app-main">
        <Header onOpenSidebar={() => setSidebarOpen(true)} onLogout={handleLogout} />
        <main className="app-content">
          <Suspense fallback={<FullLoading label="Cargando módulo…" />}>
            {children ?? <Outlet />}
          </Suspense>
        </main>
      </div>
    </div>
  )
}
