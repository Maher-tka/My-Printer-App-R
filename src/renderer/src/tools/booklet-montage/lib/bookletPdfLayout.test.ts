import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { BookletPage, BookletReadingDirection, BookletSource } from '../types'
import { createBlankPage, generateBookletSheets } from './bookletImposition'
import { exportBookletPdf } from './exportPdf'
import { DEFAULT_SHEET_SETTINGS } from './printSizes'

// Read the exported PDF independently: the text and its transform are parsed by PDF.js,
// instead of deriving the expected placement from the app's layout functions.
const sourcePdf = await PDFDocument.create()
const font = await sourcePdf.embedFont(StandardFonts.Helvetica)
for (let i = 1; i <= 7; i++) {
  sourcePdf.addPage([200, 300]).drawText(`Page${i}`, { x: 25, y: 150, size: 16, font })
}
const source: BookletSource = {
  id: 'source',
  name: 'labelled.pdf',
  kind: 'pdf',
  mimeType: 'application/pdf',
  bytes: await sourcePdf.save(),
  pageCount: 7
}
const pages: BookletPage[] = Array.from({ length: 7 }, (_, i) => ({
  ...createBlankPage(i + 1),
  id: `p${i + 1}`,
  kind: 'pdf',
  sourceType: 'pdf',
  sourceId: source.id,
  sourcePageIndex: i,
  displayName: `Page ${i + 1}`,
  widthMm: (200 * 25.4) / 72,
  heightMm: (300 * 25.4) / 72
}))
pages.push(createBlankPage(8))

type Label = { text: string; x: number }
async function readOutput(direction: BookletReadingDirection, creep: boolean): Promise<Label[][]> {
  const settings = {
    ...DEFAULT_SHEET_SETTINGS,
    readingDirection: direction,
    creep: {
      ...DEFAULT_SHEET_SETTINGS.creep,
      enabled: creep,
      mode: 'manual' as const,
      manualTotalCreepMm: 2
    }
  }
  const blob = await exportBookletPdf(
    generateBookletSheets(pages, direction),
    [source],
    settings,
    () => {}
  )
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 4)
    const sides: Label[][] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const viewport = page.getViewport({ scale: 1 })
      assert.ok(Math.abs(viewport.width - (297 * 72) / 25.4) < 0.01, 'A4 landscape width')
      assert.ok(Math.abs(viewport.height - (210 * 72) / 25.4) < 0.01, 'A4 landscape height')
      const content = await page.getTextContent()
      sides.push(
        content.items
          .flatMap((item) =>
            'str' in item && /^Page\d+$/.test(item.str)
              ? [{ text: item.str, x: item.transform[4] }]
              : []
          )
          .sort((a, b) => a.x - b.x)
      )
    }
    return sides
  } finally {
    await task.destroy()
  }
}

const ltr = await readOutput('ltr', false)
const rtl = await readOutput('rtl', false)
assert.deepEqual(
  ltr.map((side) => side.map((item) => item.text)),
  [['Page1'], ['Page2', 'Page7'], ['Page6', 'Page3'], ['Page4', 'Page5']]
)
assert.deepEqual(
  rtl.map((side) => side.map((item) => item.text)),
  [['Page1'], ['Page7', 'Page2'], ['Page3', 'Page6'], ['Page5', 'Page4']]
)
const midpoint = (297 * 72) / 25.4 / 2
assert.ok(ltr[0][0].x > midpoint, 'LTR blank is on the left')
assert.ok(rtl[0][0].x < midpoint, 'RTL blank is on the right')
for (const output of [ltr, rtl]) {
  for (const side of output.slice(1)) {
    assert.ok(side[0].x < midpoint && side[1].x > midpoint, 'artwork lies in opposite slots')
  }
}

const withCreep = await readOutput('ltr', true)
const expectedShiftPt = (2 * 72) / 25.4
for (const sideIndex of [0, 1]) {
  for (let i = 0; i < ltr[sideIndex].length; i++) {
    assert.ok(
      Math.abs(withCreep[sideIndex][i].x - ltr[sideIndex][i].x) < 0.01,
      'outer sheet does not shift'
    )
  }
}
for (const sideIndex of [2, 3]) {
  assert.ok(
    Math.abs(withCreep[sideIndex][0].x - ltr[sideIndex][0].x - expectedShiftPt) < 0.01,
    'left artwork shifts toward fold'
  )
  assert.ok(
    Math.abs(withCreep[sideIndex][1].x - ltr[sideIndex][1].x + expectedShiftPt) < 0.01,
    'right artwork shifts toward fold'
  )
}
console.log(
  'Booklet PDF output: page order, blank placement, A4 dimensions and creep shifts passed.'
)
