import { isBookFolder } from './book-folder.js'

export const PRINT_MODULES = ['booklet', 'cutter', 'hardcover', 'sequential'] as const
export const JOB_TYPES = [...PRINT_MODULES, 'softcover', 'card'] as const

export interface BookPricing {
  coverRate: number
  pageRate: number
  pages: number
}

export function isBookPricing(value: unknown): value is BookPricing {
  return (
    isRecord(value) &&
    isFiniteNumber(value.coverRate) &&
    value.coverRate >= 0 &&
    isFiniteNumber(value.pageRate) &&
    value.pageRate >= 0 &&
    isFiniteNumber(value.pages) &&
    Number.isSafeInteger(value.pages) &&
    value.pages >= 0
  )
}

/** Optional fields still need validation before stored or restored jobs reach the UI. */
export function hasValidOptionalJobFields(value: Record<string, unknown>): boolean {
  if (value.bookFolder !== undefined && !isBookFolder(value.bookFolder)) return false
  if (
    value.backInstruction !== undefined &&
    !['none', 'back', 'resume'].some((kind) => kind === value.backInstruction)
  )
    return false
  if (value.bookPricing !== undefined && !isBookPricing(value.bookPricing)) return false
  if (
    value.interiorPages !== undefined &&
    (!isFiniteNumber(value.interiorPages) ||
      !Number.isSafeInteger(value.interiorPages) ||
      value.interiorPages < 0)
  )
    return false
  for (const key of ['customerId', 'deadline', 'localProjectPath', 'thumbnailPreview']) {
    if (value[key] !== undefined && typeof value[key] !== 'string') return false
  }
  const quote = value.quote
  if (!isRecord(quote)) return false
  for (const key of ['cuttingCost', 'bindingCost', 'designFee']) {
    if (quote[key] !== undefined && !isFiniteNumber(quote[key])) return false
  }
  if (value.printHistory === undefined) return true
  return (
    Array.isArray(value.printHistory) &&
    value.printHistory.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.id === 'string' &&
        typeof entry.module === 'string' &&
        PRINT_MODULES.some((module) => module === entry.module) &&
        typeof entry.jobName === 'string' &&
        (entry.printerName === undefined || typeof entry.printerName === 'string') &&
        typeof entry.printedAt === 'string' &&
        typeof entry.pdfName === 'string' &&
        typeof entry.status === 'string' &&
        ['printed', 'sent-to-printer'].includes(entry.status)
    )
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
