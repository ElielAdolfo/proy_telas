import { Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { MainLayout } from './shared/components/layout/MainLayout'
import { ProtectedLayout, NoPermission, NotFound, ConfigError } from './shared/components/guards'
import { FullLoading } from './shared/components/Spinner'
import { useEnvironment } from './shared/contexts/EnvironmentContext'
import { useAuth } from './shared/contexts/AuthContext'
import { isFirebaseConfigured } from './config/firebase'
import { getModule } from './modules/_registry'

import LoginScreen from './modules/auth/screens/LoginScreen'
import RegisterScreen from './modules/auth/screens/RegisterScreen'
import ForgotPasswordScreen from './modules/auth/screens/ForgotPasswordScreen'
import LandingScreen from './modules/landing/screens/LandingScreen'

// El modo queda definido durante la compilación de Vite.
const IS_PROD_BUILD =
  import.meta.env.MODE === 'prod' ||
  import.meta.env.MODE === 'production'

function ModuleRoute() {
  const { pathname } = useLocation()
  const { can, allSubmenus } = useAuth()

  const submenu = allSubmenus.find((s) => s.path === pathname)
  if (!submenu) return <NotFound />

  if (!can(submenu.key, 'view')) return <NoPermission />

  const Module = getModule(submenu.key)
  if (!Module) return <NotFound />

  return (
    <Suspense fallback={<FullLoading label="Cargando módulo…" />}>
      <Module />
    </Suspense>
  )
}

/**
 * Entrada:
 * HELP sin sesión  -> Landing.
 * PROD sin sesión  -> Login.
 * Con sesión       -> Panel o primer módulo autorizado.
 */
function EntryRoute() {
  const { user, loading } = useAuth()

  if (loading) {
    return <FullLoading label="Cargando…" />
  }

  if (!user) {
    if (IS_PROD_BUILD) {
      return <Navigate to="/login" replace />
    }

    return <LandingScreen />
  }

  return (
    <MainLayout>
      <HomeRoute />
    </MainLayout>
  )
}

function HomeRoute() {
  const { can, nav, loading } = useAuth()

  if (loading) return <FullLoading />

  const Dashboard = getModule('dashboard')

  if (Dashboard && can('dashboard', 'view')) {
    return (
      <Suspense fallback={<FullLoading label="Cargando módulo…" />}>
        <Dashboard />
      </Suspense>
    )
  }

  const first = nav?.[0]?.submenus?.[0]

  if (first) {
    return <Navigate to={first.path} replace />
  }

  return <NoPermission />
}

function PublicRedirect() {
  const { user, loading } = useAuth()

  if (loading) return <FullLoading />
  if (user) return <NotFound />

  return <Navigate to="/login" replace />
}

export default function App() {
  const { envId } = useEnvironment()

  if (!isFirebaseConfigured(envId)) {
    return <ConfigError />
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginScreen />} />
      <Route path="/register" element={<RegisterScreen />} />
      <Route path="/forgot-password" element={<ForgotPasswordScreen />} />

      <Route path="/" element={<EntryRoute />} />

      <Route element={<ProtectedLayout />}>
        <Route element={<MainLayout />}>
          <Route path="/:menuKey/:moduleKey" element={<ModuleRoute />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>

      <Route path="*" element={<PublicRedirect />} />
    </Routes>
  )
}