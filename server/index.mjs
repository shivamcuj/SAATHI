import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi } from './api.mjs'

/**
 * Production server: serves the built `dist/` app and the same API that the
 * Vite plugin exposes in development, so `npm run build && npm start` works
 * with no extra setup.
 */
const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)))
const distDir = join(rootDir, 'dist')
const dataDir = process.env.DATA_DIR
  ? resolve(process.env.DATA_DIR)
  : join(rootDir, 'server', 'data')
const port = Number(process.env.PORT) || 4173
const appOrigin = process.env.APP_ORIGIN || `http://localhost:${port}`

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
}

const apkFilePath = join(rootDir, 'downloads', 'saathi-android.apk')

const api = createApi({ dataDir, appOrigin })

function sendText(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function serveApkDownload(req, res) {
  try {
    const body = await readFile(apkFilePath)
    res.writeHead(200, {
      'Content-Type': MIME_TYPES['.apk'],
      'Content-Disposition': 'attachment; filename="saathi-android.apk"',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    sendText(res, 500, 'Failed to read APK')
    return true
  }
}

async function serveStatic(req, res, pathname) {
  if (pathname === '/downloads/saathi-android.apk') {
    const served = await serveApkDownload(req, res)
    if (served) return
  }

  const relative = pathname === '/' ? '/index.html' : pathname
  const filePath = resolve(distDir, `.${relative}`)

  // Refuse anything that escaped dist/ via `..`.
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    sendText(res, 403, 'Forbidden')
    return
  }

  try {
    const body = await readFile(filePath)
    const type = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
    const isHtml = type.startsWith('text/html')
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
    return
  } catch (error) {
    if (error.code !== 'ENOENT') {
      sendText(res, 500, 'Failed to read file')
      return
    }
  }

  // Client-side routes (and unknown paths without a file extension) fall back
  // to the SPA shell so deep links work.
  if (!extname(relative)) {
    try {
      const body = await readFile(join(distDir, 'index.html'))
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
      })
      res.end(req.method === 'HEAD' ? undefined : body)
      return
    } catch {
      // fall through to 404
    }
  }

  sendText(res, 404, 'Not found')
}

const server = createServer((req, res) => {
  void (async () => {
    if (await api.handle(req, res)) return

    let pathname
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
    } catch {
      sendText(res, 400, 'Bad request')
      return
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method not allowed')
      return
    }

    await serveStatic(req, res, pathname)
  })().catch((error) => {
    console.error('[server] unexpected error', error)
    if (!res.headersSent) sendText(res, 500, 'Something went wrong')
    else res.end()
  })
})

server.listen(port, () => {
  console.log(`\n  To-Do is running at ${appOrigin}\n  Data file: ${join(dataDir, 'db.json')}\n`)
})
