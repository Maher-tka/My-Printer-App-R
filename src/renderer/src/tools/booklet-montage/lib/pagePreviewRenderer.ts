import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { BookletPage, BookletSource, BookletScaleMode, Rect, SheetSettings } from '../types'
import { getPerformanceSettingsSnapshot } from '../../../performance/performanceSettings'
import { assertCanvasWithinLimit, assertNotCanceled, resetCanvas } from './memoryCleanup'
import { getReadableTextColor, getSolidFillHex } from './colorUtils'
import { getPrintSizeMm } from './printSizes'
import { previewRenderQueue } from './renderQueue'
import { renderPdfPageIntoCanvas } from './renderPdfPageIntoCanvas'
import { SharedPreviewDocumentCache } from './sharedPreviewDocumentCache'

export type PagePreviewQuality = 'thumbnail' | 'medium' | 'fullPage3d'

export interface PagePreviewOptions {
  quality: PagePreviewQuality
  targetWidthPx?: number
  targetHeightPx?: number
  scaleMode?: BookletScaleMode
  signal?: AbortSignal
}

const PREVIEW_QUALITY: Record<PagePreviewQuality, number> = {
  thumbnail: 0.72,
  medium: 0.86,
  fullPage3d: 0.92
}

const PREVIEW_MAX_WIDTH: Record<PagePreviewQuality, number> = {
  thumbnail: 300,
  medium: 900,
  fullPage3d: 1200
}

const PREVIEW_MAX_HEIGHT: Record<PagePreviewQuality, number> = {
  thumbnail: 420,
  medium: 1200,
  fullPage3d: 1600
}

// Each mounted preview owns its URL. A thumbnail and an inspection can close independently.
const livePreviewUrls = new Set<string>()
const previewDocuments = new SharedPreviewDocumentCache<PDFDocumentProxy>()

export async function renderPagePreview(
  page: BookletPage,
  source: BookletSource | undefined,
  options: PagePreviewOptions
): Promise<string> {
  syncPreviewQueue()

  return previewRenderQueue.run(
    () => renderPagePreviewNow(page, source, options),
    options.signal,
    options.quality === 'fullPage3d' ? 6 : options.quality === 'medium' ? 4 : 1
  )
}

export async function renderPdfPagePreview(
  page: BookletPage,
  source: BookletSource,
  options: PagePreviewOptions
): Promise<string> {
  const { canvas, context } = createPreviewCanvas(page, options)
  const targetRect = getCanvasRect(canvas)

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)

  try {
    assertNotCanceled(options.signal)

    if (page.sourcePageIndex === undefined) {
      throw new Error('PDF page index is missing.')
    }

    const pageNumber = page.sourcePageIndex + 1
    await previewDocuments.withDocument(
      source.id,
      async () => {
        const { loadPdfDocument } = await import('./pdfWorker')
        return loadPdfDocument(source.bytes)
      },
      async (pdf) => {
        assertNotCanceled(options.signal)
        const pdfPage = await pdf.getPage(pageNumber)
        try {
          const baseViewport = pdfPage.getViewport({ scale: 1 })
          const placement = getPreviewPlacement(
            baseViewport,
            targetRect,
            options.scaleMode ?? 'fit'
          )
          await renderPdfPageIntoCanvas(pdfPage, canvas, placement, options.signal)
        } finally {
          pdfPage.cleanup()
        }
      }
    )
    assertNotCanceled(options.signal)
    return await createPreviewUrl(canvas, options)
  } finally {
    resetCanvas(canvas)
  }
}

export async function renderImagePagePreview(
  page: BookletPage,
  source: BookletSource,
  options: PagePreviewOptions
): Promise<string> {
  const { canvas, context } = createPreviewCanvas(page, options)
  const targetRect = getCanvasRect(canvas)

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)

  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(
      new Blob([bytesToArrayBuffer(source.bytes)], { type: source.mimeType })
    )
    assertNotCanceled(options.signal)

    const placement = getPreviewPlacement(
      { width: bitmap.width, height: bitmap.height },
      targetRect,
      options.scaleMode ?? 'fit'
    )

    context.drawImage(bitmap, placement.x, placement.y, placement.width, placement.height)

    return await createPreviewUrl(canvas, options)
  } finally {
    bitmap?.close()
    resetCanvas(canvas)
  }
}

export async function renderBlankPagePreview(
  page: BookletPage,
  options: PagePreviewOptions
): Promise<string> {
  const { canvas, context } = createPreviewCanvas(page, options)

  try {
    const fillColor = getSolidFillHex(page.colorHex)

    context.fillStyle = fillColor
    context.fillRect(0, 0, canvas.width, canvas.height)

    if (options.quality !== 'fullPage3d') {
      context.fillStyle = getReadableTextColor(fillColor)
      context.font = `${Math.max(14, Math.round(canvas.width / 18))}px sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText('Blank Page', canvas.width / 2, canvas.height / 2)
    }

    return await createPreviewUrl(canvas, options, 'image/png')
  } finally {
    resetCanvas(canvas)
  }
}

export function releasePagePreviewUrl(url: string): void {
  if (livePreviewUrls.delete(url)) URL.revokeObjectURL(url)
}

export async function clearPagePreviewCache(): Promise<void> {
  for (const url of livePreviewUrls) URL.revokeObjectURL(url)
  livePreviewUrls.clear()
  await previewDocuments.clear()
}

export function getSinglePageAspectRatio(settings: SheetSettings, firstPage?: BookletPage): number {
  return getBookPageAspectRatio(settings, firstPage)
}

export function getBookPageAspectRatio(settings: SheetSettings, firstPage?: BookletPage): number {
  try {
    const printSize = getPrintSizeMm(settings)
    const foldedPageRatio = printSize.widthMm / 2 / printSize.heightMm

    return clampAspectRatio(foldedPageRatio)
  } catch {
    if (firstPage && firstPage.widthMm > 0 && firstPage.heightMm > 0) {
      return clampAspectRatio(firstPage.widthMm / firstPage.heightMm)
    }

    return 0.707
  }
}

async function renderPagePreviewNow(
  page: BookletPage,
  source: BookletSource | undefined,
  options: PagePreviewOptions
): Promise<string> {
  assertNotCanceled(options.signal)

  if (page.sourceType === 'blank') {
    return renderBlankPagePreview(page, options)
  }

  if (!source) {
    return page.thumbnailUrl ?? renderBlankPagePreview(page, options)
  }

  if (page.sourceType === 'pdf') {
    return renderPdfPagePreview(page, source, options)
  }

  return renderImagePagePreview(page, source, options)
}

function createPreviewCanvas(
  page: BookletPage,
  options: PagePreviewOptions
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const size = getPreviewCanvasSize(page, options)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Could not create a canvas context for page preview rendering.')
  }

  assertCanvasWithinLimit(size.width, size.height, 'rendering page previews')
  canvas.width = size.width
  canvas.height = size.height

  return { canvas, context }
}

function getPreviewCanvasSize(
  page: BookletPage,
  options: PagePreviewOptions
): { width: number; height: number } {
  if (options.targetWidthPx && options.targetHeightPx) {
    return {
      width: Math.max(Math.round(options.targetWidthPx), 1),
      height: Math.max(Math.round(options.targetHeightPx), 1)
    }
  }

  const aspectRatio =
    page.widthMm > 0 && page.heightMm > 0 ? clampAspectRatio(page.widthMm / page.heightMm) : 0.707
  const performanceSettings = getPerformanceSettingsSnapshot()
  const maxWidth =
    options.quality === 'thumbnail'
      ? performanceSettings.render.thumbnailMaxSizePx
      : options.quality === 'fullPage3d'
        ? performanceSettings.render.fullPage3dMaxWidthPx
        : Math.min(PREVIEW_MAX_WIDTH[options.quality], performanceSettings.render.previewMaxWidthPx)
  const maxHeight =
    options.quality === 'thumbnail'
      ? Math.round(performanceSettings.render.thumbnailMaxSizePx * 1.45)
      : options.quality === 'fullPage3d'
        ? performanceSettings.render.fullPage3dMaxHeightPx
        : Math.min(
            PREVIEW_MAX_HEIGHT[options.quality],
            performanceSettings.render.previewMaxHeightPx
          )
  const widthFromHeight = maxHeight * aspectRatio

  if (widthFromHeight <= maxWidth) {
    return {
      width: Math.max(Math.round(widthFromHeight), 1),
      height: maxHeight
    }
  }

  return {
    width: maxWidth,
    height: Math.max(Math.round(maxWidth / aspectRatio), 1)
  }
}

function getCanvasRect(canvas: HTMLCanvasElement): Rect {
  return {
    x: 0,
    y: 0,
    width: canvas.width,
    height: canvas.height
  }
}

function getPreviewPlacement(
  naturalSize: { width: number; height: number },
  targetRect: Rect,
  scaleMode: BookletScaleMode
): Rect {
  if (scaleMode === 'stretch') {
    return { ...targetRect }
  }

  const widthScale = targetRect.width / naturalSize.width
  const heightScale = targetRect.height / naturalSize.height
  const scale =
    scaleMode === 'original'
      ? Math.min(1, widthScale, heightScale)
      : Math.min(widthScale, heightScale)
  const width = naturalSize.width * scale
  const height = naturalSize.height * scale

  return {
    x: targetRect.x + (targetRect.width - width) / 2,
    y: targetRect.y + (targetRect.height - height) / 2,
    width,
    height
  }
}

async function createPreviewUrl(
  canvas: HTMLCanvasElement,
  { quality, signal }: PagePreviewOptions,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<string> {
  const performanceSettings = getPerformanceSettingsSnapshot()
  const jpegQuality =
    quality === 'fullPage3d'
      ? performanceSettings.render.fullPage3dJpegQuality
      : quality === 'thumbnail'
        ? performanceSettings.render.thumbnailJpegQuality
        : PREVIEW_QUALITY[quality]
  const blob = await canvasToPreviewBlob(canvas, jpegQuality, mimeType)
  assertNotCanceled(signal)
  const url = URL.createObjectURL(blob)
  livePreviewUrls.add(url)
  return url
}

function canvasToPreviewBlob(
  canvas: HTMLCanvasElement,
  quality: number,
  mimeType: 'image/jpeg' | 'image/png'
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not generate page preview.'))
          return
        }

        resolve(blob)
      },
      mimeType,
      mimeType === 'image/jpeg' ? quality : undefined
    )
  })
}

function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function clampAspectRatio(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return 0.707
  }

  return Math.max(0.35, Math.min(ratio, 1.45))
}

function syncPreviewQueue(): void {
  previewRenderQueue.setConcurrency(getPerformanceSettingsSnapshot().render.renderConcurrency)
}
