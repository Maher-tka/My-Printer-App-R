import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { cardPdfPreviewBytes } from '../card-montage/lib/pdfBounds'
import { loadCardJpegArtwork } from '../card-montage/lib/jpegArtwork'
import { loadNumberArtwork, renderPdfArtworkPage } from '../sequential-number/lib/artwork'
import type { NumberArtwork } from '../sequential-number/types'
import type { ArtworkSizeMode, MontageItem, MontageSettings } from './layout'
import { selectMontagePdfPages, type PdfPageMode } from './pdfPages'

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

export class NativeIllustratorFile extends Error {}

const warning =
  /savedwithoutPDFcontent|resave.*CreatePDFCompatibleFile|IllustratorNativeFormatOptionsdialogbox/i

// Illustrator may tile its warning as a Form XObject. On a small artboard
// only a fragment is visible to PDF.js, so inspect the complete form first.
export function hasIllustratorWarning(source: PDFDocument): boolean {
  if (source.getPageCount() !== 1) return false
  const objects = source.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'))
  if (!(objects instanceof PDFDict)) return false
  for (const ref of objects.values()) {
    const form = source.context.lookup(ref)
    if (
      !(form instanceof PDFRawStream) ||
      form.dict.get(PDFName.of('Subtype')) !== PDFName.of('Form') ||
      form.contents.length > 16384
    )
      continue
    try {
      const commands = new TextDecoder().decode(decodePDFRawStream(form).decode())
      // Text is split into many kerned strings in the warning's TJ arrays.
      const text = Array.from(commands.matchAll(/\(([^()]*)\)/g), (m) => m[1]).join('')
      if (warning.test(text.replace(/\s/g, ''))) return true
    } catch {
      // PDF.js may support additional stream filters.
    }
  }
  return false
}

async function* readPdfPages(
  file: File,
  previewMaxSize: number,
  selectPages: (pageCount: number) => number[]
): AsyncGenerator<ArtworkPreview> {
  const { loadPdfDocument, destroyPdfDocument, normalizePdfError } =
    await import('../booklet-montage/lib/pdfWorker')
  const original = new Uint8Array(await file.arrayBuffer())
  const ai = /\.ai$/i.test(file.name) ? await PDFDocument.load(original) : undefined
  if (ai && hasIllustratorWarning(ai)) throw new NativeIllustratorFile()
  const bytes = await cardPdfPreviewBytes(original, ai)
  const pdf = await loadPdfDocument(bytes)
  try {
    // Some native-only AI files contain a one-page PDF warning instead of
    // printable art. Never place that warning on the customer's roll.
    if (ai && pdf.numPages === 1) {
      const first = await pdf.getPage(1)
      const text = (await first.getTextContent()).items
        .map((item) => ('str' in item ? item.str : ''))
        .join('')
        .replace(/\s/g, '')
      if (warning.test(text))
        throw new NativeIllustratorFile('Save the AI file with PDF compatibility enabled.')
    }
    const pages = selectPages(pdf.numPages)
    const maxSize = pages.length > 1 ? Math.min(previewMaxSize, 500) : previewMaxSize
    for (const page of pages) {
      yield {
        kind: 'pdf',
        ...(await renderPdfArtworkPage(pdf, page, maxSize))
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
  options: {
    mode: PdfPageMode
    range: string
    remaining: number
    pdfBytesLimit: number
    compactPreview: boolean
    onPdfSelection: (total: number, truncated: boolean) => void
  }
): AsyncGenerator<MontageArtwork> {
  if (!file.size) throw new Error('This file is empty.')
  const signature = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const isJpeg = signature[0] === 255 && signature[1] === 216
  const isPdf = !isJpeg && String.fromCharCode(...signature).includes('%PDF-')
  const previewMaxSize = options.compactPreview ? 500 : 1200
  if (isPdf) {
    if (file.size > options.pdfBytesLimit)
      throw new Error('These PDFs exceed the current memory limit. Import fewer or smaller files.')
    const selectPages = (pageCount: number): number[] => {
      const { pages, truncated } = selectMontagePdfPages(
        pageCount,
        options.mode,
        options.range,
        options.remaining
      )
      options.onPdfSelection(pages.length, truncated)
      return pages
    }
    for await (const page of readPdfPages(file, previewMaxSize, selectPages))
      yield createArtwork(file, page)
    return
  }
  if (file.size > 30 * 1024 * 1024) throw new Error('Choose a design smaller than 30 MB.')
  if (isJpeg) {
    yield createArtwork(file, await loadCardJpegArtwork(file, previewMaxSize))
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
  for await (const artwork of readPdfPages(item.file, 1200, () => [page])) {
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
