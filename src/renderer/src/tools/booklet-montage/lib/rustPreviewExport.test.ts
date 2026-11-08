import assert from 'node:assert/strict'
import { createBlankPage, generateBookletSheets } from './bookletImposition'
import {
  isUnmodifiedSheetBoard,
  selectRustPreviewCreep,
  selectRustPreviewSheets
} from './rustPreviewExport'
import { DEFAULT_CREEP_SETTINGS } from './creepCompensation'
import {
  addEmptySheetToBoard,
  createInitialSheetBoardState,
  flattenBookletSides,
  syncSheetBoardWithBookletSides
} from './sheetLayoutState'

const pages = ['reordered-c', 'blank', 'a', 'b', 'd', 'e', 'f', 'g'].map((id, i) => ({
  ...createBlankPage(i + 1),
  id
}))
for (const direction of ['ltr', 'rtl'] as const) {
  const sheets = generateBookletSheets(pages, direction)
  const board = syncSheetBoardWithBookletSides(
    flattenBookletSides(sheets),
    createInitialSheetBoardState()
  )
  assert.equal(isUnmodifiedSheetBoard(sheets, board), true)
  assert.equal(isUnmodifiedSheetBoard(sheets, addEmptySheetToBoard(board)), false)
  assert.equal(
    isUnmodifiedSheetBoard(sheets, {
      ...board,
      items: board.items.map((item, i) =>
        i === 0 ? { ...item, position: { ...item.position, x: item.position.x + 1 } } : item
      )
    }),
    false
  )
  const worker = {
    enabled: true,
    check: async (value: { reference: number[][] }) => ({
      status: 'matched',
      positions: value.reference.map((row) => [...row])
    })
  }
  const selected = await selectRustPreviewSheets(sheets, direction, worker)
  assert.notEqual(selected, sheets)
  assert.deepEqual(selected, sheets)
  assert.equal(selected[0].front.left.page, sheets[0].front.left.page)
  assert.equal(selected[1].front.left.page, sheets[1].front.left.page)
  assert.equal(await selectRustPreviewSheets(sheets, direction, undefined), sheets)
  assert.equal(
    await selectRustPreviewSheets(sheets, direction, { ...worker, enabled: false }),
    sheets
  )
  assert.equal(
    await selectRustPreviewSheets(sheets, direction, {
      enabled: true,
      check: async () => ({ status: 'matched', positions: [[1, 2, 3, 4]] })
    }),
    sheets
  )
  assert.equal(
    await selectRustPreviewSheets(sheets, direction, {
      enabled: true,
      check: async () => {
        throw new Error('worker unavailable')
      }
    }),
    sheets
  )
  const abort = new AbortController()
  let finish!: (value: { status: string; positions: number[][] }) => void
  const pending = selectRustPreviewSheets(
    sheets,
    direction,
    {
      enabled: true,
      check: () =>
        new Promise((resolve) => {
          finish = resolve
        })
    },
    abort.signal
  )
  abort.abort()
  finish({ status: 'matched', positions: [] })
  await assert.rejects(pending, { name: 'AbortError' })
}
const creep = { ...DEFAULT_CREEP_SETTINGS, enabled: true, measuredTotalCreepMm: 2 }
const worker: NonNullable<NonNullable<Window['printerApp']>['bookletRustExport']> = {
  enabled: true,
  check: async () => ({ status: 'disabled' }),
  checkCreep: async () => ({
    status: 'matched',
    shiftsMm: [
      [0, 0],
      [1, -1],
      [2, -2]
    ]
  })
}
assert.deepEqual(await selectRustPreviewCreep(creep, 3, worker), [
  [0, 0],
  [1, -1],
  [2, -2]
])
assert.equal(
  await selectRustPreviewCreep(creep, 3, {
    ...worker,
    checkCreep: async () => ({
      status: 'matched',
      shiftsMm: [
        [0, 0],
        [1, 1],
        [2, -2]
      ]
    })
  }),
  undefined
)
const canceled = new AbortController()
await assert.rejects(
  selectRustPreviewCreep(
    creep,
    3,
    {
      ...worker,
      checkCreep: async (request) => {
        canceled.abort()
        return worker.checkCreep(request)
      }
    },
    canceled.signal
  ),
  { name: 'AbortError' }
)
console.log(
  'Rust preview selection preserves slots, blanks, sheet metadata and creep, with fallback and cancellation.'
)
