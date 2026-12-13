/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  // To develop against a running server: TIDAL_SERVER=http://localhost:8790 npm run dev (that address is the default)
  const server = loadEnv(mode, '.', 'TIDAL_').TIDAL_SERVER || 'http://localhost:8790'

  return {
    base: '/',
    plugins: [react()],
    server: { proxy: { '/api': server, '/auth': server } },
    build: {
      // The page may load nothing but files from the server (its font-src has no data:), so nothing is inlined.
      assetsInlineLimit: 0,
    },
    // The server tests run on node:test (npm run test:server), not Vitest.
    test: { environment: 'jsdom', exclude: ['node_modules/**', 'dist/**', 'server/**', 'test/**'] },
  }
})
