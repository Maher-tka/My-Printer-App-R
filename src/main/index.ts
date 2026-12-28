import { app, BrowserWindow, dialog, ipcMain, shell, type OpenDialogOptions } from 'electron'
import { mkdir, readFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { hostname } from 'node:os'
import { WorkshopFolder } from './workshop-folder.js'
import { registerBookFolders, routeBookFolderLaunch } from './book-folder-ipc.js'
import { basename, dirname, join } from 'node:path'
import { exportBuffer, planOutputFiles, writeExportFile, copyExportFile } from './export-files.js'
import { registerAccountHandlers } from './account.js'
import { readyPdfArchive, registerPdfFileHandlers } from './pdf-files.js'
import { assertOnlineProductionAccess } from './online-account.js'
import { registerAppUpdaterHandlers } from './app-updater.js'
import { registerLicenseHandlers } from './licensing.js'
import { isFastPrintCommand, runFastPrintCommand } from './fast-print.js'
import { registerPrintHandlers } from './print-service.js'
import { registerPrinterPreferenceHandlers } from './printer-preferences.js'
import { convertOfficePdf, getOfficePdfCapabilities } from './pdf-office.js'
import { emptyPrinterPreferences } from '../shared/printer-preferences.js'
import { attachProjectWindowProtection, registerProjectHandlers } from './project-persistence.js'
import {
  recordAppError,
  recordExportResult,
  registerReleaseRuntimeHandlers
} from './release-runtime.js'
import type { ExportContext } from '../shared/release-types.js'
import {
  APP_R_PREVIEW_TITLE,
  APP_R_TITLE,
  APP_R_APP_ID,
  configureDevelopmentIsolation,
  configureFullAppIsolation,
  configurePackagedPreviewIsolation,
  ensureLocalDirectory,
  isAppRPackagedPreview,
  isAppRFullBuild
} from './app-r-isolation.js'
import { registerRustPreviewHandlers } from './rust-preview-ipc.js'
import {
  encodeGeneratedPdfWithRust,
  optimizePdfWithRust,
  rebuildPdfPagesWithRust
} from './rust-pdf-optimizer.js'
import { configureRustFileStorage } from './rust-file-storage.js'
import {
  assertPreviewDirectory,
  assertPreviewFilePath,
  ensurePreviewRoot
} from './preview-write-safety.js'
import { planPreviewExports } from './preview-export.js'

const packagedPreview = isAppRPackagedPreview(app.isPackaged)
const fullBuild = isAppRFullBuild(app.isPackaged)
const isDevelopment = !app.isPackaged
if (fullBuild) {
  configureFullAppIsolation(app, app.getPath('appData'))
  if (process.platform === 'win32') app.setAppUserModelId(APP_R_APP_ID)
} else if (packagedPreview) {
  configurePackagedPreviewIsolation(app, dirname(process.execPath), process.env)
} else {
  const rendererUrl = URL.parse(process.env.ELECTRON_RENDERER_URL ?? '')
  if (
    !isDevelopment ||
    process.env.APP_R_DEV_PREVIEW !== '1' ||
    rendererUrl?.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(rendererUrl.hostname)
  )
    throw new Error('App-R requires its standalone preview build or a local development server.')
  configureDevelopmentIsolation(
    app,
    () => {
      const parent = ensureLocalDirectory(realpathSync(app.getAppPath()), 'tmp')
      ensureLocalDirectory(parent, 'app-r-user-data')
    },
    process.env
  )
}

const ownsWindow = isFastPrintCommand || process.platform !== 'win32' || routeBookFolderLaunch()
const rustBookletExport = app.isPackaged || process.env.APP_R_RUST_BOOKLET_EXPORT === '1'
const rustBookletShadow = isDevelopment && process.env.APP_R_RUST_BOOKLET_SHADOW === '1'
const rustCutterPreflight = app.isPackaged || process.env.APP_R_RUST_CUTTER_PREFLIGHT === '1'
const rustWorkerPath = join(
  app.isPackaged
    ? join(process.resourcesPath, 'rust')
    : join(app.getAppPath(), 'tmp', 'cargo-target', 'debug'),
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
configureRustFileStorage(rustWorkerPath)
const rustLayoutPath = app.isPackaged
  ? join(process.resourcesPath, 'rust', 'printer_app_r_geometry.wasm')
  : join(
      app.getAppPath(),
      'tmp',
      'cargo-target',
      'wasm32-unknown-unknown',
      'release',
      'printer_app_r_geometry.wasm'
    )
const DEV_SHOW_FALLBACK_MS = 3_000
const DEVTOOLS_OPEN_DELAY_MS = 4_000
const DEV_JS_FLAGS = '--max-old-space-size=4096'

if (isDevelopment) {
  app.commandLine.appendSwitch('js-flags', DEV_JS_FLAGS)
}

function createMainWindow(): void {
  logDevStartup('createMainWindow start')
  if (isDevelopment) {
    logDevStartup('ELECTRON_RENDERER_URL', process.env.ELECTRON_RENDERER_URL)
    logDevStartup('js-flags', DEV_JS_FLAGS)
  }

  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    title: fullBuild ? APP_R_TITLE : APP_R_PREVIEW_TITLE,
    backgroundColor: '#f6f8fb',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [
        ...(fullBuild ? [] : ['--app-r-preview']),
        ...(rustBookletExport ? ['--app-r-rust-booklet-export'] : []),
        ...(rustBookletShadow ? ['--app-r-rust-booklet-shadow'] : []),
        ...(rustCutterPreflight ? ['--app-r-rust-cutter-preflight'] : [])
      ]
    }
  })
  let hasShownWindow = false
  let devFallbackTimer: NodeJS.Timeout | null = null
  let isShowingDevErrorPage = false

  const showWindow = (reason: string): void => {
    if (mainWindow.isDestroyed()) return
    if (!hasShownWindow) {
      logDevStartup(`showing main window: ${reason}`)
      mainWindow.show()
      hasShownWindow = true
    }
  }

  const clearDevFallbackTimer = (): void => {
    if (!devFallbackTimer) return
    clearTimeout(devFallbackTimer)
    devFallbackTimer = null
  }

  const showDevErrorPage = (title: string, message: string, details?: unknown): void => {
    if (!isDevelopment || mainWindow.isDestroyed() || isShowingDevErrorPage) return
    isShowingDevErrorPage = true
    showWindow(title)
    void mainWindow
      .loadURL(buildDevErrorPageUrl(title, message, details))
      .catch((error) => logMainError('dev-error-page', error))
  }

  attachProjectWindowProtection(mainWindow)
  if (process.platform === 'win32') registerBookFolders(mainWindow)
  mainWindow.on('page-title-updated', (event) => event.preventDefault())

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Alt') {
      event.preventDefault()
    }
  })

  mainWindow.once('ready-to-show', () => {
    clearDevFallbackTimer()
    showWindow('ready-to-show')
  })

  mainWindow.on('closed', () => {
    clearDevFallbackTimer()
    logDevStartup('mainWindow closed')
  })

  mainWindow.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      const details = { errorCode, errorDescription, validatedURL, isMainFrame }
      logMainError(
        'renderer-did-fail-load',
        new Error(`Renderer failed to load (${errorCode}): ${errorDescription}`),
        details
      )

      if (isDevelopment && isMainFrame) {
        showDevErrorPage('Renderer failed to load', errorDescription, details)
      }
    }
  )

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logMainError(
      'renderer-process-gone',
      new Error(`Renderer process gone: ${details.reason}`),
      details
    )

    if (isDevelopment) {
      showDevErrorPage('Renderer crashed', `Renderer process gone: ${details.reason}`, details)
    }
  })

  mainWindow.webContents.on('unresponsive', () => {
    logMainError('renderer-unresponsive', new Error('Renderer process became unresponsive.'))
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const protocol = URL.parse(url)?.protocol
    if (protocol === 'https:' || protocol === 'http:') void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())

  if (isDevelopment) {
    devFallbackTimer = setTimeout(() => {
      showWindow(`ready-to-show fallback after ${DEV_SHOW_FALLBACK_MS}ms`)
    }, DEV_SHOW_FALLBACK_MS)
    if (process.env.APP_R_OPEN_DEVTOOLS === '1') scheduleOpenDevTools(mainWindow)
    const rendererUrl = process.env.ELECTRON_RENDERER_URL

    if (!rendererUrl) {
      const error = new Error('ELECTRON_RENDERER_URL is missing in development.')
      logMainError('renderer-url', error)
      showDevErrorPage('Renderer URL missing', error.message)
      return
    }

    void mainWindow.loadURL(rendererUrl).catch((error) => {
      logMainError('renderer-load-url', error, { rendererUrl })
      showDevErrorPage('Renderer failed to load', getErrorMessage(error), { rendererUrl })
    })
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html')).catch((error) => {
      logMainError('renderer-load-file', error)
    })
  }
}

registerProcessDiagnostics()
registerAppDiagnostics()

logDevStartup('app.whenReady start')
app
  .whenReady()
  .then(async () => {
    if (!ownsWindow) return app.quit()
    logDevStartup('app.whenReady resolved')
    ipcMain.handle('layout:rust-wasm', async (event) => {
      if (
        event.senderFrame !== event.sender.mainFrame ||
        !BrowserWindow.fromWebContents(event.sender)
      )
        return null
      try {
        const bytes = await readFile(rustLayoutPath)
        return Uint8Array.from(bytes)
      } catch {
        return null
      }
    })
    if (isFastPrintCommand) {
      if (fullBuild) return runFastPrintCommand()
      console.error('Fast Print is disabled in the App-R development copy.')
      app.exit(1)
      return
    }
    registerBookletExportHandlers()
    registerRustPreviewHandlers(
      rustWorkerPath,
      rustBookletExport,
      rustBookletShadow,
      rustCutterPreflight
    )
    let optimizingPdf = false
    ipcMain.handle('pdf:rust-lossless', async (event, value: unknown) => {
      if (
        optimizingPdf ||
        event.senderFrame !== event.sender.mainFrame ||
        !BrowserWindow.fromWebContents(event.sender)
      )
        return null
      optimizingPdf = true
      try {
        return await optimizePdfWithRust(rustWorkerPath, value)
      } finally {
        optimizingPdf = false
      }
    })
    ipcMain.handle('pdf:rust-pages', async (event, value: unknown) => {
      if (
        optimizingPdf ||
        event.senderFrame !== event.sender.mainFrame ||
        !BrowserWindow.fromWebContents(event.sender)
      )
        return null
      optimizingPdf = true
      try {
        return await rebuildPdfPagesWithRust(rustWorkerPath, value)
      } finally {
        optimizingPdf = false
      }
    })
    ipcMain.handle('pdf:rust-encode-generated', async (event, value: unknown) => {
      if (
        optimizingPdf ||
        event.senderFrame !== event.sender.mainFrame ||
        !BrowserWindow.fromWebContents(event.sender)
      )
        return null
      optimizingPdf = true
      try {
        return await encodeGeneratedPdfWithRust(rustWorkerPath, value)
      } finally {
        optimizingPdf = false
      }
    })
    registerNativeFileHandlers()
    const workshop = new WorkshopFolder(
      join(app.getPath('userData'), 'workshop-folder.json'),
      hostname()
    )
    let previousSync = Promise.resolve()
    ipcMain.handle('workshop:sync', (event, action: unknown, tasks: unknown) => {
      const owner = BrowserWindow.fromWebContents(event.sender)
      if (!owner || event.senderFrame !== event.sender.mainFrame)
        throw new Error('Invalid workshop window')
      const request = previousSync.then(async () => {
        if (action === 'disconnect') return workshop.disconnect()
        if (action === 'connect') {
          const pick = await dialog.showOpenDialog(owner, {
            title: 'App-R · Shared workshop folder',
            properties: ['openDirectory', 'createDirectory']
          })
          if (!pick.canceled && pick.filePaths[0]) await workshop.connect(pick.filePaths[0])
        } else if (action !== 'sync') throw new Error('Unknown workshop operation')
        return workshop.sync(tasks)
      })
      previousSync = request.then(
        () => {},
        () => {}
      )
      return request
    })
    registerPdfFileHandlers()
    registerAccountHandlers()
    ipcMain.handle('pdf:office-capabilities', () =>
      fullBuild
        ? getOfficePdfCapabilities()
        : {
            word: false,
            powerpoint: false,
            excel: false,
            libreOffice: false
          }
    )
    ipcMain.handle('pdf:office-convert', async (_event, request) => {
      if (!fullBuild)
        return { ok: false, error: 'Office conversion is unavailable in App-R preview.' }
      await assertOnlineProductionAccess('paid-tools', 'pdf-tools')
      return convertOfficePdf(request)
    })
    registerAppUpdaterHandlers(!fullBuild)
    registerLicenseHandlers()
    registerProjectHandlers(!fullBuild)
    if (fullBuild) {
      registerPrintHandlers()
      registerPrinterPreferenceHandlers()
    } else {
      const disabled = 'Printing and driver settings are disabled in App-R preview.'
      ipcMain.handle('print:pdf', () => ({ ok: false, error: disabled }))
      ipcMain.handle('print:pdf-file', () => ({ ok: false, error: disabled }))
      ipcMain.handle('printers:get', () => ({
        preferences: emptyPrinterPreferences(),
        devices: [],
        presets: []
      }))
      for (const channel of [
        'printers:save',
        'printers:capture',
        'printers:remove',
        'printers:apply-transfer'
      ]) {
        ipcMain.handle(channel, () => {
          throw new Error(disabled)
        })
      }
    }
    registerReleaseRuntimeHandlers(!fullBuild)
    createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow()
      }
    })
  })
  .catch((error) => logMainError('app-when-ready', error))

app.on('window-all-closed', () => {
  if (!isFastPrintCommand && process.platform !== 'darwin') {
    app.quit()
  }
})

type SaveFileRequest = {
  suggestedName: string
  filters: Array<{ name: string; extensions: string[] }>
} & ({ bytes: Uint8Array | ArrayBuffer | number[] } | { archiveId: string })

interface WriteOutputFileRequest {
  fileName: string
  bytes: Uint8Array | ArrayBuffer | number[]
}

function imageMimeType(filePath: string): string {
  const normalizedPath = filePath.toLowerCase()

  if (normalizedPath.endsWith('.png')) return 'image/png'
  if (normalizedPath.endsWith('.svg')) return 'image/svg+xml'
  return 'image/jpeg'
}

function registerNativeFileHandlers(): void {
  ipcMain.handle('files:open-image', async (event) => {
    try {
      const owner = BrowserWindow.fromWebContents(event.sender)
      const options: OpenDialogOptions = {
        title: 'Open image file',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'Image files',
            extensions: ['png', 'jpg', 'jpeg', 'svg']
          }
        ]
      }
      const result = owner
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options)

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }

      const files = []
      for (const filePath of result.filePaths) {
        files.push({
          fileName: basename(filePath),
          filePath,
          mimeType: imageMimeType(filePath),
          bytes: await readFile(filePath)
        })
      }

      return { ok: true, files }
    } catch (error) {
      recordAppError('open-image-file', error)
      return { ok: false, error: getErrorMessage(error) }
    }
  })
}

function registerBookletExportHandlers(): void {
  ipcMain.handle(
    'booklet:save-file',
    async (event, request: SaveFileRequest, context?: ExportContext) => {
      try {
        await assertOnlineProductionAccess('paid-tools', context?.toolId)
        const source =
          'archiveId' in request
            ? readyPdfArchive(event.sender.id, request.archiveId)
            : exportBuffer(request.bytes)
        const previewRoot = fullBuild ? undefined : await ensurePreviewRoot(app.getPath('userData'))
        const owner = BrowserWindow.fromWebContents(event.sender)
        const options = {
          title: previewRoot
            ? 'Save exported file inside App-R preview folder'
            : 'Save exported file',
          defaultPath: previewRoot
            ? join(previewRoot, basename(request.suggestedName))
            : basename(request.suggestedName),
          filters: request.filters
        }
        const result = owner
          ? await dialog.showSaveDialog(owner, options)
          : await dialog.showSaveDialog(options)

        if (result.canceled || !result.filePath) {
          await recordFileExportResult({
            status: 'canceled',
            context,
            suggestedName: request.suggestedName
          })
          return { ok: false, canceled: true }
        }

        const filePath = result.filePath
        if (previewRoot) await assertPreviewFilePath(previewRoot, filePath)
        if (typeof source === 'string') await copyExportFile(filePath, source)
        else await writeExportFile(filePath, source)
        await recordFileExportResult({
          status: 'success',
          context,
          suggestedName: request.suggestedName,
          filePath
        })

        return { ok: true, filePath }
      } catch (error) {
        recordAppError('save-file', error)
        await recordFileExportResult({
          status: 'failed',
          context,
          suggestedName: request?.suggestedName ?? 'export',
          error
        })
        return { ok: false, error: getErrorMessage(error) }
      }
    }
  )

  ipcMain.handle('booklet:select-output-folder', async (event) => {
    try {
      const previewRoot = fullBuild ? undefined : await ensurePreviewRoot(app.getPath('userData'))
      const owner = BrowserWindow.fromWebContents(event.sender)
      const options: OpenDialogOptions = {
        title: previewRoot ? 'Choose an App-R preview output folder' : 'Choose output folder',
        defaultPath: previewRoot,
        properties: previewRoot ? ['openDirectory'] : ['openDirectory', 'createDirectory']
      }
      const result = owner
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options)

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }

      if (previewRoot) await assertPreviewDirectory(previewRoot, result.filePaths[0])
      return { ok: true, folderPath: result.filePaths[0] }
    } catch (error) {
      return { ok: false, error: getErrorMessage(error) }
    }
  })

  ipcMain.handle(
    'booklet:write-files-to-folder',
    async (
      _event,
      folderPath: string,
      files: WriteOutputFileRequest[],
      context?: ExportContext
    ) => {
      try {
        await assertOnlineProductionAccess(
          files.length > 1 ? 'batch-exports' : 'paid-tools',
          context?.toolId
        )
        const previewRoot = fullBuild ? undefined : await ensurePreviewRoot(app.getPath('userData'))
        const planned = previewRoot
          ? await planPreviewExports(previewRoot, folderPath, files)
          : planOutputFiles(folderPath, files)
        const writtenPaths: string[] = []

        for (const file of planned) {
          if (previewRoot) await assertPreviewFilePath(previewRoot, file.filePath)
          else await mkdir(dirname(file.filePath), { recursive: true })
          await writeExportFile(file.filePath, file.bytes)
          writtenPaths.push(file.filePath)
        }

        await recordFileExportResult({
          status: 'success',
          context,
          suggestedName: files[0]?.fileName ?? 'folder-export',
          filePath: writtenPaths[0] ?? folderPath
        })
        return { ok: true, filePaths: writtenPaths }
      } catch (error) {
        recordAppError('write-files-to-folder', error)
        await recordFileExportResult({
          status: 'failed',
          context,
          suggestedName: files[0]?.fileName ?? 'folder-export',
          error
        })
        return { ok: false, error: getErrorMessage(error) }
      }
    }
  )
}

async function recordFileExportResult(
  input: Parameters<typeof recordExportResult>[0]
): Promise<void> {
  try {
    await recordExportResult(input)
  } catch (error) {
    // History is secondary: a completed save must still report success.
    recordAppError('export-history', error)
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong while saving files.'
}

function registerProcessDiagnostics(): void {
  process.on('uncaughtException', (error) => {
    logMainError('uncaughtException', error)
  })

  process.on('unhandledRejection', (reason) => {
    logMainError('unhandledRejection', reason)
  })
}

function registerAppDiagnostics(): void {
  app.on('child-process-gone', (_event, details) => {
    logMainError(
      'child-process-gone',
      new Error(`Electron child process gone: ${details.type} ${details.reason}`),
      details
    )
  })
}

function openDevTools(mainWindow: BrowserWindow): void {
  try {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } catch (error) {
    logMainError('devtools', error)
  }
}

function scheduleOpenDevTools(mainWindow: BrowserWindow): void {
  setTimeout(() => {
    if (mainWindow.isDestroyed()) return
    openDevTools(mainWindow)
  }, DEVTOOLS_OPEN_DELAY_MS)
}

function logDevStartup(message: string, details?: unknown): void {
  if (!isDevelopment) return
  if (details === undefined) {
    console.error(`[electron-dev] ${message}`)
    return
  }

  console.error(`[electron-dev] ${message}`, details)
}

function logMainError(area: string, error: unknown, details?: unknown): void {
  if (details === undefined) {
    console.error(`[electron:${area}]`, error)
  } else {
    console.error(`[electron:${area}]`, error, details)
  }

  recordAppError(area, error)
}

function buildDevErrorPageUrl(title: string, message: string, details?: unknown): string {
  const detailText = details === undefined ? '' : stringifyDetails(details)
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f8fb; color: #172033; }
    main { width: min(900px, calc(100vw - 48px)); border: 1px solid #d6deea; border-radius: 12px; background: #ffffff; padding: 28px; box-shadow: 0 24px 70px rgba(15, 23, 42, 0.14); }
    p { line-height: 1.6; }
    pre { max-height: 320px; overflow: auto; border-radius: 8px; background: #111827; color: #f9fafb; padding: 16px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <main>
    <p>My Printer App could not load the development renderer.</p>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    ${detailText ? `<pre>${escapeHtml(detailText)}</pre>` : ''}
    <p>Check terminal for details.</p>
  </main>
</body>
</html>`

  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

function stringifyDetails(details: unknown): string {
  try {
    return JSON.stringify(details, null, 2)
  } catch {
    return String(details)
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}
