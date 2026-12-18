import { PDFDocument, degrees } from 'pdf-lib'
import { saveGeneratedPdf, type GeneratedPdfEncoder } from '../../pdf/saveGeneratedPdf'
import { parsePageGroups, type PdfInput } from './model'

export async function mergePdfs(
  inputs: Pick<PdfInput, 'bytes'>[],
  signal?: AbortSignal,
  progress?: (current: number, total: number) => void,
  encoder?: GeneratedPdfEncoder
): Promise<Uint8Array> {
  if (inputs.length < 2) throw new Error('Add at least two PDF files to merge.')
  const result = await PDFDocument.create()
  for (const [index, input] of inputs.entries()) {
    signal?.throwIfAborted()
    const document = await PDFDocument.load(input.bytes)
    signal?.throwIfAborted()
    // Each copyPages call creates a new copier. Share fonts and images across
    // the entire source. Cancellation terminates the worker even during copying.
    const pages = await result.copyPages(document, document.getPageIndices())
    pages.forEach((page) => result.addPage(page))
    progress?.(index + 1, inputs.length)
  }
  return saveGeneratedPdf(result, {}, encoder)
}

export type SplitPartWriter = (bytes: Uint8Array, index: number) => Promise<void>

export async function splitPdf(
  bytes: Uint8Array,
  ranges: string,
  every = false,
  signal?: AbortSignal,
  progress?: (current: number, total: number) => void,
  maxOutputBytes = Infinity,
  encoder?: GeneratedPdfEncoder,
  writePart?: SplitPartWriter
): Promise<Uint8Array[]> {
  const document = await PDFDocument.load(bytes)
  const groups = every ? undefined : parsePageGroups(ranges, document.getPageCount())
  const count = groups?.length ?? document.getPageCount()
  const outputs: Uint8Array[] = []
  let outputBytes = 0
  for (let index = 0; index < count; index++) {
    signal?.throwIfAborted()
    const group = groups?.[index] ?? [index]
    const result = await PDFDocument.create()
    ;(await result.copyPages(document, group)).forEach((page) => result.addPage(page))
    // Avoid a native process launch for every page of a large split job.
    const bytes = await saveGeneratedPdf(result, {}, count > 32 ? undefined : encoder)
    outputBytes += bytes.length
    if (outputBytes > maxOutputBytes)
      throw new Error(
        'The output exceeds the current memory budget. Select fewer pages or reduce the resolution.'
      )
    if (writePart && count > 1) await writePart(bytes, index)
    else outputs.push(bytes)
    progress?.(index + 1, count)
  }
  return outputs
}

export async function optimizePdf(
  bytes: Uint8Array,
  encoder?: GeneratedPdfEncoder
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes)
  const optimized = await saveGeneratedPdf(
    document,
    {
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false
    },
    encoder
  )
  return optimized.length < bytes.length ? optimized : bytes
}

export interface PageOverlay {
  page: number
  png: Uint8Array
}
export async function overlayPdf(
  bytes: Uint8Array,
  overlays: PageOverlay[],
  encoder?: GeneratedPdfEncoder
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes)
  for (const overlay of overlays) {
    const page = document.getPage(overlay.page)
    const image = await document.embedPng(overlay.png)
    // Release the decoded color and alpha planes before loading the next page.
    await image.embed()
    const { width, height } = page.getSize()
    const rotation = ((page.getRotation().angle % 360) + 360) % 360
    const crop = page.getCropBox()
    const options =
      rotation === 90
        ? { x: crop.x + crop.width, y: crop.y, width: crop.height, height: crop.width }
        : rotation === 180
          ? {
              x: crop.x + crop.width,
              y: crop.y + crop.height,
              width: crop.width,
              height: crop.height
            }
          : rotation === 270
            ? { x: crop.x, y: crop.y + crop.height, width: crop.height, height: crop.width }
            : { x: crop.x, y: crop.y, width: crop.width || width, height: crop.height || height }
    page.drawImage(image, { ...options, rotate: degrees(rotation) })
  }
  return saveGeneratedPdf(document, {}, encoder)
}
