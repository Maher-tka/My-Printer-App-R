import { strict as assert } from 'node:assert'
import { recommendPerformance } from './recommendPerformance'

const gib = 1024 ** 3
assert.equal(recommendPerformance(4 * gib, 16), 'low-end')
assert.equal(recommendPerformance(32 * gib, 4), 'low-end')
assert.equal(recommendPerformance(8 * gib, 8), 'balanced')
assert.equal(recommendPerformance(15 * gib, 8), 'high-quality')
assert.equal(recommendPerformance(32 * gib, 6), 'balanced')
assert.equal(recommendPerformance(undefined, 16), null)
assert.equal(recommendPerformance(32 * gib, undefined), null)
assert.equal(recommendPerformance(NaN, 0), null)
assert.equal(recommendPerformance(4 * gib, undefined), 'low-end')
