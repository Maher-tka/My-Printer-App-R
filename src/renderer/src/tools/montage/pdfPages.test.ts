import assert from 'node:assert/strict'
import { MontagePageRangeError, selectMontagePdfPages } from './pdfPages'

const requested = [1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18]
assert.deepEqual(selectMontagePdfPages(19, 'range', '1-8;11-18', 1000), {
  pages: requested,
  truncated: false
})
assert.deepEqual(selectMontagePdfPages(19, 'range', ' 11 - 13, 2; 12; 19 ', 1000), {
  pages: [11, 12, 13, 2, 19],
  truncated: false
})
assert.deepEqual(selectMontagePdfPages(19, 'range', '1-8;11-18', 10), {
  pages: requested.slice(0, 10),
  truncated: true
})
assert.deepEqual(selectMontagePdfPages(19, 'all', '', 1000).pages, [
  ...Array.from({ length: 19 }, (_, index) => index + 1)
])
assert.deepEqual(selectMontagePdfPages(19, 'first', '', 1000).pages, [1])
for (const range of ['', '1-8;20', '8-1', '0', '1-8;;11', 'two'])
  assert.throws(() => selectMontagePdfPages(19, 'range', range, 1000), MontagePageRangeError)
console.log('Montage PDF page selection checks passed')
