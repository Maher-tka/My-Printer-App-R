import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib'
import { optimizePdfWithRust } from '../src/main/rust-pdf-optimizer'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const pdf = await PDFDocument.create()
const font = await pdf.embedFont(StandardFonts.Helvetica)
pdf.setTitle('Rust lossless fixture')
pdf.setAuthor('App-R tests')
for (let i = 0; i < 24; i++) {
  const page = pdf.addPage([240 + i, 420])
  page.drawText(`Sheet ${i + 1}`, { x: 24, y: 400, font })
  page.setRotation(degrees(i % 2 ? 90 : 0))
  page.setCropBox(5, 5, 200, 390)
  if (i === 0) {
    const note = pdf.context.register(
      pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [12, 12, 30, 30],
        Contents: PDFString.of('Check the margin')
      })
    )
    page.node.set(PDFName.of('Annots'), pdf.context.obj([note]))
  }
}
const bytes = await pdf.save({ useObjectStreams: false })
const result = await optimizePdfWithRust(worker, bytes)
assert.ok(result, 'the real Rust process must return an optimized PDF')
assert.ok(result.length < bytes.length)
const loaded = await PDFDocument.load(result)
const inspect = (document: PDFDocument) =>
  document
    .getPages()
    .map((page) => [
      page.getSize(),
      page.getCropBox(),
      page.getRotation().angle,
      page.node.Annots()?.size() ?? 0
    ])
assert.deepEqual(inspect(loaded), inspect(pdf))
assert.equal(loaded.getTitle(), pdf.getTitle())
assert.equal(loaded.getAuthor(), pdf.getAuthor())
pdf.catalog.set(PDFName.of('Perms'), pdf.context.obj({}))
assert.equal(await optimizePdfWithRust(worker, await pdf.save({ useObjectStreams: false })), null)
assert.equal(await optimizePdfWithRust(worker, new Uint8Array([1, 2, 3])), null)
assert.equal(await optimizePdfWithRust(worker, new Uint8Array(8 * 1024 * 1024 + 1)), null)
assert.equal(await optimizePdfWithRust(resolve('tmp', 'missing-worker'), bytes), null)
const precise = await PDFDocument.create()
precise.addPage([269.29133858267716, 420])
assert.equal(await optimizePdfWithRust(worker, await precise.save()), null)
console.log(
  `Rust lossless encoding preserved 24 pages, rotations, crop boxes, annotations and metadata (${bytes.length} → ${result.length} bytes).`
)
