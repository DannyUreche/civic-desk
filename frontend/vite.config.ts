import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'

// Libraries every page needs. They change far less often than the app, so their own chunk stays cached across
// deploys; a library used by one page (Leaflet) stays in that page's lazy chunk.
const FRAMEWORK = /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|i18next|react-i18next|oidc-client-ts|react-oidc-context)[\\/]/

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'framework', test: FRAMEWORK }] },
      },
    },
  },
  server: {
    // Must match the redirect URIs registered in the Keycloak realm.
    port: 5180,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // Playwright end-to-end tests run separately (npm run e2e).
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
