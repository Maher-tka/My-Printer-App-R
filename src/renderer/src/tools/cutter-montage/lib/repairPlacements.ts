import type { CutterProject, PlacedPiece } from '../types'
import { relocatePlacedPiecesNearest } from './nesting'
import { detectOverlaps } from './nestingStrategies'
import {
  prepareCutterPreflightLayout,
  runCutterPreflight,
  type CutterPreflightReport
} from './preflight'
import { getPlacedSheetIndex } from './productionSheets'

export function canRepairPlacements(placed: PlacedPiece[], report: CutterPreflightReport): boolean {
  const affected = new Set([
    ...report.outOfBoundsIds,
    ...report.safeAreaOutOfBoundsIds,
    ...report.overlapIds
  ])
  return placed.some(({ id, locked }) => !locked && affected.has(id))
}

/** Plan the entire repair first. Locked copies and unaffected sheets remain fixed. */
export function repairPlacements(
  project: CutterProject,
  report: CutterPreflightReport
): { placements: PlacedPiece[]; movedCount: number } | { error: string } {
  const layout = prepareCutterPreflightLayout(project)
  if (layout.productionGeometry.invalidPlacedPieceIds.length) {
    return { error: 'Fix invalid cut shapes before repairing placements.' }
  }
  const placed = layout.placedPiecesWithValidProductionBounds
  const byId = new Map(placed.map((piece) => [piece.id, piece]))
  const move = new Set(
    [...report.outOfBoundsIds, ...report.safeAreaOutOfBoundsIds].filter(
      (id) => byId.has(id) && !byId.get(id)?.locked
    )
  )
  for (const [left, right] of detectOverlaps(placed)) {
    if (move.has(left) || move.has(right)) continue
    if (!byId.get(right)?.locked) move.add(right)
    else if (!byId.get(left)?.locked) move.add(left)
  }
  if (!move.size) return { error: 'Unlock or move an affected piece to repair these placements.' }

  const sheets = new Set(placed.filter((piece) => move.has(piece.id)).map(getPlacedSheetIndex))
  const updates = new Map<string, PlacedPiece>()
  for (const sheetIndex of sheets) {
    const sheet = placed.filter((piece) => getPlacedSheetIndex(piece) === sheetIndex)
    const relocated = relocatePlacedPiecesNearest(
      sheet.filter((piece) => move.has(piece.id)),
      sheet.filter((piece) => !move.has(piece.id)),
      project.sheet
    )
    if (!relocated) {
      return {
        error:
          'The affected pieces need more free space. Move or unlock nearby pieces and try again.'
      }
    }
    for (const piece of relocated) updates.set(piece.id, piece)
  }
  const placements = project.placedPieces.map((piece) => updates.get(piece.id) ?? piece)
  const after = runCutterPreflight({ ...project, placedPieces: placements })
  const remaining = after.issues.filter(({ severity }) => severity !== 'info')
  const beforeByIssue = new Map(
    report.issues.map((issue) => [issue.id, new Set(issue.placedPieceIds)])
  )
  if (
    remaining.some(
      ({ id, placedPieceIds }) =>
        !beforeByIssue.has(id) ||
        placedPieceIds.some((pieceId) => !beforeByIssue.get(id)?.has(pieceId))
    )
  )
    return {
      error:
        'Repair would create another production issue. Use Checks to locate and move the affected pieces.'
    }
  const placementIssueCount = (value: CutterPreflightReport) =>
    value.outOfBoundsIds.length + value.safeAreaOutOfBoundsIds.length + value.overlapIds.length
  if (placementIssueCount(after) >= placementIssueCount(report)) {
    return { error: 'Move or unlock an affected piece to make room for the repair.' }
  }

  const movedCount = project.placedPieces.filter((piece) => {
    const moved = updates.get(piece.id)
    return (
      moved && (Math.abs(moved.xCm - piece.xCm) > 1e-9 || Math.abs(moved.yCm - piece.yCm) > 1e-9)
    )
  }).length
  return movedCount
    ? { placements, movedCount }
    : { error: 'Move or unlock an affected piece to make room for the repair.' }
}
