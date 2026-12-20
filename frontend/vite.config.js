import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API lives on another port in development. Proxying /api (and the product photos the
// seeder writes to public/images/products) keeps everything same-origin, which the
// HttpOnly session cookies and the API's CSRF guard rely on.
const apiTarget = process.env.VITE_API_PROXY || 'http://127.0.0.1:8000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: apiTarget },
      '/health': { target: apiTarget },
    },
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.js'] },
  preview: {
    proxy: {
      '/api': { target: apiTarget },
    },
  },
})
