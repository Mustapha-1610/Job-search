import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, shell } from 'electron'
import { openDatabase, type AppDatabase } from './db/client'
import { Repo } from './db/repo'
import { createHandlers } from './ipc/handlers'
import { registerIpc } from './ipc/register'
import { databaseFile, migrationsFolder } from './paths'
import { createLlmClient, type LlmClient } from './ai/client'
import { getSecret, setSecret } from './secrets'
import { SearchService } from './search/service'
import { ApplyService } from './apply/service'
import { openAndFill } from './apply/browser'
import { builtInConnectors, createContext } from './connectors/registry'
import { userSourceConnector, type UserSourceConfig } from './connectors/user'
import type { CompanyBoard, SourceConnector } from './connectors/types'

let db: AppDatabase | undefined
let mainWindow: BrowserWindow | null = null

// End-to-end tests point the whole profile (database, keys, tools) at a temp folder.
if (process.env.JF_USER_DATA) app.setPath('userData', process.env.JF_USER_DATA)

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'Job Finder',
    backgroundColor: '#f8fafc',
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
  const dataDir = app.getPath('userData')
  const toolsDir = join(dataDir, 'tools')
  db = openDatabase({ filename: databaseFile(), migrationsFolder: migrationsFolder() })
  const repo = new Repo(db)

  let cachedLlm: { key: string; client: LlmClient } | null = null
  const llm = (): LlmClient | null => {
    const ai = repo.getSettings().ai
    if (!ai) return null
    const apiKey = getSecret(`apikey:${ai.provider}`)
    const key = JSON.stringify(ai) + (apiKey ? apiKey.slice(-6) : '')
    if (cachedLlm?.key !== key) cachedLlm = { key, client: createLlmClient(ai, apiKey) }
    return cachedLlm.client
  }

  const learnedBoards = (): CompanyBoard[] =>
    [...repo.sourceStates().entries()]
      .filter(([id, s]) => id.startsWith('learned:') && s.enabled)
      .map(([, s]) => s.config as unknown as CompanyBoard)
  const connectors = (): SourceConnector[] => [
    ...builtInConnectors(learnedBoards),
    ...[...repo.sourceStates().entries()]
      .filter(([id]) => id.startsWith('user:'))
      .map(([id, s]) => userSourceConnector(id, s.config as unknown as UserSourceConfig))
  ]

  const search = new SearchService({ repo, connectors, llm })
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
      htmlToPdf,
      fetchText: (url) => fetchCtx.fetchText(url, { headers: { accept: 'text/html,*/*' } })
    })
  )
  mainWindow = createWindow()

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
