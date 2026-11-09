import {
  MAX_RUST_CUTTER_PIECES,
  type CutterOverlapRequest
} from '../../../../../shared/cutter-overlap-request'
import type { CutterProject } from '../types'
import { getPlacedSheetIndex } from './productionSheets'
import { detectOverlaps } from './nestingStrategies'
import {
  prepareCutterPreflightLayout,
  runCutterPreflight,
  type CutterPreflightReport
} from './preflight'

export async function checkCutterExportPreflight(
  project: CutterProject,
  baseline: CutterPreflightReport,
  check: ((request: CutterOverlapRequest) => Promise<{ pairs?: [number, number][] }>) | undefined
): Promise<CutterPreflightReport> {
  if (
    !check ||
    project.placedPieces.length < 2 ||
    project.placedPieces.length > MAX_RUST_CUTTER_PIECES
  )
    return baseline
  const layout = prepareCutterPreflightLayout(project)
  const placed = layout.placedPiecesWithValidProductionBounds
  if (placed.length !== project.placedPieces.length) return baseline
  const indexById = new Map(placed.map(({ id }, index) => [id, index]))
  if (indexById.size !== placed.length) return baseline

  const reference: [number, number][] = detectOverlaps(placed, false).map(([left, right]) => [
    indexById.get(left)!,
    indexById.get(right)!
  ])
  const pieces = placed.map((piece) => {
    const { xCm, yCm, widthCm, heightCm } = piece.productionBoundsCm
    return {
      sheet: getPlacedSheetIndex(piece),
      bounds: { x: xCm, y: yCm, width: widthCm, height: heightCm }
    }
  })
  try {
    const result = await check({ pieces, reference })
    if (result.pairs && JSON.stringify(result.pairs) === JSON.stringify(reference)) {
      return runCutterPreflight(
        project,
        layout,
        result.pairs.map(([left, right]) => [placed[left].id, placed[right].id])
      )
    }
  } catch {
    // Export remains available with the TypeScript preflight when the worker fails.
  }
  return baseline
}
