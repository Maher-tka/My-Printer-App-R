import type { NumberArtwork, SequentialProject, SequentialSettings } from '../types'
import { createDefaultSequentialProject } from './layout'
import { keepInside, labelCenter, placeAt } from './labels'

type Size = Pick<SequentialSettings, 'ticketWidthMm' | 'ticketHeightMm'>
const round = (value: number) => Math.round(value * 1000) / 1000

export function sheetFits(s: SequentialSettings, aspect: number) {
  const width = s.sheetWidthMm - 2 * s.marginMm
  const height = s.sheetHeightMm - 2 * s.marginMm
  const gap = s.gapMm
  const fits: (Size & { columns: number; rows: number; capacity: number })[] = []
  if (!(width >= 1 && height >= 1 && gap >= 0 && aspect > 0)) return fits
  // Each distinct grid starts when one more row or column just fits.
  const largest = Math.min(width, height * aspect)
  const widths = new Set([largest])
  for (let count = 2; count <= 24; count++) {
    widths.add((width + gap) / count - gap)
    widths.add(((height + gap) / count - gap) * aspect)
  }
  const seen = new Set<number>()
  for (const w of [...widths].sort((a, b) => b - a)) {
    if (w <= 0 || w > largest + 1e-8) continue
    // Keep both dimensions at full precision. Rounding them independently can
    // introduce a border between the trim line and the image.
    const ticketWidthMm = Math.min(w, largest)
    const ticketHeightMm = ticketWidthMm / aspect
    if (ticketWidthMm < 1 || ticketHeightMm < 1) continue
    const columns = Math.floor((width + gap + 1e-8) / (ticketWidthMm + gap))
    const rows = Math.floor((height + gap + 1e-8) / (ticketHeightMm + gap))
    const capacity = columns * rows
    if (!capacity || capacity > 10000 || seen.has(capacity)) continue
    seen.add(capacity)
    fits.push({ ticketWidthMm, ticketHeightMm, columns, rows, capacity })
  }
  return fits
}

export function ticketAspect({ front, settings: s }: SequentialProject) {
  return front && s.lockAspectRatio !== false
    ? front.widthMm / front.heightMm
    : s.ticketWidthMm / s.ticketHeightMm
}

export function resizeTickets(project: SequentialProject, size: Size): SequentialProject {
  const { ticketWidthMm } = size
  const ticketHeightMm =
    project.front && project.settings.lockAspectRatio !== false
      ? ticketWidthMm / ticketAspect(project)
      : size.ticketHeightMm
  const sx = ticketWidthMm / project.settings.ticketWidthMm
  const sy = ticketHeightMm / project.settings.ticketHeightMm
  const settings = {
    ...project.settings,
    ticketWidthMm,
    ticketHeightMm,
    offsetXMm: 0,
    offsetYMm: 0
  }
  return {
    ...project,
    settings,
    positions: project.positions.map((p) => {
      // Scale the placement point with the artwork. Type stays undistorted
      // when the operator changes one axis independently.
      const point = labelCenter(p, project.settings)
      const scale = Math.abs(sx - sy) < 1e-8 ? sx : 1
      return placeAt(
        {
          ...p,
          fontSizePt: Math.max(4, Math.min(200, round(p.fontSizePt * scale))),
          ...(p.box && {
            box: { ...p.box, paddingMm: Math.min(100, round(p.box.paddingMm * scale)) }
          })
        },
        settings,
        { x: point.x * sx, y: point.y * sy }
      )
    })
  }
}

function printableSize(
  s: SequentialSettings,
  size: Size,
  aspect = size.ticketWidthMm / size.ticketHeightMm
): Size {
  if (
    size.ticketWidthMm <= s.sheetWidthMm - 2 * s.marginMm &&
    size.ticketHeightMm <= s.sheetHeightMm - 2 * s.marginMm
  )
    return size
  const fits = sheetFits(s, aspect)
  if (!fits.length) return size
  // Recover an extra row when it costs at most 5% of the largest printable width.
  return fits.filter((f) => f.ticketWidthMm >= fits[0].ticketWidthMm * 0.95).pop()!
}

export function fitSheet(
  project: SequentialProject,
  size: Size = project.settings
): SequentialProject {
  const fitted = printableSize(project.settings, size)
  return fitted === project.settings ? project : resizeTickets(project, fitted)
}

export function changeTicketDimension(
  project: SequentialProject,
  axis: 'width' | 'height',
  value: number
) {
  const s = project.settings
  if (s.lockAspectRatio === false) {
    const limit = (axis === 'width' ? s.sheetWidthMm : s.sheetHeightMm) - 2 * s.marginMm
    const dimension = Math.max(1, Math.min(value, limit))
    return resizeTickets(project, {
      ticketWidthMm: axis === 'width' ? dimension : s.ticketWidthMm,
      ticketHeightMm: axis === 'height' ? dimension : s.ticketHeightMm
    })
  }
  const ratio = ticketAspect(project)
  const width = Math.max(1, ratio, axis === 'width' ? value : value * ratio)
  return fitSheet(project, { ticketWidthMm: width, ticketHeightMm: width / ratio })
}

export function setAspectLock(project: SequentialProject, locked: boolean) {
  const next = { ...project, settings: { ...project.settings, lockAspectRatio: locked } }
  return locked && project.front
    ? changeTicketDimension(next, 'width', project.settings.ticketWidthMm)
    : next
}

export function setFrontArtwork(
  project: SequentialProject,
  front: NumberArtwork
): SequentialProject {
  const s = project.settings
  if (s.lockAspectRatio === false && project.positions.length)
    return fitSheet({ ...project, front })
  const aspect = front.widthMm / front.heightMm
  const initialWidth = project.front
    ? Math.min(s.ticketWidthMm, s.ticketHeightMm * aspect)
    : front.widthMm
  const naturalSize = {
    ticketWidthMm: initialWidth,
    ticketHeightMm: initialWidth / aspect
  }
  const fitted =
    s.lockAspectRatio === false ? printableSize(s, s) : printableSize(s, naturalSize, aspect)
  const defaults = createDefaultSequentialProject().positions
  const first =
    !project.front &&
    (!project.positions.length ||
      (project.positions.length === 1 &&
        JSON.stringify(project.positions[0]) === JSON.stringify(defaults[0])))
  const result = resizeTickets({ ...project, front }, fitted)
  if (first) {
    result.positions = [
      keepInside(
        {
          ...defaults[0],
          xMm: round(Math.min(10, result.settings.ticketWidthMm * 0.08)),
          yMm: round(Math.min(10, result.settings.ticketHeightMm * 0.1)),
          fontSizePt: Math.max(
            4,
            Math.min(
              14,
              round(Math.min(result.settings.ticketHeightMm, result.settings.ticketWidthMm) * 0.35)
            )
          )
        },
        result.settings
      )
    ]
  }
  return result
}

/** Older templates may contain a solid number background or a wider trim box.
 * Keep the original visible artwork and each label's location relative to it. */
export function openTicketTemplate(project: SequentialProject): SequentialProject {
  const { front, settings: s } = project
  const positions = project.positions.map((p) => {
    if (!('cover' in p)) return p
    const { cover: _legacyBackground, ...text } = p
    return text
  })
  if (!front || s.lockAspectRatio === false) return { ...project, positions }
  const aspect = front.widthMm / front.heightMm
  const ticketWidthMm = Math.min(s.ticketWidthMm, s.ticketHeightMm * aspect)
  const ticketHeightMm = ticketWidthMm / aspect
  const dx = (s.ticketWidthMm - ticketWidthMm) / 2
  const dy = (s.ticketHeightMm - ticketHeightMm) / 2
  if (dx < 1e-8 && dy < 1e-8) return { ...project, positions }
  const settings = { ...s, ticketWidthMm, ticketHeightMm }
  return {
    ...project,
    settings,
    positions: positions.map((p) =>
      keepInside({ ...p, xMm: p.xMm - dx, yMm: p.yMm - dy }, settings)
    )
  }
}
