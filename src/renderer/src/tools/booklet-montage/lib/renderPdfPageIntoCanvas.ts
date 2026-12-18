import type { PDFPageProxy } from 'pdfjs-dist'
import type { Rect } from '../types'
import { assertNotCanceled } from './memoryCleanup'

// Render at the destination resolution, even for oversized pages and stretched artwork.
export async function renderPdfPageIntoCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  placement: Rect,
  signal?: AbortSignal
): Promise<void> {
  assertNotCanceled(signal)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create a canvas context for a PDF page.')
  const viewport = page.getViewport({ scale: 1 })
  const task = page.render({
    canvas,
    canvasContext: context,
    viewport,
    transform: [
      placement.width / viewport.width,
      0,
      0,
      placement.height / viewport.height,
      placement.x,
      placement.y
    ]
  })
  const abort = () => task.cancel()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    await task.promise
  } finally {
    signal?.removeEventListener('abort', abort)
    assertNotCanceled(signal)
  }
}
