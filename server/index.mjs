import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSaathiServer } from './appServer.mjs'

/**
 * Production server: serves the built `dist/` app and the same API that the
 * Vite plugin exposes in development, so `npm run build && npm start` works
 * with no extra setup.
 */
const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)))
const envPath = join(rootDir, '.env')
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath)
  } catch {
    // Ignore malformed optional .env file and continue with process environment.
  }
}
const distDir = join(rootDir, 'dist')
const dataDir = process.env.DATA_DIR
  ? resolve(process.env.DATA_DIR)
  : join(rootDir, 'server', 'data')
const apkFilePath = join(rootDir, 'downloads', 'saathi-android.apk')
const port = Number(process.env.PORT) || 4173
const appOrigin = process.env.APP_ORIGIN || `http://localhost:${port}`

const server = createSaathiServer({ distDir, dataDir, apkFilePath, appOrigin })

server.listen(port, () => {
  console.log(`\n  To-Do is running at ${appOrigin}\n  Data file: ${join(dataDir, 'db.json')}\n`)
})
