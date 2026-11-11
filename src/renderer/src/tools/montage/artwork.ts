import { cardPdfPreviewBytes } from '../card-montage/lib/pdfBounds'
import { loadCardJpegArtwork } from '../card-montage/lib/jpegArtwork'
import { loadNumberArtwork, renderPdfArtworkPage } from '../sequential-number/lib/artwork'
import type { NumberArtwork } from '../sequential-number/types'
import type { ArtworkSizeMode, MontageItem, MontageSettings } from './layout'

export interface MontageArtwork extends MontageItem {
  file: File
  kind: NumberArtwork['kind']
  page: number
  pageCount: number
  preview: string
  nativeWidth: number
  nativeHeight: number
}

export interface MontageDraft {
  settings: MontageSettings
  items: MontageArtwork[]
}

type ArtworkPreview = Omit<NumberArtwork, 'name' | 'bytesBase64'>

async function* readPdfPages(
  file: File,
  start: number,
  count: number,
  previewMaxSize: number
): AsyncGenerator<ArtworkPreview> {
  const { loadPdfDocument, destroyPdfDocument, normalizePdfError } =
    await import('../booklet-montage/lib/pdfWorker')
  const bytes = await cardPdfPreviewBytes(new Uint8Array(await file.arrayBuffer()))
  const pdf = await loadPdfDocument(bytes)
  try {
    const end = Math.min(pdf.numPages, start + count - 1)
    for (let page = start; page <= end; page += 1) {
      yield {
        kind: 'pdf',
        ...(await renderPdfArtworkPage(pdf, page, previewMaxSize))
      }
    }
  } catch (error) {
    throw normalizePdfError(error)
  } finally {
    await destroyPdfDocument(pdf)
  }
}

function createArtwork(file: File, artwork: ArtworkPreview): MontageArtwork {
  return {
    id: crypto.randomUUID(),
    name: file.name,
    file,
    kind: artwork.kind,
    page: artwork.pageNumber,
    pageCount: artwork.pageCount,
    preview: artwork.previewDataUrl,
    nativeWidth: artwork.widthMm,
    nativeHeight: artwork.heightMm,
    width: artwork.widthMm,
    height: artwork.heightMm,
    sizeMode: 'layout',
    copies: 1,
    rotation: 'auto',
    contour: false
  }
}

export async function* loadMontageArtwork(
  file: File,
  pageLimit: number,
  compactPreview: boolean
): AsyncGenerator<MontageArtwork> {
  if (!file.size) throw new Error('This file is empty.')
  if (file.size > 30 * 1024 * 1024) throw new Error('Choose a design smaller than 30 MB.')
  const previewMaxSize = compactPreview ? 500 : 1200
  const signature = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (signature[0] === 255 && signature[1] === 216) {
    yield createArtwork(file, await loadCardJpegArtwork(file, previewMaxSize))
    return
  }
  if (String.fromCharCode(...signature).includes('%PDF-')) {
    for await (const page of readPdfPages(file, 1, pageLimit, previewMaxSize))
      yield createArtwork(file, page)
    return
  }
  yield createArtwork(file, await loadNumberArtwork(file, 1, previewMaxSize))
}

export function setArtworkSizeMode(
  item: MontageArtwork,
  sizeMode: ArtworkSizeMode
): Pick<MontageArtwork, 'sizeMode' | 'width' | 'height'> {
  return {
    sizeMode,
    width: sizeMode === 'custom' ? item.width : item.nativeWidth,
    height: sizeMode === 'custom' ? item.height : item.nativeHeight
  }
}

export async function changeMontagePage(
  item: MontageArtwork,
  page: number
): Promise<MontageArtwork> {
  for await (const artwork of readPdfPages(item.file, page, 1, 1200)) {
    const next = {
      ...item,
      page: artwork.pageNumber,
      preview: artwork.previewDataUrl,
      nativeWidth: artwork.widthMm,
      nativeHeight: artwork.heightMm
    }
    return { ...next, ...setArtworkSizeMode(next, item.sizeMode) }
  }
  throw new Error('Choose a valid PDF page number.')
}
