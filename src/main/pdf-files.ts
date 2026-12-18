import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { open, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { PdfArchiveStore } from './pdf-archive.js'
import {
  PDF_PICKER_TYPES,
  PDF_READ_CHUNK_BYTES,
  pdfPickerOptions,
  type PdfPickerKind,
  type PdfArchiveRequest
} from '../shared/pdf-files.js'
import { resolvePdfMemoryPolicy } from '../shared/pdf-memory.js'
import { getPdfMachineMemory } from './pdf-memory.js'

let archives: PdfArchiveStore

export function readyPdfArchive(owner: number, id: string): string {
  return archives.readyPath(owner, id)
}

export function registerPdfFileHandlers(): void {
  archives = new PdfArchiveStore(join(app.getPath('userData'), 'pdf-archives'))
  void archives.removeAbandoned()
  const watched = new WeakSet<Electron.WebContents>()
  ipcMain.handle('pdf:archive', (event, request: PdfArchiveRequest) => {
    const sender = event.sender
    if (event.senderFrame !== sender.mainFrame || !BrowserWindow.fromWebContents(sender))
      throw new Error('Invalid archive window.')
    const owner = sender.id
    if (!watched.has(sender)) {
      watched.add(sender)
      const release = () => void archives.clear(owner)
      sender.once('destroyed', release)
      sender.on('render-process-gone', release)
      sender.on('did-navigate', release)
    }
    return archives.handle(owner, request)
  })
  const selected = new Map<
    string,
    { path: string; owner: number; expires: number; size: number; mtimeMs: number; offset: number }
  >()
  ipcMain.handle('pdf:machine-memory', () => getPdfMachineMemory())
  ipcMain.handle('pdf:select-files', async (event, kind: PdfPickerKind) => {
    try {
      const options = pdfPickerOptions(kind),
        owner = BrowserWindow.fromWebContents(event.sender)
      const result = owner
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true }
      for (const [id, entry] of selected)
        if (entry.owner === event.sender.id || entry.expires < Date.now()) selected.delete(id)
      const files = []
      for (const path of result.filePaths) {
        const metadata = await stat(path)
        if (!metadata.isFile()) throw new Error('Choose files, not folders.')
        if (
          !(PDF_PICKER_TYPES[kind].extensions as readonly string[]).includes(
            extname(path).slice(1).toLowerCase()
          )
        )
          throw new Error('This file type is not supported by the selected tool.')
        const id = randomUUID()
        selected.set(id, {
          path,
          owner: event.sender.id,
          expires: Date.now() + 30 * 60_000,
          size: metadata.size,
          mtimeMs: metadata.mtimeMs,
          offset: 0
        })
        files.push({
          id,
          name: basename(path),
          size: metadata.size,
          lastModified: metadata.mtimeMs
        })
      }
      return { ok: true, files }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  })
  ipcMain.handle('pdf:read-selected-file', async (event, id: string, chunked = false) => {
    const entry = selected.get(id)
    if (!entry || entry.owner !== event.sender.id || entry.expires < Date.now())
      return { ok: false, error: 'Choose the file again before importing.' }
    selected.delete(id)
    let file: Awaited<ReturnType<typeof open>> | undefined
    try {
      file = await open(entry.path, 'r')
      const metadata = await file.stat()
      if (metadata.size !== entry.size || metadata.mtimeMs !== entry.mtimeMs)
        throw new Error('Choose the file again before importing.')
      if (
        !metadata.isFile() ||
        (!entry.offset &&
          metadata.size > resolvePdfMemoryPolicy(getPdfMachineMemory()).maxInputBytes)
      )
        throw new Error(
          'This file exceeds the current memory limit. Close other apps or use a smaller file.'
        )
      if (!entry.offset && (!chunked || entry.size <= PDF_READ_CHUNK_BYTES))
        return { ok: true, bytes: await file.readFile() }

      // Each block consumes its token. The renderer can only read forward,
      // and there is no open file to leak if the import is canceled.
      const bytes = new Uint8Array(Math.min(PDF_READ_CHUNK_BYTES, entry.size - entry.offset))
      let filled = 0
      while (filled < bytes.length) {
        const { bytesRead } = await file.read(
          bytes,
          filled,
          bytes.length - filled,
          entry.offset + filled
        )
        if (!bytesRead) throw new Error('Choose the file again before importing.')
        filled += bytesRead
      }
      entry.offset += filled
      const nextId = entry.offset < entry.size ? randomUUID() : undefined
      if (nextId) selected.set(nextId, entry)
      return { ok: true, bytes, nextId }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    } finally {
      await file?.close()
    }
  })
}
