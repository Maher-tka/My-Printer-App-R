import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { detectOverlaps } from '../src/renderer/src/tools/cutter-montage/lib/nestingStrategies'
import {
  createPiecePresetFromSource,
  createPlacedPieceFromPreset
} from '../src/renderer/src/tools/cutter-montage/lib/piecePresets'
import type { PieceSourceFile } from '../src/renderer/src/tools/cutter-montage/types'

const source: PieceSourceFile = {
  id: 'fixture',
  sourceKind: 'image',
  fileName: 'fixture.png',
  displayName: 'fixture',
  mimeType: 'image/png',
  bytes: new Uint8Array([137, 80, 78, 71]),
  previewUrl: 'blob:fixture',
  naturalWidthPx: 100,
  naturalHeightPx: 100
}
const preset = createPiecePresetFromSource(source, [])
const pieces = Array.from({ length: 1500 }, (_, i) => ({
  ...createPlacedPieceFromPreset(preset, (i % 50) * 10, Math.floor(i / 50) * 10, 0),
  id: `fixture-${i}`,
  sheetIndex: Math.floor(i / 500)
}))
const runs: number[] = []
for (let i = 0; i < 6; i++) {
  const start = performance.now()
  assert.equal(detectOverlaps(pieces).length, 0)
  const elapsed = performance.now() - start
  if (i > 0) runs.push(elapsed)
}
runs.sort((a, b) => a - b)
console.log(
  JSON.stringify({
    fixture: 'synthetic-1500-nonoverlapping-three-sheets',
    medianMs: runs[2],
    runsMs: runs
  })
)
