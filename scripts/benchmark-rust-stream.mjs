import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { createInterface } from 'node:readline'
import { join, resolve } from 'node:path'
import { once } from 'node:events'

const root = resolve(import.meta.dirname, '..')
const binary = join(
  root,
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const left = { x: 0, y: 0, width: 4, height: 3 }
const right = { x: 3, y: 1, width: 2, height: 2 }
const pairs = Array.from({ length: 64 }, () => ({ left, right }))
const child = spawn(binary, ['--stream'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
child.stderr.on('data', (chunk) => process.stderr.write(chunk))
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
const frames = 200
async function request(id) {
  const message =
    JSON.stringify({ version: 1, request_id: id, operation: 'rectangles_overlap_batch', pairs }) +
    '\n'
  assert(Buffer.byteLength(message) <= 8193)
  if (!child.stdin.write(message)) await once(child.stdin, 'drain')
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Worker timed out')), 5000)
  })
  try {
    const line = await Promise.race([lines.next(), timeout])
    assert.equal(line.done, false)
    const response = JSON.parse(line.value)
    assert.equal(response.request_id, id)
    assert.equal(response.ok, true)
    assert.equal(response.results.length, 64)
    assert(response.results.every((item) => item.ok && item.overlaps))
  } finally {
    clearTimeout(timer)
  }
}
try {
  const startupStart = performance.now()
  await request(0)
  const startupAndFirstRequestMs = performance.now() - startupStart
  for (let i = 1; i <= 10; i += 1) await request(i)
  const rustStart = performance.now()
  for (let i = 11; i < frames + 11; i += 1) await request(i)
  const rustMs = (performance.now() - rustStart) / frames
  const jsStart = performance.now()
  for (let i = 0; i < frames; i += 1) {
    const results = pairs.map(
      ({ left: a, right: b }) =>
        a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
    )
    assert(results.every(Boolean))
  }
  const typescriptReferenceMs = (performance.now() - jsStart) / frames
  console.log(
    JSON.stringify(
      {
        build: 'debug',
        fixture: '64 synthetic valid rectangle pairs',
        frames,
        startupAndFirstRequestMs,
        persistentRustMeanMsPerBatch: rustMs,
        javascriptReferenceMeanMsPerBatch: typescriptReferenceMs,
        caveat:
          'Synthetic benchmark; Rust includes JSON IPC and validation while the in-process reference has no serialization. No app integration or production workload.'
      },
      null,
      2
    )
  )
} finally {
  child.stdin.end()
  child.kill()
}
