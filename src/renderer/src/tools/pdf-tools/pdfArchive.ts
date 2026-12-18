import { Zip, ZipPassThrough } from 'fflate'
import {
  ARCHIVE_CHUNK_BYTES,
  MAX_ARCHIVE_BYTES,
  type PdfArchiveBridge
} from '../../../../shared/pdf-files'
import type { PdfOutput } from './model'
import { optionalPdfNativeCall } from './nativePdfBridge'

const budgetError =
  'The output exceeds the current memory budget. Select fewer pages or reduce the resolution.'

/** The desktop app stages large ZIPs in bounded blocks. Small jobs and browser
 * previews can still produce ordinary byte arrays without a native bridge. */
export class PdfArchive {
  private id?: string
  private size = 0
  private entries = 0
  private chunks: Uint8Array[] = []
  private readonly zip = new Zip((error, chunk) => {
    if (error) throw error
    this.size += chunk.length
    if (this.size > (this.bridge ? MAX_ARCHIVE_BYTES : this.memoryLimit))
      throw new Error(budgetError)
    this.chunks.push(chunk)
  })
  private block?: Uint8Array
  private used = 0

  constructor(
    private readonly memoryLimit: number,
    private bridge?: PdfArchiveBridge,
    private readonly signal?: AbortSignal
  ) {}

  async add(filename: string, bytes: Uint8Array): Promise<void> {
    this.signal?.throwIfAborted()
    if (!bytes.length) throw new Error('Could not render this page.')
    // fflate writes a classic ZIP central directory with a 16-bit file count.
    if (++this.entries >= 0xffff || bytes.length > this.memoryLimit) throw new Error(budgetError)
    const entry = new ZipPassThrough(filename)
    this.zip.add(entry)
    // Bound the synchronous checksum work as well as the IPC payload.
    for (let offset = 0; offset < bytes.length; offset += ARCHIVE_CHUNK_BYTES) {
      const end = offset + ARCHIVE_CHUNK_BYTES
      entry.push(bytes.subarray(offset, end), end >= bytes.length)
      await this.flush(false)
    }
  }

  private async flush(final: boolean): Promise<void> {
    if (!this.bridge || this.size < ARCHIVE_CHUNK_BYTES) return
    if (!this.id) {
      const bridge = this.bridge
      this.id = await optionalPdfNativeCall('pdf:archive', () => bridge({ action: 'start' }))
      if (!this.id) {
        this.bridge = undefined
        if (this.size > this.memoryLimit) throw new Error(budgetError)
        return
      }
    }
    const block = (this.block ??= new Uint8Array(ARCHIVE_CHUNK_BYTES))
    for (const bytes of this.chunks) {
      for (let offset = 0; offset < bytes.length; ) {
        this.signal?.throwIfAborted()
        const count = Math.min(block.length - this.used, bytes.length - offset)
        block.set(bytes.subarray(offset, offset + count), this.used)
        this.used += count
        offset += count
        if (this.used === block.length) {
          // Wait for disk before reusing the block or requesting another page.
          await this.bridge({ action: 'append', id: this.id, chunk: block })
          this.used = 0
        }
      }
    }
    this.chunks = []
    if (final && this.used)
      await this.bridge({ action: 'append', id: this.id, chunk: block.slice(0, this.used) })
  }

  async finish(name: string): Promise<PdfOutput> {
    this.signal?.throwIfAborted()
    this.zip.end()
    await this.flush(true)
    if (this.id && this.bridge) {
      await this.bridge({ action: 'finish', id: this.id, size: this.size })
      this.signal?.throwIfAborted()
      return { name, mime: 'application/zip', archiveId: this.id, size: this.size }
    }
    const bytes = new Uint8Array(this.size)
    let offset = 0
    for (const chunk of this.chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    return { name, mime: 'application/zip', bytes }
  }

  async discard(): Promise<void> {
    this.zip.terminate()
    if (this.id) await this.bridge?.({ action: 'discard', id: this.id }).catch(() => {})
  }
}
