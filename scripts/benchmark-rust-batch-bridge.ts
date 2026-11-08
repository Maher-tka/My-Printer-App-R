import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import {
  createRustGeometryBatchBridge,
  type GeometryPair
} from '../src/main/rust-geometry-batch-bridge.js'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const pair: GeometryPair = {
  left: { x: 0, y: 0, width: 4, height: 3 },
  right: { x: 3, y: 1, width: 2, height: 2 }
}
const pairs = Array.from({ length: 64 }, () => pair)
async function measure(enabled: boolean) {
  const check = createRustGeometryBatchBridge({ enabled, workerPath: worker })
  const durations: number[] = []
  for (let run = 0; run < 11; run += 1) {
    const start = performance.now()
    const result = await check(pairs)
    const elapsed = performance.now() - start
    assert(result.ok)
    assert.equal(result.source, enabled ? 'rust' : 'typescript')
    assert.equal(result.overlaps.length, 64)
    assert(result.overlaps.every(Boolean))
    if (run) durations.push(elapsed)
  }
  durations.sort((a, b) => a - b)
  return { medianMs: durations[5], minMs: durations[0], maxMs: durations[9] }
}
console.log(
  JSON.stringify(
    {
      fixture: '64 synthetic rectangle pairs, 1 warm-up and 10 measured runs',
      rustDebugOneProcessPerBatch: await measure(true),
      typescriptFallback: await measure(false),
      note: 'The Rust path includes subprocess startup, IPC, and a TypeScript shadow check. Not an end-to-end app benchmark.'
    },
    null,
    2
  )
)
