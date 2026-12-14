import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

/**
 * Devuelve el submenú ACTUAL según la ruta (pathname).
 * La navegación dinámica se basa en el campo `path` del submenú, por lo que
 * los módulos se resuelven por ruta y no por el último segmento de la URL.
 */
export function useCurrentSubmenu() {
  const { pathname } = useLocation()
  const { nav } = useAuth()
  const all = nav || []
  return all.flatMap((m) => m.submenus).find((s) => s.path === pathname) || null
}
