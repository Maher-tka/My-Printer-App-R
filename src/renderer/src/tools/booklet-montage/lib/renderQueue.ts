import { assertNotCanceled, createCanceledError, yieldToUi } from './memoryCleanup'
import { getPerformanceSettingsSnapshot } from '../../../performance/performanceSettings'
import { getRenderConcurrency } from '../../../performance/renderQuality'

type QueueTask<T> = () => Promise<T>

interface PendingQueueTask<T> {
  task: QueueTask<T>
  signal?: AbortSignal
  priority: number
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
  onAbort?: () => void
}

export class RenderQueue {
  private activeCount = 0
  private pending: Array<PendingQueueTask<unknown>> = []

  constructor(private concurrency = 1) {
    this.setConcurrency(concurrency)
  }

  setConcurrency(concurrency: number): void {
    this.concurrency = Number.isFinite(concurrency)
      ? Math.max(1, Math.min(Math.floor(concurrency), 3))
      : 1
    this.drain()
  }

  clear(): void {
    const queued = this.pending
    this.pending = []

    for (const task of queued) {
      task.signal?.removeEventListener('abort', task.onAbort!)
      task.reject(new Error('Render queue cleared.'))
    }
  }

  run<T>(task: QueueTask<T>, signal?: AbortSignal, priority = 0): Promise<T> {
    assertNotCanceled(signal)

    return new Promise<T>((resolve, reject) => {
      const entry: PendingQueueTask<unknown> = {
        task,
        signal,
        priority,
        resolve: resolve as (value: unknown) => void,
        reject
      }
      entry.onAbort = () => {
        const index = this.pending.indexOf(entry)
        if (index < 0) return
        this.pending.splice(index, 1)
        signal?.removeEventListener('abort', entry.onAbort!)
        reject(createCanceledError('Operation canceled.'))
      }
      this.pending.push(entry)
      signal?.addEventListener('abort', entry.onAbort, { once: true })
      if (signal?.aborted) entry.onAbort()
      this.pending.sort((first, second) => second.priority - first.priority)
      this.drain()
    })
  }

  private drain(): void {
    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift()

      if (!next) {
        return
      }

      next.signal?.removeEventListener('abort', next.onAbort!)

      this.activeCount += 1
      void this.runTask(next)
    }
  }

  private async runTask(task: PendingQueueTask<unknown>): Promise<void> {
    try {
      assertNotCanceled(task.signal)
      task.resolve(await task.task())
    } catch (error) {
      task.reject(error)
    } finally {
      this.activeCount -= 1
      this.drain()
    }
  }
}

export const pdfThumbnailRenderQueue = new RenderQueue(getCurrentConcurrency())
export const previewRenderQueue = new RenderQueue(getCurrentConcurrency())
export const exportRenderQueue = new RenderQueue(1)

export function syncRenderQueueConcurrency(): void {
  const concurrency = getCurrentConcurrency()

  pdfThumbnailRenderQueue.setConcurrency(concurrency)
  previewRenderQueue.setConcurrency(concurrency)
  exportRenderQueue.setConcurrency(1)
}

export async function yieldAfterChunk(index: number, chunkSize: number): Promise<void> {
  if (index > 0 && index % chunkSize === 0) {
    await yieldToUi(8)
  }
}

function getCurrentConcurrency(): number {
  return getRenderConcurrency(getPerformanceSettingsSnapshot())
}
