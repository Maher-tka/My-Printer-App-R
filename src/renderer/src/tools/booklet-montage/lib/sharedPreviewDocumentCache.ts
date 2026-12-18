import { createCanceledError } from './memoryCleanup'

/** Document loading belongs to the source, independently of individual page renders. */
export class SharedPreviewDocumentCache<T extends { destroy(): Promise<void> }> {
  private documents = new Map<string, T>()
  private pending = new Map<string, Promise<T>>()
  private readers = new Map<string, number>()
  private generation = 0

  // A spread can use two different PDFs. Keep those warm without retaining
  // a worker and a copy of the source bytes for every file ever opened.
  constructor(private readonly limit = 2) {}

  async withDocument<R>(
    key: string,
    load: () => Promise<T>,
    read: (document: T) => Promise<R>
  ): Promise<R> {
    const readers = this.readers
    readers.set(key, (readers.get(key) ?? 0) + 1)
    try {
      return await read(await this.get(key, load))
    } finally {
      const count = readers.get(key) ?? 1
      if (count > 1) readers.set(key, count - 1)
      else readers.delete(key)
      if (readers === this.readers) await this.trim()
    }
  }

  get(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.documents.get(key)
    if (cached) {
      this.documents.delete(key)
      this.documents.set(key, cached)
      return Promise.resolve(cached)
    }
    const pending = this.pending.get(key)
    if (pending) return pending
    const generation = this.generation
    const promise = Promise.resolve()
      .then(load)
      .then(async (document) => {
        if (generation !== this.generation) {
          await document.destroy()
          throw createCanceledError('Preview cache was cleared.')
        }
        if (this.pending.get(key) === promise) this.pending.delete(key)
        this.documents.set(key, document)
        return document
      })
      .catch((error: unknown) => {
        if (this.pending.get(key) === promise) this.pending.delete(key)
        throw error
      })
    this.pending.set(key, promise)
    return promise
  }

  private async trim(): Promise<void> {
    for (const [key, document] of this.documents) {
      if (this.documents.size <= this.limit) break
      if (this.readers.has(key)) continue
      this.documents.delete(key)
      await document.destroy().catch(() => {})
    }
  }

  async clear(): Promise<void> {
    this.generation++
    this.readers = new Map()
    const documents = [...this.documents.values()]
    this.documents.clear()
    this.pending.clear()
    await Promise.allSettled(documents.map((document) => document.destroy()))
  }
}
