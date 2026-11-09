import type { BookletPage, BookletReadingDirection, BookletSheet } from '../types'
import { DEFAULT_SOLID_FILL_HEX } from './colorUtils'
import { runRustLayout } from '../../../rust-layout/engine'

export function blanksNeededForBooklet(pageCount: number): number {
  if (pageCount <= 0) {
    return 0
  }

  return (4 - (pageCount % 4)) % 4
}

export function isBookletPageCount(pageCount: number): boolean {
  return pageCount > 0 && pageCount % 4 === 0
}

export function generateBookletSheets<TPage>(
  pages: TPage[],
  readingDirection: BookletReadingDirection = 'ltr'
): BookletSheet<TPage>[] {
  if (pages.length === 0) {
    return []
  }

  if (!isBookletPageCount(pages.length)) {
    throw new Error('Booklet page count must be divisible by 4.')
  }

  const totalPages = pages.length
  const sheetCount = totalPages / 4
  const rtl = readingDirection === 'rtl'
  const rustPositions = runRustLayout('bookletPositions', { count: totalPages, rtl })
  const positions =
    Array.isArray(rustPositions) &&
    rustPositions.length === sheetCount &&
    rustPositions.every(
      (row) =>
        Array.isArray(row) &&
        row.length === 4 &&
        row.every((page) => Number.isInteger(page) && page >= 1 && page <= totalPages)
    )
      ? (rustPositions as [number, number, number, number][])
      : undefined
  const getSlot = (pageNumber: number) => ({
    pageNumber,
    page: pages[pageNumber - 1]
  })

  return Array.from({ length: sheetCount }, (_, sheetIndex) => {
    const sheetNumber = sheetIndex + 1
    const [frontLeft, frontRight, backLeft, backRight] =
      positions?.[sheetIndex] ?? fallbackPagePositions(totalPages, sheetIndex, rtl)
    return {
      sheetNumber,
      physicalSheetIndex: sheetIndex,
      physicalSheetCount: sheetCount,
      front: {
        sheetNumber,
        physicalSheetIndex: sheetIndex,
        physicalSheetCount: sheetCount,
        side: 'front',
        left: getSlot(frontLeft),
        right: getSlot(frontRight)
      },
      back: {
        sheetNumber,
        physicalSheetIndex: sheetIndex,
        physicalSheetCount: sheetCount,
        side: 'back',
        left: getSlot(backLeft),
        right: getSlot(backRight)
      }
    }
  })
}

function fallbackPagePositions(
  total: number,
  index: number,
  rtl: boolean
): [number, number, number, number] {
  const outerLeft = total - index * 2
  const outerRight = 1 + index * 2
  const innerLeft = 2 + index * 2
  const innerRight = total - 1 - index * 2
  return rtl
    ? [outerRight, outerLeft, innerRight, innerLeft]
    : [outerLeft, outerRight, innerLeft, innerRight]
}

export function createBlankPage(sequence: number): BookletPage {
  return {
    id: createStableId('blank'),
    kind: 'blank',
    sourceType: 'blank',
    currentOrderIndex: 0,
    originalOrderIndex: Number.MAX_SAFE_INTEGER,
    importBatchId: 'manual-blank',
    importBatchIndex: sequence - 1,
    label: 'Blank Page',
    displayName: `Blank Page ${sequence}`,
    colorHex: DEFAULT_SOLID_FILL_HEX,
    widthMm: 210,
    heightMm: 297
  }
}

export function createStableId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
