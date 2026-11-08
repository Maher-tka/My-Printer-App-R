import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRustGeometryBatchBridge, type GeometryPair } from './rust-geometry-batch-bridge.js'

const left = { x: 0, y: 0, width: 4, height: 3 }
const pairs: GeometryPair[] = [
  { left, right: { x: 3, y: 1, width: 2, height: 2 } },
  { left, right: { x: 4, y: 0, width: 2, height: 2 } }
]
const path = resolve('tmp', 'fake-batch-worker')
const config = { enabled: true, workerPath: path, timeoutMs: 50 }
function fake(mode: string) {
  let killed = false
  let request = ''
  const child = new EventEmitter() as ChildProcessWithoutNullStreams
  const stdin = new PassThrough(),
    stdout = new PassThrough(),
    stderr = new PassThrough()
  Object.assign(child, {
    stdin,
    stdout,
    stderr,
    kill: () => {
      killed = true
      return true
    }
  })
  stdin.on('data', (chunk: Buffer) => {
    request += chunk.toString('utf8')
  })
  stdin.on('finish', () => {
    if (mode === 'hang') return
    process.nextTick(() => {
      if (mode === 'large') stdout.write(Buffer.alloc(8193, 65))
      else if (mode === 'stderr') stderr.write(Buffer.alloc(8193, 65))
      else if (mode === 'broken') stdout.write('{')
      else {
        const response = {
          version: 1,
          request_id: mode === 'id' ? 2 : 1,
          ok: true,
          results: [
            { ok: true, overlaps: mode !== 'mismatch' },
            { ok: true, overlaps: false }
          ]
        }
        if (mode === 'short') response.results.pop()
        if (mode === 'item-error') response.results[0].ok = false
        stdout.write(JSON.stringify(response))
      }
      child.emit('close', mode === 'exit' ? 1 : 0)
    })
  })
  return { child, killed: () => killed, request: () => request }
}

assert.throws(
  () => createRustGeometryBatchBridge({ ...config, workerPath: 'relative' }),
  /absolute/
)
assert.throws(() => createRustGeometryBatchBridge({ ...config, timeoutMs: 0 }), /timeout/)
let starts = 0
const disabled = createRustGeometryBatchBridge({ ...config, enabled: false }, () => {
  starts++
  throw Error()
})
assert.deepEqual(await disabled(pairs), { ok: true, source: 'typescript', overlaps: [true, false] })
assert.equal(starts, 0)
await assert.rejects(disabled([]), /1 to 64/)
await assert.rejects(disabled(Array(65).fill(pairs[0])), /1 to 64/)
const valid = fake('valid')
const bridge = createRustGeometryBatchBridge(config, () => valid.child)
assert.deepEqual(await bridge(pairs), { ok: true, source: 'rust', overlaps: [true, false] })
assert.equal(JSON.parse(valid.request()).operation, 'rectangles_overlap_batch')
for (const [mode, warning] of [
  ['id', 'worker_invalid_response'],
  ['broken', 'worker_invalid_response'],
  ['short', 'worker_invalid_response'],
  ['item-error', 'worker_invalid_response'],
  ['mismatch', 'worker_result_mismatch'],
  ['exit', 'worker_failed'],
  ['large', 'worker_output_too_large'],
  ['stderr', 'worker_output_too_large'],
  ['hang', 'worker_timeout']
] as const) {
  const worker = fake(mode)
  assert.deepEqual(
    await createRustGeometryBatchBridge(config, () => worker.child)(pairs),
    { ok: true, source: 'typescript', warning, overlaps: [true, false] },
    mode
  )
  assert(worker.killed(), `${mode}: worker killed`)
}
const invalid = [{ left: { ...left, width: 0 }, right: pairs[0].right }, pairs[1]]
assert.deepEqual(await bridge(invalid), {
  ok: true,
  source: 'typescript',
  warning: 'invalid_geometry',
  overlaps: [true, false]
})
const largeRequest = Array.from({ length: 64 }, () => ({
  left: { x: Number.MAX_VALUE / 4, y: 0.000000000000001, width: Number.MAX_VALUE / 4, height: 1 },
  right: { ...left }
}))
let oversizedStarted = false
const sizeBridge = createRustGeometryBatchBridge(config, () => {
  oversizedStarted = true
  return fake('valid').child
})
const oversizedResult = await sizeBridge(largeRequest)
assert.equal(oversizedResult.ok, true)
if (oversizedResult.ok) assert.equal(oversizedResult.warning, 'request_too_large')
assert.equal(oversizedStarted, false)
const sparse = Array<GeometryPair>(1)
assert.deepEqual(await bridge(sparse), {
  ok: true,
  source: 'typescript',
  warning: 'invalid_geometry',
  overlaps: [true]
})
const pending = fake('hang')
const controller = new AbortController()
const pendingResult = createRustGeometryBatchBridge(config, () => pending.child)(
  pairs,
  controller.signal
)
controller.abort()
assert.deepEqual(await pendingResult, { ok: false, reason: 'cancelled' })
assert(pending.killed())
const mutable = { ...left }
const pendingMutable = createRustGeometryBatchBridge(
  config,
  () => fake('valid').child
)([{ ...pairs[0], left: mutable }, pairs[1]])
mutable.x = 100
assert.deepEqual(await pendingMutable, { ok: true, source: 'rust', overlaps: [true, false] })

const realPath = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
if (existsSync(realPath)) {
  assert.deepEqual(
    await createRustGeometryBatchBridge({ enabled: true, workerPath: realPath })(pairs),
    { ok: true, source: 'rust', overlaps: [true, false] }
  )
  const batch64 = Array.from({ length: 64 }, () => pairs[0])
  assert.deepEqual(
    await createRustGeometryBatchBridge({ enabled: true, workerPath: realPath })(batch64),
    { ok: true, source: 'rust', overlaps: Array(64).fill(true) }
  )
  console.log('Rust batch bridge real worker smoke passed.')
} else console.log('Rust batch bridge real worker smoke skipped: worker not built.')
console.log('Rust batch bridge fallback, protocol, limits and cancellation passed.')
