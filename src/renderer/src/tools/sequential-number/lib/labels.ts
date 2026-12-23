import { StandardFontEmbedder } from 'pdf-lib'
import { FontNames } from '@pdf-lib/standard-fonts'
import type { NumberPosition, SequentialSettings } from '../types'
import { formatSequenceNumber, positionLabel } from './layout'

const font = StandardFontEmbedder.for(FontNames.Helvetica)
const mm = (pt: number) => (pt * 25.4) / 72
const round = (n: number) => Math.round(n * 1000) / 1000

/** Local coordinates start at the alignment anchor, at the top of the capitals.
 * All rotations are clockwise in the editor's top-left coordinate system. */
export function rotatePoint(x: number, y: number, rotation: NumberPosition['rotation']) {
  switch (rotation) {
    case 90:
      return { x: -y, y: x }
    case 180:
      return { x: -x, y: -y }
    case 270:
      return { x: y, y: -x }
    default:
      return { x, y }
  }
}

export function labelGeometry(p: NumberPosition, label: string) {
  const size = mm(p.fontSizePt)
  const baseline = font.heightOfFontAtSize(size, { descender: false })
  const height = font.heightOfFontAtSize(size)
  // Invalid input can be present while editing. Preflight blocks it from export.
  const width = font.widthOfTextAtSize(label.replace(/[^\x20-\x7e\xa0-\xff]/g, '?'), size)
  const align = p.align === 'left' ? 0 : p.align === 'right' ? 1 : 0.5
  const left = -width * align
  const pad = p.box?.paddingMm ?? 0
  const a = rotatePoint(left - pad, -pad, p.rotation)
  const b = rotatePoint(left + width + pad, height + pad, p.rotation)
  return {
    pad,
    size,
    baseline,
    left,
    width,
    height,
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxY: Math.max(a.y, b.y)
  }
}

export function lastLabel(p: NumberPosition, s: SequentialSettings) {
  return positionLabel(p, formatSequenceNumber(s, Math.max(0, s.quantity - 1)))
}

export function positionProblem(p: NumberPosition, s: SequentialSettings): string | null {
  if (
    p.box &&
    (!/^#[0-9a-f]{6}$/i.test(p.box.color) ||
      !Number.isFinite(p.box.paddingMm) ||
      p.box.paddingMm < 0 ||
      p.box.paddingMm > 100)
  )
    return 'Invalid background box.'
  if (
    ![p.xMm, p.yMm, p.fontSizePt].every(Number.isFinite) ||
    p.fontSizePt < 4 ||
    p.fontSizePt > 200 ||
    !/^#[0-9a-f]{6}$/i.test(p.color) ||
    !['left', 'center', 'right'].includes(p.align) ||
    ![0, 90, 180, 270].includes(p.rotation ?? 0)
  )
    return 'Use a valid position, color, alignment, rotation and a 4–200 pt font.'
  if (p.kind === 'text' && (!p.text?.trim() || p.text.length > 200 || /[^\x20-\x7e]/.test(p.text)))
    return 'Fixed text must contain 1–200 printable English letters, numbers or symbols.'
  const g = labelGeometry(p, lastLabel(p, s))
  if (
    p.xMm + g.minX < -0.003 ||
    p.xMm + g.maxX > s.ticketWidthMm + 0.003 ||
    p.yMm + g.minY < -0.003 ||
    p.yMm + g.maxY > s.ticketHeightMm + 0.003
  )
    return 'This label is outside the ticket. Move it or reduce its size.'
  return null
}

export function keepInside(p: NumberPosition, s: SequentialSettings): NumberPosition {
  const g = labelGeometry(p, lastLabel(p, s))
  const clamp = (value: number, low: number, high: number, length: number) =>
    round(Math.max(0, Math.min(length, Math.max(-low, Math.min(value, length - high)))))
  return {
    ...p,
    xMm: clamp(p.xMm, g.minX, g.maxX, s.ticketWidthMm),
    yMm: clamp(p.yMm, g.minY, g.maxY, s.ticketHeightMm)
  }
}

export function labelCenter(p: NumberPosition, s: SequentialSettings) {
  const g = labelGeometry(p, lastLabel(p, s))
  const delta = rotatePoint(g.left + g.width / 2, g.baseline / 2, p.rotation)
  return { x: p.xMm + delta.x, y: p.yMm + delta.y }
}

export function placeAt(p: NumberPosition, s: SequentialSettings, point: { x: number; y: number }) {
  const current = labelCenter(p, s)
  return keepInside({ ...p, xMm: p.xMm + point.x - current.x, yMm: p.yMm + point.y - current.y }, s)
}
