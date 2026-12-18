import type { Placement, Rect, Rotation } from './layout'

interface ArtworkRun {
  itemId: string
  copies: number
  sizes: { width: number; height: number; rotation: Rotation }[]
}

interface PackedSheet {
  free: Rect[]
  placements: Placement[]
  bottom: number
}

type Split = 'longer' | 'full-width' | 'full-height' | 'maximal'
type Score = 'area' | 'length'
const EPSILON = 1e-7

export function packMontage(
  runs: ArtworkRun[],
  area: Rect,
  gapX: number,
  gapY: number,
  trimLength: boolean,
  pinnedSheets?: Placement[][]
): Placement[][] {
  const pack = (order: ArtworkRun[], score: Score, split: Split): PackedSheet[] => {
    const sheets: PackedSheet[] = (pinnedSheets ?? []).map((placements) => {
      let free = [area]
      let bottom = area.y
      for (const slot of placements) {
        free = reserve(free, slot, gapX, gapY, split)
        bottom = Math.max(bottom, slot.y + slot.height)
      }
      return { free, placements: [...placements], bottom }
    })
    for (const run of order) {
      for (let copy = 0; copy < run.copies; copy += 1) {
        const placed = sheets.some((sheet) => placeArtwork(sheet, run, gapX, gapY, score, split))
        if (placed) continue
        const empty = { free: [area], placements: [], bottom: area.y }
        if (!placeArtwork(empty, run, gapX, gapY, score, split))
          throw new Error('The artwork could not be arranged.')
        sheets.push(empty)
      }
    }
    return sheets
  }

  const longestSide = (run: ArtworkRun): number => Math.max(run.sizes[0].width, run.sizes[0].height)
  const footprint = (run: ArtworkRun): number => run.sizes[0].width * run.sizes[0].height
  const longestFirst = [...runs].sort(
    (a, b) => longestSide(b) - longestSide(a) || footprint(b) - footprint(a)
  )
  let best = pack(longestFirst, 'area', 'longer')
  const largestFirst = [...runs].sort((a, b) => footprint(b) - footprint(a))
  const widestFirst = [...runs].sort(
    (a, b) =>
      Math.max(...b.sizes.map(({ width }) => width)) -
      Math.max(...a.sizes.map(({ width }) => width))
  )
  const usedLength = (sheets: PackedSheet[]): number =>
    sheets.reduce((length, sheet) => length + sheet.bottom + area.y, 0)
  const candidates = [
    pack(longestFirst, 'length', 'longer'),
    pack(largestFirst, 'length', 'full-height'),
    pack(widestFirst, 'length', 'full-width')
  ]
  // Overlapping free rectangles can recover space across guillotine cuts.
  // Bound the extra search on large rolls to keep editing responsive.
  if (pinnedSheets && runs.length + pinnedSheets.flat().length <= 160) {
    candidates.push(pack(largestFirst, 'length', 'maximal'), pack(longestFirst, 'area', 'maximal'))
  }
  // Fixed stock is consumed by the sheet. Trimmed roll stock is consumed by length.
  for (const candidate of candidates) {
    const lengthDifference = usedLength(candidate) - usedLength(best)
    const sheetDifference = candidate.length - best.length
    if (
      trimLength
        ? lengthDifference < -EPSILON ||
          (Math.abs(lengthDifference) <= EPSILON && sheetDifference < 0)
        : sheetDifference < 0 || (sheetDifference === 0 && lengthDifference < -EPSILON)
    ) {
      best = candidate
    }
  }
  return best.map(({ placements }) => placements)
}

function placeArtwork(
  sheet: PackedSheet,
  run: ArtworkRun,
  gapX: number,
  gapY: number,
  score: Score,
  split: Split
): boolean {
  let best:
    | { placement: Placement; regionIndex: number; primary: number; secondary: number }
    | undefined
  for (const [regionIndex, region] of sheet.free.entries()) {
    for (const size of run.sizes) {
      const reservedWidth = size.width + gapX
      const reservedHeight = size.height + gapY
      const extraWidth = region.width - reservedWidth
      const extraHeight = region.height - reservedHeight
      if (extraWidth < -EPSILON || extraHeight < -EPSILON) continue

      const bottom = region.y + size.height
      const waste = region.width * region.height - reservedWidth * reservedHeight
      const primary = score === 'length' ? Math.max(sheet.bottom, bottom) : waste
      const secondary = score === 'length' ? bottom : Math.min(extraWidth, extraHeight)
      if (
        !best ||
        primary < best.primary - EPSILON ||
        (Math.abs(primary - best.primary) <= EPSILON && secondary < best.secondary - EPSILON)
      ) {
        best = {
          placement: { ...size, itemId: run.itemId, x: region.x, y: region.y },
          regionIndex,
          primary,
          secondary
        }
      }
    }
  }
  if (!best) return false

  const { placement, regionIndex } = best
  if (split === 'maximal') {
    sheet.free = reserve(sheet.free, placement, gapX, gapY, split)
    sheet.placements.push(placement)
    sheet.bottom = Math.max(sheet.bottom, placement.y + placement.height)
    return true
  }
  const region = sheet.free[regionIndex]
  const reservedWidth = placement.width + gapX
  const reservedHeight = placement.height + gapY
  const rightWidth = region.width - reservedWidth
  const bottomHeight = region.height - reservedHeight
  // The right and bottom regions partition the unused corner without overlap.
  const fullHeight = split === 'full-height' || (split === 'longer' && rightWidth > bottomHeight)
  const right = {
    x: region.x + reservedWidth,
    y: region.y,
    width: rightWidth,
    height: fullHeight ? region.height : reservedHeight
  }
  const bottom = {
    x: region.x,
    y: region.y + reservedHeight,
    width: fullHeight ? reservedWidth : region.width,
    height: bottomHeight
  }
  sheet.free.splice(
    regionIndex,
    1,
    ...[right, bottom].filter((area) => area.width > EPSILON && area.height > EPSILON)
  )
  sheet.placements.push(placement)
  sheet.bottom = Math.max(sheet.bottom, placement.y + placement.height)
  return true
}

// Clip every free region against an arbitrary occupied box. For the fast
// partitions the four remnants are disjoint. Maximal rectangles may overlap
// one another, so each subsequent placement must be removed from all of them.
function reserve(free: Rect[], slot: Rect, gapX: number, gapY: number, split: Split): Rect[] {
  const right = slot.x + slot.width + gapX
  const bottom = slot.y + slot.height + gapY
  const result: Rect[] = []
  for (const rect of free) {
    const x2 = rect.x + rect.width
    const y2 = rect.y + rect.height
    if (
      x2 <= slot.x + EPSILON ||
      y2 <= slot.y + EPSILON ||
      rect.x >= right - EPSILON ||
      rect.y >= bottom - EPSILON
    ) {
      result.push(rect)
      continue
    }
    const vertical = split === 'full-height' || (split === 'longer' && rect.height > rect.width)
    const fullX = !vertical
    const fullY = vertical || split === 'maximal'
    const x = fullX ? rect.x : Math.max(rect.x, slot.x)
    const y = fullY ? rect.y : Math.max(rect.y, slot.y)
    const width = (fullX ? x2 : Math.min(x2, right)) - x
    const height = (fullY ? y2 : Math.min(y2, bottom)) - y
    if (slot.y > rect.y + EPSILON) result.push({ x, y: rect.y, width, height: slot.y - rect.y })
    if (bottom < y2 - EPSILON) result.push({ x, y: bottom, width, height: y2 - bottom })
    if (slot.x > rect.x + EPSILON) result.push({ x: rect.x, y, width: slot.x - rect.x, height })
    if (right < x2 - EPSILON) result.push({ x: right, y, width: x2 - right, height })
  }
  if (split !== 'maximal') return result
  return result.filter(
    (a, i) =>
      !result.some(
        (b, j) =>
          i !== j &&
          (j < i || b.width > a.width || b.height > a.height) &&
          a.x >= b.x &&
          a.y >= b.y &&
          a.x + a.width <= b.x + b.width &&
          a.y + a.height <= b.y + b.height
      )
  )
}
