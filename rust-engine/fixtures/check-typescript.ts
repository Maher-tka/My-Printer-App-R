import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { detectOverlaps } from '../../src/renderer/src/tools/cutter-montage/lib/nestingStrategies.js'
import {
  createPiecePresetFromSource,
  createPlacedPieceFromPreset
} from '../../src/renderer/src/tools/cutter-montage/lib/piecePresets.js'

const fixture = await readFile(
  join(dirname(fileURLToPath(import.meta.url)), 'rectangle-overlap.csv'),
  'utf8'
)
const lines = fixture.trim().split(/\r?\n/).slice(1)
const preset = createPiecePresetFromSource(
  {
    id: 'fixture',
    sourceKind: 'image',
    fileName: 'fixture.png',
    displayName: 'fixture',
    mimeType: 'image/png',
    bytes: new Uint8Array([137, 80, 78, 71]),
    previewUrl: 'blob:fixture',
    naturalWidthPx: 800,
    naturalHeightPx: 600
  },
  []
)
const base = createPlacedPieceFromPreset(preset, 0, 0)
for (const line of lines) {
  const [label, ...columns] = line.split(',')
  assert.equal(columns.length, 10, `Invalid fixture row ${label}`)
  const numbers = columns.slice(0, 8).map(Number)
  const bounds = (index: number) => ({
    xCm: numbers[index],
    yCm: numbers[index + 1],
    widthCm: numbers[index + 2],
    heightCm: numbers[index + 3]
  })
  const first = { ...base, id: 'first', productionBoundsCm: bounds(0) }
  const second = { ...base, id: 'second', productionBoundsCm: bounds(4) }
  assert.equal(detectOverlaps([first, second]).length > 0, columns[8] === 'true', label)
}
console.log(`TypeScript verified ${lines.length} rectangle-overlap cases.`)
