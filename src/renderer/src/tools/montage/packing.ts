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

type Split = 'longer' | 'full-width' | 'full-height'
type Score = 'area' | 'length'
const EPSILON = 1e-7

export function packMontage(
  runs: ArtworkRun[],
  area: Rect,
  gapX: number,
  gapY: number,
  trimLength: boolean
): Placement[][] {
  const pack = (order: ArtworkRun[], score: Score, split: Split): PackedSheet[] => {
    const sheets: PackedSheet[] = []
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
