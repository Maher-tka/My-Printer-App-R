import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { DEFAULT_CUTTER_SHEET } from '../src/renderer/src/tools/cutter-montage/lib/cutterLayout.js'
import { autoArrangePieces } from '../src/renderer/src/tools/cutter-montage/lib/nesting.js'
import {
  detectOutOfBounds,
  detectOverlaps
} from '../src/renderer/src/tools/cutter-montage/lib/nestingStrategies.js'
import { createPiecePresetFromSource } from '../src/renderer/src/tools/cutter-montage/lib/piecePresets.js'
import type { PieceSourceFile } from '../src/renderer/src/tools/cutter-montage/types.js'

const source: PieceSourceFile = {
  id: 'benchmark-source',
  sourceKind: 'image',
  fileName: 'sample.png',
  displayName: 'sample',
  mimeType: 'image/png',
  bytes: new Uint8Array([137, 80, 78, 71]),
  previewUrl: 'blob:benchmark',
  naturalWidthPx: 800,
  naturalHeightPx: 600
}
const settings = { ...DEFAULT_CUTTER_SHEET, heightCm: 150 }
const runs = 5
const expectedLayouts: Record<number, string> = {
  20: '7c78c1ef2ead780f82a629e7ea73a9546e1b60f703b294d169849aac1af148b6',
  80: '7e7846eb0077cfa537f8b058e6c44deacd603328c5ee50097dcae60839846cd0',
  200: 'f45d780bb1101b356a8cdcbc3d171fc3545c701d3e130d0fc60b11e53a237a80'
}
const round = (x: number): number => Math.round(x * 1e6) / 1e6
const results = []
for (const quantity of [20, 80, 200]) {
  const preset = { ...createPiecePresetFromSource(source, []), quantity }
  const durations: number[] = []
  let expectedFingerprint = ''
  let sheets = 0
  for (let run = 0; run < runs + 1; run += 1) {
    const start = performance.now()
    const result = autoArrangePieces([preset], settings)
    const elapsed = performance.now() - start
    assert.equal(result.placedCount, quantity)
    assert.equal(detectOverlaps(result.placedPieces).length, 0)
    assert.equal(detectOutOfBounds(result.placedPieces, settings).length, 0)
    const geometry = result.placedPieces.map((piece) => {
      const bounds = piece.productionBoundsCm
      assert(bounds)
      return [
        piece.sheetIndex ?? 0,
        round(bounds.xCm),
        round(bounds.yCm),
        round(bounds.widthCm),
        round(bounds.heightCm),
        round(piece.rotation)
      ]
    })
    const fingerprint = createHash('sha256').update(JSON.stringify(geometry)).digest('hex')
    if (run === 0) expectedFingerprint = fingerprint
    else {
      assert.equal(
        fingerprint,
        expectedFingerprint,
        'The same fixture must produce the same layout'
      )
      durations.push(elapsed)
    }
    sheets = result.sheetCount
  }
  durations.sort((a, b) => a - b)
  assert.equal(expectedFingerprint, expectedLayouts[quantity], 'Baseline geometry changed')
  results.push({
    quantity,
    sheets,
    medianMs: round(durations[Math.floor(runs / 2)]),
    minMs: round(durations[0]),
    maxMs: round(durations[runs - 1]),
    geometrySha256: expectedFingerprint
  })
}
console.log(
  JSON.stringify(
    {
      fixture: 'synthetic-800x600-v1',
      note: 'One rectangular design; warm run excluded. No real artwork or printer.',
      runs,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      results
    },
    null,
    2
  )
)
