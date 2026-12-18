import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { PdfArchive } from './pdfArchive'
import { ARCHIVE_CHUNK_BYTES } from '../../../../shared/pdf-files'
import { PDFDocument, degrees, PDFDict, PDFName, StandardFonts } from 'pdf-lib'
import { mergePdfs, splitPdf, optimizePdf, overlayPdf } from './pdfOperations'
import { DEFAULT_PDF_OPTIONS, PDF_TOOLS, parsePageGroups, validatePdfFiles } from './model'
import { pdfToolsMessages } from '@/i18n/pdfToolsMessages'

const first = await PDFDocument.create()
first.addPage([595, 842]).drawText('FIRST')
first.addPage([842, 595]).drawText('SECOND')
first.getPage(1).setRotation(degrees(90))
const second = await PDFDocument.create()
second.addPage([300, 400]).drawText('THIRD')
const bytes = await first.save(),
  other = await second.save()
const original = bytes.slice()
const merged = await PDFDocument.load(await mergePdfs([{ bytes: other }, { bytes }]))
assert.deepEqual(
  merged.getPages().map((page) => page.getSize()),
  [
    { width: 300, height: 400 },
    { width: 595, height: 842 },
    { width: 842, height: 595 }
  ]
)
assert.equal(merged.getPage(2).getRotation().angle, 90)
const long = await PDFDocument.create()
const font = await long.embedFont(StandardFonts.Helvetica)
for (let index = 0; index < 96; index++) long.addPage().drawText('Shared font', { font })
const longMerge = await PDFDocument.load(
  await mergePdfs([{ bytes: await long.save() }, { bytes: other }])
)
const fonts = longMerge.context
  .enumerateIndirectObjects()
  .filter(
    ([, object]) =>
      object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')
  )
assert.equal(
  fonts.length,
  2,
  'Each input font is embedded once, including across 32-page boundaries'
)
await assert.rejects(() => mergePdfs([{ bytes }]), /at least two/)
const split = await splitPdf(bytes, '2, 1-2')
assert.equal((await PDFDocument.load(split[0])).getPage(0).getRotation().angle, 90)
assert.equal((await PDFDocument.load(split[1])).getPageCount(), 2)
assert.equal((await splitPdf(bytes, '', true)).length, 2)
const written: number[] = []
const streamed = await splitPdf(
  bytes,
  '2,1',
  false,
  undefined,
  undefined,
  Infinity,
  undefined,
  async (part, index) => {
    assert.equal(index, written.length)
    written.push((await PDFDocument.load(part)).getPage(0).getRotation().angle)
  }
)
assert.deepEqual(written, [90, 0])
assert.deepEqual(streamed, [], 'Completed split parts are not retained')
await assert.rejects(
  splitPdf(bytes, '', true, undefined, undefined, Infinity, undefined, async () => {
    throw new Error('disk full')
  }),
  /disk full/
)
assert.equal((await splitPdf(bytes, '')).length, 1)
for (const range of ['0', '3', '2-1', '1,,2', '1-x', '-1', '1.5'])
  assert.throws(() => parsePageGroups(range, 2), /range|page/)
assert.deepEqual(parsePageGroups(' 2, 1-2 ', 2), [[1], [0, 1]])
assert.deepEqual(bytes, original, 'All operations preserve the input bytes')
assert.ok(
  (await optimizePdf(bytes)).length <= bytes.length,
  'Lossless optimization never increases the file size'
)
assert.equal((await PDFDocument.load(await overlayPdf(bytes, []))).getPageCount(), 2)
assert.throws(() => validatePdfFiles(PDF_TOOLS[0], [new File(['hello'], 'fake.docx')]), /type/)
assert.throws(
  () => validatePdfFiles(PDF_TOOLS[1], [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')]),
  /one/
)
assert.throws(() => validatePdfFiles(PDF_TOOLS[0], [new File([], 'empty.pdf')]), /empty/)
assert.equal(PDF_TOOLS.length, 12)
assert.equal(DEFAULT_PDF_OPTIONS.compression, 'lossless')
assert.doesNotThrow(
  () => validatePdfFiles(PDF_TOOLS[0], [{ name: 'large.pdf', size: 200 * 1024 * 1024 }]),
  '8 GB fallback permits files above the previous 150 MB limit'
)
await assert.rejects(() => splitPdf(bytes, '1,2', false, undefined, undefined, 1), /memory budget/)
for (const tool of PDF_TOOLS) assert.ok(pdfToolsMessages[tool.title]?.ar, `Translate ${tool.title}`)
const controller = new AbortController()
const small = new PdfArchive(100_000)
await small.add('part-1.pdf', bytes)
const smallZip = await small.finish('book.zip')
assert.ok('bytes' in smallZip)
assert.deepEqual(unzipSync(smallZip.bytes)['part-1.pdf'], bytes)
await assert.rejects(new PdfArchive(50).add('large.pdf', bytes), /memory budget/)
const writes: string[] = []
const staging = new PdfArchive(
  2 * ARCHIVE_CHUNK_BYTES,
  async (request) => {
    writes.push(request.action)
    if (request.action === 'append') {
      assert.equal(request.chunk.length, ARCHIVE_CHUNK_BYTES)
      controller.abort()
    }
    return 'test'
  },
  controller.signal
)
await assert.rejects(staging.add('a.pdf', new Uint8Array(2 * ARCHIVE_CHUNK_BYTES)), /abort/i)
await staging.discard()
assert.deepEqual(writes, ['start', 'append', 'discard'])
await assert.rejects(() => mergePdfs([{ bytes }, { bytes: other }], controller.signal), /abort/i)
console.log(
  'PDF merge order, rotation, split ranges, lossless sizing, input preservation, cancellation, file validation, and tool translations passed.'
)
