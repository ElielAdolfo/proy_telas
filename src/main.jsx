import React, { useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { EnvironmentProvider } from './shared/contexts/EnvironmentContext'
import { ToastProvider, useToast } from './shared/contexts/ToastContext'
import { ConnectividadProvider } from './shared/contexts/ConnectividadContext'
import { ConfirmProvider } from './shared/contexts/ConfirmContext'
import { AuthProvider } from './shared/contexts/AuthContext'
import { iniciarBotonAtras } from './shared/services/botonAtrasService'
import './styles/index.css'

function BotonAtrasAviso() {
  const toast = useToast()

  useEffect(() => {
    const mostrarAviso = () => {
      toast.info('Presiona Atrás nuevamente dentro de 2 segundos para salir.')
    }

    window.addEventListener('app:back-exit-warning', mostrarAviso)
    return () => {
      window.removeEventListener('app:back-exit-warning', mostrarAviso)
    }
  }, [toast])

  return null
}

// Instala una sola vez el listener nativo de Capacitor.
iniciarBotonAtras()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <EnvironmentProvider>
      <ToastProvider>
        <BotonAtrasAviso />
        <ConnectividadProvider>
          <ConfirmProvider>
            <AuthProvider>
              <BrowserRouter>
                <App />
              </BrowserRouter>
            </AuthProvider>
          </ConfirmProvider>
        </ConnectividadProvider>
      </ToastProvider>
    </EnvironmentProvider>
  </React.StrictMode>
)
