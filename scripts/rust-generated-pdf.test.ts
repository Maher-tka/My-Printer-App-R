import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { PDFDocument, PDFName, PDFString, degrees } from 'pdf-lib'
import { encodeGeneratedPdfWithRust } from '../src/main/rust-pdf-optimizer'
import { prepareGeneratedPdf } from '../src/renderer/src/pdf/saveGeneratedPdf'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const document = await PDFDocument.create()
document.setTitle('Layered proof')
const page = document.addPage([269.29133858267716, 650])
page.drawText('Native output')
page.setRotation(degrees(90))
page.setCropBox(10, 20, 440, 605)
const layer = document.context.register(
  document.context.obj({ Type: 'OCG', Name: PDFString.of('CutContour') })
)
document.catalog.set(
  PDFName.of('OCProperties'),
  document.context.obj({ OCGs: [layer], D: { OFF: [layer] } })
)

for (const useObjectStreams of [false, true]) {
  const request = await prepareGeneratedPdf(document, { useObjectStreams })
  assert.ok(request)
  const bytes = await encodeGeneratedPdfWithRust(worker, request)
  assert.ok(bytes, 'the native encoder must write the final document')
  const loaded = await PDFDocument.load(bytes)
  assert.equal(loaded.getTitle(), 'Layered proof')
  assert.equal(loaded.getPageCount(), 1)
  assert.deepEqual(loaded.getPage(0).getSize(), page.getSize())
  assert.deepEqual(loaded.getPage(0).getCropBox(), page.getCropBox())
  assert.equal(loaded.getPage(0).getRotation().angle, 90)
  assert.ok(loaded.catalog.has(PDFName.of('OCProperties')))
  assert.equal(
    await encodeGeneratedPdfWithRust(worker, { ...request, body: request.body.subarray(1) }),
    null
  )
}

// Execute the production Cutter proof against the native writer, with the same
// renderer-facing contract as the Electron preload.
let nativeFiles = 0
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    printerApp: {
      pdf: {
        encodeGenerated: async (request: unknown) => {
          const bytes = await encodeGeneratedPdfWithRust(worker, request)
          if (bytes) nativeFiles++
          return bytes
        }
      }
    }
  }
})
try {
  await import('./cutter-export-regression')
  assert.ok(nativeFiles >= 2, 'production Cutter exports must use the native encoder')
} finally {
  Reflect.deleteProperty(globalThis, 'window')
}
console.log(
  `Rust wrote classic and object-stream PDFs, preserving layer references and ${nativeFiles} production Cutter proofs.`
)
