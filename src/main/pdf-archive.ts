import { randomUUID } from 'node:crypto'
import { mkdir, open, readdir, rm, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ARCHIVE_CHUNK_BYTES,
  MAX_ARCHIVE_BYTES,
  type PdfArchiveRequest
} from '../shared/pdf-files.js'

interface Entry {
  owner: number
  path: string
  file?: FileHandle
  size: number
  busy: boolean
  sealed: boolean
}

/** Only the creating window can use a staged ZIP. No paths cross the bridge. */
export class PdfArchiveStore {
  private readonly entries = new Map<string, Entry>()

  constructor(private readonly directory: string) {}

  /** A forced shutdown can skip window cleanup. Only remove our own temp
   * files when their producing process is gone, leaving other instances alone. */
  async removeAbandoned(): Promise<void> {
    const names = await readdir(this.directory).catch(() => [])
    for (const name of names) {
      const match = /^([1-9]\d*)-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\.tmp$/.exec(name)
      if (!match) continue
      try {
        // Signal 0 checks process existence without sending a signal.
        process.kill(Number(match[1]), 0)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH')
          await rm(join(this.directory, name), { force: true }).catch(() => {})
      }
    }
  }

  private lookup(owner: number, id: string): Entry {
    const entry = this.entries.get(id)
    if (!entry || entry.owner !== owner || entry.busy)
      throw new Error('The temporary archive is unavailable.')
    return entry
  }

  readyPath(owner: number, id: string): string {
    const entry = this.lookup(owner, id)
    if (!entry.sealed) throw new Error('The archive is incomplete.')
    return entry.path
  }

  async handle(owner: number, request: PdfArchiveRequest): Promise<string> {
    if (request.action === 'start') {
      if ([...this.entries.values()].filter((entry) => entry.owner === owner).length >= 2)
        throw new Error('Clear the previous archive before starting another export.')
      const id = randomUUID()
      const path = join(this.directory, `${process.pid}-${id}.tmp`)
      this.entries.set(id, { owner, path, size: 0, busy: false, sealed: false })
      return id
    }
    const { id } = request
    const entry = this.lookup(owner, id)
    if (request.action === 'discard') {
      await this.remove(id, entry)
      return id
    }
    if (entry.sealed) throw new Error('The archive is already complete.')
    entry.busy = true
    try {
      if (request.action === 'finish' && entry.file && entry.size === request.size) {
        await entry.file.close()
        entry.file = undefined
        entry.sealed = true
      } else if (
        request.action === 'append' &&
        request.chunk instanceof Uint8Array &&
        request.chunk.byteLength > 0 &&
        request.chunk.byteLength <= ARCHIVE_CHUNK_BYTES &&
        entry.size + request.chunk.byteLength <= MAX_ARCHIVE_BYTES
      ) {
        if (!entry.file) {
          await mkdir(this.directory, { recursive: true })
          entry.file = await open(entry.path, 'wx', 0o600)
        }
        await entry.file.writeFile(request.chunk)
        entry.size += request.chunk.byteLength
      } else {
        throw new Error('Invalid archive data.')
      }
      return id
    } catch (error) {
      this.entries.delete(id)
      throw error
    } finally {
      entry.busy = false
      if (!this.entries.has(id)) await this.remove(id, entry)
    }
  }

  async clear(owner: number): Promise<void> {
    const removals = []
    for (const [id, entry] of this.entries) {
      if (entry.owner === owner) removals.push(this.remove(id, entry))
    }
    await Promise.all(removals)
  }

  private async remove(id: string, entry: Entry): Promise<void> {
    this.entries.delete(id)
    // In-flight writes will close and delete their file in finally.
    if (entry.busy) return
    await entry.file?.close().catch(() => {})
    if (entry.file || entry.sealed) await rm(entry.path, { force: true }).catch(() => {})
  }
}
