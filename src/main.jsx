import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { EnvironmentProvider } from './shared/contexts/EnvironmentContext'
import { ToastProvider } from './shared/contexts/ToastContext'
import { ConnectividadProvider } from './shared/contexts/ConnectividadContext'
import { ConfirmProvider } from './shared/contexts/ConfirmContext'
import { AuthProvider } from './shared/contexts/AuthContext'
import { iniciarBotonAtras } from './shared/services/botonAtrasService'
import './styles/index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <EnvironmentProvider>
      <ToastProvider>
        {/* Conectividad global: fondo rojo sin internet + sincronización de ventas offline */}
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

// BOTÓN ATRÁS EN ANDROID (clase nueva): MainActivity consulta a
// window.__manejarBotonAtras antes de salir → cierra modales/paneles,
// vuelve a la pantalla anterior o pide doble presión para salir.
iniciarBotonAtras()
