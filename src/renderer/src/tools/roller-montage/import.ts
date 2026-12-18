import { getCardJpegPlacement, readCardJpegInfo } from '../card-montage/lib/jpegArtwork'
import { loadMontageArtwork, NativeIllustratorFile } from '../montage/artwork'
import { artworkBytes } from '../sequential-number/lib/artwork'
import type { RollArtwork } from './roll'

const limitError = 'These files exceed the memory limit. Split the job into smaller batches.'
const aiError =
  'Native AI needs the full desktop app and Illustrator. Save as PDF or enable Create PDF Compatible File.'

function exifDpi(view: DataView): number | undefined {
  if (view.byteLength < 10) return
  const little = view.getUint16(0) === 0x4949
  const int = (offset: number) => view.getUint32(offset, little)
  const short = (offset: number) => view.getUint16(offset, little)
  if (short(2) !== 42) return
  const start = int(4)
  if (start + 2 > view.byteLength) return
  let resolution = 0,
    unit = 2
  for (let i = 0; i < short(start); i++) {
    const pos = start + 2 + i * 12
    if (pos + 12 > view.byteLength) return
    if (short(pos) === 296) unit = short(pos + 8)
    if (short(pos) === 282 && short(pos + 2) === 5) {
      const p = int(pos + 8)
      if (p + 8 <= view.byteLength && int(p + 4)) resolution = int(p) / int(p + 4)
    }
  }
  return unit === 2 ? resolution : unit === 3 ? resolution * 2.54 : undefined
}

// Use a single density so a contradictory Y tag cannot distort an image.
export function imageDpi(bytes: Uint8Array): number | undefined {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const valid = (n: number | undefined) => (n && n >= 1 && n <= 100000 ? n : undefined)
  if (bytes[0] === 137) {
    for (let p = 8; p + 12 <= bytes.length; ) {
      const length = data.getUint32(p)
      const type = data.getUint32(p + 4)
      if (type === 0x49444154 || p + 12 + length > bytes.length) break // IDAT
      if (type === 0x70485973 && length === 9 && bytes[p + 16] === 1)
        return valid(data.getUint32(p + 8) * 0.0254) // pHYs, pixels per metre
      p += length + 12
    }
    return
  }
  let density: number | undefined
  for (let p = 2; p + 4 <= bytes.length && bytes[p] === 255; ) {
    const marker = bytes[p + 1]
    const length = data.getUint16(p + 2)
    if (marker === 0xda || length < 2 || p + 2 + length > bytes.length) break
    if (marker === 0xe0 && length >= 16 && data.getUint32(p + 4) === 0x4a464946) {
      const unit = bytes[p + 11]
      density = valid(data.getUint16(p + 12) * (unit === 1 ? 1 : unit === 2 ? 2.54 : 0))
    }
    if (marker === 0xe1 && length >= 18 && data.getUint32(p + 4) === 0x45786966) {
      const exif = valid(exifDpi(new DataView(bytes.buffer, bytes.byteOffset + p + 10, length - 8)))
      if (exif) return exif
    }
    p += length + 2
  }
  return density
}

async function loadImage(file: File, jpeg: boolean, compact: boolean): Promise<RollArtwork> {
  const header = new Uint8Array(await file.slice(0, jpeg ? file.size : 1024 * 1024).arrayBuffer())
  const data = new DataView(header.buffer)
  const { width, height } = jpeg
    ? getCardJpegPlacement(readCardJpegInfo(header))
    : { width: data.getUint32(16), height: data.getUint32(20) }
  // Check before decoding, especially for small compressed PNGs with very
  // large dimensions. JPEG export embeds the compressed stream directly.
  if (!width || !height || width * height > (jpeg ? 150_000_000 : 40_000_000))
    throw new Error('This image is too large to decode safely. Place it in a PDF at print size.')
  const density = imageDpi(header)
  const nativeWidth = (width * 25.4) / (density ?? 300)
  const nativeHeight = (height * 25.4) / (density ?? 300)
  const scale = Math.min(1, (compact ? 400 : 900) / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const image = await createImageBitmap(file, {
    resizeWidth: canvas.width,
    resizeHeight: canvas.height,
    resizeQuality: 'high',
    imageOrientation: jpeg ? 'from-image' : 'none'
  })
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not prepare the image preview.')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return {
      file,
      id: crypto.randomUUID(),
      name: file.name,
      page: 1,
      pageCount: 1,
      kind: jpeg ? 'jpeg' : 'png',
      pixels: { width, height, assumedDpi: !density },
      nativeWidth,
      nativeHeight,
      width: nativeWidth,
      height: nativeHeight,
      preview: canvas.toDataURL('image/webp', 0.9),
      sizeMode: 'original',
      copies: 1,
      rotation: 'auto',
      contour: false
    }
  } finally {
    image.close()
    canvas.width = canvas.height = 0
  }
}

async function convertAi(file: File): Promise<File> {
  const converter = window.printerApp?.runtime?.importAiArtboards
  if (window.printerApp?.isAppRPreview || !converter) throw new Error(aiError)
  if (file.size > 65 * 1024 * 1024)
    throw new Error('Choose an Illustrator AI file smaller than 65 MB.')
  const result = await converter({
    fileName: file.name,
    bytes: new Uint8Array(await file.arrayBuffer())
  })
  if (!result.ok) throw new Error(result.error)
  return new File([new Uint8Array(artworkBytes(result.bytesBase64))], file.name, {
    type: 'application/pdf'
  })
}

export async function loadRollFile(
  file: File,
  remaining: number,
  budget: number,
  compact: boolean,
  signal: AbortSignal,
  progress: (page: number, count: number) => void
): Promise<RollArtwork[]> {
  if (file.size > budget) throw new Error(limitError)
  const header = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const isAi = /\.ai$/i.test(file.name)
  const isPdf = String.fromCharCode(...header).includes('%PDF-')
  const jpeg = header[0] === 255 && header[1] === 216
  if (
    !isAi &&
    (jpeg || (header[0] === 137 && header[1] === 80 && header[2] === 78 && header[3] === 71))
  ) {
    return [await loadImage(file, jpeg, compact)]
  }
  if (!isPdf && !isAi) throw new Error('Choose JPG, PNG, PDF or AI artwork.')
  const read = async (source: File) => {
    if (source.size > budget) throw new Error(limitError)
    const items: RollArtwork[] = []
    for await (const artwork of loadMontageArtwork(source, {
      mode: 'all',
      range: '',
      remaining,
      pdfBytesLimit: budget,
      compactPreview: compact,
      onPdfSelection: (_, truncated) => {
        if (truncated) throw new Error('Use at most 1,000 placements per montage.')
      }
    })) {
      signal.throwIfAborted()
      items.push({ ...artwork, sizeMode: 'original' })
      progress(artwork.page, artwork.pageCount)
    }
    return items
  }
  if (isPdf) {
    try {
      return await read(file)
    } catch (error) {
      if (!(error instanceof NativeIllustratorFile)) throw error
    }
  }
  signal.throwIfAborted()
  return read(await convertAi(file))
}
