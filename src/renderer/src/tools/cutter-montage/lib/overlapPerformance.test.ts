import assert from 'node:assert/strict'
import { createPiecePresetFromSource, createPlacedPieceFromPreset } from './piecePresets'
import { detectOverlaps } from './nestingStrategies'
import type { PieceSourceFile } from '../types'

const source: PieceSourceFile = {
  id: 'source',
  sourceKind: 'image',
  fileName: 'test.png',
  displayName: 'test',
  mimeType: 'image/png',
  bytes: new Uint8Array([137, 80, 78, 71]),
  previewUrl: 'blob:test',
  naturalWidthPx: 100,
  naturalHeightPx: 100
}
const preset = createPiecePresetFromSource(source, [])
const pieces = Array.from({ length: 200 }, (_, i) => ({
  ...createPlacedPieceFromPreset(preset, ((i * 17) % 41) * 1.25, ((i * 13) % 37) * 1.25, 0),
  id: String(i),
  sheetIndex: i % 4
}))
// Independent direct pair enumeration verifies ordering, sheet isolation and geometry.
const expected: Array<[string, string]> = []
for (let i = 0; i < pieces.length; i++) {
  for (let j = i + 1; j < pieces.length; j++) {
    const a = pieces[i],
      b = pieces[j]
    if (
      a.sheetIndex === b.sheetIndex &&
      a.xCm < b.xCm + b.widthCm &&
      a.xCm + a.widthCm > b.xCm &&
      a.yCm < b.yCm + b.heightCm &&
      a.yCm + a.heightCm > b.yCm
    )
      expected.push([a.id, b.id])
  }
}
assert.deepEqual(detectOverlaps(pieces), expected)
const invalid = { ...pieces[0], id: 'invalid', sheetIndex: NaN }
const badBounds = {
  ...pieces[1],
  id: 'bad',
  productionBoundsCm: { xCm: NaN, yCm: 0, widthCm: 1, heightCm: 1 }
}
const separate = { ...pieces[2], id: 'separate', sheetIndex: 9 }
assert.deepEqual(detectOverlaps([invalid, badBounds, separate]), [
  ['invalid', 'bad'],
  ['invalid', 'separate']
])
console.log('Cutter overlap detection preserves geometry, pair order and invalid-input handling.')
