import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  safeStorage,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { dirname } from 'node:path'
import { BookFolders, bookFolderArgument } from './book-folders.js'
import type { BookFolder } from '../shared/book-folder.js'

let owner: BrowserWindow | undefined
let ready = false
const queued: string[] = []

function accept(path?: string) {
  if (path) queued.push(path)
  if (!owner || owner.isDestroyed()) return
  if (owner.isMinimized()) owner.restore()
  owner.focus()
  if (ready) owner.webContents.send('books:pending')
}

export function routeBookFolderLaunch(): boolean {
  const folder = bookFolderArgument(process.argv)
  if (!app.requestSingleInstanceLock({ folder: folder ?? '' })) return false
  accept(folder)
  app.on('second-instance', (_event, _argv, _cwd, data) => {
    const path = (data as { folder?: unknown })?.folder
    accept(typeof path === 'string' ? path : undefined)
  })
  return true
}

export function registerBookFolders(window: BrowserWindow): void {
  owner = window
  const folders = new BookFolders(
    {
      seal: (value) => safeStorage.encryptString(value).toString('base64'),
      unseal: (proof) => safeStorage.decryptString(Buffer.from(proof, 'base64'))
    },
    [
      app.getPath('home'),
      app.getPath('desktop'),
      app.getPath('documents'),
      app.getPath('downloads'),
      app.getPath('userData'),
      app.getAppPath(),
      dirname(process.execPath),
      ...[process.env.SystemRoot, process.env.ProgramFiles].filter((path): path is string => !!path)
    ]
  )
  function check(event: IpcMainInvokeEvent) {
    if (
      owner?.isDestroyed() ||
      event.sender !== owner?.webContents ||
      event.senderFrame !== event.sender.mainFrame
    )
      throw new Error('Invalid window')
  }
  ipcMain.handle('books:next', async (event) => {
    check(event)
    ready = true
    while (queued.length) {
      const path = queued.shift()!
      try {
        return await folders.select(path)
      } catch {
        void dialog.showMessageBox(window, {
          type: 'warning',
          message: 'Choose a customer folder in New task. No files were changed.'
        })
      }
    }
    return null
  })
  ipcMain.handle('books:choose', async (event) => {
    check(event)
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
    return result.canceled ? null : folders.select(result.filePaths[0])
  })
  ipcMain.handle('books:rename', (event, folder: BookFolder) => {
    check(event)
    return folders.rename(folder)
  })
  ipcMain.handle('books:open', async (event, folder: BookFolder) => {
    check(event)
    return !(await shell.openPath(await folders.verify(folder)))
  })
  ipcMain.handle('books:add', async (event, folder: BookFolder) => {
    check(event)
    await folders.verify(folder)
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile', 'multiSelections']
    })
    return result.canceled ? null : folders.addFiles(folder, result.filePaths)
  })
  window.once('closed', () => {
    ready = false
    owner = undefined
    for (const name of ['next', 'choose', 'rename', 'open', 'add'])
      ipcMain.removeHandler('books:' + name)
  })
}
