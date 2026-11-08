import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { isAbsolute } from 'node:path'
import type { GeometryRectangle } from './rust-geometry-bridge.js'

export interface GeometryPair {
  left: GeometryRectangle
  right: GeometryRectangle
}
export type GeometryBatchResult =
  | { ok: true; overlaps: boolean[]; source: 'rust' | 'typescript'; warning?: string }
  | { ok: false; reason: 'cancelled' }

type StartWorker = (absolutePath: string) => ChildProcessWithoutNullStreams
const MAX_BATCH = 64
const MAX_WIRE_BYTES = 8192
const REQUEST_ID = 1

function validRect(rect: GeometryRectangle): boolean {
  return (
    !!rect &&
    [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
    rect.width > 0 &&
    rect.height > 0 &&
    Number.isFinite(rect.x + rect.width) &&
    Number.isFinite(rect.y + rect.height)
  )
}

function fallback(pairs: GeometryPair[], warning?: string): GeometryBatchResult {
  const invalid = pairs.some(({ left, right }) => !validRect(left) || !validRect(right))
  return {
    ok: true,
    source: 'typescript',
    ...(invalid ? { warning: 'invalid_geometry' } : warning ? { warning } : {}),
    overlaps: pairs.map(({ left, right }) => {
      if (!validRect(left) || !validRect(right)) return true
      return (
        left.x < right.x + right.width &&
        left.x + left.width > right.x &&
        left.y < right.y + right.height &&
        left.y + left.height > right.y
      )
    })
  }
}

/** Disconnected rectangle-only experiment; caller must separately validate sheets and transforms. */
export function createRustGeometryBatchBridge(
  config: { enabled: boolean; workerPath: string; timeoutMs?: number },
  startWorker: StartWorker = (path) => spawn(path, [], { stdio: 'pipe', windowsHide: true })
) {
  const { enabled, workerPath } = config
  const timeoutMs = config.timeoutMs ?? 2000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 30_000)
    throw new Error('Invalid geometry worker timeout.')
  if (enabled && !isAbsolute(workerPath))
    throw new Error('The trusted worker path must be absolute.')
  return async (input: GeometryPair[], signal?: AbortSignal): Promise<GeometryBatchResult> => {
    if (signal?.aborted) return { ok: false, reason: 'cancelled' }
    if (!Array.isArray(input) || input.length < 1 || input.length > MAX_BATCH)
      throw new Error('Geometry batches must contain 1 to 64 pairs.')
    // Snapshot values so concurrent caller mutations cannot affect validation or fallback.
    const clone = (r: GeometryRectangle): GeometryRectangle =>
      r && { x: r.x, y: r.y, width: r.width, height: r.height }
    const pairs = Array.from(input, (pair) => ({
      left: clone(pair?.left),
      right: clone(pair?.right)
    }))
    const reference = fallback(pairs)
    if (!reference.ok) return reference
    if (!enabled || reference.warning) return reference
    const request = JSON.stringify({
      version: 1,
      request_id: REQUEST_ID,
      operation: 'rectangles_overlap_batch',
      pairs
    })
    if (Buffer.byteLength(request, 'utf8') > MAX_WIRE_BYTES)
      return fallback(pairs, 'request_too_large')
    return new Promise<GeometryBatchResult>((resolve) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = startWorker(workerPath)
      } catch {
        resolve(fallback(pairs, 'worker_start_failed'))
        return
      }
      let completed = false
      let stdoutSize = 0
      let stderrSize = 0
      const chunks: Buffer[] = []
      const finish = (result: GeometryBatchResult, kill: boolean): void => {
        if (completed) return
        completed = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        if (kill) {
          try {
            child.kill()
          } catch {
            /* May already have exited. */
          }
        }
        resolve(result)
      }
      const fail = (warning: string): void => finish(fallback(pairs, warning), true)
      const cancel = (): void => finish({ ok: false, reason: 'cancelled' }, true)
      const timer = setTimeout(() => fail('worker_timeout'), timeoutMs)
      child.on('error', () => fail('worker_start_failed'))
      child.stdin.on('error', () => fail('worker_input_failed'))
      child.stdout.on('error', () => fail('worker_output_failed'))
      child.stderr.on('error', () => fail('worker_output_failed'))
      signal?.addEventListener('abort', cancel, { once: true })
      if (signal?.aborted) {
        cancel()
        return
      }
      child.stderr.on('data', (chunk: Buffer) => {
        if (completed) return
        stderrSize += chunk.length
        if (stderrSize > MAX_WIRE_BYTES) fail('worker_output_too_large')
      })
      child.stdout.on('data', (chunk: Buffer) => {
        if (completed) return
        stdoutSize += chunk.length
        if (stdoutSize > MAX_WIRE_BYTES) {
          fail('worker_output_too_large')
          return
        }
        chunks.push(chunk)
      })
      child.on('close', (code) => {
        if (completed) return
        if (code !== 0) {
          fail('worker_failed')
          return
        }
        try {
          const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('invalid')
          const response = value as Record<string, unknown>
          if (
            Object.keys(response).sort().join(',') !== 'ok,request_id,results,version' ||
            response.version !== 1 ||
            response.request_id !== REQUEST_ID ||
            response.ok !== true ||
            !Array.isArray(response.results) ||
            response.results.length !== pairs.length
          )
            throw Error('invalid')
          const overlaps = response.results.map((result: unknown) => {
            if (!result || typeof result !== 'object' || Array.isArray(result))
              throw Error('invalid')
            const item = result as Record<string, unknown>
            if (
              Object.keys(item).sort().join(',') !== 'ok,overlaps' ||
              item.ok !== true ||
              typeof item.overlaps !== 'boolean'
            )
              throw Error('invalid')
            return item.overlaps
          })
          if (overlaps.some((value, index) => value !== reference.overlaps[index])) {
            fail('worker_result_mismatch')
            return
          }
          finish({ ok: true, source: 'rust', overlaps }, false)
        } catch {
          fail('worker_invalid_response')
        }
      })
      try {
        child.stdin.end(request)
      } catch {
        fail('worker_input_failed')
      }
    })
  }
}
