import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, net, session, shell, crashReporter } from 'electron'
import { openDatabase, type AppDatabase } from './db/client'
import { Repo } from './db/repo'
import { createHandlers } from './ipc/handlers'
import { registerIpc } from './ipc/register'
import { databaseFile, migrationsFolder } from './paths'
import { createLlmClient, type LlmClient } from './ai/client'
import { createEmbedder, type Embedder } from './ai/embed'
import { getSecret, setSecret } from './secrets'
import { SearchService } from './search/service'
import { ApplyService } from './apply/service'
import { openAndFill } from './apply/browser'
import { builtInConnectors, createContext } from './connectors/registry'
import { userSourceConnector, type UserSourceConfig } from './connectors/user'
import type { CompanyBoard, SourceConnector } from './connectors/types'
import { Updater } from './updater'

let db: AppDatabase | undefined
let mainWindow: BrowserWindow | null = null

// End-to-end tests point the whole profile (database, keys, tools) at a temp folder.
if (process.env.JF_USER_DATA) app.setPath('userData', process.env.JF_USER_DATA)

/**
 * Test only: JF_ATS_FIXTURES=<dir> serves recorded Greenhouse and Lever forms
 * from <dir> inside the apply window instead of the real sites, and writes what
 * the form sent to <dir>/submitted-<host>.json. Never set in normal use.
 */
function serveAtsFixtures(dir: string): void {
  const pages: Record<string, string> = {
    'boards.greenhouse.io': 'greenhouse.html',
    'jobs.lever.co': 'lever.html'
  }
  session.fromPartition('persist:apply').protocol.handle('https', async (req) => {
    const url = new URL(req.url)
    const page = pages[url.hostname]
    if (!page) return net.fetch(req, { bypassCustomProtocolHandlers: true })
    if (req.method === 'POST' && url.pathname === '/__submitted') {
      writeFileSync(join(dir, `submitted-${url.hostname}.json`), await req.text())
      return new Response('ok')
    }
    const file = url.pathname.endsWith('/confirmation') ? 'confirmation.html' : page
    return new Response(readFileSync(join(dir, file)), {
      headers: { 'content-type': 'text/html; charset=utf-8' }
    })
  })
}

/** Height of the app's own title bar; must match the renderer's TitleBar (h-10). */
const TITLE_BAR_HEIGHT = 40

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'Job Finder',
    backgroundColor: '#f8fafc',
    // The app draws its own title bar so it blends with the UI. Windows/Linux keep
    // native window buttons as an overlay; macOS keeps its traffic lights.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 14, y: 13 } }
      : {
          titleBarOverlay: { color: '#00000000', symbolColor: '#475569', height: TITLE_BAR_HEIGHT }
        }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win.show())
  // External links open in the system browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault()
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

/** Renders HTML to a PDF in a hidden window (used when LaTeX is not available). */
async function htmlToPdf(html: string): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, javascript: false }
  })
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    return await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 }
    })
  } finally {
    win.destroy()
  }
}

app.whenReady().then(() => {
  if (process.env.JF_ATS_FIXTURES) serveAtsFixtures(process.env.JF_ATS_FIXTURES)
  const dataDir = app.getPath('userData')
  const toolsDir = join(dataDir, 'tools')
  db = openDatabase({ filename: databaseFile(), migrationsFolder: migrationsFolder() })
  const repo = new Repo(db)
  const updater = new Updater()
  // Opt-in only: minidumps stay in the crashDumps folder; nothing is uploaded.
  if (repo.getSettings().crashReports) crashReporter.start({ uploadToServer: false })

  let cachedLlm: { key: string; client: LlmClient } | null = null
  const llm = (): LlmClient | null => {
    const ai = repo.getSettings().ai
    if (!ai) return null
    const apiKey = getSecret(`apikey:${ai.provider}`)
    const key = JSON.stringify(ai) + (apiKey ? apiKey.slice(-6) : '')
    if (cachedLlm?.key !== key)
      cachedLlm = {
        key,
        client: createLlmClient(ai, apiKey, { workDir: join(dataDir, 'claude') })
      }
    return cachedLlm.client
  }

  const learnedBoards = (): CompanyBoard[] =>
    [...repo.sourceStates().entries()]
      .filter(([id, s]) => id.startsWith('learned:') && s.enabled)
      .map(([, s]) => s.config as unknown as CompanyBoard)
  const connectors = (): SourceConnector[] => [
    ...builtInConnectors(learnedBoards, {
      llm,
      profile: () => repo.getProfile(),
      cvs: () => repo.listCvs(),
      depth: () => repo.getSettings().claudeSearchDepth
    }),
    ...[...repo.sourceStates().entries()]
      .filter(([id]) => id.startsWith('user:'))
      .map(([id, s]) => userSourceConnector(id, s.config as unknown as UserSourceConfig))
  ]

  const embedder = (): Embedder | null => {
    const settings = repo.getSettings()
    if (!settings.ai || !settings.preRankModel) return null
    return createEmbedder(
      settings.ai,
      getSecret(`apikey:${settings.ai.provider}`),
      settings.preRankModel
    )
  }

  const search = new SearchService({ repo, connectors, llm, embedder })
  const applyService = new ApplyService({
    repo,
    llm,
    dataDir,
    toolsDir,
    htmlToPdf,
    openAndFill,
    openExternal: (url) => void shell.openExternal(url)
  })
  const fetchCtx = createContext(new AbortController().signal, () => {})

  registerIpc(
    createHandlers({
      appName: 'Job Finder',
      appVersion: app.getVersion(),
      dataDir,
      toolsDir,
      db,
      repo,
      search,
      apply: applyService,
      connectors,
      llm,
      secrets: { get: getSecret, set: setSecret },
      openFileDialog: async () => {
        const res = await dialog.showOpenDialog(mainWindow!, {
          properties: ['openFile'],
          filters: [{ name: 'CV', extensions: ['tex', 'pdf', 'docx', 'txt'] }]
        })
        const path = res.filePaths[0]
        return path ? { path, buffer: readFileSync(path) } : null
      },
      saveFileDialog: async (defaultName) => {
        const res = await dialog.showSaveDialog(mainWindow!, { defaultPath: defaultName })
        return res.filePath || null
      },
      openExternal: (url) => void shell.openExternal(url),
      openPath: async (path) => {
        await shell.openPath(path)
      },
      updater,
      setTitleBarColors: (symbolColor) => {
        if (process.platform === 'darwin' || !mainWindow) return
        mainWindow.setTitleBarOverlay({ color: '#00000000', symbolColor, height: TITLE_BAR_HEIGHT })
      },
      htmlToPdf,
      fetchText: (url) => fetchCtx.fetchText(url, { headers: { accept: 'text/html,*/*' } })
    })
  )
  mainWindow = createWindow()
  updater.start(repo.getSettings().autoUpdate)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  db?.$client.close()
})
