import { packMontage } from './packing'

export type SheetSize = 'A4' | 'A3' | 'custom'
export type Rotation = 0 | 90 | 180 | 270
export type ArtworkSizeMode = 'layout' | 'original' | 'custom'

export interface MontageSettings {
  sheetSize: SheetSize
  customWidth: number
  customHeight: number
  landscape: boolean
  mode: 'auto' | 'cards'
  gapX: number
  gapY: number
  margin: number
  fillCards: boolean
  centerHorizontal?: boolean
  centerVertical?: boolean
  trimLength: boolean
}

export interface MontageItem {
  id: string
  name: string
  width: number
  height: number
  sizeMode: ArtworkSizeMode
  copies: number
  rotation: Rotation | 'auto'
  contour: boolean
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Placement extends Rect {
  itemId: string
  rotation: Rotation
}

interface MontageSheet {
  height: number
  usedLength: number
  placements: Placement[]
}

export interface MontageLayout {
  width: number
  height: number
  sheets: MontageSheet[]
  unplaced: MontageItem[]
  cardSlots?: Rect[]
  fittedCount?: number
}

export const MAX_SHEET_SIDE_MM = 5080
export const MAX_MONTAGE_COPIES = 1000
export const DEFAULT_MONTAGE_SETTINGS: MontageSettings = {
  sheetSize: 'A4',
  customWidth: 1000,
  customHeight: 1500,
  landscape: false,
  mode: 'auto',
  gapX: 2,
  gapY: 2,
  margin: 0,
  fillCards: false,
  trimLength: false
}
export const CARD_PRESET = {
  width: 88,
  height: 56,
  columns: 2,
  rows: 5,
  gapX: 10,
  gapY: 1,
  margin: 5
}

const EPSILON = 1e-7

function getSheetSize(settings: MontageSettings): [number, number] {
  if (settings.mode === 'cards') return [210, 297]
  if (settings.sheetSize === 'custom') return [settings.customWidth, settings.customHeight]
  const [width, height] = settings.sheetSize === 'A4' ? [210, 297] : [297, 420]
  return settings.landscape ? [height, width] : [width, height]
}

export function getMontageCentering(settings: MontageSettings) {
  return {
    horizontal: settings.centerHorizontal ?? settings.mode === 'cards',
    vertical: settings.centerVertical ?? settings.mode === 'cards'
  }
}

function rotatedSize(width: number, height: number, rotation: Rotation): [number, number] {
  return rotation === 90 || rotation === 270 ? [height, width] : [width, height]
}

export function getArtworkSize(placement: Placement): [number, number] {
  return rotatedSize(placement.width, placement.height, placement.rotation)
}

function isValidSize(width: number, height: number): boolean {
  return [width, height].every((value) => Number.isFinite(value) && value > 0)
}

function arrangeCards(
  settings: MontageSettings,
  items: MontageItem[],
  width: number,
  height: number
): MontageLayout {
  const { gapX, gapY, margin, fillCards } = settings
  const centering = getMontageCentering(settings)
  const card = CARD_PRESET
  const usedWidth = card.columns * card.width + (card.columns - 1) * gapX
  const usedHeight = card.rows * card.height + (card.rows - 1) * gapY
  if (usedWidth + 2 * margin > width + EPSILON || usedHeight + 2 * margin > height + EPSILON)
    throw new Error('Reduce the gaps or margin to fit ten cards on A4.')

  const unplaced: MontageItem[] = []
  const sequence: { itemId: string; width: number; height: number; rotation: Rotation }[] = []
  for (const item of items) {
    const rotations: Rotation[] = item.rotation === 'auto' ? [0, 90] : [item.rotation]
    const size =
      item.sizeMode === 'layout'
        ? { width: card.width, height: card.height, rotation: rotations[0] }
        : rotations
            .map((rotation) => {
              const [width, height] = rotatedSize(item.width, item.height, rotation)
              return { width, height, rotation }
            })
            .find(
              ({ width, height }) =>
                isValidSize(width, height) &&
                width <= card.width + EPSILON &&
                height <= card.height + EPSILON
            )
    if (!size) {
      unplaced.push(item)
      continue
    }
    const design = { ...size, itemId: item.id }
    for (let copy = 0; copy < item.copies; copy += 1) sequence.push(design)
  }

  const capacity = card.columns * card.rows
  const left = centering.horizontal ? (width - usedWidth) / 2 : margin
  const top = centering.vertical ? (height - usedHeight) / 2 : margin
  const cardSlots = Array.from({ length: capacity }, (_, slot) => ({
    x: left + (slot % card.columns) * (card.width + gapX),
    y: top + Math.floor(slot / card.columns) * (card.height + gapY),
    width: card.width,
    height: card.height
  }))
  const count = sequence.length
  const total = fillCards ? Math.ceil(count / capacity) * capacity : count
  const sheets: MontageSheet[] = []
  for (let i = 0; i < total; i += 1) {
    const slotIndex = i % capacity
    if (slotIndex === 0) sheets.push({ height, usedLength: height, placements: [] })
    const slot = cardSlots[slotIndex]
    const design = sequence[i % count]
    sheets[sheets.length - 1].placements.push({
      ...design,
      x: slot.x + (slot.width - design.width) / 2,
      y: slot.y + (slot.height - design.height) / 2
    })
  }
  return { width, height, sheets, unplaced, cardSlots }
}

export function arrangeMontage(settings: MontageSettings, items: MontageItem[]): MontageLayout {
  const [width, height] = getSheetSize(settings)
  const { gapX, gapY, margin } = settings
  if (
    !isValidSize(width, height) ||
    ![gapX, gapY, margin].every(
      (value) => Number.isFinite(value) && value >= 0 && value <= MAX_SHEET_SIDE_MM
    )
  )
    throw new Error('Enter positive sheet dimensions and valid spacing and margins.')
  if (width > MAX_SHEET_SIDE_MM || height > MAX_SHEET_SIDE_MM)
    throw new Error('PDF sheets are limited to 5,080 mm per side.')

  if (items.some(({ copies }) => !Number.isInteger(copies) || copies < 1))
    throw new Error('Enter a whole number of copies for each design.')
  const count = items.reduce((total, item) => total + item.copies, 0)
  if (count > MAX_MONTAGE_COPIES) throw new Error('Use at most 1,000 placements per montage.')

  if (settings.mode === 'cards') return arrangeCards(settings, items, width, height)

  const usableWidth = width - 2 * margin
  const usableHeight = height - 2 * margin
  if (usableWidth <= 0 || usableHeight <= 0)
    throw new Error('Reduce the margin to leave room for artwork.')

  // Reserve each gap on the right and bottom. Extend the packing area by the
  // same amount to preserve the exact outer margins even at the far edges.
  const safeArea = { x: margin, y: margin, width: usableWidth + gapX, height: usableHeight + gapY }
  const unplaced: MontageItem[] = []
  let fittedCount = 0
  const runs = items.flatMap((item) => {
    const rotations: Rotation[] = item.rotation === 'auto' ? [0, 90] : [item.rotation]
    const candidates = rotations
      .map((rotation) => {
        const [width, height] = rotatedSize(item.width, item.height, rotation)
        return { width, height, rotation }
      })
      .filter(({ width, height }) => isValidSize(width, height))
    let sizes = candidates.filter(
      ({ width, height }) => width <= usableWidth + EPSILON && height <= usableHeight + EPSILON
    )
    if (!sizes.length && item.sizeMode === 'layout' && candidates.length) {
      // Prefer actual size in either orientation. Otherwise use the largest
      // proportional fit so rotation cannot shrink the artwork unnecessarily.
      const scales = candidates.map(({ width, height }) =>
        Math.min(usableWidth / width, usableHeight / height)
      )
      const bestScale = Math.max(...scales)
      sizes = candidates.flatMap(({ width, height, rotation }, index) =>
        scales[index] === bestScale
          ? [{ width: width * bestScale, height: height * bestScale, rotation }]
          : []
      )
      fittedCount += 1
    }
    if (!sizes.length) {
      unplaced.push(item)
      return []
    }
    return [{ itemId: item.id, copies: item.copies, sizes }]
  })
  const isCustom = settings.sheetSize === 'custom'
  const trimLength = isCustom && settings.trimLength
  const centering = getMontageCentering(settings)
  const packedSheets = packMontage(runs, safeArea, gapX, gapY, trimLength)
  if (packedSheets.length > 1 && packedSheets.every((placements) => placements.length === 1)) {
    // A full-page PDF should retain the requested page order. Reordering sheets
    // with one placement each cannot affect packing or material usage.
    const order = new Map(items.map(({ id }, index) => [id, index]))
    packedSheets.sort((left, right) => order.get(left[0].itemId)! - order.get(right[0].itemId)!)
  }
  const sheets = packedSheets.map((placements) => {
    const right = Math.max(...placements.map((slot) => slot.x + slot.width))
    const bottom = Math.max(...placements.map((slot) => slot.y + slot.height))
    // Every packed sheet starts at the minimum margin on both axes.
    const usedLength = Math.min(height, bottom + margin)
    const sheetHeight = trimLength ? usedLength : height
    const dx = centering.horizontal ? (width - right - margin) / 2 : 0
    const dy = centering.vertical ? (sheetHeight - usedLength) / 2 : 0
    return {
      height: sheetHeight,
      usedLength,
      placements: placements.map((slot) => ({ ...slot, x: slot.x + dx, y: slot.y + dy }))
    }
  })
  return { width, height, sheets, unplaced, fittedCount }
}
