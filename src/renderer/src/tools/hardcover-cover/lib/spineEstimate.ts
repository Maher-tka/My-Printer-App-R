import type { HardcoverPdfSource, SpinePaper } from '../types'

// Starting bulk for plain office paper (1.25 cm³/g). Measured stack height takes priority.
export function estimatedStack100Mm(grammage: number): number {
  return (grammage * 1.25) / 10
}

export const DEFAULT_SPINE_PAPER: SpinePaper = {
  doubleSided: true,
  grammage: 80,
  stack100Mm: estimatedStack100Mm(80),
  bindingMm: 4
}

export function validSpinePaper(paper?: SpinePaper): paper is SpinePaper {
  return (
    !!paper &&
    typeof paper.doubleSided === 'boolean' &&
    Number.isFinite(paper.grammage) &&
    paper.grammage > 0 &&
    Number.isFinite(paper.stack100Mm) &&
    paper.stack100Mm > 0 &&
    Number.isFinite(paper.bindingMm) &&
    paper.bindingMm >= 0
  )
}

export function sourceBookPages(source?: HardcoverPdfSource): number | undefined {
  // A single artwork file, front/back pair, or back-only upload isn't an interior.
  const pages =
    source?.frontSource?.pageCount ??
    (source?.sourceMode === 'separate' ? undefined : source?.pageCount)
  return pages && Number.isSafeInteger(pages) && pages > 2 ? pages : undefined
}

export function estimateSpine(pages: number, paper: SpinePaper) {
  if (!Number.isSafeInteger(pages) || pages <= 0 || !validSpinePaper(paper)) return null
  const sheets = paper.doubleSided ? Math.ceil(pages / 2) : pages
  const blockMm = (sheets * paper.stack100Mm) / 100
  // The cover editor's finest common resolution is 0.01 cm / 0.1 mm.
  const widthMm = Math.round((blockMm + paper.bindingMm) * 10) / 10
  if (!Number.isFinite(widthMm) || widthMm <= 0) return null
  return { sheets, blockMm, widthMm }
}
