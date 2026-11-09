import { PDFName, PDFRef, PDFStream, type PDFDocument, type SaveOptions } from 'pdf-lib'
import { GENERATED_PDF_BODY_LIMIT, type GeneratedPdfEncodeRequest } from '../../../shared/pdf-files'

export type GeneratedPdfEncoder = (request: GeneratedPdfEncodeRequest) => Promise<Uint8Array | null>

/** Draw with the existing layout libraries and let Rust write the final PDF. */
export async function saveGeneratedPdf(
  document: PDFDocument,
  options: SaveOptions = {},
  encoder?: GeneratedPdfEncoder
): Promise<Uint8Array> {
  const encode =
    encoder ?? (typeof window === 'undefined' ? undefined : window.printerApp?.pdf?.encodeGenerated)
  if (encode) {
    try {
      const request = await prepareGeneratedPdf(document, options)
      if (request) {
        const bytes = await encode(request)
        if (bytes?.length) return bytes
      }
    } catch {
      // The existing writer handles unrepresentable documents and worker failures.
    }
  }
  return document.save(options)
}

export async function prepareGeneratedPdf(
  document: PDFDocument,
  options: SaveOptions = {}
): Promise<GeneratedPdfEncodeRequest | null> {
  const context = document.context
  if (
    !document.getPageCount() ||
    document.isEncrypted ||
    context.trailerInfo.ID ||
    document.catalog.has(PDFName.of('AcroForm'))
  )
    return null

  const { Root, Info } = context.trailerInfo
  if (!(Root instanceof PDFRef) || (Info !== undefined && !(Info instanceof PDFRef))) return null
  await document.flush()

  const entries = context.enumerateIndirectObjects()
  if (!entries.length || entries.length > 8192) return null
  const objects: GeneratedPdfEncodeRequest['objects'] = entries.map(([ref, object]) => [
    ref.objectNumber,
    ref.generationNumber,
    object.sizeInBytes(),
    object instanceof PDFStream
  ])
  const length = objects.reduce((sum, [, , bytes]) => sum + bytes, 0)
  if (!Number.isSafeInteger(length) || length <= 0 || length > GENERATED_PDF_BODY_LIMIT) return null

  const body = new Uint8Array(length)
  let offset = 0
  for (const [index, [, object]] of entries.entries()) {
    const written = object.copyBytesInto(body, offset)
    if (written !== objects[index][2]) return null
    offset += written
  }
  return {
    root: [Root.objectNumber, Root.generationNumber],
    info: Info ? [Info.objectNumber, Info.generationNumber] : undefined,
    objects,
    body,
    objectStreams: options.useObjectStreams ?? true
  }
}
