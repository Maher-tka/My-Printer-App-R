import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeRustLayout,
  runRustContourTrace,
  runRustCreepTotal,
  runRustIdRectification,
  runRustLayout,
  runRustRotationBounds,
  runRustSheetCreep
} from '../src/renderer/src/rust-layout/engine'
import {
  makeOffsetPath,
  traceMask
} from '../src/renderer/src/tools/cutter-montage/lib/stickerMaker'
import { offsetCutContours } from '../src/renderer/src/tools/cutter-montage/lib/contourOffset'
import {
  DEFAULT_PNG_WHITE_CONTOUR,
  makePngWhiteContourGeometry
} from '../src/renderer/src/tools/cutter-montage/lib/pngWhiteContour'
import { getCardLayout } from '../src/renderer/src/tools/card-montage/lib/layout'
import { DEFAULT_CARD_SETTINGS } from '../src/renderer/src/tools/card-montage/types'
import { DEFAULT_CUTTER_SHEET } from '../src/renderer/src/tools/cutter-montage/lib/cutterLayout'
import {
  autoArrangePieces,
  getPieceCapacityForTargetLength,
  relocatePlacedPiecesNearest
} from '../src/renderer/src/tools/cutter-montage/lib/nesting'
import {
  createPiecePresetFromSource,
  createPlacedPieceFromPreset
} from '../src/renderer/src/tools/cutter-montage/lib/piecePresets'
import {
  calculateCoverDimensions,
  DEFAULT_A4_COVER_SETUP
} from '../src/renderer/src/tools/hardcover-cover/lib/coverCalculations'
import {
  createDefaultSequentialProject,
  getNumberSlots,
  getSequentialLayout
} from '../src/renderer/src/tools/sequential-number/lib/layout'
import { generateBookletSheets } from '../src/renderer/src/tools/booklet-montage/lib/bookletImposition'
import {
  calculateTotalCreep,
  DEFAULT_CREEP_SETTINGS,
  getSlotCreepTranslationMm
} from '../src/renderer/src/tools/booklet-montage/lib/creepCompensation'
import { parsePageGroups } from '../src/renderer/src/tools/pdf-tools/model'
import { fullIdCrop, type IdCrop } from '../src/shared/fast-print-id'
import { idCardProjection, rectifyIdPixels } from '../src/shared/id-card-perspective'

const pieces = [
  [1200, 410, 19],
  [360, 960, 17],
  [600, 600, 32],
  [180, 450, 120]
].map(([naturalWidthPx, naturalHeightPx, quantity], index) => ({
  ...createPiecePresetFromSource(
    {
      id: `source-${index}`,
      sourceKind: 'image',
      fileName: `fixture-${index}.png`,
      displayName: `Fixture ${index}`,
      mimeType: 'image/png',
      bytes: new Uint8Array(),
      previewUrl: '',
      naturalWidthPx,
      naturalHeightPx
    },
    []
  ),
  quantity
}))
const settings = {
  ...DEFAULT_CUTTER_SHEET,
  widthCm: 28.5,
  heightCm: 35,
  safeMarginCm: 0.55,
  spacingMm: 2.7,
  allowRotation: true
}
const retained = {
  ...createPlacedPieceFromPreset(pieces[1], 6.4, 7.1, 90),
  locked: true,
  sheetIndex: 1
}
const displaced = [
  createPlacedPieceFromPreset(pieces[2], -0.7, 11.3),
  createPlacedPieceFromPreset(pieces[3], 22, 33)
]
const sequential = createDefaultSequentialProject().settings
const width = 40,
  height = 24
const contourMask = Uint8Array.from({ length: width * height }, (_, index) => {
  const x = index % width,
    y = Math.floor(index / width)
  const ring = x >= 2 && x < 20 && y >= 3 && y < 19 && !(x > 6 && x < 13 && y > 6 && y < 14)
  const island = x >= 27 && x < 36 && y >= 8 && y < 19
  return ring || island ? 255 : 0
})

const axisPaths = [
  [
    { X: 0, Y: 0 },
    { X: 100, Y: 0 },
    { X: 100, Y: 60 },
    { X: 0, Y: 60 }
  ],
  [
    { X: 25, Y: 15 },
    { X: 25, Y: 45 },
    { X: 75, Y: 45 },
    { X: 75, Y: 15 }
  ],
  [
    { X: 110, Y: 0 },
    { X: 160, Y: 0 },
    { X: 160, Y: 40 },
    { X: 110, Y: 40 }
  ]
]

function snapshot() {
  return {
    // Coordinates serialize identically when the legacy engine uses negative zero.
    roundOffsets: JSON.stringify(
      [0, 0.3, 2.7, 7.25, 20, 250.125].flatMap((delta) =>
        [0.25, 20].map((tolerance) => [
          offsetCutContours(axisPaths, delta, tolerance),
          offsetCutContours(
            axisPaths.map((path) => [...path].reverse()),
            delta,
            tolerance
          )
        ])
      )
    ),
    contours: [
      contourMask,
      new Uint8Array(width * height),
      Uint8Array.from({ length: width * height }, (_, i) => ((i * 73) ^ (i >> 3)) % 256)
    ].flatMap((mask) =>
      [35, 128, 172.5].map((threshold) => traceMask(mask, width, height, threshold))
    ),
    contourProofs: [
      makeOffsetPath(contourMask, width, height, {
        offsetMm: 3.2,
        widthMm: 80,
        threshold: 128,
        smoothing: 1.4
      }),
      makePngWhiteContourGeometry(contourMask, width, height, 48, 4, DEFAULT_PNG_WHITE_CONTOUR)
    ],
    creep: (['measured', 'automatic', 'manual'] as const).flatMap((mode) => {
      const creep = {
        ...DEFAULT_CREEP_SETTINGS,
        mode,
        enabled: true,
        measuredTotalCreepMm: 2.7,
        manualTotalCreepMm: 1.9,
        paperCaliperMm: 0.13,
        calibrationMultiplier: 1.17
      }
      return [1, 7, 128].map((physicalSheetCount) => [
        calculateTotalCreep(creep, physicalSheetCount),
        getSlotCreepTranslationMm({ physicalSheetCount, physicalSheetIndex: 3 }, 'left', creep),
        getSlotCreepTranslationMm({ physicalSheetCount, physicalSheetIndex: 3 }, 'right', creep)
      ])
    }),
    cutters: (['largest-first', 'smallest-first', 'piece-name', 'quantity'] as const).flatMap(
      (sortStrategy) =>
        [false, true].map((snapToGrid) => {
          const layout = autoArrangePieces(
            pieces,
            { ...settings, sortStrategy, snapToGrid, gridStepCm: 0.25 },
            [retained]
          )
          return {
            ...layout,
            placedPieces: layout.placedPieces.map(({ id, ...item }) => item)
          }
        })
    ),
    capacities: pieces.map((piece) => getPieceCapacityForTargetLength(piece, settings, 34.25)),
    relocation: [false, true].map((snapToGrid) =>
      relocatePlacedPiecesNearest(displaced, [retained], {
        ...settings,
        snapToGrid,
        gridStepCm: 0.25
      })
    ),
    booklets: [4, 8, 32, 512].flatMap((count) =>
      (['ltr', 'rtl'] as const).map((direction) =>
        generateBookletSheets(
          Array.from({ length: count }, (_, i) => `page-${i}`),
          direction
        )
      )
    ),
    pdfPages: ['', ' 2, 1-2, 5 ', '\ufeff002,\u00a03-7, 000000000000000000000000000000001'].map(
      (ranges) => parsePageGroups(ranges, 10)
    ),
    cards: (['auto', 'zero', 'spaced'] as const).flatMap((mode) =>
      (['front', 'back'] as const).map((side) =>
        getCardLayout(
          {
            ...DEFAULT_CARD_SETTINGS,
            mode,
            orientation: 'landscape',
            widthMm: 49.2,
            heightMm: 81.1,
            horizontalGapMm: 2.1,
            verticalGapMm: 0.9,
            marginMm: 4.3,
            cutMarks: true,
            cardOutline: true
          },
          side
        )
      )
    ),
    covers: (['ltr', 'rtl'] as const).flatMap((bookDirection) =>
      [false, true].map((centerOnSheet) =>
        calculateCoverDimensions({
          ...DEFAULT_A4_COVER_SETUP,
          bookDirection,
          centerOnSheet,
          leftBandWidthMm: 6.25,
          rightBandWidthMm: 7.7,
          spineWidthMm: 10.3
        })
      )
    ),
    numbers: (['sheet', 'stack'] as const).flatMap((order) =>
      (['long-edge', 'short-edge'] as const).map((duplexFlip) => {
        const input = {
          ...sequential,
          quantity: 73,
          order,
          duplexFlip,
          backMode: 'blank' as const,
          prefix: 'É-',
          startNumber: 9,
          increment: 2,
          digits: 5
        }
        const layout = getSequentialLayout(input)
        return {
          layout,
          first: getNumberSlots(input, 0),
          last: getNumberSlots(input, layout.sheetCount - 1, 'back')
        }
      })
    )
  }
}

const expected = snapshot()
assert.equal(runRustLayout('gridCounts', {}), undefined, 'Reference runs with no Rust engine')
const wasm = await readFile(
  'tmp/cargo-target/wasm32-unknown-unknown/release/printer_app_r_geometry.wasm'
)
assert.equal(await initializeRustLayout(async () => wasm), true)
const trapezoid: IdCrop = [
  { x: 0.12, y: 0.23 },
  { x: 0.87, y: 0.05 },
  { x: 0.98, y: 0.79 },
  { x: 0.08, y: 0.94 }
]
assert.deepEqual(
  runRustIdRectification(
    Uint8ClampedArray.of(0, 1, 2, 255, 1, 2, 3, 255),
    2,
    1,
    idCardProjection(fullIdCrop()),
    1,
    1
  ),
  Uint8ClampedArray.of(0, 2, 2, 255)
)
for (const [sourceWidth, sourceHeight, outputWidth, outputHeight, crop] of [
  [1, 1, 7, 5, fullIdCrop()],
  [2, 1, 1, 1, fullIdCrop()],
  [13, 17, 31, 19, trapezoid],
  [2200, 1350, 1063, 661, trapezoid],
  [2, 1, 1, 1, fullIdCrop()]
] as const) {
  const pixels = Uint8ClampedArray.from({ length: sourceWidth * sourceHeight * 4 }, (_, index) =>
    index % 4 === 3 && sourceHeight === 1 ? 255 : (index * 73 + (index >>> 4)) % 256
  )
  const actual = runRustIdRectification(
    pixels,
    sourceWidth,
    sourceHeight,
    idCardProjection(crop),
    outputWidth,
    outputHeight
  )
  assert.deepEqual(
    actual,
    rectifyIdPixels(pixels, sourceWidth, sourceHeight, crop, outputWidth, outputHeight)
  )
}
assert.equal(
  runRustIdRectification(new Uint8ClampedArray(4), 1, 1, idCardProjection(fullIdCrop()), 0, 1),
  undefined
)
assert.equal(
  runRustIdRectification(new Uint8ClampedArray(4), 1, 1, [1, 0, 0, 0, 1, 0, -2, 0], 1, 1),
  undefined
)
assert.deepEqual(runRustRotationBounds(10, 8, 4, 6, 0, 1), {
  left: 7,
  top: 6,
  right: 13,
  bottom: 10
})
const steps = 3.14159265358979 / Math.acos(1 - 0.25 / 7.25)
const angle = 6.28318530717959 / steps
assert.ok(
  Array.isArray(
    runRustLayout('roundOffsets', {
      paths: axisPaths,
      delta: 7.25,
      sine: Math.sin(angle),
      cosine: Math.cos(angle),
      stepsPerRad: steps / 6.28318530717959
    })
  ),
  'The Rust round-offset kernel participates on representative positive offsets'
)
assert.deepEqual(runRustContourTrace(contourMask, width, height, 128), expected.contours[1])
assert.equal(runRustCreepTotal(1, 5, 0, 0, 0.5, 1), 2)
assert.equal(runRustSheetCreep(1, 3, 2), 1)
const grid = {
  sheetWidthMm: 210,
  sheetHeightMm: 297,
  widthMm: 88,
  heightMm: 56,
  marginMm: 5,
  gapXMm: 10,
  gapYMm: 1,
  epsilon: 1e-7
}
assert.deepEqual(runRustLayout('gridCounts', grid), { columns: 2, rows: 5 })
assert.equal((runRustLayout('cardGrid', grid) as { slots: unknown[] }).slots.length, 10)
assert.equal(
  runRustLayout('cutterCapacity', {
    safeArea: { xCm: 0, yCm: 0, widthCm: 10, heightCm: 8 },
    spacingCm: 0,
    gridStep: 0,
    retained: [],
    singleSheet: true,
    runs: [
      {
        options: [{ rotation: 0, footprint: { xCm: 0, yCm: 0, widthCm: 5, heightCm: 4 } }],
        copies: 100
      }
    ]
  }),
  4
)
assert.equal(
  runRustLayout('coverGeometry', {
    ...DEFAULT_A4_COVER_SETUP,
    safeInset: 3,
    centered: true,
    rtl: false
  }) !== undefined,
  true
)
assert.deepEqual(runRustLayout('bookletPositions', { count: 8, rtl: true }), [
  [1, 8, 7, 2],
  [3, 6, 5, 4]
])
assert.deepEqual(runRustLayout('pdfPages', { ranges: '5, 2-3, 5', count: 5 }), [[4], [1, 2], [4]])
assert.equal(runRustLayout('pdfPages', { ranges: '2-1', count: 5 }), undefined)
const received = snapshot()
assert.deepEqual(received, expected)

// Run the existing geometry regressions with the packaged backend active too.
await import('../src/renderer/src/tools/cutter-montage/lib/nesting.test')
await import('../src/renderer/src/tools/cutter-montage/lib/overlapPerformance.test')
await import('../src/renderer/src/tools/cutter-montage/lib/cutlineGenerator.test')
await import('../src/renderer/src/tools/cutter-montage/lib/repairPlacements.test')
await import('../src/renderer/src/tools/cutter-montage/lib/stickerMaker.test')
await import('../src/renderer/src/tools/cutter-montage/lib/pngWhiteContour.test')
await import('../src/renderer/src/tools/card-montage/lib/layout.test')
await import('../src/renderer/src/tools/hardcover-cover/lib/coverCalculations.test')
await import('../src/renderer/src/tools/sequential-number/lib/layout.test')
await import('../src/renderer/src/tools/booklet-montage/lib/bookletImposition.test')
await import('../src/renderer/src/tools/booklet-montage/lib/creepCompensation.test')
await import('../src/renderer/src/tools/pdf-tools/pdfOperations.test')
console.log(
  'Rust WASM and TypeScript match on ID pixels, contours, Cutter, Card, Hardcover, Sequential, Booklet and PDF split fixtures.'
)
