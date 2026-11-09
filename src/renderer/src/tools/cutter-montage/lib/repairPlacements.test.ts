import assert from 'node:assert/strict'
import { DEFAULT_CUTTER_SHEET } from './cutterLayout'
import { createPiecePresetFromSource, createPlacedPieceFromPreset } from './piecePresets'
import { runCutterPreflight } from './preflight'
import { canRepairPlacements, repairPlacements } from './repairPlacements'
import type { CutterProject, PieceSourceFile } from '../types'

const source: PieceSourceFile = {
  id: 'repair-source',
  sourceKind: 'image',
  fileName: 'repair.png',
  displayName: 'Repair',
  mimeType: 'image/png',
  bytes: new Uint8Array([1]),
  previewUrl: '',
  naturalWidthPx: 600,
  naturalHeightPx: 600
}
const preset = createPiecePresetFromSource(source, [])
const fixed = { ...createPlacedPieceFromPreset(preset, 10, 10), id: 'locked', locked: true }
const overlapping = { ...createPlacedPieceFromPreset(preset, 11, 10), id: 'overlap' }
const outside = { ...createPlacedPieceFromPreset(preset, 48, 15), id: 'outside', sheetIndex: 1 }
const unrelated = { ...createPlacedPieceFromPreset(preset, 8, 8), id: 'unrelated', sheetIndex: 2 }
const project: CutterProject = {
  sources: [source],
  pieces: [preset],
  placedPieces: [fixed, overlapping, outside, unrelated],
  sheet: { ...DEFAULT_CUTTER_SHEET, widthCm: 40, heightCm: 30, safeMarginCm: 0.5, spacingMm: 3 },
  layers: { artwork: true, cutlines: true },
  exportSettings: {
    mode: 'print-only',
    strokeName: 'CutContour',
    includeArtwork: true,
    includeCutlines: false,
    includeRegistrationMarks: false
  }
}
const report = runCutterPreflight(project)
assert.deepEqual(report.overlapIds, [fixed.id, overlapping.id])
assert.deepEqual(report.outOfBoundsIds, [outside.id])
assert.equal(canRepairPlacements(project.placedPieces, report), true)
const repair = repairPlacements(project, report)
assert.ok('placements' in repair, 'the affected unlocked pieces can be moved into free space')
assert.equal(repair.movedCount, 2)
assert.equal(repair.placements[0], fixed)
assert.equal(repair.placements[3], unrelated)
assert.deepEqual(
  repair.placements.map(({ id, sheetIndex, rotation }) => ({ id, sheetIndex, rotation })),
  project.placedPieces.map(({ id, sheetIndex, rotation }) => ({ id, sheetIndex, rotation }))
)
assert.equal(runCutterPreflight({ ...project, placedPieces: repair.placements }).canExport, true)
assert.equal(project.placedPieces[1], overlapping, 'planning a repair never mutates the original')

const locked = {
  ...project,
  placedPieces: project.placedPieces.map((piece) => ({ ...piece, locked: true }))
}
const lockedReport = runCutterPreflight(locked)
assert.equal(canRepairPlacements(locked.placedPieces, lockedReport), false)
assert.ok('error' in repairPlacements(locked, lockedReport))

const invalid = {
  ...project,
  placedPieces: [...project.placedPieces, { ...unrelated, id: 'invalid', xCm: NaN }]
}
assert.ok('error' in repairPlacements(invalid, runCutterPreflight(invalid)))
console.log(
  'Cutter placement repair fixes overlaps and bounds while preserving locked copies, IDs, and sheets.'
)
