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
const pair = {
  left: { x: 0, y: 0, width: 4, height: 3 },
  right: { x: 3, y: 1, width: 2, height: 2 }
}
const request = JSON.stringify({
  version: 1,
  request_id: 1,
  operation: 'rectangles_overlap_batch',
  pairs: Array.from({ length: 64 }, () => pair)
})
assert(Buffer.byteLength(request) <= 8192)
const timings = []
for (let run = 0; run < 11; run += 1) {
  const start = performance.now()
  const child = spawnSync(worker, [], {
    input: request,
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 65536,
    windowsHide: true
  })
  const elapsed = performance.now() - start
  if (child.error) throw child.error
  assert.equal(child.status, 0)
  const response = JSON.parse(child.stdout)
  assert.equal(response.ok, true)
  assert.equal(response.results.length, 64)
  assert(response.results.every((result) => result.ok === true && result.overlaps === true))
  if (run) timings.push(elapsed)
}
timings.sort((a, b) => a - b)
console.log(
  JSON.stringify(
    {
      measurement: '64 rectangle pairs in one Rust worker process, including startup and JSON',
      build: 'debug',
      runs: timings.length,
      medianMs: timings[5],
      minMs: timings[0],
      maxMs: timings.at(-1),
      note: 'Synthetic rectangle only; no app integration or full-app performance claim.'
    },
    null,
    2
  )
)
