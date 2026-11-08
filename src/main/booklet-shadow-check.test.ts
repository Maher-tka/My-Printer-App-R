import assert from 'node:assert/strict'
import { runBookletExportCheck, runBookletShadowCheck } from './booklet-shadow-check.js'

const request = { pageCount: 4, direction: 'ltr', reference: [[4, 1, 2, 3]] }
let calls = 0
const matched = async () => {
  calls++
  return {
    positions: [[4, 1, 2, 3]] as [number, number, number, number][],
    source: 'rust' as const
  }
}
assert.deepEqual(await runBookletShadowCheck(request, 'ignored', matched), { status: 'matched' })
assert.equal(calls, 1)
assert.deepEqual(await runBookletShadowCheck({ ...request, pageCount: 513 }, 'ignored', matched), {
  status: 'invalid'
})
assert.deepEqual(await runBookletShadowCheck({ ...request, reference: [] }, 'ignored', matched), {
  status: 'invalid'
})
assert.equal(calls, 1)
assert.deepEqual(
  await runBookletShadowCheck(request, 'ignored', async () => ({
    positions: [],
    source: 'typescript',
    warning: 'worker_failed'
  })),
  { status: 'fallback', warning: 'worker_failed' }
)
assert.deepEqual(
  await runBookletShadowCheck(request, 'ignored', async () => {
    throw new Error('worker failure')
  }),
  { status: 'invalid' }
)
assert.deepEqual(await runBookletExportCheck(request, 'ignored', matched), {
  status: 'matched',
  positions: [[4, 1, 2, 3]]
})
assert.deepEqual(
  await runBookletExportCheck(request, 'ignored', async () => ({
    source: 'rust',
    positions: [[1, 4, 2, 3]]
  })),
  { status: 'fallback', warning: 'mismatch' }
)
assert.deepEqual(
  await runBookletExportCheck(request, 'ignored', async () => ({
    source: 'typescript',
    positions: [[4, 1, 2, 3]],
    warning: 'worker_failed'
  })),
  { status: 'fallback', warning: 'worker_failed' }
)
assert.deepEqual(await runBookletExportCheck({ ...request, pageCount: 513 }, 'ignored', matched), {
  status: 'invalid'
})
console.log('Booklet shadow and preview export validation passed.')
