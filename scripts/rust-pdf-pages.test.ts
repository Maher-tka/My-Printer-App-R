import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  degrees
} from 'pdf-lib'
import { rebuildPdfPagesWithRust } from '../src/main/rust-pdf-optimizer'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const first = await PDFDocument.create()
const font = await first.embedFont(StandardFonts.Helvetica)
for (let i = 0; i < 3; i++) {
  const page = first.addPage([300 + i * 10, 420])
  page.drawText(`First ${i + 1}`, { x: 24, y: 390, font })
  if (i === 1) {
    page.setRotation(degrees(90))
    page.setCropBox(5, 5, 200, 390)
    const note = first.context.register(
      first.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [12, 12, 30, 30],
        P: page.ref,
        Contents: PDFString.of('Review margin')
      })
    )
    page.node.set(PDFName.of('Annots'), first.context.obj([note]))
  }
}
// Some PDFs supply the first page's dimensions through the page tree.
first.catalog.Pages().set(PDFName.of('MediaBox'), first.context.obj([0, 0, 300, 420]))
first.getPage(0).node.delete(PDFName.of('MediaBox'))
const second = await PDFDocument.create()
second.addPage([510, 700]).drawText('Second document')
const bytes = await first.save()
const other = await second.save()

async function inspect(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map((page) => {
    const contents = page.node.Contents()
    const streams = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : []
    const annotation = page.node.Annots()?.lookupMaybe(0, PDFDict)
    return {
      size: page.getSize(),
      crop: page.getCropBox(),
      rotate: page.getRotation().angle,
      content: streams.map((stream) =>
        Buffer.from(decodePDFRawStream(doc.context.lookup(stream, PDFRawStream)).decode()).toString(
          'utf8'
        )
      ),
      note: annotation?.lookupMaybe(PDFName.of('Contents'), PDFString)?.decodeText() ?? null,
      annotationPage: annotation ? annotation.get(PDFName.of('P')) === page.ref : null
    }
  })
}

const source = await inspect(bytes)
const merged = await rebuildPdfPagesWithRust(worker, {
  operation: 'merge',
  inputs: [{ bytes: other }, { bytes }]
})
assert.ok(merged, 'the native merge path must produce a file')
assert.equal(merged.length, 1)
assert.deepEqual(await inspect(merged[0]), [...(await inspect(other)), ...source])

const splitRequest = {
  operation: 'split',
  bytes,
  ranges: '3, 1–2, 3'.replace('–', '-'),
  every: false,
  maxOutputBytes: 1_000_000
}
const split = await rebuildPdfPagesWithRust(worker, splitRequest)
assert.ok(split, 'the native split path must produce all groups')
assert.deepEqual(await Promise.all(split.map(inspect)), [
  [source[2]],
  [source[0], source[1]],
  [source[2]]
])
const every = await rebuildPdfPagesWithRust(worker, { ...splitRequest, every: true })
assert.ok(every)
assert.deepEqual(
  await Promise.all(every.map(inspect)),
  source.map((page) => [page])
)
assert.equal(await rebuildPdfPagesWithRust(worker, { ...splitRequest, maxOutputBytes: 1 }), null)
assert.equal(await rebuildPdfPagesWithRust(worker, { ...splitRequest, ranges: '3-2' }), null)
first.catalog.set(PDFName.of('OCProperties'), first.context.obj({}))
assert.equal(
  await rebuildPdfPagesWithRust(worker, { ...splitRequest, bytes: await first.save() }),
  null
)
assert.equal(await rebuildPdfPagesWithRust(resolve('tmp', 'missing-worker'), splitRequest), null)
const precise = await PDFDocument.create()
precise.addPage([269.29133858267716, 420])
assert.equal(
  await rebuildPdfPagesWithRust(worker, {
    ...splitRequest,
    ranges: '1',
    bytes: await precise.save()
  }),
  null
)
console.log(
  'Native Rust merge and split preserve page order, inherited sizes, crop boxes, rotations, vector streams and annotations.'
)
