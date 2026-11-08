import assert from 'node:assert/strict'
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { DEFAULT_CUTTER_SHEET } from '../src/renderer/src/tools/cutter-montage/lib/cutterLayout.js'
import { createCutlineFromArtworkBounds } from '../src/renderer/src/tools/cutter-montage/lib/cutlineValidation.js'
import { exportCutterPdf } from '../src/renderer/src/tools/cutter-montage/lib/pdfCutExport.js'
import {
  createPiecePresetFromSource,
  createPlacedPieceFromPreset
} from '../src/renderer/src/tools/cutter-montage/lib/piecePresets.js'
import { getProductionSheetProject } from '../src/renderer/src/tools/cutter-montage/lib/productionSheets.js'
import { exportCutterSvg } from '../src/renderer/src/tools/cutter-montage/lib/svgExport.js'
import type {
  CutterProject,
  PieceSourceFile
} from '../src/renderer/src/tools/cutter-montage/types.js'

// Valid synthetic image. Never reads customer files or invokes hardware.
const bytes = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAABBUlEQVR4nO3bMQ3DQBBFwUtkHsaSMlCM0KUxGEKQOBTyKl+kGQSrp9/u4zq3MZ91f435PO8+4J+IFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBUsc/6Mft7HmI9lBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgViBWIFYgVijd99AQbZBxrEIxcIAAAAAElFTkSuQmCC',
    'base64'
  )
)
const source: PieceSourceFile = {
  id: 'regression-artwork',
  sourceKind: 'image',
  fileName: 'regression.png',
  displayName: 'Regression',
  mimeType: 'image/png',
  bytes,
  previewUrl: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`,
  naturalWidthPx: 100,
  naturalHeightPx: 100
}
const piece = createCutlineFromArtworkBounds(createPiecePresetFromSource(source, []))
const placedPieces = [
  { ...createPlacedPieceFromPreset(piece, 5, 5), id: 'layout-first', sheetIndex: 0 },
  { ...createPlacedPieceFromPreset(piece, 15, 10), id: 'layout-second', sheetIndex: 1 }
]
const project: CutterProject = {
  sheet: { ...DEFAULT_CUTTER_SHEET, widthCm: 96, heightCm: 100, lengthMode: 'fixed' },
  sources: [source],
  pieces: [piece],
  placedPieces,
  layers: { artwork: true, cutlines: true },
  exportSettings: {
    strokeName: 'CutContour',
    includeArtwork: true,
    includeCutlines: true,
    includeRegistrationMarks: false,
    includeProductionLabel: false,
    mode: 'print-cut',
    preset: 'illustrator-print-cut-svg'
  }
}

const pdf = await PDFDocument.load(await (await exportCutterPdf(project)).blob.arrayBuffer())
assert.equal(pdf.getPageCount(), 2, 'distinct physical layouts produce two PDF pages')
for (const [index, page] of pdf.getPages().entries()) {
  // Fixed length preserves height. Width is cropped to the artwork's right edge
  // plus the safe margin; the two distinct layouts occupy 9.5 and 19.5 cm.
  const expectedWidthCm = [9.5, 19.5][index]
  assert.ok(
    Math.abs(page.getWidth() - (expectedWidthCm * 72) / 2.54) < 1e-7,
    `PDF page ${index + 1} width should be ${expectedWidthCm} cm, got ${page.getWidth()} pt`
  )
  assert.ok(Math.abs(page.getHeight() - (100 * 72) / 2.54) < 1e-7, 'PDF height remains 100 cm')
  const streams = page.node.Contents() as PDFArray
  const content = Array.from({ length: streams.size() }, (_, i) =>
    new TextDecoder().decode(decodePDFRawStream(streams.lookup(i, PDFRawStream)).decode())
  ).join('')
  assert.equal(
    (content.match(/\/CutContour CS/g) ?? []).length,
    1,
    'each layout contains one vector cut contour'
  )
}
for (const [sheetIndex, expected, excluded, expectedWidthMm] of [
  [0, 'layout-first', 'layout-second', 95],
  [1, 'layout-second', 'layout-first', 195]
] as const) {
  const svg = await (
    await exportCutterSvg(getProductionSheetProject(project, sheetIndex))
  ).blob.text()
  assert.ok(
    svg.includes(
      `width="${expectedWidthMm}mm" height="1000mm" viewBox="0 0 ${expectedWidthMm} 1000"`
    ),
    'SVG dimensions match its production sheet'
  )
  assert.ok(svg.includes(`artwork-${expected}`), 'sheet retains its own artwork')
  assert.ok(svg.includes(`CutContour-${expected}`), 'sheet retains its own vector contour')
  assert.ok(
    !svg.includes(excluded),
    'sheet does not include artwork or contours from another sheet'
  )
}
const printOnly: CutterProject = {
  ...project,
  exportSettings: { ...project.exportSettings, mode: 'print-only', preset: 'pdf-print-only' }
}
const printPdf = await PDFDocument.load(await (await exportCutterPdf(printOnly)).blob.arrayBuffer())
for (const page of printPdf.getPages()) {
  const streams = page.node.Contents() as PDFArray
  const content = Array.from({ length: streams.size() }, (_, i) =>
    new TextDecoder().decode(decodePDFRawStream(streams.lookup(i, PDFRawStream)).decode())
  ).join('')
  assert.doesNotMatch(
    content,
    /\/CutContour CS/,
    'print-only pages do not draw production contours'
  )
}
console.log('Synthetic cutter SVG/PDF multi-sheet export regression passed.')
