import ClipperLib from 'clipper-lib'
import { offsetCutContours } from './contourOffset'

// Keep both axes in physical units through offsetting and smoothing. Rounding
// the offset to mask pixels can turn a small radius into a staircase.
const unitsPerMm = 1000

export function scaleStickerContours(paths: ClipperLib.Paths, mmPerX: number, mmPerY: number) {
  return paths.map((path) =>
    path.map(({ X, Y }) => ({
      X: Math.round(X * mmPerX * unitsPerMm),
      Y: Math.round(Y * mmPerY * unitsPerMm)
    }))
  )
}

export function offsetStickerContours(paths: ClipperLib.Paths, offsetMm: number) {
  return offsetCutContours(paths, offsetMm * unitsPerMm, 0.02 * unitsPerMm).filter(
    (path) => ClipperLib.Clipper.Area(path) > 0
  )
}

function simplify(points: ClipperLib.Path, tolerance: number) {
  if (points.length < 4 || tolerance <= 0) return points
  // Pin the ends of long straight edges. Otherwise a shortcut across part
  // of a rounded corner can tilt the entire side of a label.
  const keep = new Set<number>()
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length
    if (
      Math.hypot(points[i].X - points[j].X, points[i].Y - points[j].Y) >=
      Math.max(6 * tolerance, 2 * unitsPerMm)
    ) {
      keep.add(i)
      keep.add(j)
    }
  }
  // Split an unanchored ring at a distant point for Douglas-Peucker.
  if (!keep.size) {
    const distance = (p: ClipperLib.IntPoint) => (p.X - points[0].X) ** 2 + (p.Y - points[0].Y) ** 2
    keep.add(0)
    keep.add(points.reduce((best, p, i) => (distance(p) > distance(points[best]) ? i : best), 1))
  }
  const anchors = [...keep].sort((a, b) => a - b)
  const ring = points.concat(points.slice(0, anchors[0] + 1))
  const segments: Array<[number, number]> = anchors.map((index, i) => [
    index,
    anchors[i + 1] ?? ring.length - 1
  ])
  while (segments.length) {
    const [first, last] = segments.pop()!
    const a = ring[first],
      b = ring[last]
    const dx = b.X - a.X,
      dy = b.Y - a.Y
    const lengthSquared = dx * dx + dy * dy
    let furthest = -1,
      maxDistance = tolerance * tolerance
    for (let i = first + 1; i < last; i += 1) {
      const p = ring[i]
      const t = lengthSquared
        ? Math.max(0, Math.min(1, ((p.X - a.X) * dx + (p.Y - a.Y) * dy) / lengthSquared))
        : 0
      const distance = (p.X - a.X - t * dx) ** 2 + (p.Y - a.Y - t * dy) ** 2
      if (distance > maxDistance) {
        maxDistance = distance
        furthest = i
      }
    }
    if (furthest >= 0) {
      keep.add(furthest % points.length)
      segments.push([first, furthest], [furthest, last])
    }
  }
  // An anchor and its neighbouring simplification point may now be on
  // the same straight line. Give the next bend the full edge to work with.
  const result = ClipperLib.Clipper.CleanPolygon(
    points.filter((_, index) => keep.has(index)),
    tolerance * 0.05
  )
  return result.length >= 3 && ClipperLib.Clipper.Area(result) > 0 ? result : points
}

type Point = ClipperLib.IntPoint

function towards(a: Point, b: Point, fraction: number): Point {
  return { X: a.X + (b.X - a.X) * fraction, Y: a.Y + (b.Y - a.Y) * fraction }
}

function roundCorners(nodes: ClipperLib.Path, tolerance: number, insideLimit: number) {
  return nodes.map((p, i) => {
    const prev = nodes[(i + nodes.length - 1) % nodes.length]
    const next = nodes[(i + 1) % nodes.length]
    const incoming = Math.hypot(p.X - prev.X, p.Y - prev.Y)
    const outgoing = Math.hypot(next.X - p.X, next.Y - p.Y)
    // A quadratic from start to end with control p is tangent to both
    // edges. Shorten the handles on acute tips to avoid a near-reversal.
    const turn = Math.hypot(
      (next.X - p.X) / outgoing - (p.X - prev.X) / incoming,
      (next.Y - p.Y) / outgoing - (p.Y - prev.Y) / incoming
    )
    const cosHalf = Math.sqrt(Math.max(0, 1 - (turn * turn) / 4))
    const handle = turn <= Math.SQRT2 ? 2 / 3 : (4 * cosHalf) / (3 * (1 + cosHalf))
    let trim = (2 * tolerance) / (turn * (1 - 0.75 * handle))
    // An outward offset can leave a very narrow V between two lobes. On
    // these inward turns only, round farther into the empty margin. For a
    // circular fillet the distance to each tangent is radius * tan(turn/2).
    const cross = (p.X - prev.X) * (next.Y - p.Y) - (p.Y - prev.Y) * (next.X - p.X)
    if (cross < 0 && turn > Math.SQRT2) {
      const fillet = (1.5 * tolerance * turn) / (2 * cosHalf)
      trim = Math.max(trim, Math.min(fillet, insideLimit, 4 * tolerance))
    }
    if (turn > Math.SQRT2) trim = Math.min(trim, incoming / 2, outgoing / 2)
    // Meet at the midpoint instead of leaving a tiny straight move.
    const fraction = (length: number) => (length / 2 - trim < tolerance * 0.4 ? 0.5 : trim / length)
    return {
      start: towards(p, prev, fraction(incoming)),
      end: towards(p, next, fraction(outgoing)),
      tip: p,
      handle
    }
  })
}

type Corner = ReturnType<typeof roundCorners>[number]

function mergeCorners(first: Corner, second: Corner, tolerance: number) {
  if (
    first.handle !== 2 / 3 ||
    second.handle !== 2 / 3 ||
    first.end.X !== second.start.X ||
    first.end.Y !== second.start.Y
  )
    return null
  const { start, tip: p } = first
  const { end, tip: q } = second
  // For two quadratics meeting halfway between p and q, a single cubic
  // matching both endpoint derivatives has its largest error at t=1/3, 2/3.
  const error =
    Math.hypot(start.X - 2 * p.X + 2 * q.X - end.X, start.Y - 2 * p.Y + 2 * q.Y - end.Y) / 27
  if (error > tolerance * 0.3) return null
  const a = towards(start, p, 4 / 3)
  const b = towards(end, q, 4 / 3)
  // Don't introduce new extrema or lose the tips of an outline.
  for (const key of ['X', 'Y'] as const) {
    const direction = Math.sign(end[key] - start[key]) || 1
    if (
      (a[key] - start[key]) * direction < 0 ||
      (b[key] - a[key]) * direction < 0 ||
      (end[key] - b[key]) * direction < 0
    )
      return null
  }
  return { a, b, end }
}

function roundedContour(
  points: ClipperLib.Path,
  tolerance: number,
  insideLimit: number,
  format: (p: Point) => string
) {
  const corners = roundCorners(simplify(points, tolerance), tolerance, insideLimit)
  const check: ClipperLib.Path = []
  const commands: string[] = []
  let last: Point | undefined
  for (let i = 0; i < corners.length; i++) {
    const corner = corners[i]
    const { start, tip, handle } = corner
    const merged = corners[i + 1] && mergeCorners(corner, corners[i + 1], tolerance)
    if (merged) i++
    const { a, b, end } = merged ?? {
      a: towards(start, tip, handle),
      b: towards(corner.end, tip, handle),
      end: corner.end
    }
    if (!last || last.X !== start.X || last.Y !== start.Y) {
      commands.push(`${last ? 'L' : 'M'} ${format(start)}`)
      check.push(start)
    }
    commands.push(`C ${format(a)} ${format(b)} ${format(end)}`)
    for (const t of [0.25, 0.5, 0.75]) {
      const mid = towards(a, b, t)
      check.push(
        towards(towards(towards(start, a, t), mid, t), towards(mid, towards(b, end, t), t), t)
      )
    }
    check.push(end)
    last = end
  }
  return {
    data: commands.join(' ') + ' Z',
    check: check.map(({ X, Y }) => ({ X: Math.round(X), Y: Math.round(Y) }))
  }
}

export function stickerContourPath(
  paths: ClipperLib.Paths,
  frameWidthMm: number,
  frameHeightMm: number,
  paddingMm: number,
  toleranceMm: number,
  insideLimitMm = 0
): string {
  const format = ({ X, Y }: Point) =>
    `${((X / unitsPerMm + paddingMm) / frameWidthMm).toFixed(7)} ${((Y / unitsPerMm + paddingMm) / frameHeightMm).toFixed(7)}`
  // Retry with less smoothing if a shortcut crosses a narrow neck or a
  // neighbouring contour. At the precision limit retain the original path.
  for (const factor of [1, 0.5, 0.25]) {
    const tolerance = toleranceMm * unitsPerMm * factor
    if (tolerance < 1) break
    const curves = paths.map((path) =>
      roundedContour(path, tolerance, insideLimitMm * unitsPerMm, format)
    )
    const check = curves.map((curve) => curve.check)
    const cleaned = ClipperLib.Clipper.SimplifyPolygons(check, ClipperLib.PolyFillType.pftNonZero)
    const area = (rings: ClipperLib.Paths) =>
      rings.reduce((sum, ring) => sum + ClipperLib.Clipper.Area(ring), 0)
    if (cleaned.length === paths.length && Math.abs(area(cleaned) - area(check)) < 0.01)
      return curves.map((curve) => curve.data).join(' ')
  }
  return paths.map((path) => 'M ' + path.map(format).join(' L ') + ' Z').join(' ')
}
