import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import fontkit from '@pdf-lib/fontkit'
import {
  PDFDocument,
  PDFArray,
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFStream,
  PDFBool,
  PDFNumber,
  decodePDFRawStream,
  degrees,
  rgb,
  BlendMode,
  StandardFonts
} from 'pdf-lib'
import { DEFAULT_CARD_SETTINGS, type CardArtwork } from '../types'
import { exportCardMontagePdf } from './exportPdf'
import { getCardLayout } from './layout'
import { inspectCardPageFonts } from './pdfFonts'
import { assertCardFileSupported } from './artwork'
import { createCardPrintPdf, getCardPrintSetupError } from './printSetup'
import { cardPdfBounds, cardPdfPreviewBytes } from './pdfBounds'

const pt = (mm: number) => (mm * 72) / 25.4
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`)
const settings = { ...DEFAULT_CARD_SETTINGS, cutMarks: false }
const untrimmed = await PDFDocument.create()
untrimmed.addPage([100, 120])
const originalBytes = await untrimmed.save()
assert.equal(
  await cardPdfPreviewBytes(originalBytes),
  originalBytes,
  'Unchanged page bounds reuse the original PDF'
)

// Trim is the finished artboard; the surrounding bleed and printer marks must
// not change sizing or appear in either preview or output.
const trimmedSource = await PDFDocument.create()
for (const [rotation, trim] of [
  [0, [20, 30, 160, 100]],
  [90, [35, 40, 120, 80]]
] as const) {
  const page = trimmedSource.addPage([240, 180])
  page.setCropBox(10, 15, 200, 140)
  page.setBleedBox(15, 20, 190, 130)
  page.setTrimBox(trim[0], trim[1], trim[2], trim[3])
  page.setRotation(degrees(rotation))
  page.drawRectangle({ x: 0, y: 0, width: 240, height: 180, color: rgb(1, 0, 0) })
  page.drawRectangle({
    x: trim[0],
    y: trim[1],
    width: trim[2],
    height: trim[3],
    color: rgb(0, 0, 1)
  })
}
const trimmedBytes = await trimmedSource.save()
const preview = await PDFDocument.load(await cardPdfPreviewBytes(trimmedBytes))
assert.deepEqual(preview.getPage(0).getCropBox(), { x: 20, y: 30, width: 160, height: 100 })
assert.deepEqual(preview.getPage(1).getCropBox(), { x: 35, y: 40, width: 120, height: 80 })
assert.equal(preview.getPage(1).getRotation().angle, 90)
assert.deepEqual(
  (await PDFDocument.load(trimmedBytes)).getPage(0).getCropBox(),
  {
    x: 10,
    y: 15,
    width: 200,
    height: 140
  },
  'preview preparation leaves original bytes untouched'
)
const trimmedArt: CardArtwork = {
  name: 'bleed.ai',
  kind: 'pdf',
  bytesBase64: Buffer.from(trimmedBytes).toString('base64'),
  pageNumber: 1,
  pageCount: 2,
  widthMm: 1,
  heightMm: 1,
  previewDataUrl: ''
}
for (const route of ['front', 'back', 'both', 'all'] as const) {
  const back = { ...trimmedArt, pageNumber: 2 }
  const output = await PDFDocument.load(
    route === 'all'
      ? await exportCardMontagePdf(trimmedArt, { ...settings, exportAllPdfPages: true })
      : await createCardPrintPdf({ artwork: trimmedArt, back, settings }, route)
  )
  const expected =
    route === 'front'
      ? [[20, 30, 180, 130]]
      : route === 'back'
        ? [[35, 40, 155, 120]]
        : [
            [20, 30, 180, 130],
            [35, 40, 155, 120]
          ]
  assert.equal(output.getPageCount(), expected.length)
  for (const [index, page] of output.getPages().entries()) {
    const xObjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
    const form = output.context.lookup(xObjects.values()[0], PDFStream)
    const bbox = form.dict.lookup(PDFName.of('BBox'), PDFArray)
    assert.deepEqual(
      bbox.asArray().map((value) => (value as PDFNumber).asNumber()),
      expected[index],
      route
    )
  }
}
const fallbackSource = await PDFDocument.create()
const fallbackPage = fallbackSource.addPage([200, 150])
fallbackPage.setCropBox(10, 15, 170, 120)
assert.deepEqual(cardPdfBounds(fallbackPage), { left: 10, bottom: 15, right: 180, top: 135 })
fallbackPage.setTrimBox(500, 500, 20, 20)
assert.deepEqual(cardPdfBounds(fallbackPage), { left: 10, bottom: 15, right: 180, top: 135 })

// Page transparency groups are outside Resources. Dropping them during
// imposition changes the blending context used by PDF viewers and printers.
const transparencySource = await PDFDocument.create()
const profileBytes = new Uint8Array([10, 20, 30, 40])
const profile = transparencySource.context.register(
  transparencySource.context.flateStream(profileBytes, { N: 4, Alternate: 'DeviceCMYK' })
)
for (const [index, colorSpace] of ['DeviceRGB', 'CardBlend', ['ICCBased', profile]].entries()) {
  const page = transparencySource.addPage([240, 150])
  page.drawRectangle({
    x: 0,
    y: 0,
    width: 240,
    height: 150,
    color: rgb(0.2, 0.4, 0.8),
    opacity: 0.7,
    blendMode: BlendMode.Multiply
  })
  page.node
    .Resources()!
    .set(
      PDFName.of('ColorSpace'),
      transparencySource.context.obj({ CardBlend: ['ICCBased', profile] })
    )
  const group = transparencySource.context.obj({
    Type: 'Group',
    S: 'Transparency',
    CS: colorSpace,
    I: true,
    K: index === 1
  })
  page.node.set(
    PDFName.of('Group'),
    index === 0 ? group : transparencySource.context.register(group)
  )
}
const transparencyArtwork: CardArtwork = {
  name: 'transparent-card.pdf',
  kind: 'pdf',
  bytesBase64: Buffer.from(await transparencySource.save()).toString('base64'),
  pageNumber: 1,
  pageCount: 3,
  widthMm: 85,
  heightMm: 55,
  previewDataUrl: ''
}
for (const route of ['export', 'all-pages', 'print-front', 'print-back', 'print-both'] as const) {
  const draft = {
    artwork: transparencyArtwork,
    back: { ...transparencyArtwork, pageNumber: 2 },
    settings
  }
  const bytes =
    route === 'export'
      ? await exportCardMontagePdf(transparencyArtwork, settings)
      : route === 'all-pages'
        ? await exportCardMontagePdf(transparencyArtwork, { ...settings, exportAllPdfPages: true })
        : await createCardPrintPdf(
            draft,
            route === 'print-front' ? 'front' : route === 'print-back' ? 'back' : 'both'
          )
  const output = await PDFDocument.load(bytes)
  const expectedIndices =
    route === 'print-back'
      ? [1]
      : route === 'all-pages'
        ? [0, 1, 2]
        : route === 'print-both'
          ? [0, 1]
          : [0]
  assert.equal(output.getPageCount(), expectedIndices.length)
  for (const [pageIndex, sourceIndex] of expectedIndices.entries()) {
    const xObjects = output
      .getPage(pageIndex)
      .node.Resources()!
      .lookup(PDFName.of('XObject'), PDFDict)
    const form = output.context.lookup(xObjects.values()[0], PDFStream)
    const group = form.dict.lookupMaybe(PDFName.of('Group'), PDFDict)
    assert.ok(group, `${route}: source transparency group must survive montage`)
    assert.equal(group.lookup(PDFName.of('S'), PDFName).toString(), '/Transparency')
    if (sourceIndex === 2) {
      const blendSpace = group.lookup(PDFName.of('CS'), PDFArray)
      assert.equal(blendSpace.lookup(0, PDFName).toString(), '/ICCBased')
      const blendProfile = blendSpace.lookup(1, PDFRawStream)
      assert.deepEqual(decodePDFRawStream(blendProfile).decode(), profileBytes)
      assert.equal(blendProfile.dict.lookup(PDFName.of('N'), PDFNumber).asNumber(), 4)
    } else {
      assert.equal(
        group.lookup(PDFName.of('CS'), PDFName).toString(),
        sourceIndex === 0 ? '/DeviceRGB' : '/CardBlend'
      )
    }
    assert.equal(group.lookup(PDFName.of('I'), PDFBool).asBoolean(), true)
    assert.equal(group.lookup(PDFName.of('K'), PDFBool).asBoolean(), sourceIndex === 1)
    const resources = form.dict.lookup(PDFName.of('Resources'), PDFDict)
    const spaces = resources.lookup(PDFName.of('ColorSpace'), PDFDict)
    const space = spaces.lookup(PDFName.of('CardBlend'), PDFArray)
    const preservedProfile = space.lookup(1, PDFRawStream)
    assert.equal(preservedProfile.dict.lookup(PDFName.of('N'), PDFNumber).asNumber(), 4)
    assert.deepEqual(decodePDFRawStream(preservedProfile).decode(), profileBytes)
    const graphicsStates = resources.lookup(PDFName.of('ExtGState'), PDFDict)
    const state = graphicsStates.lookup(graphicsStates.keys()[0], PDFDict)
    assert.equal(state.lookup(PDFName.of('ca'), PDFNumber).asNumber(), 0.7)
    assert.equal(state.lookup(PDFName.of('BM'), PDFName).toString(), '/Multiply')
  }
}
function fontProgramHashes(doc: PDFDocument): string[] {
  const hashes = new Set<string>()
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue
    for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
      const stream = doc.context.lookup(object.get(PDFName.of(key)))
      if (stream instanceof PDFRawStream)
        hashes.add(createHash('sha256').update(decodePDFRawStream(stream).decode()).digest('hex'))
    }
  }
  return [...hashes].sort()
}
const fontBytes = await readFile(
  new URL('../../hardcover-cover/assets/fonts/Amiri-Regular.ttf', import.meta.url)
)
function content(doc: PDFDocument, pageIndex = 0): string {
  const streams = doc.getPage(pageIndex).node.Contents()!
  const refs = 'asArray' in streams ? streams.asArray() : [streams]
  return refs
    .map((ref) =>
      Buffer.from(decodePDFRawStream(doc.context.lookup(ref) as PDFRawStream).decode()).toString()
    )
    .join('\n')
}
type Matrix = number[]
function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5]
  ]
}
function placements(stream: string, width: number, height: number) {
  let matrix = [1, 0, 0, 1, 0, 0]
  const stack: Matrix[] = []
  const bounds: { left: number; bottom: number; width: number; height: number }[] = []
  for (const line of stream.split('\n')) {
    if (line === 'q') stack.push([...matrix])
    else if (line === 'Q') matrix = stack.pop()!
    else if (line.endsWith(' cm'))
      matrix = multiply(matrix, line.split(' ').slice(0, 6).map(Number))
    else if (line.endsWith(' Do')) {
      const points = [
        [0, 0],
        [width, 0],
        [0, height],
        [width, height]
      ].map(([x, y]) => [
        matrix[0] * x + matrix[2] * y + matrix[4],
        matrix[1] * x + matrix[3] * y + matrix[5]
      ])
      const xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1])
      bounds.push({
        left: Math.min(...xs),
        bottom: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys)
      })
    }
  }
  return bounds
}
for (const rotation of [0, 90, 180, 270]) {
  const source = await PDFDocument.create()
  source.registerFontkit(fontkit)
  const font = await source.embedFont(fontBytes, { subset: true })
  const page = source.addPage([300, 200])
  page.setCropBox(20, 30, 180, 120)
  page.setRotation(degrees(rotation))
  page.drawRectangle({ x: 20, y: 30, width: 180, height: 120, color: rgb(0.1, 0.2, 0.6) })
  page.drawText('FRONT', {
    x: 30,
    y: 60,
    font,
    size: 18
  })
  source.addPage([200, 100]).drawText('BACK', { font })
  const frontEncoded = font.encodeText('FRONT').toString().slice(1, -1)
  const backEncoded = font.encodeText('BACK').toString().slice(1, -1)
  const art: CardArtwork = {
    name: 'card.pdf',
    kind: 'pdf',
    bytesBase64: Buffer.from(await source.save()).toString('base64'),
    pageNumber: 1,
    pageCount: 2,
    widthMm: 60,
    heightMm: 40,
    previewDataUrl: ''
  }
  // Auto must stretch even if the other montage modes were using "contain".
  const doc = await PDFDocument.load(
    await exportCardMontagePdf(art, { ...settings, artworkFit: 'contain' })
  )
  assert.equal(doc.getPageCount(), 1)
  close(doc.getPage(0).getWidth(), pt(210))
  close(doc.getPage(0).getHeight(), pt(297))
  const stream = content(doc)
  const boxes = placements(stream, 180, 120)
  const layout = getCardLayout(settings)
  assert.equal(boxes.length, 10)
  for (let index = 0; index < boxes.length; index++) {
    close(boxes[index].left, pt(layout.slots[index].xMm))
    close(boxes[index].bottom, pt(297 - layout.slots[index].yMm - 56))
    close(boxes[index].width, pt(88))
    close(boxes[index].height, pt(56))
  }
  // Source artwork remains vector and the selected page, rather than its preview, is embedded.
  const forms = doc.context
    .enumerateIndirectObjects()
    .filter(
      ([, obj]) =>
        obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Form'
    )
  assert.ok(forms.length)
  assert.ok(
    forms.some(([, obj]) =>
      Buffer.from(decodePDFRawStream(obj as PDFRawStream).decode())
        .toString()
        .includes(frontEncoded)
    )
  )
  assert.ok(
    !forms.some(([, obj]) =>
      Buffer.from(decodePDFRawStream(obj as PDFRawStream).decode())
        .toString()
        .includes(backEncoded)
    )
  )
  const contained = await PDFDocument.load(
    await exportCardMontagePdf(art, { ...settings, mode: 'zero', artworkFit: 'contain' })
  )
  const containedBoxes = placements(content(contained), 180, 120)
  close(
    containedBoxes[0].width / containedBoxes[0].height,
    rotation === 90 || rotation === 270 ? 120 / 180 : 180 / 120
  )
  assert.ok(
    containedBoxes.every((box) => box.width <= pt(85) + 1e-5 && box.height <= pt(55) + 1e-5)
  )
  const back = await PDFDocument.load(
    await exportCardMontagePdf({ ...art, pageNumber: 2 }, settings)
  )
  assert.equal(placements(content(back), 200, 100).length, 10)
  const explicitPair = await PDFDocument.load(
    await exportCardMontagePdf(art, { ...settings, includeBack: true }, { ...art, pageNumber: 2 })
  )
  assert.equal(explicitPair.getPageCount(), 2)
  assert.equal(placements(content(explicitPair), 180, 120).length, 10)
  assert.deepEqual(
    fontProgramHashes(explicitPair),
    fontProgramHashes(await PDFDocument.load(art.bytesBase64))
  )
  const both = await PDFDocument.load(
    await exportCardMontagePdf(art, { ...settings, exportAllPdfPages: true })
  )
  assert.equal(both.getPageCount(), 2)
  const printDraft = {
    artwork: art,
    back: { ...art, pageNumber: 2 },
    settings: { ...settings, includeBack: false, exportAllPdfPages: true }
  }
  assert.equal(getCardPrintSetupError(printDraft, 'both', 3), null)
  assert.equal(
    (await PDFDocument.load(await createCardPrintPdf(printDraft, 'front'))).getPageCount(),
    1
  )
  assert.equal(
    (await PDFDocument.load(await createCardPrintPdf(printDraft, 'back'))).getPageCount(),
    1
  )
  assert.equal(
    (await PDFDocument.load(await createCardPrintPdf(printDraft, 'both'))).getPageCount(),
    2
  )
  assert.match(
    getCardPrintSetupError({ ...printDraft, back: null }, 'both', 1) ?? '',
    /back design/
  )
  for (const copies of [0, -1, 1.5, 1000, NaN])
    assert.match(getCardPrintSetupError(printDraft, 'front', copies) ?? '', /copies/)
  assert.deepEqual(
    fontProgramHashes(both),
    fontProgramHashes(await PDFDocument.load(art.bytesBase64))
  )
  for (const outputPage of both.getPages()) {
    const preserved = inspectCardPageFonts(outputPage)
    assert.ok(preserved.length)
    assert.ok(preserved.every((entry) => entry.embedded))
  }
  await assert.rejects(exportCardMontagePdf({ ...art, pageNumber: 3 }, settings), /valid PDF page/)
}

const missingFontSource = await PDFDocument.create()
const multiSource = await PDFDocument.create()
multiSource.registerFontkit(fontkit)
const multiFont = await multiSource.embedFont(fontBytes, { subset: true })
for (let number = 1; number <= 4; number++)
  multiSource
    .addPage([240, 150])
    .drawText(`Design ${number}`, { x: 20, y: 70, font: multiFont, size: 20 })
const multiBytes = Buffer.from(await multiSource.save()).toString('base64')
const multiArt: CardArtwork = {
  name: 'four-artboards.ai',
  kind: 'pdf',
  bytesBase64: multiBytes,
  pageNumber: 3,
  pageCount: 4,
  widthMm: 85,
  heightMm: 55,
  previewDataUrl: ''
}
const chosen = await PDFDocument.load(
  await exportCardMontagePdf(
    multiArt,
    { ...settings, includeBack: true },
    { ...multiArt, pageNumber: 4 }
  )
)
assert.equal(chosen.getPageCount(), 2)
const chosenForms = chosen.context
  .enumerateIndirectObjects()
  .filter(
    ([, obj]) =>
      obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Form'
  )
  .map(([, obj]) => Buffer.from(decodePDFRawStream(obj as PDFRawStream).decode()).toString())
  .join('\n')
for (const number of [3, 4])
  assert.ok(chosenForms.includes(multiFont.encodeText(`Design ${number}`).toString().slice(1, -1)))
for (const number of [1, 2])
  assert.ok(!chosenForms.includes(multiFont.encodeText(`Design ${number}`).toString().slice(1, -1)))
assert.deepEqual(fontProgramHashes(chosen), fontProgramHashes(await PDFDocument.load(multiBytes)))
missingFontSource
  .addPage([250, 150])
  .drawText('Missing font', { font: await missingFontSource.embedFont(StandardFonts.Helvetica) })
await missingFontSource.flush()
assert.deepEqual(inspectCardPageFonts(missingFontSource.getPage(0)), [
  { name: 'Helvetica', embedded: false }
])
const missingArt: CardArtwork = {
  name: 'unembedded.ai',
  kind: 'pdf',
  bytesBase64: Buffer.from(await missingFontSource.save()).toString('base64'),
  pageNumber: 1,
  pageCount: 1,
  widthMm: 85,
  heightMm: 55,
  previewDataUrl: ''
}
await assert.rejects(
  exportCardMontagePdf(missingArt, settings),
  /font data is not embedded.*Helvetica/
)
const mixedSource = await PDFDocument.create()
mixedSource.registerFontkit(fontkit)
mixedSource
  .addPage([240, 150])
  .drawText('EMBEDDED FRONT', { font: await mixedSource.embedFont(fontBytes, { subset: true }) })
mixedSource
  .addPage([240, 150])
  .drawText('UNEMBEDDED BACK', { font: await mixedSource.embedFont(StandardFonts.Helvetica) })
const mixedArt = {
  ...missingArt,
  bytesBase64: Buffer.from(await mixedSource.save()).toString('base64'),
  pageCount: 2
}
await assert.doesNotReject(exportCardMontagePdf(mixedArt, settings))
await assert.rejects(
  exportCardMontagePdf(mixedArt, { ...settings, exportAllPdfPages: true }),
  /Page 2.*font data is not embedded/
)
assert.throws(
  () => assertCardFileSupported(new TextEncoder().encode('%!PS-Adobe'), 'native-only.ai'),
  /without PDF compatibility/
)
assert.doesNotThrow(() =>
  assertCardFileSupported(new TextEncoder().encode('%PDF-1.5'), 'compatible.ai')
)

const png: CardArtwork = {
  name: 'pixel.png',
  kind: 'png',
  bytesBase64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  pageNumber: 1,
  pageCount: 1,
  widthMm: 1,
  heightMm: 1,
  previewDataUrl: ''
}
for (const mode of ['zero', 'spaced', 'auto'] as const) {
  const modeSettings = { ...settings, mode }
  const imageDoc = await PDFDocument.load(await exportCardMontagePdf(png, modeSettings))
  const boxes = placements(content(imageDoc), 1, 1)
  assert.equal(boxes.length, getCardLayout(modeSettings).capacity)
  close(boxes[0].width, pt(getCardLayout(modeSettings).widthMm))
  close(boxes[0].height, pt(getCardLayout(modeSettings).heightMm))
}
const forcedImage = await PDFDocument.load(
  await exportCardMontagePdf(png, { ...settings, artworkFit: 'contain' })
)
const forcedBoxes = placements(content(forcedImage), 1, 1)
close(forcedBoxes[0].width, pt(88))
close(forcedBoxes[0].height, pt(56))
const redMarks = await PDFDocument.load(
  await exportCardMontagePdf(png, {
    ...settings,
    mode: 'zero',
    cutMarks: true,
    cropMarkColor: '#ff0000'
  })
)
assert.match(content(redMarks), /0\.1875 w/)
assert.match(content(redMarks), /1 0 0 RG/)
assert.equal(
  (content(redMarks).match(/0\.1875 w/g) ?? []).length,
  getCardLayout({ ...settings, mode: 'zero', cutMarks: true }).marks.length
)
const noMarks = await PDFDocument.load(
  await exportCardMontagePdf(png, { ...settings, cutMarks: false, cropMarkColor: '#ff0000' })
)
assert.ok(!content(noMarks).includes('0.1875 w'))
assert.ok(!content(noMarks).includes('1 0 0 RG'))
for (const orientation of ['portrait', 'landscape'] as const) {
  const sheetWidth = orientation === 'portrait' ? 210 : 297
  const sheetHeight = orientation === 'portrait' ? 297 : 210
  const verticalPositions = orientation === 'portrait' ? [20, 105, 190] : [21, 106, 191, 276]
  const horizontalPositions =
    orientation === 'portrait' ? [11, 66, 121, 176, 231, 286] : [22.5, 77.5, 132.5, 187.5]
  const doc = await PDFDocument.load(
    await exportCardMontagePdf(
      png,
      {
        ...settings,
        mode: 'zero',
        orientation,
        cutMarks: true,
        includeBack: true
      },
      png
    )
  )
  assert.equal(doc.getPageCount(), 2)
  assert.ok(!content(doc, 1).includes('0.1875 w'), 'The back sheet has no cutting lines.')
  for (const pageIndex of [0]) {
    const stream = content(doc, pageIndex)
    const lines = [...stream.matchAll(/(-?[\d.]+) (-?[\d.]+) m\n(-?[\d.]+) (-?[\d.]+) l/g)].map(
      (match) => match.slice(1).map(Number)
    )
    assert.equal(
      lines.length,
      verticalPositions.length + horizontalPositions.length,
      'The front sheet has one guide per shared boundary and outer trim.'
    )
    for (const x of verticalPositions)
      assert.ok(
        lines.some(
          ([x1, y1, x2, y2]) =>
            Math.abs(x1 - pt(x)) < 1e-5 &&
            Math.abs(x2 - pt(x)) < 1e-5 &&
            Math.abs(y1 - pt(sheetHeight)) < 1e-5 &&
            Math.abs(y2) < 1e-5
        ),
        'Vertical cutting guides extend from top to bottom of A4.'
      )
    for (const y of horizontalPositions)
      assert.ok(
        lines.some(
          ([x1, y1, x2, y2]) =>
            Math.abs(x1) < 1e-5 &&
            Math.abs(x2 - pt(sheetWidth)) < 1e-5 &&
            Math.abs(y1 - pt(sheetHeight - y)) < 1e-5 &&
            Math.abs(y2 - y1) < 1e-5
        ),
        'Horizontal cutting guides extend from left to right of A4.'
      )
    assert.equal((stream.match(/0\.1875 w/g) ?? []).length, lines.length)
  }
  const disabled = await PDFDocument.load(
    await exportCardMontagePdf(png, {
      ...settings,
      mode: 'zero',
      orientation,
      cutMarks: false
    })
  )
  assert.ok(!content(disabled).includes('0.1875 w'))
  const printDraft = {
    artwork: png,
    back: png,
    settings: { ...settings, mode: 'zero' as const, orientation, cutMarks: true }
  }
  for (const side of ['front', 'back', 'both'] as const) {
    const printed = await PDFDocument.load(await createCardPrintPdf(printDraft, side))
    assert.equal(printed.getPageCount(), side === 'both' ? 2 : 1)
    assert.equal(content(printed).includes('0.1875 w'), side !== 'back')
    if (side === 'both') assert.ok(!content(printed, 1).includes('0.1875 w'))
    for (const page of printed.getPages()) {
      close(page.getWidth(), pt(sheetWidth))
      close(page.getHeight(), pt(sheetHeight))
    }
  }
}
for (const orientation of ['portrait', 'landscape'] as const) {
  const outlineSettings = {
    ...settings,
    orientation,
    cardOutline: true,
    cardOutlineColor: '#0000ff',
    includeBack: true
  }
  const expected = getCardLayout(outlineSettings)
  const draft = { artwork: png, back: png, settings: outlineSettings }
  for (const route of ['export', 'front', 'back', 'both'] as const) {
    const doc = await PDFDocument.load(
      route === 'export'
        ? await exportCardMontagePdf(png, outlineSettings, png)
        : await createCardPrintPdf(draft, route)
    )
    assert.equal(doc.getPageCount(), route === 'export' || route === 'both' ? 2 : 1)
    for (const [pageIndex, page] of doc.getPages().entries()) {
      const stream = content(doc, pageIndex)
      const front = route !== 'back' && pageIndex === 0
      assert.equal((stream.match(/0\.1875 w/g) ?? []).length, front ? expected.capacity : 0)
      assert.equal(stream.includes('0 0 1 RG'), front, `${route}: only the front has cut outlines`)
      close(page.getWidth(), pt(expected.sheetWidthMm))
      close(page.getHeight(), pt(expected.sheetHeightMm))
      const boxes = placements(stream, 1, 1)
      assert.equal(boxes.length, expected.capacity)
      for (const [index, box] of boxes.entries()) {
        close(box.width, pt(88))
        close(box.height, pt(56))
        close(box.left, pt(expected.slots[index].xMm))
        close(box.bottom, pt(expected.sheetHeightMm - expected.slots[index].yMm - 56))
      }
    }
    if (doc.getPageCount() === 2)
      assert.deepEqual(placements(content(doc, 0), 1, 1), placements(content(doc, 1), 1, 1))
  }
}
const automaticWithoutOutlines = await PDFDocument.load(
  await exportCardMontagePdf(png, { ...settings, cutMarks: true, cardOutline: false })
)
assert.ok(!content(automaticWithoutOutlines).includes('0.1875 w'))
const whiteSource = await PDFDocument.create()
whiteSource
  .addPage([240, 150])
  .drawRectangle({ x: 0, y: 0, width: 240, height: 150, color: rgb(1, 1, 1) })
const whiteCard = {
  ...png,
  name: 'white-card.pdf',
  kind: 'pdf' as const,
  bytesBase64: Buffer.from(await whiteSource.save()).toString('base64')
}
const visibleWhiteCardBorder = await PDFDocument.load(
  await exportCardMontagePdf(whiteCard, {
    ...settings,
    cardOutline: true,
    cardOutlineColor: '#ffffff'
  })
)
assert.match(content(visibleWhiteCardBorder), /0 0 0 RG/)
assert.equal((content(visibleWhiteCardBorder).match(/0\.1875 w/g) ?? []).length, 10)
const spacedCrosses = await PDFDocument.load(
  await exportCardMontagePdf(png, {
    ...settings,
    mode: 'spaced',
    cutMarks: true,
    cropMarkColor: '#00ff00',
    cardOutline: true
  })
)
assert.match(content(spacedCrosses), /0 1 0 RG/)
assert.equal(
  (content(spacedCrosses).match(/0\.1875 w/g) ?? []).length,
  getCardLayout({ ...settings, mode: 'spaced', cutMarks: true }).marks.length
)
await assert.rejects(
  exportCardMontagePdf(png, { ...settings, includeBack: true }),
  /back-side design/
)
const imagePair = await PDFDocument.load(
  await exportCardMontagePdf(png, { ...settings, includeBack: true }, png)
)
assert.equal(imagePair.getPageCount(), 2)
const mixedPair = await PDFDocument.load(
  await exportCardMontagePdf(mixedArt, { ...settings, includeBack: true }, png)
)
assert.equal(mixedPair.getPageCount(), 2)
const validBackOnly = await createCardPrintPdf({ artwork: missingArt, back: png, settings }, 'back')
assert.equal((await PDFDocument.load(validBackOnly)).getPageCount(), 1)
await assert.rejects(
  createCardPrintPdf({ artwork: png, back: missingArt, settings }, 'back'),
  /font data/i
)
await assert.rejects(
  exportCardMontagePdf(png, { ...settings, includeBack: true }, missingArt),
  /font data is not embedded/
)
await assert.rejects(exportCardMontagePdf(png, { ...settings, marginMm: 100 }), /does not fit/)

// Multi-page customer PDFs often share embedded fonts. Copy the font once,
// while retaining every imposed side and its page-specific text.
const sharedFontSource = await PDFDocument.create()
sharedFontSource.registerFontkit(fontkit)
const sharedFont = await sharedFontSource.embedFont(fontBytes, { subset: true })
for (let index = 0; index < 12; index++)
  sharedFontSource.addPage([240, 150]).drawText(`CARD ${index + 1}`, { font: sharedFont })
const sharedFontOutput = await PDFDocument.load(
  await exportCardMontagePdf(
    {
      ...transparencyArtwork,
      bytesBase64: Buffer.from(await sharedFontSource.save()).toString('base64'),
      pageCount: 12
    },
    { ...settings, exportAllPdfPages: true }
  )
)
assert.equal(sharedFontOutput.getPageCount(), 12)
const sharedFontRefs = sharedFontOutput.getPages().map((page) => {
  const xObjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const form = sharedFontOutput.context.lookup(xObjects.values()[0], PDFStream)
  return form.dict
    .lookup(PDFName.of('Resources'), PDFDict)
    .lookup(PDFName.of('Font'), PDFDict)
    .values()[0]
    .toString()
})
assert.equal(new Set(sharedFontRefs).size, 1, 'card sides share one original font resource')
console.log('Card montage PDF export tests passed.')
