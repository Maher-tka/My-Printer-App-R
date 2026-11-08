import assert from 'node:assert/strict'
import { RenderQueue } from './renderQueue'

const queue = new RenderQueue(1)
let release!: () => void
const first = queue.run(() => new Promise<void>((resolve) => { release = resolve }))
const controller = new AbortController()
let ran = false
const canceled = queue.run(async () => { ran = true }, controller.signal)
controller.abort()
await assert.rejects(canceled, { name: 'AbortError' })
assert.equal(ran, false, 'a canceled pending task must not run')
let laterRan = false
const later = queue.run(async () => { laterRan = true })
assert.equal(laterRan, false, 'active work still respects concurrency')
release()
await Promise.all([first, later])
assert.equal(laterRan, true)
queue.setConcurrency(NaN)
assert.equal(await queue.run(async () => 42), 42, 'invalid concurrency cannot stall the queue')
assert.equal(await new RenderQueue(NaN).run(async () => 7), 7)
let unblock!: () => void
const active = queue.run(() => new Promise<void>((resolve) => { unblock = resolve }))
const clearSignal = new AbortController()
const cleared = queue.run(async () => undefined, clearSignal.signal)
queue.clear()
await assert.rejects(cleared, /Render queue cleared/)
clearSignal.abort()
unblock()
await active
console.log('Render queue promptly cancels pending work and continues safely.')
