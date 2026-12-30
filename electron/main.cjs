const { app, BrowserWindow, shell } = require('electron')
const { existsSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

let httpServer = null
let mainWindow = null
let serverUrl = null

app.setName('SAATHI')
app.userAgentFallback = `${app.userAgentFallback} SaathiDesktop/1.0`

async function startEmbeddedServer() {
  const rootDir = join(__dirname, '..')
  const userDataDir = app.getPath('userData')
  const userEnvFile = join(userDataDir, '.env')
  if (existsSync(userEnvFile) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(userEnvFile)
    } catch {
      // Ignore malformed optional .env file inside userData.
    }
  }

  const appServerUrl = pathToFileURL(join(rootDir, 'server', 'appServer.mjs')).href
  const { createSaathiServer } = await import(appServerUrl)

  const distDir = join(rootDir, 'dist')
  const dataDir = join(userDataDir, 'saathi-data')
  const server = createSaathiServer({
    distDir,
    dataDir,
    apkFilePath: null,
    appOrigin: () => serverUrl || 'http://127.0.0.1',
    desktopApp: true,
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })

  const address = server.address()
  httpServer = server
  serverUrl = `http://127.0.0.1:${address.port}`
  return serverUrl
}

function createWindow(targetUrl) {
  const iconPath = join(__dirname, '..', 'build', 'icon.png')
  mainWindow = new BrowserWindow({
    width: 1260,
    height: 840,
    minWidth: 880,
    minHeight: 600,
    title: 'SAATHI — AI Task & Team Workspace',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (serverUrl && !url.startsWith(serverUrl)) {
      event.preventDefault()
      if (url.startsWith('http://') || url.startsWith('https://')) {
        void shell.openExternal(url)
      }
    }
  })

  void mainWindow.loadURL(targetUrl)
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

const singleLock = app.requestSingleInstanceLock()
if (!singleLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    const url = await startEmbeddedServer()
    createWindow(url)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && serverUrl) {
        createWindow(serverUrl)
      }
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  if (httpServer) {
    httpServer.close()
    httpServer = null
  }
})
