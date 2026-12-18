import {
  concatTransformationMatrix,
  degrees,
  PDFDocument,
  PDFName,
  PDFObjectCopier,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setLineWidth,
  stroke,
  type PDFEmbeddedPage,
  type PDFImage
} from 'pdf-lib'
import { saveGeneratedPdf } from '../../pdf/saveGeneratedPdf'
import { CARD_CROP_LINE_WIDTH_PT } from '../card-montage/lib/cropMarks'
import { createCardJpegDocument } from '../card-montage/lib/jpegArtwork'
import { cardPdfBounds } from '../card-montage/lib/pdfBounds'
import { cutSpotOperators, installCutSpot } from '../cutter-montage/lib/pdfProductionLayers'
import type { MontageArtwork } from './artwork'
import { getArtworkSize, type MontageLayout } from './layout'

export type MontageSource = Pick<MontageArtwork, 'id' | 'file' | 'kind' | 'page' | 'contour'> & {
  flipX?: boolean
  flipY?: boolean
}

type Asset =
  | { kind: 'pdf'; content: PDFEmbeddedPage; rotation: number }
  | { kind: 'image'; content: PDFImage; rotation: 0 }

const pt = (mm: number): number => (mm * 72) / 25.4

async function embedArtwork(
  doc: PDFDocument,
  items: MontageSource[]
): Promise<Map<string, Asset | undefined>> {
  const byFile = new Map<File, MontageSource[]>()
  for (const item of items) {
    const group = byFile.get(item.file)
    if (group) group.push(item)
    else byFile.set(item.file, [item])
  }
  const assets = new Map<string, Asset | undefined>()
  for (const [file, group] of byFile) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const kind = group[0].kind
      if (kind === 'png') {
        const content = await doc.embedPng(bytes)
        // Compress this source now so decoded RGBA planes can be collected
        // before loading the next large image in a roll job.
        await content.embed()
        for (const item of group) assets.set(item.id, { kind: 'image', content, rotation: 0 })
        continue
      }
      const source =
        kind === 'jpeg' ? await createCardJpegDocument(bytes) : await PDFDocument.load(bytes)
      const pageNumbers = [...new Set(group.map((item) => item.page))]
      const pages = pageNumbers
        .map((number) => ({ number, page: source.getPage(number - 1) }))
        .filter(({ page }) => page.node.Contents())
      const embedded = await doc.embedPages(
        pages.map(({ page }) => page),
        pages.map(({ page }) => cardPdfBounds(page))
      )
      const copier = PDFObjectCopier.for(source.context, doc.context)
      const pageAssets = new Map<number, Asset>()
      for (const [index, { number, page }] of pages.entries()) {
        const content = embedded[index]
        const transparencyGroup = page.node.get(PDFName.of('Group'))
        if (transparencyGroup) {
          await content.embed()
          doc.context
            .lookup(content.ref, PDFStream)
            .dict.set(PDFName.of('Group'), copier.copy(transparencyGroup))
        }
        const rotation = ((page.getRotation().angle % 360) + 360) % 360
        pageAssets.set(number, { kind: 'pdf', content, rotation })
      }
      for (const item of group) assets.set(item.id, pageAssets.get(item.page))
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause)
      throw new Error(file.name + ' — ' + detail)
    }
  }
  return assets
}

export async function exportMontagePdf(
  layout: MontageLayout,
  artwork: MontageSource[],
  title = 'Montage'
): Promise<Uint8Array> {
  if (!layout.sheets.length || layout.unplaced.length)
    throw new Error('Resolve the layout before exporting.')
  const doc = await PDFDocument.create()
  const items = new Map(artwork.map((item) => [item.id, item]))
  const assets = await embedArtwork(doc, artwork)
  for (const sheet of layout.sheets) {
    const page = doc.addPage([pt(layout.width), pt(sheet.height)])
    for (const placement of sheet.placements) {
      const asset = assets.get(placement.itemId)
      if (!asset) continue // A blank PDF page can still occupy a slot and have a contour.
      const [artworkWidth, artworkHeight] = getArtworkSize(placement)
      const rotation = (asset.rotation + placement.rotation) % 360
      const sourceSwapped = asset.rotation === 90 || asset.rotation === 270
      const width = sourceSwapped ? artworkHeight : artworkWidth
      const height = sourceSwapped ? artworkWidth : artworkHeight
      const swapped = rotation === 90 || rotation === 270
      const visibleWidth = swapped ? height : width
      const visibleHeight = swapped ? width : height
      const left = placement.x + (placement.width - visibleWidth) / 2
      const bottom = sheet.height - placement.y - (placement.height + visibleHeight) / 2
      const options = {
        x: pt(left + (rotation === 180 || rotation === 270 ? visibleWidth : 0)),
        y: pt(bottom + (rotation === 90 || rotation === 180 ? visibleHeight : 0)),
        width: pt(width),
        height: pt(height),
        rotate: degrees(-rotation)
      }
      // Mirror in sheet coordinates around this placement's center. The
      // source page rotation and any embedded EXIF transform stay intact.
      const { flipX, flipY } = items.get(placement.itemId)!
      if (flipX || flipY) {
        page.pushOperators(
          pushGraphicsState(),
          concatTransformationMatrix(
            flipX ? -1 : 1,
            0,
            0,
            flipY ? -1 : 1,
            flipX ? pt(2 * left + visibleWidth) : 0,
            flipY ? pt(2 * bottom + visibleHeight) : 0
          )
        )
      }
      if (asset.kind === 'pdf') page.drawPage(asset.content, options)
      else page.drawImage(asset.content, options)
      if (flipX || flipY) page.pushOperators(popGraphicsState())
    }

    const contours = sheet.placements.filter(({ itemId }) => items.get(itemId)?.contour)
    if (!contours.length) continue
    installCutSpot(doc, page, false)
    page.pushOperators(
      pushGraphicsState(),
      ...cutSpotOperators(),
      setLineWidth(CARD_CROP_LINE_WIDTH_PT)
    )
    for (const { x, y, width, height } of contours)
      page.pushOperators(
        rectangle(pt(x), pt(sheet.height - y - height), pt(width), pt(height)),
        stroke()
      )
    page.pushOperators(popGraphicsState())
  }
  doc.setTitle(title)
  doc.setCreator('My Printer App by Maher Tka')
  return saveGeneratedPdf(doc)
}
