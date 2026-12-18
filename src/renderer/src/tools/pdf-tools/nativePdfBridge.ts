import type { PdfReadFileResult, PdfSelectedFile } from '../../../../shared/pdf-files'

const unavailable = new Set<string>()

/** Old bridges return the complete file. Newer ones keep IPC copies bounded. */
export async function readSelectedBytes(
  file: PdfSelectedFile,
  read: (id: string, chunked: boolean) => Promise<PdfReadFileResult>,
  signal: AbortSignal
): Promise<Uint8Array> {
  let id: string | undefined = file.id
  let bytes: Uint8Array | undefined
  let offset = 0
  do {
    signal.throwIfAborted()
    const loaded: PdfReadFileResult = await read(id, true)
    signal.throwIfAborted()
    if (!loaded.ok) throw new Error(loaded.error)
    if (!loaded.bytes.length || offset + loaded.bytes.length > file.size)
      throw new Error('Choose the file again before importing.')
    if (!bytes && !loaded.nextId && loaded.bytes.length === file.size) return loaded.bytes
    bytes ??= new Uint8Array(file.size)
    bytes.set(loaded.bytes, offset)
    offset += loaded.bytes.length
    id = loaded.nextId
  } while (id)
  if (offset !== file.size) throw new Error('Choose the file again before importing.')
  return bytes
}

/** Preload and renderer can update before an existing Electron main process restarts. */
export async function optionalPdfNativeCall<T>(
  channel: string,
  invoke?: () => Promise<T>
): Promise<T | undefined> {
  if (!invoke || unavailable.has(channel)) return undefined
  try {
    return await invoke()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/No handler registered for/i.test(message) && message.includes(channel)) {
      unavailable.add(channel)
      return undefined
    }
    throw error
  }
}
