import { parsePageGroups } from '../pdf-tools/model'

export type PdfPageMode = 'all' | 'first' | 'range'

export class MontagePageRangeError extends Error {}

export function selectMontagePdfPages(
  pageCount: number,
  mode: PdfPageMode,
  range: string,
  limit: number
): { pages: number[]; truncated: boolean } {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) throw new Error('The PDF has no pages.')
  if (mode !== 'range') {
    const requested = mode === 'first' ? 1 : pageCount
    return {
      pages: Array.from({ length: Math.min(requested, limit) }, (_, index) => index + 1),
      truncated: requested > limit
    }
  }

  if (!range.trim())
    throw new MontagePageRangeError('Enter a PDF page range, for example 1-8;11-18.')
  try {
    const groups = parsePageGroups(range.replace(/[;؛،]/g, ','), pageCount)
    const unique = new Set<number>()
    for (const group of groups) {
      for (const index of group) {
        unique.add(index + 1)
        if (unique.size > limit) return { pages: [...unique].slice(0, limit), truncated: true }
      }
    }
    return { pages: [...unique], truncated: false }
  } catch (error) {
    throw new MontagePageRangeError(
      error instanceof Error ? error.message : 'Enter a PDF page range, for example 1-8;11-18.'
    )
  }
}
