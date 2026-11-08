import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type {
  BookletPage,
  BookletSource,
  BookletSheet
} from '../src/renderer/src/tools/booklet-montage/types'
import {
  createBlankPage,
  generateBookletSheets
} from '../src/renderer/src/tools/booklet-montage/lib/bookletImposition'
import { exportBookletPdf } from '../src/renderer/src/tools/booklet-montage/lib/exportPdf'
import { DEFAULT_SHEET_SETTINGS } from '../src/renderer/src/tools/booklet-montage/lib/printSizes'
import {
  selectRustPreviewCreep,
  selectRustPreviewSheets
} from '../src/renderer/src/tools/booklet-montage/lib/rustPreviewExport'
import { runBookletCreepCheck } from '../src/main/booklet-creep-shadow'
import { runBookletExportCheck } from '../src/main/booklet-shadow-check'

// This test alone consumes the Rust output. The application remains on the
// existing TypeScript layout, including when the Rust process is unavailable.
const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const input = await PDFDocument.create()
const font = await input.embedFont(StandardFonts.Helvetica)
for (let i = 1; i <= 11; i++) {
  input.addPage([200, 300]).drawText(`Page${i}`, { x: 25, y: 150, size: 16, font })
}
const source: BookletSource = {
  id: 'source',
  name: 'parity.pdf',
  kind: 'pdf',
  mimeType: 'application/pdf',
  bytes: await input.save(),
  pageCount: 11
}
const artwork: BookletPage[] = Array.from({ length: 11 }, (_, i) => ({
  ...createBlankPage(i + 1),
  id: `page-${i + 1}`,
  kind: 'pdf',
  sourceType: 'pdf',
  sourceId: source.id,
  sourcePageIndex: i,
  displayName: `Page ${i + 1}`,
  widthMm: (200 * 25.4) / 72,
  heightMm: (300 * 25.4) / 72
}))
// Include a reordered document and a user-created blank, not just sequential pages.
const pages = [
  artwork[5],
  artwork[0],
  createBlankPage(3),
  artwork[6],
  artwork[2],
  artwork[4],
  artwork[1],
  artwork[3],
  ...artwork.slice(7)
]

async function inspect(
  sheets: BookletSheet<BookletPage>[],
  settings: typeof DEFAULT_SHEET_SETTINGS,
  creepShiftsMm?: [number, number][]
) {
  const blob = await exportBookletPdf(sheets, [source], settings, () => {}, { creepShiftsMm })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true })
  const doc = await task.promise
  try {
    const out = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const view = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      out.push({
        width: view.width,
        height: view.height,
        text: content.items.flatMap((item) =>
          'str' in item && /^Page\d+$/.test(item.str)
            ? [{ text: item.str, transform: item.transform }]
            : []
        )
      })
    }
    return out
  } finally {
    await task.destroy()
  }
}

const rust: NonNullable<NonNullable<Window['printerApp']>['bookletRustExport']> = {
  enabled: true,
  check: async (request) => {
    const result = await runBookletExportCheck(request, worker)
    assert.equal(result.status, 'matched', 'actual Rust imposition worker must participate')
    return result
  },
  checkCreep: (request) => runBookletCreepCheck(request, worker)
}

for (const direction of ['ltr', 'rtl'] as const) {
  const baseline = generateBookletSheets(pages, direction)
  const rustSheets = await selectRustPreviewSheets(baseline, direction, rust)
  assert.notEqual(rustSheets, baseline)
  const withoutCreep = await inspect(baseline, {
    ...DEFAULT_SHEET_SETTINGS,
    readingDirection: direction
  })
  for (const mode of ['manual', 'automatic', 'measured'] as const) {
    const settings = {
      ...DEFAULT_SHEET_SETTINGS,
      readingDirection: direction,
      creep: {
        ...DEFAULT_SHEET_SETTINGS.creep,
        enabled: true,
        mode,
        manualTotalCreepMm: 2,
        measuredTotalCreepMm: 1.2,
        paperCaliperMm: 0.18,
        calibrationMultiplier: 1.3
      }
    }
    const shifts = await selectRustPreviewCreep(settings.creep, rustSheets.length, rust)
    assert.ok(shifts, `${mode} Rust shifts must be used`)
    const reference = await inspect(baseline, settings)
    assert.notDeepEqual(reference, withoutCreep, `${mode} creep changes PDF placement`)
    assert.deepEqual(
      await inspect(rustSheets, settings, shifts),
      reference,
      `${direction} ${mode} creep produces the same visible PDF layout`
    )
  }
}
console.log(
  'Rust positions and creep shifts produce matching PDF text and geometry for all modes, reordered pages, blanks and LTR/RTL.'
)
