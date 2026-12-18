import { saveGeneratedPdf } from '../../../pdf/saveGeneratedPdf'
import {
  PDFDocument,
  PDFName,
  PDFObjectCopier,
  PDFStream,
  degrees,
  rgb,
  type PDFEmbeddedPage,
  type PDFImage
} from 'pdf-lib'
import type { CardArtwork, CardMontageSettings } from '../types'
import { getCardLayout } from './layout'
import { assertCardFontsEmbedded } from './pdfFonts'
import { CARD_CROP_LINE_WIDTH_PT } from './cropMarks'
import { createCardJpegDocument } from './jpegArtwork'
import { artworkBytes } from '../../sequential-number/lib/artwork'
import { cardPdfBounds } from './pdfBounds'

const pt = (mm: number) => (mm * 72) / 25.4

export async function exportCardMontagePdf(
  artwork: CardArtwork,
  settings: CardMontageSettings,
  back?: CardArtwork | null,
  singleSide: 'front' | 'back' = 'front'
): Promise<Uint8Array> {
  const layout = getCardLayout(settings)
  if (layout.errors.length) throw new Error(layout.errors.join('\n'))
  if (settings.includeBack && !back)
    throw new Error('Import or select the back-side design before exporting both sides.')
  const doc = await PDFDocument.create()
  const assets: {
    asset: PDFEmbeddedPage | PDFImage
    rotation: number
    kind: 'pdf' | 'image'
    side: 'front' | 'back'
  }[] = []
  const sides = settings.includeBack
    ? [
        { artwork, side: 'front' as const },
        { artwork: back!, side: 'back' as const }
      ]
    : [{ artwork, side: singleSide }]
  for (const { artwork: sideArtwork, side } of sides) {
    if (sideArtwork.kind === 'pdf') {
      const source = await PDFDocument.load(sideArtwork.bytesBase64)
      const copier = PDFObjectCopier.for(source.context, doc.context)
      if (
        !Number.isInteger(sideArtwork.pageNumber) ||
        sideArtwork.pageNumber < 1 ||
        sideArtwork.pageNumber > source.getPageCount()
      )
        throw new Error('Choose a valid PDF page.')
      const indices =
        !settings.includeBack && settings.exportAllPdfPages
          ? source.getPageIndices()
          : [sideArtwork.pageNumber - 1]
      if (indices.length > 200) throw new Error('Export up to 200 card sides at a time.')
      const sourcePages = indices.map((index) => {
        const sourcePage = source.getPage(index)
        assertCardFontsEmbedded(sourcePage, index + 1)
        return sourcePage
      })
      const bounds = sourcePages.map(cardPdfBounds)
      // One copier for the whole source preserves shared image/font resources.
      const embedded = await doc.embedPages(sourcePages, bounds)
      for (const [position, sourcePage] of sourcePages.entries()) {
        const asset = embedded[position]
        const rotation = ((sourcePage.getRotation().angle % 360) + 360) % 360
        // pdf-lib copies page resources but omits the page-level transparency
        // group from the Form XObject. Preserve its blending space, isolation,
        // knockout flags and referenced profiles without flattening the artwork.
        const group = sourcePage.node.get(PDFName.of('Group'))
        if (group) {
          await asset.embed()
          doc.context.lookup(asset.ref, PDFStream).dict.set(PDFName.of('Group'), copier.copy(group))
        }
        assets.push({ asset, rotation, kind: 'pdf', side })
      }
    } else if (sideArtwork.kind === 'png') {
      const asset = await doc.embedPng(artworkBytes(sideArtwork.bytesBase64))
      await asset.embed()
      assets.push({
        asset,
        rotation: 0,
        kind: 'image',
        side
      })
    } else if (sideArtwork.kind === 'jpeg') {
      const [asset] = await doc.embedPdf(
        await createCardJpegDocument(artworkBytes(sideArtwork.bytesBase64))
      )
      assets.push({
        asset,
        rotation: 0,
        kind: 'pdf',
        side
      })
    } else throw new Error('Choose a PDF, PNG or JPEG design.')
  }
  for (const { asset, rotation, kind, side } of assets) {
    const layout = getCardLayout(settings, side)
    if (![asset.width, asset.height].every((value) => Number.isFinite(value) && value > 0))
      throw new Error('The artwork has invalid dimensions.')
    const swapped = rotation === 90 || rotation === 270
    const nativeWidth = swapped ? asset.height : asset.width
    const nativeHeight = swapped ? asset.width : asset.height
    const targetWidth = pt(layout.widthMm)
    const targetHeight = pt(layout.heightMm)
    const fitScale = Math.min(targetWidth / nativeWidth, targetHeight / nativeHeight)
    const w = layout.artworkFit === 'stretch' ? targetWidth : nativeWidth * fitScale
    const h = layout.artworkFit === 'stretch' ? targetHeight : nativeHeight * fitScale
    const page = doc.addPage([pt(layout.sheetWidthMm), pt(layout.sheetHeightMm)])
    for (const slot of layout.slots) {
      const left = pt(slot.xMm) + (targetWidth - w) / 2
      const bottom = pt(layout.sheetHeightMm - slot.yMm - layout.heightMm) + (targetHeight - h) / 2
      const config = {
        x: left + (rotation === 180 || rotation === 270 ? w : 0),
        y: bottom + (rotation === 90 || rotation === 180 ? h : 0),
        width: swapped ? h : w,
        height: swapped ? w : h,
        rotate: degrees(-rotation)
      }
      if (kind === 'pdf') page.drawPage(asset as PDFEmbeddedPage, config)
      else page.drawImage(asset as PDFImage, config)
    }
    const color = layout.lineColor
    for (const mark of layout.marks)
      page.drawLine({
        start: { x: pt(mark.x1), y: pt(layout.sheetHeightMm - mark.y1) },
        end: { x: pt(mark.x2), y: pt(layout.sheetHeightMm - mark.y2) },
        thickness: CARD_CROP_LINE_WIDTH_PT,
        color: rgb(
          parseInt(color.slice(1, 3), 16) / 255,
          parseInt(color.slice(3, 5), 16) / 255,
          parseInt(color.slice(5, 7), 16) / 255
        )
      })
    for (const outline of layout.outlines)
      page.drawRectangle({
        x: pt(outline.xMm),
        y: pt(layout.sheetHeightMm - outline.yMm - outline.heightMm),
        width: pt(outline.widthMm),
        height: pt(outline.heightMm),
        borderWidth: CARD_CROP_LINE_WIDTH_PT,
        borderColor: rgb(
          parseInt(color.slice(1, 3), 16) / 255,
          parseInt(color.slice(3, 5), 16) / 255,
          parseInt(color.slice(5, 7), 16) / 255
        )
      })
  }
  doc.setTitle(`Card Montage — ${artwork.name}`)
  doc.setCreator('My Printer App by Maher Tka')
  return saveGeneratedPdf(doc)
}
