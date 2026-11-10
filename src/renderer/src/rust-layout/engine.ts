interface LayoutExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  layout_capacity(): number
  layout_buffer(): number
  layout_run(length: number): number
  layout_creep_total(
    mode: number,
    sheets: number,
    measured: number,
    manual: number,
    caliper: number,
    multiplier: number
  ): number
  layout_sheet_creep(index: number, sheets: number, total: number): number
  layout_trace_mask(width: number, height: number, threshold: number): number
  id_pixel_buffer(length: number): number
  id_rectify_pixels(
    width: number,
    height: number,
    outWidth: number,
    outHeight: number,
    ...projection: number[]
  ): number
  layout_rotated_bounds(
    centerX: number,
    centerY: number,
    width: number,
    height: number,
    cosine: number,
    sine: number
  ): number
}

let engine: LayoutExports | undefined
let compiledModule: WebAssembly.Module | undefined
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export async function initializeRustLayout(
  read?: () => Promise<Uint8Array | WebAssembly.Module | null>
): Promise<boolean> {
  if (engine) return true
  if (!read) return false
  try {
    const source = await read()
    if (!source) return false
    const module =
      source instanceof WebAssembly.Module
        ? source
        : await WebAssembly.compile(Uint8Array.from(source))
    const instance = await WebAssembly.instantiate(module)
    const exports = instance.exports as LayoutExports
    if (
      !(exports.memory instanceof WebAssembly.Memory) ||
      typeof exports.layout_capacity !== 'function' ||
      typeof exports.layout_buffer !== 'function' ||
      typeof exports.layout_run !== 'function' ||
      typeof exports.layout_creep_total !== 'function' ||
      typeof exports.layout_sheet_creep !== 'function'
    )
      return false
    engine = exports
    compiledModule = module
    return true
  } catch {
    return false
  }
}

export function getRustLayoutModule(): WebAssembly.Module | undefined {
  return compiledModule
}

export function runRustCreepTotal(
  mode: number,
  sheets: number,
  measured: number,
  manual: number,
  caliper: number,
  multiplier: number
): number | undefined {
  const total = engine?.layout_creep_total(mode, sheets, measured, manual, caliper, multiplier)
  return Number.isFinite(total) ? total : undefined
}

export function runRustSheetCreep(
  index: number,
  sheets: number,
  total: number
): number | undefined {
  const value = engine?.layout_sheet_creep(index, sheets, total)
  return Number.isFinite(value) ? value : undefined
}

export function runRustContourTrace(
  mask: Uint8Array,
  width: number,
  height: number,
  threshold: number
): { X: number; Y: number }[][] | undefined {
  if (
    !engine ||
    typeof engine.layout_trace_mask !== 'function' ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height !== mask.length
  )
    return
  try {
    const capacity = engine.layout_capacity()
    if (mask.length > capacity) return
    const offset = engine.layout_buffer()
    new Uint8Array(engine.memory.buffer, offset, mask.length).set(mask)
    const length = engine.layout_trace_mask(width, height, threshold)
    if (length < 4 || length > capacity || length % 4 !== 0) return
    const data = new DataView(engine.memory.buffer, offset, length)
    const pathCount = data.getUint32(0, true)
    const paths = []
    const stride = width + 1
    let cursor = 4
    for (let path = 0; path < pathCount; path += 1) {
      if (cursor + 4 > length) return
      const points = data.getUint32(cursor, true)
      cursor += 4
      if (points < 4 || cursor + points * 4 > length) return
      const ring = []
      for (let point = 0; point < points; point += 1) {
        const vertex = data.getUint32(cursor, true)
        if (vertex >= stride * (height + 1)) return
        ring.push({ X: vertex % stride, Y: Math.floor(vertex / stride) })
        cursor += 4
      }
      paths.push(ring)
    }
    if (cursor === length) return paths
  } catch {
    return undefined
  }
}

export function runRustRotationBounds(
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  cosine: number,
  sine: number
) {
  if (!engine || typeof engine.layout_rotated_bounds !== 'function') return undefined
  if (engine.layout_rotated_bounds(centerX, centerY, width, height, cosine, sine) !== 32)
    return undefined
  const bounds = new DataView(engine.memory.buffer, engine.layout_buffer(), 32)
  return {
    left: bounds.getFloat64(0, true),
    top: bounds.getFloat64(8, true),
    right: bounds.getFloat64(16, true),
    bottom: bounds.getFloat64(24, true)
  }
}

export function runRustIdRectification(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  projection: readonly number[],
  outWidth: number,
  outHeight: number
): Uint8ClampedArray<ArrayBuffer> | undefined {
  if (
    !engine ||
    typeof engine.id_pixel_buffer !== 'function' ||
    typeof engine.id_rectify_pixels !== 'function' ||
    ![width, height, outWidth, outHeight].every((size) => Number.isSafeInteger(size) && size > 0) ||
    data.length !== width * height * 4 ||
    outWidth * outHeight > 4_000_000 ||
    projection.length !== 8 ||
    !projection.every(Number.isFinite)
  )
    return undefined
  try {
    const outputLength = outWidth * outHeight * 4
    const offset = engine.id_pixel_buffer(data.length + outputLength)
    if (!offset) return undefined
    new Uint8ClampedArray(engine.memory.buffer, offset, data.length).set(data)
    if (
      engine.id_rectify_pixels(width, height, outWidth, outHeight, ...projection) !== outputLength
    )
      return undefined
    return new Uint8ClampedArray(engine.memory.buffer, offset + data.length, outputLength).slice()
  } catch {
    return undefined
  }
}

export function runRustLayout(operation: string, input: unknown): unknown {
  if (!engine) return undefined
  try {
    const capacity = engine.layout_capacity()
    const offset = engine.layout_buffer()
    const request = encoder.encode(JSON.stringify({ operation, input }))
    if (request.length > capacity) return undefined
    new Uint8Array(engine.memory.buffer, offset, request.length).set(request)
    const length = engine.layout_run(request.length)
    if (length <= 0 || length > capacity) return undefined
    return JSON.parse(decoder.decode(new Uint8Array(engine.memory.buffer, offset, length)))
  } catch {
    return undefined
  }
}
