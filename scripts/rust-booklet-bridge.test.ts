import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { checkRustBooklet, type BookletPositions } from '../src/main/rust-booklet-bridge.js'
import { generateBookletSheets } from '../src/renderer/src/tools/booklet-montage/lib/bookletImposition.js'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
for (const direction of ['ltr', 'rtl'] as const) {
  for (const count of [0, 4, 8, 12, 16, 20, 28, 100, 252, 508, 512]) {
    const sheets = generateBookletSheets(
      Array.from({ length: count }, (_, i) => i + 1),
      direction
    )
    const reference: BookletPositions = sheets.map((s) => [
      s.front.left.page,
      s.front.right.page,
      s.back.left.page,
      s.back.right.page
    ])
    assert.deepEqual(
      await checkRustBooklet(worker, count, direction, reference, { enabled: true }),
      { positions: reference, source: 'rust' }
    )
    assert.deepEqual(
      await checkRustBooklet(resolve('missing.exe'), count, direction, reference, {
        enabled: true
      }),
      { positions: reference, source: 'typescript', warning: 'worker_failed' }
    )
  }
}
// An incorrect but well-formed ordering must retain the TypeScript baseline.
const incorrectReference: BookletPositions = [[1, 4, 2, 3]]
assert.deepEqual(await checkRustBooklet(worker, 4, 'ltr', incorrectReference, { enabled: true }), {
  positions: incorrectReference,
  source: 'typescript',
  warning: 'worker_invalid_or_mismatched_response'
})
const disabledReference: BookletPositions = [[4, 1, 2, 3]]
const disabled = await checkRustBooklet('not-an-absolute-path', 4, 'ltr', disabledReference, {
  enabled: false
})
assert.deepEqual(disabled, { positions: disabledReference, source: 'typescript' })
assert.notEqual(disabled.positions, disabledReference)
assert.notEqual(disabled.positions[0], disabledReference[0])
for (const invalidCount of [-4, 1, 3, 513, 516, 1.5, NaN]) {
  await assert.rejects(
    checkRustBooklet(worker, invalidCount, 'ltr', [], { enabled: true }),
    /Invalid booklet request/
  )
}
await assert.rejects(
  checkRustBooklet(worker, 4, 'ltr', [[4, 1, 2, 5]], { enabled: true }),
  /Invalid TypeScript reference/
)
// Exercise every supported size in one persistent process. Real booklet pages
// may have been reordered or inserted as blanks: compare slot indices, then
// apply those indices to distinctive page objects as the renderer does.
const child = spawn(worker, ['--stream'], { stdio: 'pipe', windowsHide: true })
const lines = createInterface({ input: child.stdout })
const responses = lines[Symbol.asyncIterator]()
let requestId = 0
for (const direction of ['ltr', 'rtl'] as const) {
  for (let count = 0; count <= 512; count += 4) {
    const pages = Array.from({ length: count }, (_, i) => ({
      id: `page-${count - i}`,
      blank: i % 7 === 0
    }))
    const sheets = generateBookletSheets(pages, direction)
    const expected = sheets.map((sheet) => [
      sheet.front.left.pageNumber,
      sheet.front.right.pageNumber,
      sheet.back.left.pageNumber,
      sheet.back.right.pageNumber
    ])
    child.stdin.write(JSON.stringify({ version: 1, request_id: ++requestId,
      operation: 'booklet_impose', page_count: count, direction }) + '\n')
    const line = await responses.next()
    assert.equal(line.done, false, 'worker closed before completing booklet comparisons')
    const response = JSON.parse(line.value!)
    assert.equal(response.request_id, requestId)
    assert.equal(response.ok, true)
    assert.deepEqual(response.sheets, expected, `${direction} ${count} positions`)
    assert.deepEqual(
      response.sheets.map((sheet: number[]) => sheet.map((position) => pages[position - 1])),
      sheets.map((sheet) => [sheet.front.left.page, sheet.front.right.page,
        sheet.back.left.page, sheet.back.right.page]),
      `${direction} ${count} reordered or blank pages`
    )
  }
}
child.stdin.end()
await new Promise<void>((resolve, reject) => {
  child.on('error', reject)
  child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`worker exited ${code}`)))
})
lines.close()

await assert.rejects(
  checkRustBooklet(worker, 3, 'ltr', [], { enabled: true }),
  /Invalid booklet request/
)
const aborter = new AbortController()
aborter.abort()
await assert.rejects(
  checkRustBooklet(worker, 0, 'ltr', [], { enabled: true, signal: aborter.signal }),
  /cancelled/
)
console.log('Rust booklet bridge fixture comparisons and fallback passed.')
