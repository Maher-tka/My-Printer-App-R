import { mergePdfs, optimizePdf, overlayPdf, splitPdf } from './pdfOperations'
import type { PdfWorkerInput } from './pdfWorkerClient'
import { initializeRustLayout } from '../../rust-layout/engine'
import type { GeneratedPdfEncoder } from '../../pdf/saveGeneratedPdf'

const send = (message: unknown, transfers: Transferable[]) =>
  (
    self as unknown as { postMessage: (message: unknown, transfers: Transferable[]) => void }
  ).postMessage(message, transfers)

// A worker serves one job and awaits each output before starting the next.
let pendingEncoding: ((bytes: Uint8Array | null) => void) | undefined
const encode: GeneratedPdfEncoder = (request) =>
  new Promise((resolve) => {
    pendingEncoding = resolve
    try {
      send({ encodePdf: request }, [request.body.buffer as ArrayBuffer])
    } catch {
      pendingEncoding = undefined
      resolve(null)
    }
  })

let acknowledgePart: (() => void) | undefined
const writePart = (part: Uint8Array, index: number) =>
  new Promise<void>((resolve) => {
    acknowledgePart = resolve
    send({ part, index }, [part.buffer as ArrayBuffer])
  })

self.onmessage = async ({ data }: MessageEvent<PdfWorkerInput>) => {
  if ('partWritten' in data) {
    acknowledgePart?.()
    acknowledgePart = undefined
    return
  }
  if ('encodedPdf' in data) {
    const resolve = pendingEncoding
    pendingEncoding = undefined
    resolve?.(data.encodedPdf)
    return
  }
  try {
    if (data.rustLayout) await initializeRustLayout(async () => data.rustLayout ?? null)
    const encoder = data.nativeEncoder ? encode : undefined
    const progress = (current: number, total: number): void =>
      self.postMessage({ progress: { current, total } })
    const result =
      data.operation === 'merge'
        ? await mergePdfs(data.inputs, undefined, progress, encoder)
        : data.operation === 'split'
          ? await splitPdf(
              data.bytes,
              data.ranges,
              data.every,
              undefined,
              progress,
              data.maxOutputBytes,
              encoder,
              data.streamParts ? writePart : undefined
            )
          : data.operation === 'overlay'
            ? await overlayPdf(data.bytes, data.overlays, encoder)
            : await optimizePdf(data.bytes, encoder)
    const buffers = Array.isArray(result) ? result.map((bytes) => bytes.buffer) : [result.buffer]
    send({ result }, [...new Set(buffers)] as ArrayBuffer[])
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
