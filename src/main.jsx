import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { EnvironmentProvider } from './shared/contexts/EnvironmentContext'
import { ToastProvider } from './shared/contexts/ToastContext'
import { ConfirmProvider } from './shared/contexts/ConfirmContext'
import { AuthProvider } from './shared/contexts/AuthContext'
import './styles/index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <EnvironmentProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </EnvironmentProvider>
  </React.StrictMode>
)
