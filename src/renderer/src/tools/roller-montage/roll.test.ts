import assert from 'node:assert/strict'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
  rgb
} from 'pdf-lib'
import { getSubscriptionToolId } from '../../../../shared/subscription-tools'
import { exportMontagePdf } from '../montage/exportPdf'
import { hasIllustratorWarning } from '../montage/artwork'
import { imageDpi } from './import'
import { selectRow, type ArtworkSelection } from './selection'
import { measure } from './units'
import {
  arrangeRoll,
  canPlace,
  effectivePpi,
  findPlacement,
  moveArtwork,
  resizeSelection,
  totalLength,
  transformArtwork,
  updateArtwork,
  type RollArtwork,
  type RollDraft
} from './roll'

assert.equal(getSubscriptionToolId('roller-montage'), 'card-montage')
assert.equal(measure(600, 'cm'), 60)
assert.equal(measure(420, 'mm'), 420)
assert.equal(measure(12.55, 'cm'), 1.255)
const file = new File(['original'], 'file.jpg')
function piece(id: string, width: number, height: number): RollArtwork {
  return {
    id,
    file,
    kind: 'jpeg',
    name: id,
    page: 1,
    pageCount: 1,
    nativeWidth: width,
    nativeHeight: height,
    width,
    height,
    rotation: 'auto',
    copies: 1,
    contour: false,
    sizeMode: 'original',
    preview: 'preview cannot be used for print'
  }
}
const settings = { width: 210, length: 500, margin: 5, gap: 5, autoRotate: true }
const order = ['a', 'b', 'c', 'd', 'e']
let selection: ArtworkSelection = { ids: new Set(), anchor: '', focus: '' }
function click(id: string, expected: string, ctrl = false, shift = false) {
  selection = selectRow(order, selection, id, ctrl, shift)
  assert.equal(order.filter((key) => selection.ids.has(key)).join(''), expected)
}
click('b', 'b')
click('e', 'be', true)
click('e', 'b', true)
click('b', '', true)
click('d', 'd')
click('a', 'abcd', false, true)
click('c', 'cd', false, true)
click('a', 'acd', true)
click('b', 'abcd', true, true)
click('b', 'b')
click('d', 'bcd', false, true)
const group = arrangeRoll(
  { ...settings, width: 240 },
  order.map((id) => piece(id, 20, 40))
)
const groupFlip = transformArtwork(group, selection.ids, 'flipY')
assert.equal(groupFlip.layout, group.layout)
assert.deepEqual(
  groupFlip.items.map((i) => !!i.flipY),
  [false, true, true, true, false]
)
const groupTurn = transformArtwork(groupFlip, selection.ids, 'clockwise')
assert.deepEqual(
  groupTurn.items.map((i) => i.rotation),
  ['auto', 180, 180, 180, 'auto']
)
const a = piece('a', 45, 150)
const mixed = arrangeRoll({ ...settings, width: 1370, length: 5080 }, [
  { ...piece('a', 40, 100), rotation: 90, flipX: true },
  { ...piece('b', 120, 60), rotation: 180 },
  piece('other', 30, 35)
])
const picked = new Set(['a', 'b'])
const exact = resizeSelection(mixed, picked, { width: 600, height: 420 })
for (const id of picked) {
  const slot = findPlacement(exact.layout, id)!
  assert.deepEqual([slot.width, slot.height], [600, 420])
}
assert.equal(exact.items[0].flipX, true)
assert.equal(exact.items[0].rotation, 90)
assert.equal(exact.items[2], mixed.items[2])
const linked = resizeSelection(mixed, picked, { width: 600 })
assert.equal(findPlacement(linked.layout, 'a')!.height, 240)
assert.equal(findPlacement(linked.layout, 'b')!.height, 300)
assert.deepEqual(resizeSelection(exact, picked, 'original').items, mixed.items)
assert.throws(() => resizeSelection(mixed, picked, { height: 0 }))
assert.equal(
  effectivePpi({
    ...piece('photo', 25.4, 254),
    pixels: { width: 300, height: 300, assumedDpi: false }
  }),
  30
)
const before = arrangeRoll(settings, [a])
assert.equal(findPlacement(before.layout, 'a')?.rotation, 90)
assert.equal(totalLength(before.layout), 55)
const turned = transformArtwork(before, 'a', 'clockwise')
assert.equal(findPlacement(turned.layout, 'a')?.rotation, 180)
assert.equal(totalLength(turned.layout), 160)
const mirror = transformArtwork(turned, 'a', 'flipX')
assert.equal(mirror.layout, turned.layout)
assert.equal(mirror.items[0].flipX, true)
const many = arrangeRoll(
  { ...settings, gap: 7 },
  [...mirror.items, piece('b', 40, 42)],
  mirror.layout
)
assert.equal(findPlacement(many.layout, 'a')?.rotation, 180)
assert.equal(many.items[0].flipX, true)
const pinned = moveArtwork(many, 'a', 20, 230)
const repacked = arrangeRoll(settings, [...pinned.items, piece('c', 150, 110)], pinned.layout)
assert.deepEqual(findPlacement(repacked.layout, 'a'), findPlacement(pinned.layout, 'a'))
assert.equal(repacked.items[0].flipX, true)
assert.equal(totalLength(repacked.layout), 385)
let edited = repacked
for (let step = 0; step < 100; step++) {
  const changed = updateArtwork(edited, 'b', { width: 40 + (step % 5), height: 42 + (step % 5) })
  edited = arrangeRoll({ ...settings, gap: step % 10 }, changed.items, changed.layout, true)
  assert.deepEqual(findPlacement(edited.layout, 'a'), findPlacement(pinned.layout, 'a'))
  assert.equal(edited.items[0].flipX, true)
  verify(edited)
}
const highRes = {
  ...piece('photo', 254, 127),
  pixels: { width: 3000, height: 1500, assumedDpi: false }
}
assert.equal(effectivePpi(highRes), 300)
assert.equal(effectivePpi({ ...highRes, width: 635, height: 317.5 }), 120)
assert.throws(() => moveArtwork(repacked, 'b', 20, 230), /space/)
assert.throws(() => moveArtwork(repacked, 'b', 4, 230), /space/)
assert.throws(
  () => arrangeRoll({ ...settings, length: 350 }, repacked.items, repacked.layout),
  /unpin/
)
const twice = transformArtwork(mirror, 'a', 'counterclockwise')
assert.equal(twice.items[0].flipY, true)
assert.equal(twice.items[0].rotation, 90)
const fixed = arrangeRoll({ ...settings, autoRotate: false }, [piece('x', 203, 70)])
assert.equal(fixed.layout.unplaced.length, 1)
assert.equal(updateArtwork(fixed, 'x', { rotation: 90 }).layout.unplaced.length, 0)
assert.equal(arrangeRoll(settings, [piece('x', 1000, 1000)]).layout.unplaced.length, 1)
assert.throws(() => arrangeRoll({ ...settings, gap: -1 }, []))
assert.throws(() => arrangeRoll({ ...settings, length: 5081 }, []))
const tie = arrangeRoll(settings, [piece('big', 120, 120), piece('short', 40, 60)])
const spaced = arrangeRoll({ ...settings, gap: 1 }, tie.items, tie.layout, true)
assert.equal(findPlacement(spaced.layout, 'short')?.x, 126)
const paged = arrangeRoll({ ...settings, length: 160 }, [
  piece('first', 170, 130),
  piece('second', 165, 120)
])
assert.deepEqual(
  paged.layout.sheets.map((sheet) => sheet.height),
  [140, 130]
)
assert.equal(totalLength(paged.layout), 270)
assert.equal(
  findPlacement(tie.layout, 'short')?.rotation,
  0,
  'No automatic turn for the same length'
)

function verify(draft: RollDraft) {
  const seen = new Set<string>()
  for (const { placements, height } of draft.layout.sheets) {
    assert.ok(height <= draft.settings.length)
    assert.ok(
      Math.abs(
        height - Math.max(...placements.map((p) => p.y + p.height)) - draft.settings.margin
      ) < 1e-6
    )
    for (const slot of placements) {
      assert.ok(!seen.has(slot.itemId))
      seen.add(slot.itemId)
      assert.ok(canPlace(slot, placements, draft.settings))
      const original = draft.items.find((item) => item.id === slot.itemId)!
      assert.equal(slot.width * slot.height, original.width * original.height)
    }
  }
  assert.equal(seen.size + draft.layout.unplaced.length, draft.items.length)
}
let seed = 114
const random = (max: number) => (seed = (seed * 16807) % 2147483647) % max
for (let n = 0; n < 36; n++) {
  const items = Array.from({ length: 5 + random(44) }, (_, i) =>
    piece(String(i), 8 + random(155), 10 + random(192))
  )
  const cfg = { ...settings, margin: random(10), gap: random(13) }
  const draft = arrangeRoll(cfg, items)
  verify(draft)
  assert.ok(
    totalLength(draft.layout) <=
      totalLength(arrangeRoll({ ...cfg, autoRotate: false }, items).layout) + 1e-6
  )
  const anchors = draft.layout.sheets.flatMap((s) => s.placements.filter((_, i) => i % 4 === 0))
  const again = arrangeRoll(
    cfg,
    items
      .map((item) => {
        const slot = anchors.find((p) => p.itemId === item.id)
        return slot ? { ...item, pinned: true, rotation: slot.rotation } : item
      })
      .concat(piece('new', 55, 80)),
    draft.layout
  )
  verify(again)
  for (const slot of anchors) assert.deepEqual(findPlacement(again.layout, slot.itemId), slot)
}
verify(
  arrangeRoll(
    settings,
    Array.from({ length: 1000 }, (_, i) => piece(String(i), 30, 45))
  )
)
assert.equal(
  imageDpi(
    Uint8Array.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 2, 1, 0, 150, 0, 150, 0, 0])
  ),
  150
)
const pngHeader = new Uint8Array(29)
pngHeader[0] = 137
pngHeader.set([0, 0, 0, 9, 112, 72, 89, 115, 0, 0, 46, 35, 0, 0, 46, 35, 1], 8)
assert.equal(Math.round(imageDpi(pngHeader)!), 300)
assert.equal(imageDpi(new Uint8Array()), undefined)

const native = await PDFDocument.create()
const board = native.addPage([30, 10])
board.node.newXObject(
  'Fm',
  native.context.register(
    native.context.flateStream(
      'BT [(sa)8 (v)10 (ed without PDF C)11 (on)4 (t)6 (en)4 (t)3 (.)]TJ ET',
      { Subtype: 'Form', BBox: [0, 0, 300, 250] }
    )
  )
)
assert.ok(hasIllustratorWarning(await PDFDocument.load(await native.save())))

const doc = await PDFDocument.create()
const page = doc.addPage([120, 80])
page.drawRectangle({ x: 0, y: 10, width: 45, height: 25, color: rgb(1, 0, 0) })
const ai = new File([new Uint8Array(await doc.save())], 'vector.ai')
assert.equal(hasIllustratorWarning(doc), false)
const asset: RollArtwork = {
  ...piece('ai', 120, 80),
  file: ai,
  kind: 'pdf',
  rotation: 90,
  flipX: true
}
const output = moveArtwork(arrangeRoll(settings, [asset]), 'ai', 52, 105)
const pdf = await PDFDocument.load(
  await exportMontagePdf(output.layout, output.items, 'Roller Montage')
)
const first = pdf.getPage(0)
assert.equal(pdf.getTitle(), 'Roller Montage')
assert.equal(Math.round((first.getWidth() * 25.4) / 72), 210)
assert.equal(Math.round((first.getHeight() * 25.4) / 72), 230)
const refs = first.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
const form = pdf.context.lookup(refs.values()[0])
assert.ok(form instanceof PDFRawStream)
assert.equal(form.dict.get(PDFName.of('Subtype'))?.toString(), '/Form')
assert.match(new TextDecoder().decode(decodePDFRawStream(form).decode()), /1 0 0 rg/)
const content = (first.node.Contents() as PDFArray).lookup(0, PDFRawStream)
const ops = new TextDecoder().decode(decodePDFRawStream(content).decode())
const cm = ops
  .split('\n')
  .find((line) => line.endsWith(' cm'))!
  .split(' ')
  .slice(0, 6)
  .map(Number)
assert.deepEqual(cm.slice(0, 4), [-1, 0, 0, 1])
assert.ok(Math.abs((cm[4] * 25.4) / 72 - (52 * 2 + 80)) < 1e-6)
await assert.rejects(() => exportMontagePdf(fixed.layout, fixed.items), /Resolve the layout/)
console.log('Roll packing, pinning, manual transforms, density and vector PDF checks passed.')
