import { strict as assert } from 'node:assert'
import { svgPathToOperators } from 'pdf-lib/cjs/api/svgPath'
import { getPathBounds } from './pathBounds'
import {
  geometryOrReviewWarning,
  makeOffsetPath,
  paintStickerMaskStroke,
  shouldRemoveStickerBackground,
  traceMask
} from './stickerMaker'

// A closed contour also needs a tangent join between its last and first
// moves. Check the actual vector operators emitted for production.
function assertSmoothJoins(path: string, widthMm: number, heightMm: number) {
  const directions: { entry: number; exit: number }[] = []
  const angle = (a: number[], b: number[]) =>
    Math.atan2((b[1] - a[1]) * heightMm, (b[0] - a[0]) * widthMm)
  let start: number[] = []
  let current: number[] = []
  for (const op of svgPathToOperators(path)) {
    const tokens = op.toString().trim().split(/\s+/)
    const command = tokens.pop()
    const args = tokens.map(Number)
    if (command === 'm') {
      start = current = args
      continue
    }
    const end = command === 'h' ? start : args.slice(-2)
    const length = Math.hypot((end[0] - current[0]) * widthMm, (end[1] - current[1]) * heightMm)
    if (command === 'h' && length < 1e-6) continue
    assert.ok(length > 0.01, 'no microscopic moves between curves')
    directions.push({
      entry: angle(current, command === 'c' ? args : end),
      exit: angle(command === 'c' ? args.slice(2) : current, end)
    })
    current = end
  }
  assert.ok(directions.length >= 3)
  directions.forEach(({ exit }, index) => {
    const next = directions[(index + 1) % directions.length]
    assert.ok(Math.cos(next.entry - exit) > Math.cos(Math.PI / 180), 'under 1° at each join')
  })
}

const mask = new Uint8Array(100)
for (let y = 3; y < 7; y += 1) {
  for (let x = 3; x < 7; x += 1) mask[y * 10 + x] = 255
}

const traced = traceMask(mask, 10, 10, 128)
assert.equal(traced.length, 1)
assert.ok(traced[0].length >= 4)

const atZero = makeOffsetPath(mask, 10, 10, {
  offsetMm: 0,
  threshold: 128,
  smoothing: 1,
  widthMm: 10
})
const expanded = makeOffsetPath(mask, 10, 10, {
  offsetMm: 2,
  threshold: 128,
  smoothing: 1,
  widthMm: 10
})
assert.match(atZero.pathData, /Z$/)
assert.match(expanded.pathData, /Z$/)
assert.notEqual(atZero.pathData, expanded.pathData)
assert.ok(!/NaN|Infinity/.test(expanded.pathData))
const expandedBounds = getPathBounds(expanded.pathData)!
assert.ok(Math.abs(expandedBounds.x * 14 - 3) < 0.001, '2 mm offset grows left by 2 mm')
assert.ok(Math.abs(expandedBounds.height * 14 - 8) < 0.001)
assertSmoothJoins(expanded.pathData, 14, 14)
const diagonalSpeck = mask.slice()
diagonalSpeck[7 * 10 + 7] = 255
const clean = makeOffsetPath(diagonalSpeck, 10, 10, {
  offsetMm: 0,
  threshold: 128,
  smoothing: 1,
  widthMm: 10
})
assert.deepEqual(getPathBounds(clean.pathData), getPathBounds(atZero.pathData))
assert.equal(
  (clean.pathData.match(/ C /g) ?? []).length,
  4,
  'a diagonal speck adds no sharp mini-loop'
)
assertSmoothJoins(clean.pathData, 10, 10)

const withHole = mask.slice()
for (let y = 4; y < 6; y += 1) {
  for (let x = 4; x < 6; x += 1) withHole[y * 10 + x] = 0
}
const holeContour = makeOffsetPath(withHole, 10, 10, {
  offsetMm: 0,
  threshold: 128,
  smoothing: 1,
  widthMm: 10
})
assert.equal((holeContour.pathData.match(/ Z/g) ?? []).length, 1, 'internal holes do not cut')
assert.deepEqual(holeContour.warnings, [], 'internal holes are not separate stickers')

const twoObjects = new Uint8Array(100)
for (let y = 1; y < 5; y += 1) {
  for (let x = 1; x < 5; x += 1) twoObjects[y * 10 + x] = 255
  for (let x = 6; x < 10; x += 1) twoObjects[y * 10 + x] = 255
}
const separate = makeOffsetPath(twoObjects, 10, 10, {
  offsetMm: 0,
  threshold: 128,
  smoothing: 1,
  widthMm: 10
})
assert.equal((separate.pathData.match(/ Z/g) ?? []).length, 2)
assert.equal(separate.warnings.length, 1)
assert.equal(separate.requiresReview, true)
assert.equal(separate.splitRegions.length, 2, 'close foregrounds can be split without padding')
const merged = makeOffsetPath(twoObjects, 10, 10, {
  offsetMm: 1,
  threshold: 128,
  smoothing: 1,
  widthMm: 10
})
assert.equal((merged.pathData.match(/ Z/g) ?? []).length, 1)
assert.ok(merged.warnings.includes('The cut offset joins separate regions.'))
assert.deepEqual(
  merged.splitRegions,
  separate.splitRegions,
  'cut offset does not change split crops'
)

const circle = new Uint8Array(100 * 100)
for (let y = 0; y < 100; y += 1) {
  for (let x = 0; x < 100; x += 1) {
    if ((x - 50) ** 2 + (y - 50) ** 2 <= 35 ** 2) circle[y * 100 + x] = 255
  }
}
const smoothCircle = makeOffsetPath(circle, 100, 100, {
  offsetMm: 2,
  threshold: 128,
  smoothing: 1,
  widthMm: 80
})
assert.equal(smoothCircle.fittedCircle, true, 'a low-resolution disc gets a circular cut')
assert.equal((smoothCircle.pathData.match(/ A /g) ?? []).length, 4)
assert.doesNotMatch(smoothCircle.pathData, / L /)
assertSmoothJoins(smoothCircle.pathData, 84, 84)
const exactCircle = makeOffsetPath(
  circle,
  100,
  100,
  {
    offsetMm: 2,
    threshold: 128,
    smoothing: 1,
    widthMm: 80,
    shape: 'circle'
  },
  80.32
)
assert.equal(exactCircle.requiresReview, false)
assert.match(exactCircle.pathData, / A /)
const circularBounds = getPathBounds(exactCircle.pathData)!
assert.ok(Math.abs(circularBounds.width * 84 - circularBounds.height * 84.32) < 0.001)
const roundArtwork = new Uint8Array(400 * 400)
for (let y = 0; y < 400; y += 1) {
  for (let x = 0; x < 400; x += 1) {
    if ((x + 0.5 - 200) ** 2 + (y + 0.5 - 200) ** 2 <= 140 ** 2) roundArtwork[y * 400 + x] = 255
  }
}
const roundSettings = { offsetMm: 2, threshold: 128, smoothing: 1, widthMm: 40 }
const fitted = makeOffsetPath(roundArtwork, 400, 400, roundSettings)
assert.equal(fitted.fittedCircle, true)
assert.equal((fitted.pathData.match(/ A /g) ?? []).length, 4)
assert.doesNotMatch(fitted.pathData, / L /, 'round artwork uses curves instead of traced segments')
const fittedSize = getPathBounds(fitted.pathData)!
assert.ok(Math.abs(fittedSize.width - fittedSize.height) < 0.0001)
assert.ok(fittedSize.width * 44 >= 32, 'fitting retains the 28 mm artwork and 2 mm offset')
const tightDisc = Uint8Array.from({ length: 128 * 128 }, (_, i) =>
  Math.hypot((i % 128) - 63.5, Math.floor(i / 128) - 63.5) <= 64 ? 255 : 0
)
for (const offsetMm of [0, 2]) {
  const tight = makeOffsetPath(tightDisc, 128, 128, { ...roundSettings, offsetMm })
  assert.ok(tight.fittedCircle, 'a disc touching the crop stays a circle')
  const bounds = getPathBounds(tight.pathData)!
  assert.ok(Math.abs(bounds.width - 1) < 1e-6 && Math.abs(bounds.height - 1) < 1e-6)
}
const dented = roundArtwork.slice()
dented.fill(0, 200 * 400 + 337, 200 * 400 + 340)
assert.ok(makeOffsetPath(dented, 400, 400, roundSettings).fittedCircle, 'ignore a tiny edge dent')
const peeled = roundArtwork.slice()
for (let y = 235; y < 400; y += 1) {
  peeled.fill(0, y * 400, y * 400 + 175)
}
const organic = makeOffsetPath(peeled, 400, 400, roundSettings)
assert.equal(organic.fittedCircle, false, 'a visibly cropped edge stays traced')
assert.match(organic.pathData, / L /)
assert.match(organic.pathData, / C /)
assertSmoothJoins(organic.pathData, 44, 44)
const ovalMask = Uint8Array.from({ length: 220 * 180 }, (_, i) =>
  Math.hypot(((i % 220) - 109.5) / 77, (Math.floor(i / 220) - 89.5) / 50) <= 1 ? 255 : 0
)
for (const offsetMm of [0, 2]) {
  const oval = makeOffsetPath(ovalMask, 220, 180, { ...roundSettings, widthMm: 80, offsetMm }, 62)
  assert.equal(oval.fittedCircle, false)
  assert.match(oval.pathData, / C /)
  assert.ok((oval.pathData.match(/ [CL] /g) ?? []).length < 60)
  assertSmoothJoins(oval.pathData, 80 + 2 * offsetMm, 62 + 2 * offsetMm)
}
const clipped = makeOffsetPath(mask, 10, 10, {
  offsetMm: 0,
  threshold: 128,
  smoothing: 1,
  widthMm: 80,
  shape: 'oval'
})
assert.equal(clipped.requiresReview, true, 'a circle through a square corner requires review')
assert.ok(clipped.warnings.includes('The cut shape crosses the artwork.'))
const rounded = makeOffsetPath(mask, 10, 10, {
  offsetMm: 2,
  threshold: 128,
  smoothing: 1,
  widthMm: 80,
  shape: 'rounded-rectangle'
})
assert.ok(getPathBounds(rounded.pathData))
assert.equal(rounded.requiresReview, false)

// Repeated one-pixel dents should not send the knife back and forth, while a
// much deeper intentional notch remains in the contour.
const jagged = new Uint8Array(200 * 120)
for (let y = 20; y < 100; y += 1) {
  for (let x = 20; x < 180; x += 1) {
    if (y < 21 && x % 4 < 2) continue
    if (x >= 90 && x < 110 && y < 40) continue
    jagged[y * 200 + x] = 255
  }
}
const traceAt = (smoothing: number) =>
  makeOffsetPath(jagged, 200, 120, {
    offsetMm: 0,
    threshold: 128,
    smoothing,
    widthMm: 100
  }).pathData
const lowTrace = traceAt(0)
const highTrace = traceAt(3)
assert.ok(
  (highTrace.match(/ [LC] /g) ?? []).length < (lowTrace.match(/ [LC] /g) ?? []).length / 2,
  'high smoothing removes repeated small dents'
)
assert.match(highTrace, /0\.333333/, 'deep notch is retained')
assertSmoothJoins(highTrace, 100, 60)

const editable = new Uint8Array(100).fill(255)
paintStickerMaskStroke(editable, 10, 10, { x: 5, y: 5 }, { x: 5, y: 5 }, 4, 1, 'erase')
assert.equal(editable[5 * 10 + 5], 0)
assert.equal(editable[0], 255, 'brush leaves distant pixels unchanged')
paintStickerMaskStroke(editable, 10, 10, { x: 5, y: 5 }, { x: 5, y: 5 }, 4, 1, 'restore')
assert.equal(editable[5 * 10 + 5], 255)

const empty = geometryOrReviewWarning(new Uint8Array(100), 10, 10, {
  offsetMm: 2,
  threshold: 128,
  smoothing: 1,
  widthMm: 80
})
assert.equal(empty.pathData, '')
assert.match(empty.warnings[0], /Restore brush/)

const opaqueRgba = new Uint8ClampedArray([255, 128, 64, 255, 0, 0, 0, 255])
const transparentRgba = new Uint8ClampedArray([255, 128, 64, 255, 0, 0, 0, 0])
const softRgba = new Uint8ClampedArray([255, 128, 64, 128])
assert.equal(shouldRemoveStickerBackground(opaqueRgba, 'auto'), true, 'opaque photos use AI')
assert.equal(
  shouldRemoveStickerBackground(transparentRgba, 'auto'),
  false,
  'transparent artwork skips AI'
)
assert.equal(shouldRemoveStickerBackground(softRgba, 'auto'), false, 'partial opacity is preserved')
assert.equal(
  shouldRemoveStickerBackground(transparentRgba, 'remove'),
  true,
  'explicit AI overrides detection'
)
assert.equal(
  shouldRemoveStickerBackground(opaqueRgba, 'keep'),
  false,
  'keep original never needs AI'
)

for (const invalid of [
  { offsetMm: -1 },
  { offsetMm: NaN },
  { threshold: 0 },
  { threshold: 255 },
  { smoothing: Infinity },
  { smoothing: -1 },
  { widthMm: 0 }
]) {
  assert.throws(
    () =>
      makeOffsetPath(mask, 10, 10, {
        offsetMm: 2,
        threshold: 128,
        smoothing: 1,
        widthMm: 80,
        ...invalid
      }),
    /invalid/
  )
}
