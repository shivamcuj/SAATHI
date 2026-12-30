import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { createApi } from './api.mjs'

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

function sendText(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

/**
 * Creates SAATHI's combined HTTP server serving `/api/*`, optional APK download,
 * and the built Vite SPA (`dist/`). Used both by `server/index.mjs` and Electron desktop.
 */
export function createSaathiServer({ distDir, dataDir, apkFilePath, appOrigin, desktopApp = false }) {
  const api = createApi({ dataDir, appOrigin, desktopApp })

  async function serveApkDownload(req, res) {
    if (!apkFilePath) return false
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
        ...(isHtml ? { 'Referrer-Policy': 'no-referrer' } : {}),
      })
      res.end(req.method === 'HEAD' ? undefined : body)
      return
    } catch (error) {
      if (error.code !== 'ENOENT') {
        sendText(res, 500, 'Failed to read file')
        return
      }
    }

    if (!extname(relative)) {
      try {
        const body = await readFile(join(distDir, 'index.html'))
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': body.length,
          'Cache-Control': 'no-cache',
          'Referrer-Policy': 'no-referrer',
        })
        res.end(req.method === 'HEAD' ? undefined : body)
        return
      } catch {
        // fall through to 404
      }
    }

    sendText(res, 404, 'Not found')
  }

  return createServer((req, res) => {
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
}
