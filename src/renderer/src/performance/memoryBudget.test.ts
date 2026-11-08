import assert from 'node:assert/strict'
import { assertWithinCanvasBudget } from './memoryBudget'
import { PERFORMANCE_PRESETS } from './performanceSettings'

const settings = PERFORMANCE_PRESETS.balanced
assert.doesNotThrow(() => assertWithinCanvasBudget(100, 200, 'previewing', settings))
for (const [width, height] of [[0, 10], [-10, 10], [NaN, 10], [10, Infinity]]) {
  assert.throws(() => assertWithinCanvasBudget(width, height, 'previewing', settings), /Invalid image dimensions/)
}
assert.throws(() => assertWithinCanvasBudget(100_000, 100_000, 'exporting', settings), /Out of memory risk/)
console.log('Canvas budgets reject invalid and oversized image dimensions.')
