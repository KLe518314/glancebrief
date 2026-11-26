import { defineConfig } from 'vite'

// Standard Even Hub Vite config (same shape as the official templates):
// host:true so the phone / simulator can reach the dev server on the LAN,
// esnext target for top-level await used when booting the SDK bridge.
export default defineConfig({
  server: { host: true, port: 5173 },
  build: { target: 'esnext' },
})
