import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { checkCreepShadow } from './booklet-creep-shadow.js'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const request = {
  sheetCount: 3,
  enabled: true,
  mode: 'manual' as const,
  measuredTotalMm: 0,
  paperCaliperMm: 0,
  calibrationMultiplier: 1,
  manualTotalMm: 2,
  referenceTotalMm: 2,
  referenceShiftsMm: [
    [0, 0],
    [1, -1],
    [2, -2]
  ]
}
assert.deepEqual(await checkCreepShadow(request, worker), { status: 'matched' })
assert.equal(
  (await checkCreepShadow({ ...request, referenceTotalMm: 3 }, worker)).status,
  'fallback'
)
assert.equal(
  (await checkCreepShadow({ ...request, referenceShiftsMm: [[0, 0]] }, worker)).status,
  'invalid'
)
assert.equal((await checkCreepShadow({ ...request, sheetCount: 129 }, worker)).status, 'invalid')
assert.equal(
  (await checkCreepShadow(request, resolve('tmp', 'missing-worker.exe'))).status,
  'fallback'
)
console.log(
  'Creep shadow matches, detects mismatches and safely handles invalid input or missing worker.'
)
