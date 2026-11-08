import type { CreepShadowRequest } from '../../../../../main/booklet-creep-shadow'
import type {
  BookletReadingDirection,
  BookletSheet,
  CreepSettings,
  SheetBoardState
} from '../types'
import { calculateTotalCreep, getSlotCreepTranslationMm } from './creepCompensation'
import { assertNotCanceled } from './memoryCleanup'
import { getAutomaticBoardPosition } from './sheetLayoutState'

type RustPreview = {
  enabled: boolean
  check(value: { pageCount: number; direction: 'ltr' | 'rtl'; reference: number[][] }): Promise<{
    status: string
    positions?: number[][]
  }>
}

export function getRustCreepRequest(creep: CreepSettings, sheetCount: number): CreepShadowRequest {
  return {
    sheetCount,
    enabled: creep.enabled,
    mode: creep.mode,
    measuredTotalMm: creep.measuredTotalCreepMm,
    paperCaliperMm: creep.paperCaliperMm,
    calibrationMultiplier: creep.calibrationMultiplier,
    manualTotalMm: creep.manualTotalCreepMm,
    referenceTotalMm: calculateTotalCreep(creep, sheetCount),
    referenceShiftsMm: Array.from({ length: sheetCount }, (_, physicalSheetIndex) => {
      const side = { physicalSheetIndex, physicalSheetCount: sheetCount }
      return [
        getSlotCreepTranslationMm(side, 'left', creep),
        getSlotCreepTranslationMm(side, 'right', creep)
      ]
    })
  }
}

export async function selectRustPreviewCreep(
  creep: CreepSettings,
  sheetCount: number,
  worker: NonNullable<Window['printerApp']>['bookletRustExport'],
  signal?: AbortSignal
): Promise<[number, number][] | undefined> {
  assertNotCanceled(signal)
  if (!worker?.enabled || !creep.enabled || sheetCount < 2 || sheetCount > 128) return

  const request = getRustCreepRequest(creep, sheetCount)
  let result: Awaited<ReturnType<typeof worker.checkCreep>>
  try {
    result = await worker.checkCreep(request)
  } catch {
    assertNotCanceled(signal)
    return
  }
  assertNotCanceled(signal)
  const shifts = result.shiftsMm
  if (
    result.status === 'matched' &&
    Array.isArray(shifts) &&
    shifts.length === sheetCount &&
    shifts.every(
      (pair, index) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        [0, 1].every(
          (slot) =>
            Number.isFinite(pair[slot]) &&
            Math.abs(pair[slot] - request.referenceShiftsMm[index][slot]) <= 1e-9
        )
    )
  )
    return shifts
}

/** Custom boards and inserted empty sheets remain on the existing export path. */
export function isUnmodifiedSheetBoard<T>(
  sheets: BookletSheet<T>[],
  board: SheetBoardState
): boolean {
  const sides = sheets.flatMap((sheet) => [sheet.front, sheet.back])
  return (
    board.items.length === sides.length &&
    sides.every((side, index) => {
      const item = board.items[index]
      const position = getAutomaticBoardPosition(index)
      return (
        item.kind === 'booklet-side' &&
        item.sideKey === `${side.sheetNumber}-${side.side}` &&
        item.position.x === position.x &&
        item.position.y === position.y
      )
    })
  )
}

/** Preview-only opt-in. Preserve sheet metadata and page objects, or return the original layout. */
export async function selectRustPreviewSheets<T>(
  sheets: BookletSheet<T>[],
  direction: BookletReadingDirection,
  worker: RustPreview | undefined,
  signal?: AbortSignal
): Promise<BookletSheet<T>[]> {
  assertNotCanceled(signal)
  if (!worker?.enabled || sheets.length * 4 > 512 || !sheets.length) return sheets
  const reference = sheets.map((s) => [
    s.front.left.pageNumber,
    s.front.right.pageNumber,
    s.back.left.pageNumber,
    s.back.right.pageNumber
  ])
  const expected = JSON.stringify(reference)
  let result: Awaited<ReturnType<RustPreview['check']>>
  try {
    result = await worker.check({
      pageCount: sheets.length * 4,
      direction,
      reference: reference.map((row) => [...row])
    })
  } catch {
    assertNotCanceled(signal)
    return sheets
  }
  assertNotCanceled(signal)
  if (result.status !== 'matched' || JSON.stringify(result.positions) !== expected) return sheets
  const slots = new Map(
    sheets
      .flatMap((s) => [s.front.left, s.front.right, s.back.left, s.back.right])
      .map((slot) => [slot.pageNumber, slot] as const)
  )
  if (slots.size !== sheets.length * 4) return sheets
  return sheets.map((sheet, i) => {
    const [fl, fr, bl, br] = result.positions![i].map((position) => slots.get(position)!)
    return {
      ...sheet,
      front: { ...sheet.front, left: fl, right: fr },
      back: { ...sheet.back, left: bl, right: br }
    }
  })
}
