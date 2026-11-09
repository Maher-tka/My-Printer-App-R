import type { CutterLayoutResult, CutterSheetSettings, PiecePreset, PlacedPiece } from '../types'
import { runRustLayout } from '../../../rust-layout/engine'
import {
  getCutterOrderLimitMessage,
  MAX_CUTTER_JOB_COPIES,
  CUTTER_QUANTITY_LIMIT_MESSAGE
} from './layoutLimits'
import { getSafeArea } from './cutterLayout'
import { getPlacedProductionBounds as getPlacedPresetProductionBounds } from './cutlineGenerator'
import { createPlacedPieceFromPreset, refreshPlacedPieceFromPreset } from './piecePresets'
import { mmToCm, roundUpToStep } from './units'
import { calculateUsedArea, sortPiecesForNesting } from './nestingStrategies'
import {
  getPlacedSheetIndex,
  getProductionSheetCount,
  PRODUCTION_SHEET_WIDTH_CM
} from './productionSheets'

const GEOMETRY_EPSILON_CM = 1e-9

export function autoArrangePieces(
  pieces: PiecePreset[],
  settings: CutterSheetSettings,
  existingPieces: PlacedPiece[] = []
): CutterLayoutResult {
  const limitMessage = getCutterOrderLimitMessage(pieces)
  if (limitMessage || existingPieces.length > MAX_CUTTER_JOB_COPIES) {
    const kept = existingPieces.length <= MAX_CUTTER_JOB_COPIES ? existingPieces : []
    return {
      placedPieces: kept,
      placedCount: kept.length,
      requestedCount: kept.length,
      usedHeightCm: 0,
      sheetCount: getProductionSheetCount(kept),
      warning: limitMessage ?? CUTTER_QUANTITY_LIMIT_MESSAGE
    }
  }
  const safeArea = getSafeArea(settings)
  const spacingCm = mmToCm(settings.spacingMm)
  const gridStep = settings.snapToGrid ? settings.gridStepCm : 0.1
  const piecesById = new Map(pieces.map((piece) => [piece.id, piece]))
  const refreshedExistingPieces = existingPieces.map((placed) => {
    const piece = piecesById.get(placed.presetId)
    return piece ? refreshPlacedPieceFromPreset(placed, piece) : placed
  })
  const placedPieces = settings.preserveManualPositions
    ? refreshedExistingPieces
    : refreshedExistingPieces.filter((piece) => piece.locked)
  const retainedCountByPreset = new Map<string, number>()
  for (const placed of placedPieces) {
    retainedCountByPreset.set(
      placed.presetId,
      (retainedCountByPreset.get(placed.presetId) ?? 0) + 1
    )
  }
  const requestedCount = pieces.reduce((total, piece) => total + piece.quantity, 0)
  const result = (warning?: string): CutterLayoutResult => {
    const lastSheet = getProductionSheetCount(placedPieces) - 1
    return {
      placedPieces,
      placedCount: placedPieces.length,
      requestedCount,
      usedHeightCm: placedPieces.reduce((bottom, placed) => {
        if (getPlacedSheetIndex(placed) !== lastSheet) return bottom
        const bounds = getCachedProductionBounds(placed)
        return Math.max(bottom, bounds.yCm + bounds.heightCm)
      }, 0),
      sheetCount: getProductionSheetCount(placedPieces),
      ...calculateUsedArea(placedPieces, settings),
      ...(warning ? { warning } : {})
    }
  }

  const unplacedWarning = (piece: PiecePreset) => {
    const remainingCount = requestedCount - placedPieces.length
    return `${remainingCount} piece(s) exceed the ${PRODUCTION_SHEET_WIDTH_CM} x ${settings.heightCm} cm production limit. First unplaced: ${piece.displayName}.`
  }
  const runs = sortPiecesForNesting(pieces, settings).map((piece) => ({
    piece,
    options: getPlacementOptions(piece, settings),
    copies: Math.max(0, piece.quantity - (retainedCountByPreset.get(piece.id) ?? 0))
  }))
  const retained = placedPieces.map((placed) => ({
    sheetIndex: getPlacedSheetIndex(placed),
    bounds: getCachedProductionBounds(placed)
  }))
  const rust = runRustLayout('cutterNest', {
    safeArea,
    spacingCm,
    gridStep,
    retained,
    singleSheet: false,
    runs: runs.map(({ options, copies }) => ({ options, copies }))
  })
  const checked = verifyRustArrangement(rust, runs, retained, safeArea, spacingCm)
  if (checked) {
    placedPieces.push(...checked.pieces)
    return result(checked.unplaced ? unplacedWarning(checked.unplaced) : undefined)
  }

  // Keep independent free regions so a tall side copy cannot raise a whole row.
  const freeSheets: Bounds[][] = []
  const lastRetainedSheet = placedPieces.reduce(
    (last, placed) => Math.max(last, getPlacedSheetIndex(placed)),
    0
  )
  for (let index = 0; index <= lastRetainedSheet; index += 1) {
    let free = [{ ...safeArea }]
    for (const placed of placedPieces) {
      if (getPlacedSheetIndex(placed) === index) {
        free = subtractFootprint(free, getCachedProductionBounds(placed), spacingCm)
      }
    }
    freeSheets.push(free)
  }

  for (const { piece, options: footprints, copies } of runs) {
    for (let copy = 0; copy < copies; copy += 1) {
      let sheetIndex = 0
      let placement: AvailablePlacement | null = null
      // Fill holes on earlier sheets before using more material.
      for (; sheetIndex < freeSheets.length; sheetIndex += 1) {
        placement = findAvailablePlacement(footprints, freeSheets[sheetIndex], safeArea, gridStep)
        if (placement) break
      }
      if (!placement) {
        placement = findAvailablePlacement(footprints, [safeArea], safeArea, gridStep)
        if (!placement) {
          return result(unplacedWarning(piece))
        }
        freeSheets.push([{ ...safeArea }])
      }

      // Snap the physical footprint; preserve exact artwork/CutContour offsets.
      const nextPlaced = materializePlacement(piece, placement, sheetIndex)
      placedPieces.push(nextPlaced)
      freeSheets[sheetIndex] = subtractFootprint(
        freeSheets[sheetIndex],
        nextPlaced.productionBoundsCm,
        spacingCm
      )
    }
  }

  return result()
}

/** Calculate capacity with the same hole-filling and rotation rules as arrangement. */
export function getPieceCapacityForTargetLength(
  piece: PiecePreset,
  settings: CutterSheetSettings,
  targetLengthCm: number
): number {
  const safeArea = getSafeArea({ ...settings, heightCm: targetLengthCm })
  const spacingCm = mmToCm(settings.spacingMm)
  const gridStep = settings.snapToGrid ? settings.gridStepCm : 0.1
  const footprints = getPlacementOptions(piece, settings)
  const rust = runRustLayout('cutterCapacity', {
    safeArea,
    spacingCm,
    gridStep,
    retained: [],
    singleSheet: true,
    runs: [{ options: footprints, copies: MAX_CUTTER_JOB_COPIES + 1 }]
  })
  if (
    typeof rust === 'number' &&
    Number.isInteger(rust) &&
    rust >= 0 &&
    rust <= MAX_CUTTER_JOB_COPIES + 1
  )
    return rust
  let free = [{ ...safeArea }]
  let capacity = 0

  while (capacity <= MAX_CUTTER_JOB_COPIES) {
    const placement = findAvailablePlacement(footprints, free, safeArea, gridStep)
    if (!placement) break
    capacity += 1
    free = subtractFootprint(
      free,
      { ...placement.footprint, xCm: placement.xCm, yCm: placement.yCm },
      spacingCm
    )
  }
  return capacity
}

export function createCutterId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Relocate existing copies into the nearest free regions without changing their geometry or IDs. */
export function relocatePlacedPiecesNearest(
  displaced: PlacedPiece[],
  fixed: PlacedPiece[],
  settings: CutterSheetSettings
): PlacedPiece[] | null {
  const safeArea = getSafeArea(settings)
  const spacingCm = mmToCm(settings.spacingMm)
  // Give larger copies first choice of the available holes.
  const sorted = [...displaced].sort((a, b) => {
    const first = getCachedProductionBounds(a)
    const second = getCachedProductionBounds(b)
    return second.widthCm * second.heightCm - first.widthCm * first.heightCm
  })
  const rust = runRustLayout('cutterRelocate', {
    safeArea,
    spacingCm,
    gridStep: settings.snapToGrid ? settings.gridStepCm : null,
    fixed: fixed.map(getCachedProductionBounds),
    displaced: sorted.map(getCachedProductionBounds)
  })
  if (
    Array.isArray(rust) &&
    rust.length === sorted.length &&
    rust.every(
      (position, index) =>
        position &&
        Number.isFinite(position.xCm) &&
        Number.isFinite(position.yCm) &&
        contains(safeArea, {
          ...getCachedProductionBounds(sorted[index]),
          xCm: position.xCm,
          yCm: position.yCm
        })
    )
  )
    return sorted.map((placed, index) => moveToBounds(placed, rust[index]))

  let free: Bounds[] = [{ ...safeArea }]
  for (const placed of fixed) {
    free = subtractFootprint(free, getCachedProductionBounds(placed), spacingCm)
  }
  const relocated: PlacedPiece[] = []
  for (const placed of sorted) {
    const bounds = getCachedProductionBounds(placed)
    let best: { xCm: number; yCm: number; distance: number } | null = null
    for (const region of free) {
      const maxX = region.xCm + region.widthCm - bounds.widthCm
      const maxY = region.yCm + region.heightCm - bounds.heightCm
      if (maxX < region.xCm - GEOMETRY_EPSILON_CM || maxY < region.yCm - GEOMETRY_EPSILON_CM)
        continue
      const xCm = nearestCoordinate(bounds.xCm, region.xCm, maxX, safeArea.xCm, settings)
      const yCm = nearestCoordinate(bounds.yCm, region.yCm, maxY, safeArea.yCm, settings)
      if (xCm === null || yCm === null) continue
      const distance = (xCm - bounds.xCm) ** 2 + (yCm - bounds.yCm) ** 2
      if (!best || distance < best.distance - GEOMETRY_EPSILON_CM) best = { xCm, yCm, distance }
    }
    if (!best) return null
    const next = moveToBounds(placed, best)
    relocated.push(next)
    free = subtractFootprint(free, next.productionBoundsCm, spacingCm)
  }
  return relocated
}

function moveToBounds(placed: PlacedPiece, { xCm, yCm }: Pick<Bounds, 'xCm' | 'yCm'>) {
  const bounds = getCachedProductionBounds(placed)
  return {
    ...placed,
    xCm: placed.xCm + xCm - bounds.xCm,
    yCm: placed.yCm + yCm - bounds.yCm,
    productionBoundsCm: { ...bounds, xCm, yCm }
  }
}

function nearestCoordinate(
  preferred: number,
  min: number,
  max: number,
  safeEdge: number,
  settings: CutterSheetSettings
): number | null {
  const clamped = Math.min(Math.max(preferred, min), max)
  if (!settings.snapToGrid) return clamped
  const step = Math.max(settings.gridStepCm, 0.01)
  const candidates = [
    Math.round(clamped / step) * step,
    roundUpToStep(min, step),
    Math.floor((max + GEOMETRY_EPSILON_CM) / step) * step,
    ...(Math.abs(min - safeEdge) < GEOMETRY_EPSILON_CM ? [safeEdge] : [])
  ].filter((value) => value >= min - GEOMETRY_EPSILON_CM && value <= max + GEOMETRY_EPSILON_CM)
  candidates.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))
  return candidates[0] ?? null
}

type Bounds = { xCm: number; yCm: number; widthCm: number; heightCm: number }
type PlacementOption = { footprint: Bounds; rotation: 0 | 90 }
type AvailablePlacement = PlacementOption & { xCm: number; yCm: number }

function materializePlacement(
  piece: PiecePreset,
  placement: AvailablePlacement,
  sheetIndex: number
) {
  const placed = createPlacedPieceFromPreset(
    piece,
    placement.xCm - placement.footprint.xCm,
    placement.yCm - placement.footprint.yCm,
    placement.rotation
  )
  return {
    ...placed,
    sheetIndex,
    productionBoundsCm: getPlacedPresetProductionBounds(placed, piece)
  }
}

/** The Rust result must still fit the real transformed artwork and cut contour. */
function verifyRustArrangement(
  value: unknown,
  runs: { piece: PiecePreset; options: PlacementOption[]; copies: number }[],
  retained: { sheetIndex: number; bounds: Bounds }[],
  safeArea: Bounds,
  spacing: number
): { pieces: PlacedPiece[]; unplaced?: PiecePreset } | undefined {
  if (!value || typeof value !== 'object') return
  const { placements, firstUnplacedRun } = value as {
    placements?: (AvailablePlacement & { runIndex: number; sheetIndex: number })[]
    firstUnplacedRun?: number | null
  }
  if (!Array.isArray(placements) || placements.length > MAX_CUTTER_JOB_COPIES) return
  const next: PlacedPiece[] = []
  const occupied = new Map<number, Bounds[]>()
  const add = (sheet: number, bounds: Bounds) => {
    const list = occupied.get(sheet) ?? []
    list.push(bounds)
    occupied.set(sheet, list)
  }
  let lastSheet = 0
  for (const { sheetIndex, bounds } of retained) {
    add(sheetIndex, bounds)
    lastSheet = Math.max(lastSheet, sheetIndex)
  }

  let index = 0
  for (const [runIndex, { piece, options, copies }] of runs.entries()) {
    for (let copy = 0; copy < copies; copy += 1) {
      if (index === placements.length) {
        const canFitEmptySheet = findAvailablePlacement(options, [safeArea], safeArea, 0)
        if (firstUnplacedRun === runIndex && !canFitEmptySheet)
          return { pieces: next, unplaced: piece }
        return
      }
      const placement = placements[index++]
      if (
        !placement ||
        placement.runIndex !== runIndex ||
        !Number.isInteger(placement.sheetIndex) ||
        placement.sheetIndex < 0 ||
        placement.sheetIndex > lastSheet + 1 ||
        !Number.isFinite(placement.xCm) ||
        !Number.isFinite(placement.yCm)
      )
        return
      const option = options.find(({ rotation }) => rotation === placement.rotation)
      if (!option) return
      const { sheetIndex, xCm, yCm } = placement
      const materialized = materializePlacement(piece, { ...option, xCm, yCm }, sheetIndex)
      const bounds = materialized.productionBoundsCm
      if (
        !contains(safeArea, bounds) ||
        Math.abs(bounds.xCm - xCm) > GEOMETRY_EPSILON_CM ||
        Math.abs(bounds.yCm - yCm) > GEOMETRY_EPSILON_CM ||
        (occupied.get(sheetIndex) ?? []).some(
          (other) =>
            bounds.xCm < other.xCm + other.widthCm + spacing - GEOMETRY_EPSILON_CM &&
            bounds.xCm + bounds.widthCm + spacing > other.xCm + GEOMETRY_EPSILON_CM &&
            bounds.yCm < other.yCm + other.heightCm + spacing - GEOMETRY_EPSILON_CM &&
            bounds.yCm + bounds.heightCm + spacing > other.yCm + GEOMETRY_EPSILON_CM
        )
      )
        return
      lastSheet = Math.max(lastSheet, sheetIndex)
      add(sheetIndex, bounds)
      next.push(materialized)
    }
  }
  if (index === placements.length && firstUnplacedRun === null) return { pieces: next }
}

function getPlacementOptions(piece: PiecePreset, settings: CutterSheetSettings): PlacementOption[] {
  const rotations: Array<0 | 90> = settings.allowRotation && piece.rotationAllowed ? [0, 90] : [0]
  return rotations.map((rotation) => ({
    rotation,
    footprint: getPlacedPresetProductionBounds(
      createPlacedPieceFromPreset(piece, 0, 0, rotation),
      piece
    )
  }))
}

function findAvailablePlacement(
  options: PlacementOption[],
  free: Bounds[],
  safeArea: Bounds,
  gridStep: number
): AvailablePlacement | null {
  let best: AvailablePlacement | null = null
  for (const region of free) {
    // Keep the safe-area edge exact, even when the margin itself is off-grid.
    const xCm =
      region.xCm <= safeArea.xCm + GEOMETRY_EPSILON_CM
        ? safeArea.xCm
        : roundUpToStep(region.xCm, gridStep)
    const yCm =
      region.yCm <= safeArea.yCm + GEOMETRY_EPSILON_CM
        ? safeArea.yCm
        : roundUpToStep(region.yCm, gridStep)
    for (const option of options) {
      if (
        xCm + option.footprint.widthCm > region.xCm + region.widthCm + GEOMETRY_EPSILON_CM ||
        yCm + option.footprint.heightCm > region.yCm + region.heightCm + GEOMETRY_EPSILON_CM
      )
        continue
      if (
        !best ||
        yCm < best.yCm - GEOMETRY_EPSILON_CM ||
        (Math.abs(yCm - best.yCm) <= GEOMETRY_EPSILON_CM &&
          (xCm < best.xCm - GEOMETRY_EPSILON_CM ||
            (Math.abs(xCm - best.xCm) <= GEOMETRY_EPSILON_CM && option.rotation < best.rotation)))
      ) {
        best = { ...option, xCm, yCm }
      }
    }
  }
  return best
}

/** Split into maximal free rectangles, retaining holes above/beside each copy. */
function subtractFootprint(free: Bounds[], bounds: Bounds, spacingCm: number): Bounds[] {
  const left = bounds.xCm - spacingCm
  const top = bounds.yCm - spacingCm
  const right = bounds.xCm + bounds.widthCm + spacingCm
  const bottom = bounds.yCm + bounds.heightCm + spacingCm
  const next: Bounds[] = []
  for (const region of free) {
    const regionRight = region.xCm + region.widthCm
    const regionBottom = region.yCm + region.heightCm
    if (
      right <= region.xCm + GEOMETRY_EPSILON_CM ||
      left >= regionRight - GEOMETRY_EPSILON_CM ||
      bottom <= region.yCm + GEOMETRY_EPSILON_CM ||
      top >= regionBottom - GEOMETRY_EPSILON_CM
    ) {
      next.push(region)
      continue
    }
    if (left > region.xCm + GEOMETRY_EPSILON_CM) {
      next.push({ ...region, widthCm: left - region.xCm })
    }
    if (right < regionRight - GEOMETRY_EPSILON_CM) {
      next.push({ ...region, xCm: right, widthCm: regionRight - right })
    }
    if (top > region.yCm + GEOMETRY_EPSILON_CM) {
      next.push({ ...region, heightCm: top - region.yCm })
    }
    if (bottom < regionBottom - GEOMETRY_EPSILON_CM) {
      next.push({ ...region, yCm: bottom, heightCm: regionBottom - bottom })
    }
  }
  // The split rectangles intentionally overlap. Remove redundant contained ones.
  return next.filter(
    (region, index) =>
      !next.some(
        (other, otherIndex) =>
          index !== otherIndex &&
          contains(other, region) &&
          (otherIndex < index || !contains(region, other))
      )
  )
}

function contains(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.xCm >= outer.xCm - GEOMETRY_EPSILON_CM &&
    inner.yCm >= outer.yCm - GEOMETRY_EPSILON_CM &&
    inner.xCm + inner.widthCm <= outer.xCm + outer.widthCm + GEOMETRY_EPSILON_CM &&
    inner.yCm + inner.heightCm <= outer.yCm + outer.heightCm + GEOMETRY_EPSILON_CM
  )
}

function getCachedProductionBounds(placed: PlacedPiece): {
  xCm: number
  yCm: number
  widthCm: number
  heightCm: number
} {
  return (
    placed.productionBoundsCm ?? {
      xCm: placed.xCm,
      yCm: placed.yCm,
      widthCm: placed.widthCm,
      heightCm: placed.heightCm
    }
  )
}
