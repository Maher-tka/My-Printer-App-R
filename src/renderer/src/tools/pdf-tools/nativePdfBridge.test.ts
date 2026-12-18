import assert from 'node:assert/strict'
import { optionalPdfNativeCall, readSelectedBytes } from './nativePdfBridge'
import { refreshPdfMemoryPolicy, getPdfMemoryPolicy } from './memoryPolicy'

const baseline = getPdfMemoryPolicy()
const file = { id: 'a', name: 'sample.pdf', size: 4, lastModified: 1 }
const abort = new AbortController()
const original = Uint8Array.of(1, 2, 3, 4)
assert.equal(
  await readSelectedBytes(file, async () => ({ ok: true, bytes: original }), abort.signal),
  original
)
assert.deepEqual(
  await readSelectedBytes(
    file,
    async (id) =>
      id === 'a'
        ? { ok: true, bytes: original.subarray(0, 3), nextId: 'b' }
        : { ok: true, bytes: original.subarray(3) },
    abort.signal
  ),
  original
)
await assert.rejects(
  readSelectedBytes(file, async () => ({ ok: true, bytes: original.subarray(0, 2) }), abort.signal),
  /again/
)
await assert.rejects(
  readSelectedBytes(
    file,
    async () => {
      abort.abort()
      return { ok: true, bytes: original.subarray(0, 3), nextId: 'b' }
    },
    abort.signal
  ),
  /abort/i
)
let missingMemoryCalls = 0
const memory = await refreshPdfMemoryPolicy(async () => {
  missingMemoryCalls++
  throw new Error(
    "Error invoking remote method 'pdf:machine-memory': Error: No handler registered for 'pdf:machine-memory'"
  )
})
assert.equal(memory.maxInputBytes, baseline.maxInputBytes)
await refreshPdfMemoryPolicy(async () => {
  missingMemoryCalls++
  throw Error('No handler registered for pdf:machine-memory')
})
assert.equal(missingMemoryCalls, 1, 'A known unavailable channel is not repeatedly invoked')
assert.equal(
  await optionalPdfNativeCall('pdf:select-files', async () => {
    throw Error("No handler registered for 'pdf:select-files'")
  }),
  undefined
)
assert.equal(await optionalPdfNativeCall('missing-api'), undefined)
await assert.rejects(
  () =>
    optionalPdfNativeCall('unexpected-failure', async () => {
      throw Error('Permission denied')
    }),
  /Permission denied/
)
await assert.rejects(
  () =>
    optionalPdfNativeCall('wrong-channel', async () => {
      throw Error("No handler registered for 'other-channel'")
    }),
  /other-channel/
)
const fresh = await optionalPdfNativeCall('supported-channel', async () => ({ ok: true }))
assert.deepEqual(fresh, { ok: true })
console.log(
  'Missing PDF IPC handlers use safe fallbacks; real errors remain visible and known missing calls are cached.'
)
