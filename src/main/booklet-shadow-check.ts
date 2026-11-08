import {
  checkRustBooklet,
  type BookletDirection,
  type BookletPositions
} from './rust-booklet-bridge.js'

type WorkerCheck = typeof checkRustBooklet

/** Returns diagnostics only; never returns pages to the renderer. */
export async function runBookletShadowCheck(
  value: unknown,
  path: string,
  check: WorkerCheck = checkRustBooklet
): Promise<{ status: string; warning?: string }> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'invalid' }
  const request = value as { pageCount?: unknown; direction?: unknown; reference?: unknown }
  if (
    typeof request.pageCount !== 'number' ||
    !Number.isInteger(request.pageCount) ||
    request.pageCount < 0 ||
    request.pageCount > 512 ||
    request.pageCount % 4 !== 0 ||
    (request.direction !== 'ltr' && request.direction !== 'rtl') ||
    !Array.isArray(request.reference) ||
    request.reference.length !== request.pageCount / 4
  )
    return { status: 'invalid' }
  try {
    const result = await check(
      path,
      request.pageCount,
      request.direction as BookletDirection,
      request.reference as BookletPositions,
      { enabled: true }
    )
    return result.source === 'rust'
      ? { status: 'matched' }
      : { status: 'fallback', warning: result.warning }
  } catch {
    return { status: 'invalid' }
  }
}

/** The optional preview export accepts only a result matching the original layout exactly. */
export async function runBookletExportCheck(
  value: unknown,
  path: string,
  check: WorkerCheck = checkRustBooklet
): Promise<{ status: string; positions?: BookletPositions; warning?: string }> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'invalid' }
  const request = value as { pageCount?: unknown; direction?: unknown; reference?: unknown }
  if (
    typeof request.pageCount !== 'number' ||
    !Number.isInteger(request.pageCount) ||
    request.pageCount < 0 ||
    request.pageCount > 512 ||
    request.pageCount % 4 !== 0 ||
    (request.direction !== 'ltr' && request.direction !== 'rtl') ||
    !Array.isArray(request.reference) ||
    request.reference.length !== request.pageCount / 4
  )
    return { status: 'invalid' }
  try {
    const reference = request.reference as BookletPositions
    const result = await check(path, request.pageCount, request.direction, reference, {
      enabled: true
    })
    if (result.source !== 'rust') return { status: 'fallback', warning: result.warning }
    if (JSON.stringify(result.positions) !== JSON.stringify(reference))
      return { status: 'fallback', warning: 'mismatch' }
    return { status: 'matched', positions: result.positions }
  } catch {
    return { status: 'invalid' }
  }
}
