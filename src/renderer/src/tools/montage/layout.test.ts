import assert from 'node:assert/strict'
import {
  arrangeMontage,
  CARD_PRESET,
  DEFAULT_MONTAGE_SETTINGS,
  getArtworkSize,
  type MontageItem,
  type MontageSettings
} from './layout'

function artwork(id: string, width: number, height: number, copies = 1): MontageItem {
  return {
    id,
    name: id,
    width,
    height,
    copies,
    contour: false,
    rotation: 'auto',
    sizeMode: 'layout'
  }
}

const cardSettings: MontageSettings = {
  ...DEFAULT_MONTAGE_SETTINGS,
  mode: 'cards',
  gapX: CARD_PRESET.gapX,
  gapY: CARD_PRESET.gapY,
  margin: CARD_PRESET.margin
}
const designs = Array.from({ length: 11 }, (_, index) => artwork('Card ' + index, 70, 60))
const cards = arrangeMontage(cardSettings, designs)
assert.deepEqual(
  cards.sheets.map((sheet) => sheet.placements.length),
  [10, 1]
)
assert.deepEqual(
  cards.sheets[0].placements.map((slot) => slot.itemId),
  designs.slice(0, 10).map((item) => item.id)
)
assert.deepEqual(cards.cardSlots?.[0], { x: 12, y: 6.5, width: 88, height: 56 })
assert.equal(cards.cardSlots?.[1].x, 110)
assert.equal(cards.cardSlots?.[2].y, 63.5)
assert.equal(cards.cardSlots?.[9].y, 234.5)
assert.deepEqual(getArtworkSize(cards.sheets[0].placements[0]), [88, 56])
assert.throws(() => arrangeMontage({ ...cardSettings, gapY: 3 }, designs), /fit ten cards/)
const repeated = arrangeMontage({ ...cardSettings, fillCards: true }, designs.slice(0, 3))
assert.deepEqual(
  repeated.sheets[0].placements.map((slot) => slot.itemId),
  Array.from({ length: 10 }, (_, index) => designs[index % 3].id)
)
assert.equal(arrangeMontage({ ...cardSettings, fillCards: true }, []).sheets.length, 0)

const batch = Array.from({ length: 200 }, (_, index) => artwork('Design ' + index, 50, 30))
const batchLayout = arrangeMontage(cardSettings, batch)
assert.equal(batchLayout.sheets.length, 20)
assert.ok(batchLayout.sheets.every(({ placements }) => placements.length === 10))
assert.deepEqual(
  batchLayout.sheets.flatMap(({ placements }) => placements.map(({ itemId }) => itemId)),
  batch.map(({ id }) => id)
)

const sized = arrangeMontage(cardSettings, [
  { ...artwork('preset', 40, 25), sizeMode: 'layout' },
  { ...artwork('original', 40, 25), sizeMode: 'original' },
  { ...artwork('custom', 60, 30), sizeMode: 'custom' },
  { ...artwork('too large', 95, 65), sizeMode: 'original' }
])
assert.deepEqual(sized.sheets[0].placements.map(getArtworkSize), [
  [88, 56],
  [40, 25],
  [60, 30]
])
assert.equal(sized.unplaced[0].id, 'too large')
assert.equal(sized.sheets[0].placements[1].x, 110 + (88 - 40) / 2)
const alignedCards = arrangeMontage({ ...cardSettings, centerHorizontal: false }, batch)
assert.deepEqual(alignedCards.cardSlots?.[0], { x: 5, y: 6.5, width: 88, height: 56 })

const a3 = arrangeMontage({ ...DEFAULT_MONTAGE_SETTINGS, sheetSize: 'A3', landscape: true }, [])
assert.deepEqual([a3.width, a3.height], [420, 297])
const custom: MontageSettings = {
  ...DEFAULT_MONTAGE_SETTINGS,
  sheetSize: 'custom',
  customWidth: 1200,
  customHeight: 1100,
  gapX: 12,
  gapY: 20,
  margin: 5
}
const big = arrangeMontage(custom, [artwork('poster', 1170, 500, 2)])
assert.deepEqual([big.width, big.height], [1200, 1100])
assert.deepEqual(
  big.sheets[0].placements.map((slot) => [slot.x, slot.y]),
  [
    [5, 5],
    [5, 525]
  ]
)
const across = arrangeMontage(custom, [{ ...artwork('poster', 500, 1070, 2), rotation: 0 }])
assert.deepEqual(
  across.sheets[0].placements.map((slot) => [slot.x, slot.y]),
  [
    [5, 5],
    [517, 5]
  ]
)
const portrait = artwork('portrait', 260, 190)
const rotated = arrangeMontage(DEFAULT_MONTAGE_SETTINGS, [portrait])
assert.equal(rotated.sheets[0].placements[0].rotation, 90)
assert.deepEqual(
  [rotated.sheets[0].placements[0].width, rotated.sheets[0].placements[0].height],
  [190, 260]
)
assert.deepEqual(getArtworkSize(rotated.sheets[0].placements[0]), [260, 190])
const locked = arrangeMontage(DEFAULT_MONTAGE_SETTINGS, [
  { ...portrait, rotation: 0, sizeMode: 'original' }
])
assert.equal(locked.unplaced[0].id, portrait.id)
assert.equal(locked.sheets.length, 0)
const roundedA4 = artwork('rounded A4 PDF', (595.28 * 25.4) / 72, (842 * 25.4) / 72)
const a4Pdf = arrangeMontage(DEFAULT_MONTAGE_SETTINGS, [roundedA4])
const [fittedPage] = a4Pdf.sheets[0].placements
assert.equal(a4Pdf.fittedCount, 1)
assert.equal(a4Pdf.unplaced.length, 0)
assert.ok(fittedPage.width <= 210 && fittedPage.height <= 297)
assert.ok(
  Math.abs(fittedPage.width / fittedPage.height - roundedA4.width / roundedA4.height) < 1e-10
)
assert.equal(
  arrangeMontage(DEFAULT_MONTAGE_SETTINGS, [{ ...roundedA4, sizeMode: 'original' }]).unplaced
    .length,
  1
)
const mixedPages = arrangeMontage(DEFAULT_MONTAGE_SETTINGS, [
  artwork('first PDF page', 200, 280),
  roundedA4
])
assert.deepEqual(
  mixedPages.sheets.map(({ placements }) => placements[0].itemId),
  ['first PDF page', roundedA4.id]
)
const rotatedToFit = arrangeMontage(DEFAULT_MONTAGE_SETTINGS, [artwork('landscape PDF', 350, 200)])
assert.equal(rotatedToFit.sheets[0].placements[0].rotation, 90)
assert.equal(rotatedToFit.sheets[0].placements[0].height, 297)
const compactA4 = arrangeMontage({ ...DEFAULT_MONTAGE_SETTINGS, gapX: 10, gapY: 1, margin: 5 }, [
  artwork('two designs', 80, 55, 2)
])
assert.equal(compactA4.sheets[0].height, 297)
assert.equal(compactA4.sheets[0].usedLength, 65)

const small = { ...artwork('center me', 250, 100), rotation: 0 as const }
for (const [centerHorizontal, centerVertical, x, y] of [
  [false, false, 5, 5],
  [true, false, 475, 5],
  [false, true, 5, 500],
  [true, true, 475, 500]
] as const) {
  const aligned = arrangeMontage({ ...custom, centerHorizontal, centerVertical }, [small])
  const [placement] = aligned.sheets[0].placements
  assert.deepEqual([placement.x, placement.y], [x, y])
}

const roll: MontageSettings = {
  ...custom,
  customWidth: 1000,
  customHeight: 1000,
  margin: 10,
  gapX: 20,
  gapY: 5,
  trimLength: true,
  centerHorizontal: true,
  centerVertical: true
}
const compact = arrangeMontage(roll, [artwork('sign', 400, 250, 2)])
assert.equal(compact.sheets[0].height, 270)
assert.deepEqual(
  compact.sheets[0].placements.map(({ x, y, width, height }) => [x, y, width, height]),
  [
    [90, 10, 400, 250],
    [510, 10, 400, 250]
  ]
)
const splitRoll = arrangeMontage(roll, [
  { ...artwork('large', 980, 800), rotation: 0 },
  { ...artwork('small', 980, 250), rotation: 0 }
])
assert.deepEqual(
  splitRoll.sheets.map(({ height }) => height),
  [820, 270]
)

const mixed = arrangeMontage(custom, [
  artwork('large', 550, 560, 4),
  artwork('medium', 275, 240, 7),
  artwork('small', 70, 175, 6)
])
assert.equal(mixed.sheets.flatMap((sheet) => sheet.placements).length, 17)
assert.equal(mixed.unplaced.length, 0)
for (const { placements: sheet } of mixed.sheets) {
  for (const [index, a] of sheet.entries()) {
    assert.ok(a.x >= 5 && a.y >= 5 && a.x + a.width <= 1195 && a.y + a.height <= 1095)
    for (const b of sheet.slice(index + 1)) {
      assert.ok(
        a.x + a.width + custom.gapX <= b.x ||
          b.x + b.width + custom.gapX <= a.x ||
          a.y + a.height + custom.gapY <= b.y ||
          b.y + b.height + custom.gapY <= a.y
      )
    }
  }
}

assert.throws(() => arrangeMontage({ ...custom, customWidth: 5081 }, []), /5,080/)
assert.throws(() => arrangeMontage({ ...custom, gapX: -1 }, []), /spacing/)
assert.throws(() => arrangeMontage(custom, [artwork('copies', 80, 80, 0.5)]), /whole number/)
assert.throws(() => arrangeMontage(custom, [artwork('copies', 80, 80, 1001)]), /1,000/)
console.log('Montage layout checks passed')
