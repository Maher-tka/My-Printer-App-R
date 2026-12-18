import type { MontageArtwork } from '../montage/artwork'
import {
  MAX_MONTAGE_COPIES,
  MAX_SHEET_SIDE_MM,
  type MontageLayout,
  type Placement,
  type Rotation
} from '../montage/layout'
import { packMontage } from '../montage/packing'

export interface RollSettings {
  width: number
  length: number
  gap: number
  margin: number
  autoRotate: boolean
}

// Every copy has a distinct identity. Only the underlying File and thumbnail
// are shared, so editing a copy never changes the others.
export interface RollArtwork extends MontageArtwork {
  pinned?: boolean
  flipX?: boolean
  flipY?: boolean
  pixels?: { width: number; height: number; assumedDpi: boolean }
}

export interface RollDraft {
  settings: RollSettings
  items: RollArtwork[]
  layout: MontageLayout
}

export const DEFAULT_ROLL: RollSettings = {
  width: 1370,
  length: 5080,
  gap: 5,
  margin: 5,
  autoRotate: true
}
const EPS = 1e-7
export const PIN_CONFLICT = 'Move or unpin the artwork before changing these settings.'
export const MOVE_CONFLICT = 'Leave enough space between designs and inside the margins.'

export function effectivePpi(item: RollArtwork): number | null {
  if (!item.pixels) return null
  return Math.round(
    25.4 * Math.min(item.pixels.width / item.width, item.pixels.height / item.height)
  )
}

// Dimensions are measured on the roll. A single axis keeps each piece's ratio.
export type BatchSize = { width?: number; height?: number } | 'original'

export function resizeSelection(
  draft: RollDraft,
  ids: ReadonlySet<string>,
  size: BatchSize
): RollDraft {
  if (
    size !== 'original' &&
    ((size.width === undefined && size.height === undefined) ||
      [size.width, size.height].some((n) => n !== undefined && (!Number.isFinite(n) || n <= 0)))
  ) {
    throw new Error('Enter a positive size.')
  }
  const angles = new Map(
    draft.layout.sheets.flatMap((s) => s.placements.map((p) => [p.itemId, p.rotation] as const))
  )
  const items = draft.items.map((item): RollArtwork => {
    if (!ids.has(item.id)) return item
    if (size === 'original')
      return { ...item, width: item.nativeWidth, height: item.nativeHeight, sizeMode: 'original' }
    const rotation = angles.get(item.id) ?? (item.rotation === 'auto' ? 0 : item.rotation)
    const current = sizeAt(item, rotation)
    const width = size.width ?? current.width * (size.height! / current.height)
    const height = size.height ?? current.height * (size.width! / current.width)
    // Store dimensions before the quarter turn, keeping the visible angle and mirrors.
    return { ...item, ...sizeAt({ width, height }, rotation), sizeMode: 'custom' }
  })
  return arrangeRoll(draft.settings, items, draft.layout)
}

export function sizeAt(item: Pick<RollArtwork, 'width' | 'height'>, rotation: Rotation) {
  const swapped = rotation === 90 || rotation === 270
  return {
    width: swapped ? item.height : item.width,
    height: swapped ? item.width : item.height,
    rotation
  }
}

export function canPlace(slot: Placement, others: Placement[], settings: RollSettings): boolean {
  const { margin, width, length, gap } = settings
  return (
    slot.x >= margin - EPS &&
    slot.y >= margin - EPS &&
    slot.x + slot.width <= width - margin + EPS &&
    slot.y + slot.height <= length - margin + EPS &&
    others.every(
      (other) =>
        slot.itemId === other.itemId ||
        slot.x + slot.width + gap <= other.x + EPS ||
        other.x + other.width + gap <= slot.x + EPS ||
        slot.y + slot.height + gap <= other.y + EPS ||
        other.y + other.height + gap <= slot.y + EPS
    )
  )
}

function trimSheet(placements: Placement[], settings: RollSettings) {
  const usedLength = Math.min(
    settings.length,
    Math.max(...placements.map((p) => p.y + p.height)) + settings.margin
  )
  return { placements, usedLength, height: usedLength }
}

export const totalLength = (layout: MontageLayout): number =>
  layout.sheets.reduce((sum, sheet) => sum + sheet.height, 0)

export function arrangeRoll(
  settings: RollSettings,
  items: RollArtwork[],
  previous?: MontageLayout,
  compact = false
): RollDraft {
  const { width, length, gap, margin, autoRotate } = settings
  if (
    ![width, length].every((n) => Number.isFinite(n) && n > 0 && n <= MAX_SHEET_SIDE_MM) ||
    ![gap, margin].every((n) => Number.isFinite(n) && n >= 0 && n <= MAX_SHEET_SIDE_MM)
  )
    throw new Error('Enter positive sheet dimensions and valid spacing and margins.')
  if (width <= 2 * margin || length <= 2 * margin)
    throw new Error('Reduce the margin to leave room for artwork.')
  if (items.length > MAX_MONTAGE_COPIES)
    throw new Error('Use at most 1,000 placements per montage.')

  const existing = new Map<string, { sheet: number; slot: Placement }>()
  previous?.sheets.forEach(({ placements }, sheet) => {
    for (const slot of placements) existing.set(slot.itemId, { sheet, slot })
  })
  const unplaced: RollArtwork[] = []
  const fixed = new Map<number, Placement[]>()
  const unchanged = new Map<number, Placement[]>()
  let canKeep = !!previous
  const runs: Parameters<typeof packMontage>[0] = []
  for (const item of items) {
    const old = existing.get(item.id)
    const angle = item.rotation === 'auto' ? 0 : item.rotation
    const rotations: Rotation[] =
      item.rotation === 'auto' && autoRotate
        ? old?.slot.rotation === 90
          ? [90, 0]
          : [0, 90]
        : [angle]
    const sizes = rotations
      .map((r) => sizeAt(item, r))
      .filter(
        (size) =>
          size.width > 0 &&
          size.height > 0 &&
          size.width <= width - 2 * margin + EPS &&
          size.height <= length - 2 * margin + EPS
      )
    if (item.pinned) {
      if (!old || !sizes.length) throw new Error(PIN_CONFLICT)
      const pinned = fixed.get(old.sheet) ?? []
      const slot = { ...old.slot, ...sizes[0] }
      if (!canPlace(slot, pinned, settings)) throw new Error(PIN_CONFLICT)
      pinned.push(slot)
      fixed.set(old.sheet, pinned)
    } else if (sizes.length) {
      runs.push({ itemId: item.id, copies: 1, sizes })
    } else {
      unplaced.push(item)
      continue
    }
    // A still-valid layout competes with repacking. Equal lengths keep the
    // positions the operator already sees, including after a flip.
    if (!old) canKeep = false
    if (canKeep && old) {
      const slots = unchanged.get(old.sheet) ?? []
      const slot = { ...old.slot, ...sizes[0] }
      if (!canPlace(slot, slots, settings)) canKeep = false
      slots.push(slot)
      unchanged.set(old.sheet, slots)
    }
  }

  const ordered = (groups: Map<number, Placement[]>) =>
    [...groups.entries()].sort(([a], [b]) => a - b).map(([, slots]) => slots)
  const layoutOf = (pages: Placement[][]): MontageLayout => ({
    width,
    height: length,
    unplaced,
    sheets: pages.map((slots) => trimSheet(slots, settings))
  })
  const area = {
    x: margin,
    y: margin,
    width: width - 2 * margin + gap,
    height: length - 2 * margin + gap
  }
  const pack = (input: typeof runs) =>
    layoutOf(packMontage(input, area, gap, gap, true, ordered(fixed)))
  // Benchmark with current angles held. Auto rotation must actually shorten
  // the job, unless the current angle no longer fits the roll at all.
  let best = pack(runs.map((run) => ({ ...run, sizes: [run.sizes[0]] })))
  if (runs.some((run) => run.sizes.length > 1)) {
    const rotated = pack(runs)
    if (totalLength(rotated) < totalLength(best) - EPS) best = rotated
  }
  if (canKeep) {
    const kept = layoutOf(ordered(unchanged))
    const saved = totalLength(best) - totalLength(kept)
    if (saved > EPS || (!compact && saved >= -EPS)) best = kept
  }
  return { settings, items, layout: best }
}

export function findPlacement(layout: MontageLayout, id: string): Placement | undefined {
  for (const sheet of layout.sheets) {
    const slot = sheet.placements.find((p) => p.itemId === id)
    if (slot) return slot
  }
}

export function updateArtwork(
  draft: RollDraft,
  id: string,
  patch: Partial<RollArtwork>
): RollDraft {
  const items = draft.items.map((item) => (item.id === id ? { ...item, ...patch } : item))
  return arrangeRoll(draft.settings, items, draft.layout)
}

export function transformArtwork(
  draft: RollDraft,
  target: string | ReadonlySet<string>,
  action: 'flipX' | 'flipY' | 'clockwise' | 'counterclockwise'
): RollDraft {
  // Read all angles before repacking so one turn cannot affect another.
  const ids = typeof target === 'string' ? new Set([target]) : target
  const angles = new Map(
    draft.layout.sheets.flatMap((s) => s.placements.map((p) => [p.itemId, p.rotation] as const))
  )
  const mirror = action === 'flipX' || action === 'flipY'
  const items = draft.items.map((item) => {
    if (!ids.has(item.id)) return item
    const rotation = angles.get(item.id) ?? (item.rotation === 'auto' ? 0 : item.rotation)
    if (mirror) return { ...item, rotation, [action]: !item[action] }
    return {
      ...item,
      rotation: ((rotation + (action === 'clockwise' ? 90 : 270)) % 360) as Rotation,
      flipX: item.flipY,
      flipY: item.flipX
    }
  })
  return mirror ? { ...draft, items } : arrangeRoll(draft.settings, items, draft.layout)
}

export function moveArtwork(draft: RollDraft, id: string, x: number, y: number): RollDraft {
  const { items, layout, settings } = draft
  const slot = findPlacement(layout, id)
  if (!slot || (slot.x === x && slot.y === y)) return draft
  const moved = { ...slot, x, y }
  const sheets = layout.sheets.map((sheet) => {
    if (!sheet.placements.includes(slot)) return sheet
    if (!canPlace(moved, sheet.placements, settings)) throw new Error(MOVE_CONFLICT)
    return trimSheet(
      sheet.placements.map((p) => (p === slot ? moved : p)),
      settings
    )
  })
  return {
    settings,
    layout: { ...layout, sheets },
    items: items.map((i) => (i.id === id ? { ...i, pinned: true, rotation: slot.rotation } : i))
  }
}
