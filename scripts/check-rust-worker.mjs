import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const worker = join(
  root,
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const fixture = await readFile(
  join(root, 'rust-engine', 'fixtures', 'rectangle-overlap.csv'),
  'utf8'
)
let compared = 0
let rejectedInvalid = 0
let skippedNonJson = 0
for (const line of fixture.trim().split(/\r?\n/).slice(1)) {
  const [name, ...fields] = line.split(',')
  const numbers = fields.slice(0, 8).map(Number)
  if (numbers.some((number) => !Number.isFinite(number))) {
    skippedNonJson += 1
    continue
  }
  const [x, y, width, height, rx, ry, rw, rh] = numbers
  const request = {
    version: 1,
    request_id: 1,
    operation: 'rectangles_overlap',
    left: { x, y, width, height },
    right: { x: rx, y: ry, width: rw, height: rh }
  }
  const child = spawnSync(worker, [], {
    input: JSON.stringify(request),
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 65536,
    windowsHide: true
  })
  if (child.error) throw child.error
  assert.equal(child.status, 0, `${name}: worker exited unexpectedly`)
  const response = JSON.parse(child.stdout)
  assert.equal(response.version, 1)
  assert.equal(response.request_id, 1)
  const typescriptCollision = fields[8]
  const rustExpected = fields[9]
  if (rustExpected === 'none') {
    assert.equal(response.ok, false, `${name}: invalid geometry must be rejected`)
    assert.equal(response.error, 'invalid_geometry')
    rejectedInvalid += 1
  } else {
    assert.equal(response.ok, true, `${name}: worker should succeed`)
    assert.equal(response.overlaps, rustExpected === 'true', `${name}: fixture mismatch`)
    assert.equal(response.overlaps, typescriptCollision === 'true', `${name}: TypeScript mismatch`)
    compared += 1
  }
}
console.log(
  `Rust worker comparison passed: ${compared} matching cases; ${rejectedInvalid} invalid cases rejected; ${skippedNonJson} non-JSON case skipped.`
)
