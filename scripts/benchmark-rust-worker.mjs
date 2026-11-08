import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const worker = join(
  root,
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const input = JSON.stringify({
  version: 1,
  request_id: 1,
  operation: 'rectangles_overlap',
  left: { x: 0, y: 0, width: 4, height: 3 },
  right: { x: 3, y: 1, width: 2, height: 2 }
})
const elapsed = []
for (let i = 0; i < 11; i += 1) {
  const start = performance.now()
  const result = spawnSync(worker, [], {
    input,
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 65536,
    windowsHide: true
  })
  const duration = performance.now() - start
  if (result.error) throw result.error
  assert.equal(result.status, 0)
  const response = JSON.parse(result.stdout)
  assert.equal(response.ok, true)
  assert.equal(response.overlaps, true)
  if (i) elapsed.push(duration)
}
elapsed.sort((a, b) => a - b)
console.log(
  JSON.stringify(
    {
      measurement: 'one-shot Rust worker including process startup and JSON',
      build: 'debug',
      runs: elapsed.length,
      medianMs: elapsed[Math.floor(elapsed.length / 2)],
      minMs: elapsed[0],
      maxMs: elapsed.at(-1),
      note: 'Synthetic rectangle only; not a full-app or release-mode benchmark.'
    },
    null,
    2
  )
)
