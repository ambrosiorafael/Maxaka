import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const realtimeProxyTarget = process.env.VITE_REALTIME_PROXY_TARGET ?? 'https://api.maxaka.com'
if (process.env.VITE_ENABLE_CHAOS === 'true') {
  const target = new URL(realtimeProxyTarget)
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)) {
    throw new Error('O Caos de desenvolvimento exige um servidor de testes local no proxy do Vite.')
  }
}

const wikidataCatalogSourcemapPlugin = {
  name: 'wikidata-catalog-no-sourcemap',
  enforce: 'post' as const,
  transform(code: string, id: string) {
    if (!id.includes('/src/game/wikidata-card-terms.json')) return null
    return {
      code,
      map: null,
    }
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), wikidataCatalogSourcemapPlugin],
  server: {
    host: true,
    proxy: {
      '/health': realtimeProxyTarget,
      '/socket.io': {
        target: realtimeProxyTarget,
        changeOrigin: true,
        ws: true,
        configure: (proxy) => {
          const setAllowedOrigin = (request: { setHeader: (name: string, value: string) => void }) => {
            request.setHeader('origin', 'https://maxaka.com')
          }
          proxy.on('proxyReq', setAllowedOrigin)
          proxy.on('proxyReqWs', setAllowedOrigin)
        },
      },
    },
  },
})
