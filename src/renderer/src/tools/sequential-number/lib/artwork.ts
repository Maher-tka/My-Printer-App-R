import type { NumberArtwork } from '../types'
import { encodeBytes, decodeBytes as artworkBytes } from '../../../lib/base64'
import type { PDFDocumentProxy } from '../../booklet-montage/lib/pdfWorker'

const MAX_FILE_BYTES = 30 * 1024 * 1024
const MAX_IMAGE_PIXELS = 40_000_000

export { artworkBytes }

export async function loadNumberArtwork(
  file: File,
  pageNumber = 1,
  previewMaxSize = 1200
): Promise<NumberArtwork> {
  if (!file.size) throw new Error('This file is empty. Choose a PDF, PNG, or JPG design.')
  const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const signature = String.fromCharCode(...bytes)
  const kind = signature.includes('%PDF-')
    ? 'pdf'
    : bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71
      ? 'png'
      : bytes[0] === 255 && bytes[1] === 216
        ? 'jpeg'
        : null
  if (!kind) throw new Error('This file is not a supported PDF, PNG, or JPG design.')
  const artwork: NumberArtwork = {
    name: file.name,
    kind,
    bytesBase64: '',
    pageNumber: 1,
    pageCount: 1,
    widthMm: 0,
    heightMm: 0,
    previewDataUrl: ''
  }
  if (kind === 'pdf') {
    if (file.size > MAX_FILE_BYTES) throw new Error('Choose a PDF smaller than 30 MB.')
    const source = new Uint8Array(await file.arrayBuffer())
    artwork.bytesBase64 = encodeBytes(source)
    return changeNumberArtworkPage(artwork, pageNumber, previewMaxSize, source)
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) throw new Error('The artwork has invalid dimensions.')
    // Keep the original print aspect and physical size even when the stored raster
    // must be reduced to stay within canvas and editable project limits.
    let scale = Math.min(
      1,
      Math.sqrt(MAX_IMAGE_PIXELS / (width * height)),
      16384 / Math.max(width, height)
    )
    if (kind === 'png' && scale === 1 && file.size <= MAX_FILE_BYTES) {
      artwork.bytesBase64 = encodeBytes(new Uint8Array(await file.arrayBuffer()))
    } else {
      // Normalize EXIF orientation for JPEGs. Keep transparency when reducing PNGs.
      const normalized = document.createElement('canvas')
      while (true) {
        normalized.width = Math.max(1, Math.floor(width * scale))
        normalized.height = Math.max(1, Math.floor(height * scale))
        const context = normalized.getContext('2d')
        if (!context) throw new Error('Could not prepare the image orientation.')
        context.imageSmoothingQuality = 'high'
        context.drawImage(image, 0, 0, normalized.width, normalized.height)
        const blob = await new Promise<Blob | null>((resolve) =>
          normalized.toBlob(resolve, 'image/' + kind, 0.98)
        )
        normalized.width = normalized.height = 0
        if (!blob) throw new Error('Could not prepare the image for printing.')
        if (blob.size <= MAX_FILE_BYTES) {
          artwork.bytesBase64 = encodeBytes(new Uint8Array(await blob.arrayBuffer()))
          break
        }
        scale *= 0.95 * Math.sqrt(MAX_FILE_BYTES / blob.size)
      }
    }
    const canvas = document.createElement('canvas')
    const previewScale = Math.min(
      1,
      previewMaxSize / Math.max(image.naturalWidth, image.naturalHeight)
    )
    canvas.width = Math.max(1, Math.round(image.naturalWidth * previewScale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * previewScale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare the image preview.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const previewDataUrl = canvas.toDataURL('image/png')
    canvas.width = canvas.height = 0
    return {
      ...artwork,
      rasterReduced: scale < 1,
      widthMm: (image.naturalWidth * 25.4) / 300,
      heightMm: (image.naturalHeight * 25.4) / 300,
      previewDataUrl
    }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'This image could not be read.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function changeNumberArtworkPage(
  artwork: NumberArtwork,
  pageNumber: number,
  previewMaxSize = 1200,
  previewBytes?: Uint8Array
): Promise<NumberArtwork> {
  if (artwork.kind !== 'pdf') return artwork
  if (!Number.isInteger(pageNumber) || pageNumber < 1)
    throw new Error('Choose a valid PDF page number.')
  const { loadPdfDocument, destroyPdfDocument, normalizePdfError } =
    await import('../../booklet-montage/lib/pdfWorker')
  const pdf = await loadPdfDocument(previewBytes ?? artworkBytes(artwork.bytesBase64))
  try {
    if (pageNumber > pdf.numPages) throw new Error(`This PDF has ${pdf.numPages} pages.`)
    return { ...artwork, ...(await renderPdfArtworkPage(pdf, pageNumber, previewMaxSize)) }
  } catch (error) {
    throw normalizePdfError(error)
  } finally {
    await destroyPdfDocument(pdf)
  }
}

export async function renderPdfArtworkPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  previewMaxSize: number
): Promise<
  Pick<NumberArtwork, 'pageNumber' | 'pageCount' | 'widthMm' | 'heightMm' | 'previewDataUrl'>
> {
  const page = await pdf.getPage(pageNumber)
  const actual = page.getViewport({ scale: 1 })
  const scale = Math.min(2, previewMaxSize / Math.max(actual.width, actual.height))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  try {
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare the PDF preview.')
    await page.render({ canvas, canvasContext: context, viewport }).promise
    return {
      pageNumber,
      pageCount: pdf.numPages,
      widthMm: (actual.width * 25.4) / 72,
      heightMm: (actual.height * 25.4) / 72,
      previewDataUrl: canvas.toDataURL('image/png')
    }
  } finally {
    canvas.width = canvas.height = 0
    page.cleanup()
  }
}
