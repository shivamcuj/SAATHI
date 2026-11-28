import { join } from 'node:path'
import { defineConfig } from 'vite'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createApi } from './server/api.mjs'

/**
 * Mounts the auth + tasks API on the Vite server itself. Running it in-process
 * means `npm run dev` serves the app and the API from one origin, so cookies
 * work without CORS or a proxy.
 */
function todoApi(): Plugin {
  function attach(server: ViteDevServer | PreviewServer, port: number) {
    const api = createApi({
      dataDir: join(server.config.root, 'server', 'data'),
      appOrigin: `http://localhost:${port}`,
    })

    server.middlewares.use((req, res, next) => {
      api
        .handle(req, res)
        .then((handled) => {
          if (!handled) next()
        })
        .catch(next)
    })
  }

  return {
    name: 'todo-api',
    configureServer(server) {
      attach(server, server.config.server.port ?? 5173)
    },
    configurePreviewServer(server) {
      attach(server, server.config.preview.port ?? 4173)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), todoApi()],
  server: {
    port: 5173,
    strictPort: true,
    open: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
})
