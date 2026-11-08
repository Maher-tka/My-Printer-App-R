import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { createRustGeometryBridge } from './rust-geometry-bridge.js'

const left = { x: 0, y: 0, width: 4, height: 3 }
const right = { x: 3, y: 1, width: 2, height: 2 }
const workerPath = resolve('tmp', 'fake-worker')
const config = { enabled: true, workerPath, timeoutMs: 50 }

function fakeWorker(mode: string) {
  let killed = false
  let request = ''
  const event = new EventEmitter() as ChildProcessWithoutNullStreams
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  Object.assign(event, {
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
      if (mode === 'overflow') stdout.write(Buffer.alloc(8193, 65))
      else if (mode === 'stderr-overflow') stderr.write(Buffer.alloc(8193, 65))
      else if (mode === 'bad-json') stdout.write('{')
      else {
        const value = { version: 1, request_id: 1, ok: true, overlaps: true }
        if (mode === 'wrong-id') value.request_id = 2
        if (mode === 'wrong-result') value.overlaps = false
        stdout.write(JSON.stringify(value))
      }
      event.emit('close', mode === 'failed' ? 1 : 0)
    })
  })
  return { event, killed: () => killed, request: () => request }
}

assert.throws(() => createRustGeometryBridge({ ...config, workerPath: 'relative.exe' }), /absolute/)
assert.throws(() => createRustGeometryBridge({ ...config, timeoutMs: 0 }), /timeout/)
let started = 0
const disabled = createRustGeometryBridge({ ...config, enabled: false }, () => {
  started++
  throw Error()
})
assert.deepEqual(await disabled(left, right), { ok: true, overlaps: true, source: 'typescript' })
assert.equal(started, 0)
const actual = fakeWorker('valid')
const check = createRustGeometryBridge(config, () => actual.event)
assert.deepEqual(await check(left, right), { ok: true, overlaps: true, source: 'rust' })
assert.equal(JSON.parse(actual.request()).operation, 'rectangles_overlap')
assert(!actual.killed())
for (const [mode, warning] of [
  ['wrong-id', 'worker_invalid_response'],
  ['bad-json', 'worker_invalid_response'],
  ['wrong-result', 'worker_result_mismatch'],
  ['failed', 'worker_failed'],
  ['overflow', 'worker_output_too_large'],
  ['stderr-overflow', 'worker_output_too_large'],
  ['hang', 'worker_timeout']
] as const) {
  const child = fakeWorker(mode)
  assert.deepEqual(
    await createRustGeometryBridge(config, () => child.event)(left, right),
    { ok: true, overlaps: true, source: 'typescript', warning },
    mode
  )
  assert(child.killed(), `${mode} must terminate the worker`)
}
const aborter = new AbortController()
const hanging = fakeWorker('hang')
const promise = createRustGeometryBridge(config, () => hanging.event)(left, right, aborter.signal)
aborter.abort()
assert.deepEqual(await promise, { ok: false, reason: 'cancelled' })
assert(hanging.killed())
const overflowRect = { ...left, x: Number.MAX_VALUE, width: Number.MAX_VALUE }
assert.deepEqual(await check(overflowRect, right), {
  ok: true,
  overlaps: true,
  source: 'typescript',
  warning: 'invalid_geometry'
})
const mutable = { ...config }
let seen = ''
const snapshot = createRustGeometryBridge(mutable, (path) => {
  seen = path
  return fakeWorker('valid').event
})
mutable.workerPath = 'changed'
await snapshot(left, right)
assert.equal(seen, workerPath)
const mutableRect = { ...left }
const concurrent = createRustGeometryBridge(config, () => fakeWorker('valid').event)(
  mutableRect,
  right
)
mutableRect.x = 100
assert.deepEqual(await concurrent, { ok: true, overlaps: true, source: 'rust' })
console.log('Rust geometry bridge fallback, worker validation, timeout and cancellation passed.')

const realPath = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
if (existsSync(realPath)) {
  const realBridge = createRustGeometryBridge({
    enabled: true,
    workerPath: realPath,
    timeoutMs: 2000
  })
  assert.deepEqual(await realBridge(left, right), { ok: true, overlaps: true, source: 'rust' })
  assert.deepEqual(await realBridge(left, { ...right, x: 4 }), {
    ok: true,
    overlaps: false,
    source: 'rust'
  })
  console.log('Rust geometry bridge real worker smoke passed.')
} else {
  console.log('Rust geometry bridge real worker smoke skipped: worker not built.')
}
