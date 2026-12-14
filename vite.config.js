import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // Evita heredar configuraciones PostCSS de carpetas superiores
  css: { postcss: {} },
  server: {
    port: 5173,
    host: true,
  },
})
