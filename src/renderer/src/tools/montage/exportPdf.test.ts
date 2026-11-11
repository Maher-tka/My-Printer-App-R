import assert from 'node:assert/strict'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
  degrees,
  rgb
} from 'pdf-lib'
import { exportMontagePdf } from './exportPdf'
import { arrangeMontage, CARD_PRESET, DEFAULT_MONTAGE_SETTINGS } from './layout'
import type { MontageArtwork } from './artwork'

const source = await PDFDocument.create()
const page = source.addPage([250, 200])
page.setTrimBox(20, 30, 180, 120)
page.setRotation(degrees(90))
page.drawRectangle({ x: 20, y: 30, width: 180, height: 120, color: rgb(0, 0, 1) })
page.node.set(PDFName.of('Group'), source.context.obj({ S: 'Transparency', CS: 'DeviceRGB' }))
source.addPage([120, 180])
const pdf = new File([new Uint8Array(await source.save())], 'two pages.pdf')
const png = new File(
  [
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=',
      'base64'
    )
  ],
  'image.png'
)
const base: MontageArtwork = {
  id: 'first',
  name: pdf.name,
  file: pdf,
  kind: 'pdf',
  page: 1,
  pageCount: 2,
  nativeWidth: 120,
  nativeHeight: 180,
  preview: '',
  width: 120,
  height: 180,
  sizeMode: 'layout',
  copies: 1,
  rotation: 90,
  contour: true
}
const items: MontageArtwork[] = [
  base,
  {
    ...base,
    id: 'image',
    name: png.name,
    file: png,
    kind: 'png',
    pageCount: 1,
    copies: 9,
    rotation: 0,
    contour: false
  },
  { ...base, id: 'blank', page: 2, rotation: 0, contour: false }
]
const layout = arrangeMontage(
  {
    ...DEFAULT_MONTAGE_SETTINGS,
    mode: 'cards',
    gapX: CARD_PRESET.gapX,
    gapY: CARD_PRESET.gapY,
    margin: CARD_PRESET.margin
  },
  items
)
const exported = await PDFDocument.load(await exportMontagePdf(layout, items))
assert.equal(exported.getPageCount(), 2)
const first = exported.getPage(0)
const resources = first.node.Resources()!
const objects = resources.lookup(PDFName.of('XObject'), PDFDict)
const form = exported.context.lookup(objects.values()[0], PDFStream)
assert.equal(form.dict.get(PDFName.of('BBox'))?.toString(), '[ 20 30 200 150 ]')
assert.equal(
  form.dict.lookup(PDFName.of('Group'), PDFDict).get(PDFName.of('CS'))?.toString(),
  '/DeviceRGB'
)
const content = first.node.Contents() as PDFArray
const stream = content.lookup(0)
assert.ok(stream instanceof PDFRawStream)
const instructions = new TextDecoder().decode(decodePDFRawStream(stream).decode())
const matrix = instructions.split('\n')[2].split(' ').slice(0, 6).map(Number)
assert.ok(
  matrix.every((value, index) => Math.abs(value - [-1, 0, 0, -1, 0, 0][index]) < 1e-10),
  'combined rotation of the PDF and placement'
)
assert.equal((instructions.match(/\/CutContour CS/g) ?? []).length, 1)
assert.equal(
  (instructions.match(/ re\nS\n/g) ?? []).length,
  1,
  'only the selected design has a cut contour'
)
const spot = resources.lookup(PDFName.of('ColorSpace'), PDFDict)
assert.deepEqual(spot.keys().map(String), ['/CutContour'])
assert.equal(exported.getPage(1).node.Contents(), undefined)

const wide = arrangeMontage(
  {
    ...DEFAULT_MONTAGE_SETTINGS,
    sheetSize: 'custom',
    customWidth: 1200,
    customHeight: 850
  },
  [base]
)
const output = await PDFDocument.load(await exportMontagePdf(wide, [base]))
const size = output.getPage(0).getSize()
assert.ok(Math.abs((size.width * 25.4) / 72 - 1200) < 1e-7)
assert.ok(Math.abs((size.height * 25.4) / 72 - 850) < 1e-7)

const pdfBatch = await PDFDocument.create()
for (let index = 0; index < 200; index += 1) {
  const page = pdfBatch.addPage([200 + index, 150])
  page.drawRectangle({ x: 10, y: 10, width: 50, height: 30, color: rgb(1, 0, 0) })
}
const batchFile = new File([new Uint8Array(await pdfBatch.save())], '200 cards.pdf')
const batch = Array.from(
  { length: 200 },
  (_, index): MontageArtwork => ({
    ...base,
    id: 'card-' + index,
    name: batchFile.name,
    file: batchFile,
    page: index + 1,
    pageCount: 200,
    contour: false
  })
)
const batchPdf = await PDFDocument.load(
  await exportMontagePdf(
    arrangeMontage(
      {
        ...DEFAULT_MONTAGE_SETTINGS,
        mode: 'cards',
        gapX: CARD_PRESET.gapX,
        gapY: CARD_PRESET.gapY,
        margin: CARD_PRESET.margin
      },
      batch
    ),
    batch
  )
)
assert.equal(batchPdf.getPageCount(), 20)
for (const [sheetIndex, page] of batchPdf.getPages().entries()) {
  const forms = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  assert.equal(forms.values().length, 10)
  for (const [slot, ref] of forms.values().entries()) {
    const form = batchPdf.context.lookup(ref, PDFStream)
    assert.equal(
      form.dict.get(PDFName.of('BBox'))?.toString(),
      `[ 0 0 ${200 + sheetIndex * 10 + slot} 150 ]`
    )
  }
}

const rollArtwork: MontageArtwork[] = [
  { ...base, id: 'long', width: 980, height: 800, rotation: 0 },
  { ...base, id: 'short', width: 980, height: 250, rotation: 0 }
]
const rollLayout = arrangeMontage(
  {
    ...DEFAULT_MONTAGE_SETTINGS,
    sheetSize: 'custom',
    customWidth: 1000,
    customHeight: 1000,
    margin: 10,
    trimLength: true
  },
  rollArtwork
)
const rollPdf = await PDFDocument.load(await exportMontagePdf(rollLayout, rollArtwork))
assert.deepEqual(
  rollPdf.getPages().map((page) => Math.round((page.getHeight() * 25.4) / 72)),
  [820, 270]
)
console.log('Montage PDF export checks passed')
