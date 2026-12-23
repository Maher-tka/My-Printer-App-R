import { getGutterCutLines, GUTTER_LINE_WIDTH_MM } from './layout'
import { isSequentialProject } from '../../../../../shared/sequential-validation'
import { createRepeatedNumberPosition, createStubPosition, moveNumberPosition } from './positioning'
import {
  changeTicketDimension,
  fitSheet,
  openTicketTemplate,
  resizeTickets,
  setAspectLock,
  setFrontArtwork,
  sheetFits,
  ticketAspect
} from './sizing'
import { labelCenter, placeAt, positionProblem } from './labels'
import assert from 'node:assert/strict'
import {
  createDefaultSequentialProject,
  formatSequenceNumber,
  getNumberSlots,
  getSequentialLayout
} from './layout'
const settings = createDefaultSequentialProject().settings
const concert = setFrontArtwork(createDefaultSequentialProject(), {
  kind: 'jpeg',
  name: 'concert.jpg',
  widthMm: (2480 * 25.4) / 300,
  heightMm: (1181 * 25.4) / 300,
  pageNumber: 1,
  pageCount: 1,
  bytesBase64: 'AQID',
  previewDataUrl: 'data:image/png;base64,AQID'
})
const aspect = 2480 / 1181
assert.equal(getSequentialLayout(concert.settings).capacity, 3)
assert.ok(
  Math.abs(concert.settings.ticketWidthMm / concert.settings.ticketHeightMm - aspect) < 0.0001
)
for (const ratio of [aspect, 1 / aspect, 1, 0.1, 10]) {
  for (const size of sheetFits(settings, ratio)) {
    const fitted = getSequentialLayout({ ...settings, ...size })
    assert.equal(fitted.capacity, size.capacity)
    assert.ok(Math.abs(size.ticketWidthMm / size.ticketHeightMm - ratio) < 1e-10)
    assert.deepEqual(fitted.errors, [])
  }
}
const small = setFrontArtwork(createDefaultSequentialProject(), {
  ...concert.front!,
  widthMm: 60,
  heightMm: 30
})
assert.equal(small.settings.ticketWidthMm, 60, 'an import which fits keeps its natural size')
const huge = setFrontArtwork(createDefaultSequentialProject(), {
  ...concert.front!,
  widthMm: 18000,
  heightMm: 32000
})
assert.deepEqual(getSequentialLayout(huge.settings).errors, [])
assert.equal(isSequentialProject(huge), true)
const custom = fitSheet({
  ...concert,
  settings: { ...concert.settings, sheetWidthMm: 100, sheetHeightMm: 110 }
})
assert.ok(custom.settings.ticketWidthMm <= 80)
const oldPosition = {
  ...concert.positions[0],
  xMm: 30,
  yMm: 20,
  cover: { widthMm: 24, heightMm: 6, color: '#ffffff' }
}
const legacy = openTicketTemplate({
  ...concert,
  settings: { ...concert.settings, ticketWidthMm: 150, ticketHeightMm: 60 },
  positions: [oldPosition]
})
assert.ok(
  !('cover' in legacy.positions[0]),
  'opening an old project discards solid number backgrounds'
)
assert.ok(Math.abs(legacy.settings.ticketWidthMm - 60 * aspect) < 1e-8, 'trim at the artwork edges')
assert.ok(
  Math.abs(legacy.positions[0].xMm - (30 - (150 - 60 * aspect) / 2)) < 0.001,
  'preserve the label relative to the artwork'
)
const stub = createStubPosition(concert, 'stub')
assert.equal(stub.rotation, 90)
assert.equal(stub.align, 'center')
assert.ok(stub.xMm > concert.settings.ticketWidthMm / 2)
concert.positions.push(stub)
const free = setAspectLock(concert, false)
const changedWidth = changeTicketDimension(free, 'width', 130)
assert.equal(changedWidth.settings.ticketHeightMm, concert.settings.ticketHeightMm)
const customTicket = changeTicketDimension(changedWidth, 'height', 60)
assert.equal(customTicket.settings.ticketWidthMm, 130)
assert.equal(customTicket.settings.ticketHeightMm, 60)
assert.equal(ticketAspect(customTicket), 130 / 60)
assert.equal(getSequentialLayout(customTicket.settings).capacity, 4)
assert.deepEqual(openTicketTemplate(JSON.parse(JSON.stringify(customTicket))), customTicket)
assert.equal(isSequentialProject(customTicket), true)
assert.equal(
  isSequentialProject({ ...free, settings: { ...free.settings, lockAspectRatio: 'false' } }),
  false
)
const relocked = setAspectLock(customTicket, true)
assert.equal(relocked.settings.ticketWidthMm, 130)
assert.ok(Math.abs(relocked.settings.ticketHeightMm - 130 / aspect) < 1e-8)
for (const [i, p] of customTicket.positions.entries()) {
  const center = labelCenter(p, customTicket.settings)
  const original = labelCenter(concert.positions[i], concert.settings)
  assert.ok(Math.abs(center.x / 130 - original.x / concert.settings.ticketWidthMm) < 0.0001)
  assert.ok(Math.abs(center.y / 60 - original.y / concert.settings.ticketHeightMm) < 0.0001)
  assert.equal(p.fontSizePt, concert.positions[i].fontSizePt)
}
const reduced = resizeTickets(concert, sheetFits(settings, aspect).find((f) => f.capacity === 4)!)
assert.equal(getSequentialLayout(reduced.settings).capacity, 4)
for (const [i, pos] of reduced.positions.entries()) {
  const a = concert.positions[i]
  assert.ok(pos.fontSizePt < a.fontSizePt)
  assert.ok(!('cover' in pos))
  assert.ok(
    Math.abs(pos.xMm / reduced.settings.ticketWidthMm - a.xMm / concert.settings.ticketWidthMm) <
      0.0001
  )
  assert.ok(
    Math.abs(pos.yMm / reduced.settings.ticketHeightMm - a.yMm / concert.settings.ticketHeightMm) <
      0.0001
  )
  assert.equal(positionProblem(pos, reduced.settings), null)
}
for (const angle of [0, 90, 180, 270] as const) {
  const p = placeAt({ ...stub, rotation: angle }, settings, { x: 40, y: 25 })
  const center = labelCenter(p, settings)
  assert.ok(Math.abs(center.x - 40) < 0.001 && Math.abs(center.y - 25) < 0.001)
  for (const edge of [-500, 500]) {
    assert.equal(positionProblem(placeAt(p, settings, { x: edge, y: edge }), settings), null)
  }
}
assert.equal(isSequentialProject(JSON.parse(JSON.stringify(reduced))), true)
assert.equal(isSequentialProject({ ...concert, positions: [{ ...stub, rotation: 45 }] }), false)
for (const duplexFlip of ['long-edge', 'short-edge'] as const) {
  const job = { ...reduced.settings, quantity: 11, offsetXMm: 9, offsetYMm: -100, duplexFlip }
  const pages = [0, 1, 2].map((index) => getNumberSlots(job, index))
  assert.deepEqual(
    pages[0].map((slot) => slot.number),
    [1, 4, 7, 10]
  )
  assert.deepEqual(
    pages[2].map((slot) => slot.number),
    [3, 6, 9, null]
  )
  assert.ok(Math.abs(pages[0][0].xMm - (210 - job.ticketWidthMm) / 2 - 9) < 1e-8)
  assert.ok(pages[0][0].yMm >= job.marginMm - 1e-8)
  for (const [index, page] of pages.entries()) {
    const back = getNumberSlots(job, index, 'back')
    for (const [i, slot] of page.entries()) {
      assert.equal(slot.xMm, pages[0][i].xMm)
      assert.equal(slot.yMm, pages[0][i].yMm)
      assert.equal(slot.number, back[i].number)
      assert.ok(
        Math.abs(
          back[i].xMm - (duplexFlip === 'long-edge' ? 210 - slot.xMm - job.ticketWidthMm : slot.xMm)
        ) < 1e-8
      )
      assert.ok(
        Math.abs(
          back[i].yMm -
            (duplexFlip === 'short-edge' ? 297 - slot.yMm - job.ticketHeightMm : slot.yMm)
        ) < 1e-8
      )
    }
  }
}
const s = {
  ...settings,
  sheetWidthMm: 210,
  sheetHeightMm: 297,
  ticketWidthMm: 90,
  ticketHeightMm: 130,
  quantity: 10
}
assert.equal(getSequentialLayout(s).capacity, 4)
assert.deepEqual(
  [0, 1, 2].map((i) => getNumberSlots(s, i).map((slot) => slot.number)),
  [
    [1, 4, 7, 10],
    [2, 5, 8, null],
    [3, 6, 9, null]
  ]
)
assert.deepEqual(
  getNumberSlots({ ...s, order: 'sheet' }, 2).map((slot) => slot.number),
  [9, 10, null, null]
)
assert.equal(
  formatSequenceNumber(
    { ...s, startNumber: 8, increment: 3, prefix: 'INV-', suffix: '/26', digits: 5 },
    2
  ),
  'INV-00014/26'
)
assert.equal(getSequentialLayout({ ...s, backMode: 'blank' }).pdfPageCount, 6)
for (const portrait of [true, false])
  for (const duplexFlip of ['long-edge', 'short-edge'] as const) {
    const config = {
      ...s,
      duplexFlip,
      sheetWidthMm: portrait ? 210 : 297,
      sheetHeightMm: portrait ? 297 : 210,
      ticketWidthMm: 80,
      ticketHeightMm: 80
    }
    const front = getNumberSlots(config, 0)
    const back = getNumberSlots(config, 0, 'back')
    front.forEach((slot, i) => {
      assert.equal(back[i].label, slot.label)
      const horizontal = portrait === (duplexFlip === 'long-edge')
      assert.ok(
        Math.abs(
          back[i].xMm -
            (horizontal ? config.sheetWidthMm - slot.xMm - config.ticketWidthMm : slot.xMm)
        ) < 1e-8
      )
      assert.ok(
        Math.abs(
          back[i].yMm -
            (horizontal ? slot.yMm : config.sheetHeightMm - slot.yMm - config.ticketHeightMm)
        ) < 1e-8
      )
    })
  }
assert.equal(
  getSequentialLayout({ ...settings, sheetPreset: 'a3', sheetWidthMm: 297, sheetHeightMm: 420 })
    .capacity,
  14
)
assert.equal(
  getSequentialLayout({
    ...settings,
    sheetPreset: 'custom',
    sheetWidthMm: 100,
    sheetHeightMm: 70,
    marginMm: 5
  }).capacity,
  1
)
for (const patch of [
  { quantity: 0 },
  { quantity: 1.5 },
  { sheetWidthMm: NaN },
  { ticketWidthMm: 0 },
  { increment: 0 },
  { prefix: 'مرحبا' },
  { startNumber: Number.MAX_SAFE_INTEGER },
  { marginMm: 1000 },
  { digits: 13 }
])
  assert.ok(getSequentialLayout({ ...s, ...patch }).errors.length)
assert.deepEqual(getNumberSlots(s, -1), [])
console.log('Sequential layout regression tests passed')

assert.equal(formatSequenceNumber({ ...settings, startNumber: 133, digits: 7 }, 0), '0000133')
assert.equal(formatSequenceNumber({ ...settings, startNumber: 133, digits: 7 }, 1), '0000134')
assert.equal(formatSequenceNumber({ ...settings, startNumber: 9999999, digits: 7 }, 1), '10000000')

const origin = createDefaultSequentialProject().positions[0]
const repeatProject = createDefaultSequentialProject()
repeatProject.positions[0] = { ...origin, fontSizePt: 18, color: '#cc0000', align: 'center' }
const repeated = createRepeatedNumberPosition(repeatProject, origin.id, 'second-number')
assert.equal(repeated.id, 'second-number')
assert.equal(repeated.fontSizePt, 18)
assert.equal(repeated.color, '#cc0000')
assert.equal(repeated.align, 'center')
assert.notEqual(repeated.yMm, origin.yMm, 'a repeated number starts at a separate spot')
assert.equal(repeatProject.positions.length, 1, 'creating a repeat preserves the original')
repeatProject.positions.push(repeated)
assert.equal(isSequentialProject(JSON.parse(JSON.stringify(repeatProject))), true)
const selectedRepeat = createRepeatedNumberPosition(
  { ...repeatProject, positions: [origin, { ...repeated, color: '#0000ff' }] },
  repeated.id,
  'third-number'
)
assert.equal(selectedRepeat.color, '#0000ff', 'copy the selected number formatting')
const fixedOnly = {
  ...repeatProject,
  positions: [
    { ...origin, id: 'fixed-label', kind: 'text' as const, text: 'Ticket', color: '#00ff00' }
  ]
}
assert.equal(
  createRepeatedNumberPosition(fixedOnly, 'fixed-label', 'new-number').kind,
  'number',
  'adding a number with fixed text selected creates a sequence position'
)
assert.equal(
  createRepeatedNumberPosition(
    { ...repeatProject, positions: [...repeatProject.positions, ...fixedOnly.positions] },
    'fixed-label',
    'fallback'
  ).color,
  '#cc0000',
  'fall back to the first number when fixed text is selected'
)
const nearBottom = createRepeatedNumberPosition(
  { ...repeatProject, positions: [{ ...origin, yMm: 45 }] },
  origin.id,
  'above'
)
assert.ok(nearBottom.yMm < 45 && nearBottom.yMm >= 0, 'place repeats above near the bottom edge')
assert.equal(
  createRepeatedNumberPosition({ ...repeatProject, positions: [] }, '', 'first').kind,
  'number'
)
assert.deepEqual(moveNumberPosition(origin, 2.75, 1.125, 90, 50, false, false), {
  ...origin,
  xMm: 12.75,
  yMm: 11.125
})
assert.deepEqual(moveNumberPosition(origin, 2.75, 1.125, 90, 50, true, false), {
  ...origin,
  xMm: 12.75,
  yMm: 10
})
assert.deepEqual(moveNumberPosition(origin, 2.75, 1.125, 90, 50, false, true), {
  ...origin,
  xMm: 13,
  yMm: 11
})
assert.equal(moveNumberPosition(origin, -100, 100, 90, 50, false, false).xMm, 0)
assert.equal(moveNumberPosition(origin, -100, 100, 90, 50, false, false).yMm, 50)

const fixedProject = createDefaultSequentialProject()
fixedProject.positions.push({
  ...fixedProject.positions[0],
  id: 'fixed',
  kind: 'text',
  text: 'Ticket No.'
})
assert.equal(
  isSequentialProject(JSON.parse(JSON.stringify(fixedProject))),
  true,
  'fixed labels survive project serialization'
)
assert.equal(
  isSequentialProject({
    ...fixedProject,
    positions: [{ ...fixedProject.positions[0], kind: 'text', text: 123 }]
  }),
  false,
  'reject invalid fixed text'
)
assert.equal(
  isSequentialProject(createDefaultSequentialProject()),
  true,
  'old number-only projects still load'
)

const gutterSettings = { ...settings, gutterCutLines: true, cuttingLineColor: '#00ff00', gapMm: 4 }
for (const side of ['front', 'back'] as const) {
  for (const duplexFlip of ['long-edge', 'short-edge'] as const) {
    const options = { ...gutterSettings, duplexFlip }
    const slots = getNumberSlots(options, 0, side)
    const lines = getGutterCutLines(options, slots)
    assert.ok(lines.length > 0)
    for (const line of lines)
      for (const slot of slots) {
        if (slot.sequenceIndex === null) continue
        const half = GUTTER_LINE_WIDTH_MM / 2
        const overlapsX =
          line.x1 === line.x2
            ? line.x1 + half > slot.xMm && line.x1 - half < slot.xMm + options.ticketWidthMm
            : line.x2 > slot.xMm && line.x1 < slot.xMm + options.ticketWidthMm
        const overlapsY =
          line.y1 === line.y2
            ? line.y1 + half > slot.yMm && line.y1 - half < slot.yMm + options.ticketHeightMm
            : line.y2 > slot.yMm && line.y1 < slot.yMm + options.ticketHeightMm
        assert.equal(
          overlapsX && overlapsY,
          false,
          'cutting-line stroke never enters ticket artwork'
        )
      }
  }
}
assert.ok(
  getSequentialLayout({ ...gutterSettings, gapMm: 0 }).errors.some((error) =>
    error.includes('0.1 mm')
  )
)
assert.equal(
  getGutterCutLines({ ...gutterSettings, gutterCutLines: false }, getNumberSlots(gutterSettings, 0))
    .length,
  0
)
assert.equal(
  getGutterCutLines(
    { ...gutterSettings, quantity: 1 },
    getNumberSlots({ ...gutterSettings, quantity: 1 }, 0)
  ).length,
  0
)
assert.equal(
  isSequentialProject({
    ...createDefaultSequentialProject(),
    settings: { ...settings, gutterCutLines: true, cuttingLineColor: '#123456' }
  }),
  true
)
assert.equal(
  isSequentialProject({
    ...createDefaultSequentialProject(),
    settings: { ...settings, cuttingLineColor: 'invalid' }
  }),
  false
)
