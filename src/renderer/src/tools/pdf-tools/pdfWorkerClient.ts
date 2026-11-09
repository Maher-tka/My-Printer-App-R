import type { PageOverlay } from './pdfOperations'
import { getRustLayoutModule } from '../../rust-layout/engine'
import type { GeneratedPdfEncodeRequest, PdfPageRebuildRequest } from '../../../../shared/pdf-files'
export type PdfWorkerRequest =
  | PdfPageRebuildRequest
  | { operation: 'optimize'; bytes: Uint8Array }
  | { operation: 'overlay'; bytes: Uint8Array; overlays: PageOverlay[] }

export type PdfWorkerInput =
  | (PdfWorkerRequest & { rustLayout?: WebAssembly.Module; nativeEncoder: boolean })
  | { encodedPdf: Uint8Array | null }

export function runPdfWorker(
  request: PdfWorkerRequest & { operation: 'split' },
  signal?: AbortSignal,
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array[]>
export function runPdfWorker(
  request: Exclude<PdfWorkerRequest, { operation: 'split' }>,
  signal?: AbortSignal,
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array>
export async function runPdfWorker(
  request: PdfWorkerRequest,
  signal?: AbortSignal,
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array | Uint8Array[]> {
  signal?.throwIfAborted()
  const api = typeof window === 'undefined' ? undefined : window.printerApp?.pdf
  const maxNativePdf = 8 * 1024 * 1024
  if (
    request.operation === 'optimize' &&
    api?.optimizeLossless &&
    request.bytes.length <= maxNativePdf
  ) {
    const optimized = await tryNative(() => api.optimizeLossless!(request.bytes), signal)
    if (
      optimized instanceof Uint8Array &&
      optimized.length > 0 &&
      optimized.length < request.bytes.length
    )
      return optimized
  } else if (
    api?.rebuildPages &&
    ((request.operation === 'merge' &&
      request.inputs.length <= 32 &&
      request.inputs.every(({ bytes }) => bytes.length <= maxNativePdf) &&
      request.inputs.reduce((sum, { bytes }) => sum + bytes.length, 0) <= 2 * maxNativePdf) ||
      (request.operation === 'split' && request.bytes.length <= maxNativePdf))
  ) {
    const rebuilt = await tryNative(() => api.rebuildPages!(request), signal)
    if (rebuilt?.length) {
      const completed = request.operation === 'merge' ? request.inputs.length : rebuilt.length
      onProgress?.(completed, completed)
      return request.operation === 'merge' ? rebuilt[0] : rebuilt
    }
  }
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdfOperations.worker.ts', import.meta.url), {
      type: 'module'
    })
    let active = true
    const cleanup = (): void => {
      active = false
      signal?.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = (): void => {
      cleanup()
      reject(new DOMException('Operation canceled.', 'AbortError'))
    }
    signal?.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.encodePdf) {
        const request: GeneratedPdfEncodeRequest = data.encodePdf
        const reply = (encodedPdf: Uint8Array | null) => {
          if (active) worker.postMessage({ encodedPdf } satisfies PdfWorkerInput)
        }
        void Promise.resolve()
          .then(() => api?.encodeGenerated?.(request) ?? null)
          .then(reply, () => reply(null))
        return
      }
      if (data.progress) {
        onProgress?.(data.progress.current, data.progress.total)
        return
      }
      cleanup()
      if (data.error) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = (event) => {
      cleanup()
      reject(new Error(event.message || 'Could not process this PDF.'))
    }
    try {
      const rustLayout = request.operation === 'split' ? getRustLayoutModule() : undefined
      const message = { ...request, nativeEncoder: Boolean(api?.encodeGenerated) }
      if (rustLayout) {
        try {
          worker.postMessage({ ...message, rustLayout })
          return
        } catch (error) {
          if (!(error instanceof DOMException && error.name === 'DataCloneError')) throw error
        }
      }
      worker.postMessage(message)
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}

function tryNative<T>(invoke: () => Promise<T | null>, signal?: AbortSignal): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new DOMException('Operation canceled.', 'AbortError'))
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
    void Promise.resolve()
      .then(() => (signal?.aborted ? null : invoke()))
      .then(resolve, () => resolve(null))
      .finally(() => signal?.removeEventListener('abort', cancel))
  })
}
