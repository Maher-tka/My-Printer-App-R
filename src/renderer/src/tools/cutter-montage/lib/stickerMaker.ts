import ClipperLib from 'clipper-lib'
import { runRustContourTrace } from '../../../rust-layout/engine'
import { offsetStickerContours, scaleStickerContours, stickerContourPath } from './stickerContour'
import type { StickerBounds } from './stickerSheet'

export type StickerCutShape = 'auto' | 'circle' | 'oval' | 'rounded-rectangle'

export interface StickerMakerSettings {
  offsetMm: number
  threshold: number
  smoothing: number
  widthMm: number
  shape?: StickerCutShape
}

interface StickerCutGeometry {
  pathData: string
  warnings: string[]
  splitRegions: StickerBounds[]
  requiresReview: boolean
  fittedCircle: boolean
}

export interface StickerMakerResult {
  fileName: string
  png: Uint8Array
  widthPx: number
  heightPx: number
  widthMm: number
  heightMm: number
  pathData: string
  contourMask: Uint8Array
  contourWidth: number
  contourHeight: number
  warnings: string[]
  splitRegions?: StickerBounds[]
  requiresReview?: boolean
  fittedCircle?: boolean
  /** Keep printed white bleed beyond a separate inset cutting contour. */
  preserveArtworkBleed?: boolean
  vectorArtwork?: { svg?: Uint8Array; pdf: Uint8Array }
}

export type StickerMaskBrushMode = 'erase' | 'restore'
export type StickerBackgroundMode = 'auto' | 'remove' | 'keep'

/** A transparent source can supply its own cut mask without model inference. */
export function shouldRemoveStickerBackground(
  rgba: Uint8ClampedArray,
  mode: StickerBackgroundMode
): boolean {
  if (mode !== 'auto') return mode === 'remove'
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] < 255) return false
  }
  return true
}

/** Paint one stroke into a working mask. Callers keep a copy for undo. */
export function paintStickerMaskStroke(
  mask: Uint8Array,
  width: number,
  height: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  diameter: number,
  hardness: number,
  mode: StickerMaskBrushMode
): void {
  if (mask.length !== width * height || diameter <= 0) return
  const radius = diameter / 2
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const steps = Math.max(1, Math.ceil(length / Math.max(1, radius / 2)))
  for (let step = 0; step <= steps; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / steps
    const y = from.y + ((to.y - from.y) * step) / steps
    const left = Math.max(0, Math.floor(x - radius))
    const right = Math.min(width - 1, Math.ceil(x + radius))
    const top = Math.max(0, Math.floor(y - radius))
    const bottom = Math.min(height - 1, Math.ceil(y + radius))
    for (let py = top; py <= bottom; py += 1) {
      for (let px = left; px <= right; px += 1) {
        const distance = Math.hypot(px + 0.5 - x, py + 0.5 - y)
        if (distance > radius) continue
        const solidRadius = radius * Math.max(0, Math.min(1, hardness))
        const strength =
          distance <= solidRadius
            ? 1
            : Math.max(0, (radius - distance) / Math.max(0.001, radius - solidRadius))
        const index = py * width + px
        const current = mask[index]
        mask[index] = Math.round(
          mode === 'restore' ? current + (255 - current) * strength : current * (1 - strength)
        )
      }
    }
  }
}

const MODEL = 'studioludens/birefnet-lite-512'
let segmenterPromise: Promise<unknown> | undefined

async function getSegmenter(onStatus: (message: string) => void): Promise<unknown> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { env, pipeline } = await import('@huggingface/transformers')
      env.useBrowserCache = true
      onStatus('Loading local AI model (first use downloads about 192 MB)…')
      return pipeline('background-removal', MODEL, {
        device: 'wasm',
        dtype: 'fp32',
        progress_callback: (event: { status?: string; progress?: number }) => {
          if (event.status === 'progress' && Number.isFinite(event.progress)) {
            onStatus(`Downloading AI model ${Math.round(event.progress!)}%`)
          }
        }
      })
    })().catch((error) => {
      segmenterPromise = undefined
      throw error
    })
  }
  return segmenterPromise
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    // decode() retains the decoded bitmap after releasing the source URL.
    URL.revokeObjectURL(url)
  }
}

/** Trace the outside of a thresholded mask on a bounded preview grid. */
export function traceMask(mask: Uint8Array, width: number, height: number, threshold: number) {
  const rust = runRustContourTrace(mask, width, height, threshold)
  if (rust) return rust
  const edges = new Map<string, Array<{ X: number; Y: number }>>()
  const opaque = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] >= threshold
  const add = (ax: number, ay: number, bx: number, by: number) => {
    const key = `${ax},${ay}`
    const list = edges.get(key) ?? []
    list.push({ X: bx, Y: by })
    edges.set(key, list)
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!opaque(x, y)) continue
      if (!opaque(x, y - 1)) add(x, y, x + 1, y)
      if (!opaque(x + 1, y)) add(x + 1, y, x + 1, y + 1)
      if (!opaque(x, y + 1)) add(x + 1, y + 1, x, y + 1)
      if (!opaque(x - 1, y)) add(x, y + 1, x, y)
    }
  }
  const paths: Array<Array<{ X: number; Y: number }>> = []
  while (edges.size) {
    const first = edges.keys().next().value as string
    const [x, y] = first.split(',').map(Number)
    const path = [{ X: x, Y: y }]
    let current = first
    for (let safety = 0; safety < width * height * 4 + 1; safety += 1) {
      const list = edges.get(current)
      if (!list?.length) break
      const next = list.pop()!
      if (!list.length) edges.delete(current)
      current = `${next.X},${next.Y}`
      if (current === first) break
      path.push(next)
    }
    if (path.length >= 4) paths.push(path)
  }
  return paths
}

export function makeOffsetPath(
  mask: Uint8Array,
  width: number,
  height: number,
  settings: StickerMakerSettings,
  artworkHeightMm = (settings.widthMm * height) / width
): StickerCutGeometry {
  if (
    !Number.isFinite(settings.widthMm) ||
    settings.widthMm <= 0 ||
    !Number.isFinite(settings.offsetMm) ||
    settings.offsetMm < 0 ||
    !Number.isFinite(settings.threshold) ||
    settings.threshold < 1 ||
    settings.threshold > 254 ||
    !Number.isFinite(settings.smoothing) ||
    settings.smoothing < 0 ||
    !Number.isFinite(artworkHeightMm) ||
    artworkHeightMm <= 0 ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    mask.length !== width * height
  ) {
    throw new Error('Sticker dimensions, offset, or mask are invalid.')
  }
  const traced = traceMask(mask, width, height, settings.threshold)
  // A diagonal pixel contact can be traced as one ring, then split off as
  // a tiny square when Clipper normalizes the zero-offset cut. Apply the
  // same noise threshold to the separate rings before planning any cuts.
  const rings =
    settings.offsetMm === 0
      ? ClipperLib.Clipper.SimplifyPolygons(traced, ClipperLib.PolyFillType.pftNonZero)
      : traced
  const significant = rings.filter((path) => Math.abs(ClipperLib.Clipper.Area(path)) >= 16)
  const exteriors = significant.filter((path) => ClipperLib.Clipper.Area(path) > 0)
  if (!exteriors.length) throw new Error('No usable foreground was found. Review the mask.')
  const splitRegions = getSplitRegions(exteriors, width, height)
  const warnings = exteriors.length > 1 ? ['Separate foreground regions found.'] : []
  if (settings.shape && settings.shape !== 'auto') {
    const shape = getStickerShape(exteriors, width, height, artworkHeightMm, settings)
    if (shape.clipsArtwork) warnings.push('The cut shape crosses the artwork.')
    return {
      pathData: shape.pathData,
      splitRegions,
      warnings,
      requiresReview: warnings.length > 0,
      fittedCircle: false
    }
  }
  if (exteriors.length === 1) {
    const circle = fitRoundCut(exteriors[0], width, height, artworkHeightMm, settings)
    if (circle) {
      return { pathData: circle, splitRegions, warnings, requiresReview: false, fittedCircle: true }
    }
  }
  const { widthMm, offsetMm, smoothing } = settings
  const scaleX = widthMm / width
  const scaleY = artworkHeightMm / height
  const outer =
    offsetMm === 0
      ? scaleStickerContours(exteriors, scaleX, scaleY)
      : offsetStickerContours(scaleStickerContours(significant, scaleX, scaleY), offsetMm)
  if (!outer.length) throw new Error('The cut offset did not produce a closed contour.')
  // Ignore single-pixel steps on coarse masks, but leave Low available for
  // fine detail. Budget for both simplification and rounding inside the margin.
  const pixelMm = Math.max(scaleX, scaleY)
  const toleranceMm =
    smoothing === 0 ? 0.05 : smoothing <= 1 ? Math.min(0.5, Math.max(0.25, pixelMm)) : 0.6
  const pathData = stickerContourPath(
    outer,
    widthMm + 2 * offsetMm,
    artworkHeightMm + 2 * offsetMm,
    offsetMm,
    offsetMm > 0 ? Math.min(toleranceMm, offsetMm * 0.4) : toleranceMm,
    offsetMm / 2
  )
  if (outer.length < exteriors.length) warnings.push('The cut offset joins separate regions.')
  return {
    pathData,
    splitRegions,
    warnings,
    requiresReview: warnings.length > 0,
    fittedCircle: false
  }
}

function getSplitRegions(paths: ClipperLib.Paths, width: number, height: number): StickerBounds[] {
  const substantial = paths.map((path) => ({ path, area: ClipperLib.Clipper.Area(path) }))
  const minimumArea = Math.max(
    16,
    substantial.reduce((max, { area }) => Math.max(max, area), 0) * 0.04
  )
  const selected = substantial.filter(({ area }) => area >= minimumArea)
  if (selected.length < 2 || selected.length > 50) return []
  const bounds = selected.map(({ path }) => getContourBounds([path]))
  const overlaps = (padding: number) =>
    bounds.some((a, index) =>
      bounds
        .slice(index + 1)
        .some(
          (b) =>
            a.left < b.right + 2 * padding &&
            b.left < a.right + 2 * padding &&
            a.top < b.bottom + 2 * padding &&
            b.top < a.bottom + 2 * padding
        )
    )
  if (overlaps(0)) return []
  const padding = overlaps(1) ? 0 : 1
  return bounds
    .sort((a, b) => a.left - b.left || a.top - b.top)
    .map((rect) => {
      const left = Math.max(0, rect.left - padding),
        top = Math.max(0, rect.top - padding)
      return {
        x: left / width,
        y: top / height,
        width: (Math.min(width, rect.right + padding) - left) / width,
        height: (Math.min(height, rect.bottom + padding) - top) / height
      }
    })
}

function getContourBounds(paths: ClipperLib.Paths) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const path of paths) {
    for (const { X, Y } of path) {
      left = Math.min(left, X)
      top = Math.min(top, Y)
      right = Math.max(right, X)
      bottom = Math.max(bottom, Y)
    }
  }
  return { left, top, right, bottom }
}

export function fitRoundCut(
  path: ClipperLib.Path,
  width: number,
  height: number,
  artworkHeightMm: number,
  { widthMm, offsetMm }: Pick<StickerMakerSettings, 'widthMm' | 'offsetMm'>,
  paddingMm = offsetMm,
  maxSpreadMm = Infinity
): string | null {
  const { left, top, right, bottom } = getContourBounds([path])
  const scaleX = widthMm / width
  const scaleY = artworkHeightMm / height
  const diameterX = (right - left) * scaleX
  const diameterY = (bottom - top) * scaleY
  const pixelMm = Math.max(scaleX, scaleY)
  if (Math.min(right - left, bottom - top) < 12) return null
  // A raster circle can be one pixel wider than it is tall. Check the
  // silhouette as well, so a square or a visibly cropped disc stays traced.
  const area = ClipperLib.Clipper.Area(path) * scaleX * scaleY
  const ellipseArea = (Math.PI * diameterX * diameterY) / 4
  if (Math.abs(area / ellipseArea - 1) > 0.04) return null
  const allowance = Math.min(0.6, Math.min(diameterX, diameterY) * 0.01)
  if (Math.abs(diameterX - diameterY) > pixelMm + allowance) return null
  const centerX = ((left + right) / 2) * scaleX
  const centerY = ((top + bottom) / 2) * scaleY
  let minRadius = Infinity
  let maxRadius = 0
  for (const { X, Y } of path) {
    const radius = Math.hypot(X * scaleX - centerX, Y * scaleY - centerY)
    minRadius = Math.min(minRadius, radius)
    maxRadius = Math.max(maxRadius, radius)
  }
  // The trace follows pixel corners, which can lie half a pixel diagonal
  // either side of the true edge. A tight crop has no room for the outermost
  // pixel corners, so limit the fitted disc to the artwork frame.
  const diagonal = Math.hypot(scaleX, scaleY)
  if (maxRadius - minRadius > Math.min(maxSpreadMm, diagonal + allowance)) return null
  const available = Math.min(centerX, centerY, widthMm - centerX, artworkHeightMm - centerY)
  if (maxRadius - available > diagonal / 2 + Math.min(allowance, offsetMm * 0.4)) return null
  const radius = Math.min(maxRadius, available) + offsetMm
  return getEllipseCutPath(
    centerX + paddingMm,
    centerY + paddingMm,
    radius,
    radius,
    widthMm + 2 * paddingMm,
    artworkHeightMm + 2 * paddingMm
  )
}

function getEllipseCutPath(
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  frameWidth: number,
  frameHeight: number
): string {
  const x = (value: number) => (value / frameWidth).toFixed(6)
  const y = (value: number) => (value / frameHeight).toFixed(6)
  const arc = (endX: number, endY: number) =>
    `A ${x(radiusX)} ${y(radiusY)} 0 0 1 ${x(endX)} ${y(endY)}`
  return [
    `M ${x(centerX + radiusX)} ${y(centerY)}`,
    arc(centerX, centerY + radiusY),
    arc(centerX - radiusX, centerY),
    arc(centerX, centerY - radiusY),
    arc(centerX + radiusX, centerY),
    'Z'
  ].join(' ')
}

function getStickerShape(
  paths: ClipperLib.Paths,
  width: number,
  height: number,
  artworkHeightMm: number,
  settings: StickerMakerSettings
): { pathData: string; clipsArtwork: boolean } {
  const { offsetMm, widthMm, shape } = settings
  const scaleX = widthMm / width,
    scaleY = artworkHeightMm / height
  const frameWidth = widthMm + 2 * offsetMm,
    frameHeight = artworkHeightMm + 2 * offsetMm
  const bounds = getContourBounds(paths)
  let left = bounds.left * scaleX,
    top = bounds.top * scaleY
  let right = bounds.right * scaleX + 2 * offsetMm,
    bottom = bounds.bottom * scaleY + 2 * offsetMm
  if (shape === 'circle') {
    const radius = Math.min(Math.max(right - left, bottom - top), frameWidth, frameHeight) / 2
    const centerX = Math.max(radius, Math.min(frameWidth - radius, (left + right) / 2))
    const centerY = Math.max(radius, Math.min(frameHeight - radius, (top + bottom) / 2))
    left = centerX - radius
    right = centerX + radius
    top = centerY - radius
    bottom = centerY + radius
  }
  const x = (value: number) => (value / frameWidth).toFixed(6)
  const y = (value: number) => (value / frameHeight).toFixed(6)
  const radiusX = (right - left) / 2,
    radiusY = (bottom - top) / 2
  const centerX = left + radiusX,
    centerY = top + radiusY
  const rounding = Math.min(radiusX, radiusY) * 0.16
  const tolerance = Math.max(0.1, Math.min(0.25, Math.max(scaleX, scaleY)))
  const clipped = ({ X, Y }: ClipperLib.IntPoint) => {
    const px = X * scaleX + offsetMm,
      py = Y * scaleY + offsetMm
    if (shape !== 'rounded-rectangle') {
      return (
        Math.hypot((px - centerX) / (radiusX + tolerance), (py - centerY) / (radiusY + tolerance)) >
        1
      )
    }
    return (
      Math.hypot(
        Math.max(0, left + rounding - px, px - right + rounding),
        Math.max(0, top + rounding - py, py - bottom + rounding)
      ) >
      rounding + tolerance
    )
  }
  const arc = (rx: number, ry: number, endX: number, endY: number) =>
    `A ${x(rx)} ${y(ry)} 0 0 1 ${x(endX)} ${y(endY)}`
  const pathData =
    shape === 'rounded-rectangle'
      ? [
          `M ${x(left + rounding)} ${y(top)}`,
          `H ${x(right - rounding)}`,
          arc(rounding, rounding, right, top + rounding),
          `V ${y(bottom - rounding)}`,
          arc(rounding, rounding, right - rounding, bottom),
          `H ${x(left + rounding)}`,
          arc(rounding, rounding, left, bottom - rounding),
          `V ${y(top + rounding)}`,
          arc(rounding, rounding, left + rounding, top),
          'Z'
        ].join(' ')
      : getEllipseCutPath(centerX, centerY, radiusX, radiusY, frameWidth, frameHeight)
  return {
    pathData,
    clipsArtwork: paths.some((path) => path.some(clipped))
  }
}

export function geometryOrReviewWarning(
  mask: Uint8Array,
  width: number,
  height: number,
  settings: StickerMakerSettings,
  artworkHeightMm?: number
): StickerCutGeometry {
  try {
    return makeOffsetPath(mask, width, height, settings, artworkHeightMm)
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('No usable foreground')) {
      return {
        pathData: '',
        splitRegions: [],
        requiresReview: true,
        fittedCircle: false,
        warnings: ['No usable foreground found. Use the Restore brush in Mask view.']
      }
    }
    throw error
  }
}

function getMaskQualityWarnings(alpha: Uint8Array, threshold: number): string[] {
  const retained = alpha.reduce((count, value) => count + Number(value >= threshold), 0)
  const retainedFraction = retained / alpha.length
  return [
    ...(retainedFraction > 0.9
      ? ['More than 90% of the image remains opaque; review the mask.']
      : []),
    ...(retainedFraction < 0.02 ? ['Less than 2% of the image remains; review the mask.'] : [])
  ]
}

export async function processSticker(
  file: File,
  settings: StickerMakerSettings,
  onStatus: (message: string) => void,
  backgroundMode: StickerBackgroundMode = 'auto'
): Promise<StickerMakerResult> {
  const image = await loadImage(file)
  const widthPx = image.naturalWidth
  const heightPx = image.naturalHeight
  if (!widthPx || !heightPx || widthPx * heightPx > 80_000_000) {
    throw new Error('Image dimensions are invalid or exceed the 80 megapixel processing limit.')
  }
  const sourceCanvas = makeCanvas(widthPx, heightPx)
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas processing is unavailable.')
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, widthPx, heightPx)
  if (shouldRemoveStickerBackground(pixels.data, backgroundMode)) {
    const segmenter = (await getSegmenter(onStatus)) as (input: string) => Promise<unknown[]>
    onStatus(`Removing background from ${file.name}…`)
    const source = URL.createObjectURL(file)
    let prediction: unknown
    try {
      prediction = (await segmenter(source))[0]
    } finally {
      URL.revokeObjectURL(source)
    }
    const maskCanvas = await (
      prediction as { toCanvas: () => Promise<HTMLCanvasElement> }
    ).toCanvas()
    const fullMask = makeCanvas(widthPx, heightPx)
    const maskCtx = fullMask.getContext('2d', { willReadFrequently: true })
    if (!maskCtx) throw new Error('Mask processing is unavailable.')
    maskCtx.drawImage(maskCanvas, 0, 0, widthPx, heightPx)
    const maskPixels = maskCtx.getImageData(0, 0, widthPx, heightPx).data
    for (let i = 0; i < widthPx * heightPx; i += 1) {
      pixels.data[i * 4 + 3] = Math.round((pixels.data[i * 4 + 3] * maskPixels[i * 4 + 3]) / 255)
    }
    ctx.putImageData(pixels, 0, 0)
  } else {
    onStatus(`Using existing artwork for ${file.name}…`)
  }
  const contourScale = Math.min(1, 1024 / Math.max(widthPx, heightPx))
  const contourW = Math.max(1, Math.round(widthPx * contourScale))
  const contourH = Math.max(1, Math.round(heightPx * contourScale))
  const small = makeCanvas(contourW, contourH)
  const smallCtx = small.getContext('2d', { willReadFrequently: true })!
  smallCtx.drawImage(sourceCanvas, 0, 0, contourW, contourH)
  const smallPixels = smallCtx.getImageData(0, 0, contourW, contourH).data
  const alpha = new Uint8Array(contourW * contourH)
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = smallPixels[i * 4 + 3]
  const heightMm = (settings.widthMm * heightPx) / widthPx
  const geometry = geometryOrReviewWarning(alpha, contourW, contourH, settings, heightMm)
  const qualityWarnings = getMaskQualityWarnings(alpha, settings.threshold)
  const pngBlob = await new Promise<Blob>((resolve, reject) =>
    sourceCanvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed.'))),
      'image/png'
    )
  )
  return {
    fileName: file.name,
    png: new Uint8Array(await pngBlob.arrayBuffer()),
    widthPx,
    heightPx,
    widthMm: settings.widthMm,
    heightMm,
    ...geometry,
    contourMask: alpha,
    contourWidth: contourW,
    contourHeight: contourH,
    warnings: [...geometry.warnings, ...qualityWarnings]
  }
}

export function updateStickerCutline(
  result: StickerMakerResult,
  settings: StickerMakerSettings
): StickerMakerResult {
  const heightMm = (settings.widthMm * result.heightPx) / result.widthPx
  const geometry = geometryOrReviewWarning(
    result.contourMask,
    result.contourWidth,
    result.contourHeight,
    settings,
    heightMm
  )
  return {
    ...result,
    widthMm: settings.widthMm,
    heightMm,
    ...geometry,
    warnings: [
      ...geometry.warnings,
      ...getMaskQualityWarnings(result.contourMask, settings.threshold)
    ]
  }
}

/** Rebuild full-resolution RGBA artwork from the untouched source and edited mask. */
export async function rebuildStickerFromMask(
  file: File,
  result: StickerMakerResult,
  mask: Uint8Array,
  settings: StickerMakerSettings
): Promise<StickerMakerResult> {
  if (mask.length !== result.contourWidth * result.contourHeight) {
    throw new Error('Edited mask dimensions do not match the sticker.')
  }
  const image = await loadImage(file)
  if (image.naturalWidth !== result.widthPx || image.naturalHeight !== result.heightPx) {
    throw new Error('The original image dimensions changed. Reprocess the sticker.')
  }
  const artwork = makeCanvas(result.widthPx, result.heightPx)
  const artworkContext = artwork.getContext('2d', { willReadFrequently: true })
  if (!artworkContext) throw new Error('Artwork canvas is unavailable.')
  artworkContext.drawImage(image, 0, 0)
  const smallMask = makeCanvas(result.contourWidth, result.contourHeight)
  const smallContext = smallMask.getContext('2d', { willReadFrequently: true })
  if (!smallContext) throw new Error('Mask canvas is unavailable.')
  // Clamp against the untouched source, avoiding repeated resampling of edited masks.
  smallContext.drawImage(artwork, 0, 0, result.contourWidth, result.contourHeight)
  const sourcePixels = smallContext.getImageData(
    0,
    0,
    result.contourWidth,
    result.contourHeight
  ).data
  const effectiveMask = new Uint8Array(mask.length)
  const maskImage = smallContext.createImageData(result.contourWidth, result.contourHeight)
  for (let index = 0; index < mask.length; index += 1) {
    effectiveMask[index] = Math.min(mask[index], sourcePixels[index * 4 + 3])
    maskImage.data[index * 4] = 255
    maskImage.data[index * 4 + 1] = 255
    maskImage.data[index * 4 + 2] = 255
    maskImage.data[index * 4 + 3] = effectiveMask[index]
  }
  smallContext.putImageData(maskImage, 0, 0)
  const fullMask = makeCanvas(result.widthPx, result.heightPx)
  const fullMaskContext = fullMask.getContext('2d', { willReadFrequently: true })
  if (!fullMaskContext) throw new Error('Artwork canvas is unavailable.')
  fullMaskContext.drawImage(smallMask, 0, 0, result.widthPx, result.heightPx)
  const artworkPixels = artworkContext.getImageData(0, 0, result.widthPx, result.heightPx)
  const maskPixels = fullMaskContext.getImageData(0, 0, result.widthPx, result.heightPx).data
  for (let index = 0; index < result.widthPx * result.heightPx; index += 1) {
    artworkPixels.data[index * 4 + 3] = Math.min(
      artworkPixels.data[index * 4 + 3],
      maskPixels[index * 4 + 3]
    )
  }
  artworkContext.putImageData(artworkPixels, 0, 0)
  const png = await new Promise<Blob>((resolve, reject) =>
    artwork.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed.'))),
      'image/png'
    )
  )
  const heightMm = (settings.widthMm * result.heightPx) / result.widthPx
  const geometry = geometryOrReviewWarning(
    effectiveMask,
    result.contourWidth,
    result.contourHeight,
    settings,
    heightMm
  )
  return {
    ...result,
    png: new Uint8Array(await png.arrayBuffer()),
    vectorArtwork: undefined,
    contourMask: effectiveMask,
    ...geometry,
    widthMm: settings.widthMm,
    heightMm,
    warnings: [...geometry.warnings, ...getMaskQualityWarnings(effectiveMask, settings.threshold)]
  }
}
