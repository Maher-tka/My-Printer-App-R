import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { checkRustCutterOverlaps } from '../src/main/cutter-overlap-bridge'
import { DEFAULT_CUTTER_SHEET } from '../src/renderer/src/tools/cutter-montage/lib/cutterLayout'
import { detectOverlaps } from '../src/renderer/src/tools/cutter-montage/lib/nestingStrategies'
import { runCutterPreflight } from '../src/renderer/src/tools/cutter-montage/lib/preflight'
import { checkCutterExportPreflight } from '../src/renderer/src/tools/cutter-montage/lib/rustCutterPreflight'
import {
  createPiecePresetFromSource,
  createPlacedPieceFromPreset
} from '../src/renderer/src/tools/cutter-montage/lib/piecePresets'
import type { CutterProject, PieceSourceFile } from '../src/renderer/src/tools/cutter-montage/types'

// Offline comparison only: production cutter and physical output remain unchanged.
const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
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
const pieces = Array.from({ length: 64 }, (_, i) => ({
  ...createPlacedPieceFromPreset(preset, ((i * 17) % 19) * 1.25, ((i * 13) % 23) * 1.25, 0),
  id: String(i),
  sheetIndex: i % 3
}))
// The bridge to a real layout must fully validate transforms before mapping bounds.
const mapped = pieces.map((piece) => ({
  sheet: piece.sheetIndex,
  bounds: {
    x: piece.xCm,
    y: piece.yCm,
    width: piece.widthCm,
    height: piece.heightCm
  }
}))
const call = (value: unknown) => {
  const child = spawnSync(worker, [], {
    input: JSON.stringify(value),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000
  })
  assert.equal(child.status, 0, child.error?.message ?? child.stderr)
  return JSON.parse(child.stdout)
}
const request = { version: 1, request_id: 9, operation: 'cutter_overlaps', pieces: mapped }
const result = call(request)
assert.equal(result.ok, true)
assert.deepEqual(
  result.pairs.map(([a, b]: [number, number]) => [pieces[a].id, pieces[b].id]),
  detectOverlaps(pieces)
)
const invalidPieces = [
  { ...pieces[0], id: 'bad-sheet', sheetIndex: NaN },
  {
    ...pieces[1],
    id: 'bad-bounds',
    productionBoundsCm: { xCm: NaN, yCm: 0, widthCm: 1, heightCm: 1 }
  },
  { ...pieces[2], id: 'separate', sheetIndex: 9 }
]
const invalidResult = call({
  ...request,
  pieces: [
    { sheet: null, bounds: null },
    { sheet: invalidPieces[1].sheetIndex, bounds: null },
    {
      sheet: 9,
      bounds: {
        x: invalidPieces[2].xCm,
        y: invalidPieces[2].yCm,
        width: invalidPieces[2].widthCm,
        height: invalidPieces[2].heightCm
      }
    }
  ]
})
assert.deepEqual(
  invalidResult.pairs.map(([a, b]: [number, number]) => [invalidPieces[a].id, invalidPieces[b].id]),
  detectOverlaps(invalidPieces)
)
assert.equal(call({ ...request, pieces: Array(65).fill(mapped[0]) }).ok, false)
assert.equal(call({ ...request, extra: true }).ok, false)
assert.equal(call({ ...request, pieces: [{ sheet: 0 }] }).ok, false)
assert.equal(call({ ...request, pieces: [{ bounds: null }] }).ok, false)
const project: CutterProject = {
  sheet: DEFAULT_CUTTER_SHEET,
  sources: [source],
  pieces: [preset],
  placedPieces: [
    { ...createPlacedPieceFromPreset(preset, 5, 5, 0), id: 'left' },
    { ...createPlacedPieceFromPreset(preset, 5.5, 5.5, 90), id: 'rotated' },
    { ...createPlacedPieceFromPreset(preset, 5, 5, 0), id: 'other-sheet', sheetIndex: 1 }
  ],
  layers: { artwork: true, cutlines: true },
  exportSettings: {
    mode: 'print-only',
    strokeName: 'CutContour',
    includeArtwork: true,
    includeCutlines: false
  }
}
const baseline = runCutterPreflight(project)
assert.deepEqual(baseline.overlapIds, ['left', 'rotated'])
const checked = await checkCutterExportPreflight(project, baseline, (request) =>
  checkRustCutterOverlaps(request, worker)
)
assert.notEqual(checked, baseline, 'the worker must participate in export preflight')
assert.deepEqual(checked, baseline)
assert.equal(
  await checkCutterExportPreflight(project, baseline, () => Promise.resolve({ pairs: [[0, 2]] })),
  baseline
)
assert.equal(
  await checkCutterExportPreflight(project, baseline, (request) =>
    checkRustCutterOverlaps(request, resolve('tmp/missing-worker.exe'))
  ),
  baseline
)
console.log(
  'Rust cutter overlap and export preflight parity passed, including rotation, sheets and fallback.'
)
