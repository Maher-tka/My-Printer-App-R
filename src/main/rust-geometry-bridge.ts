import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { isAbsolute } from 'node:path'

export interface GeometryRectangle {
  x: number
  y: number
  width: number
  height: number
}

export type GeometryCheck =
  | { ok: true; overlaps: boolean; source: 'rust' | 'typescript'; warning?: string }
  | { ok: false; reason: 'cancelled' }

type StartWorker = (absolutePath: string) => ChildProcessWithoutNullStreams
const MAX_OUTPUT_BYTES = 8192
const REQUEST_ID = 1

function validRect(value: GeometryRectangle): boolean {
  return (
    !!value &&
    [value.x, value.y, value.width, value.height].every(Number.isFinite) &&
    value.width > 0 &&
    value.height > 0 &&
    Number.isFinite(value.x + value.width) &&
    Number.isFinite(value.y + value.height)
  )
}

function safeFallback(
  left: GeometryRectangle,
  right: GeometryRectangle,
  warning?: string
): GeometryCheck {
  // Invalid and overflowing geometry is conservatively treated as a collision.
  if (!validRect(left) || !validRect(right)) {
    return { ok: true, overlaps: true, source: 'typescript', warning: 'invalid_geometry' }
  }
  return {
    ok: true,
    source: 'typescript',
    ...(warning ? { warning } : {}),
    overlaps:
      left.x < right.x + right.width &&
      left.x + left.width > right.x &&
      left.y < right.y + right.height &&
      left.y + left.height > right.y
  }
}

/**
 * Experimental and disconnected. Only trusted application code should supply the
 * executable path and process factory; never take either from renderer input.
 * Each call starts one worker, uses bounded output, and falls back safely on any
 * worker failure. Cancellation never returns a placement decision. Only accepts
 * bare rectangles; it does not check sheet membership or placement transforms.
 */
export function createRustGeometryBridge(
  config: { enabled: boolean; workerPath: string; timeoutMs?: number },
  startWorker: StartWorker = (path) => spawn(path, [], { stdio: 'pipe', windowsHide: true })
) {
  const timeoutMs = config.timeoutMs ?? 2000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 30_000)
    throw new Error('Invalid geometry worker timeout.')
  if (config.enabled && !isAbsolute(config.workerPath))
    throw new Error('The trusted geometry worker path must be absolute.')
  // Snapshot trusted configuration so later mutation cannot change the executable.
  const enabled = config.enabled
  const workerPath = config.workerPath

  return async function check(
    left: GeometryRectangle,
    right: GeometryRectangle,
    signal?: AbortSignal
  ): Promise<GeometryCheck> {
    if (signal?.aborted) return { ok: false, reason: 'cancelled' }
    if (!validRect(left) || !validRect(right)) return safeFallback(left, right)
    const rect = (value: GeometryRectangle) => ({
      x: value.x,
      y: value.y,
      width: value.width,
      height: value.height
    })
    // Both the request and its later fallback must use the same input snapshot.
    left = rect(left)
    right = rect(right)
    if (!validRect(left) || !validRect(right)) return safeFallback(left, right)
    if (!enabled) return safeFallback(left, right)
    const request = JSON.stringify({
      version: 1,
      request_id: REQUEST_ID,
      operation: 'rectangles_overlap',
      left: rect(left),
      right: rect(right)
    })
    return new Promise<GeometryCheck>((resolve) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = startWorker(workerPath)
      } catch {
        resolve(safeFallback(left, right, 'worker_start_failed'))
        return
      }
      let completed = false
      let bytes = 0
      let stderrBytes = 0
      const chunks: Buffer[] = []
      const finish = (result: GeometryCheck, kill: boolean): void => {
        if (completed) return
        completed = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        if (kill) {
          try {
            child.kill()
          } catch {
            /* The worker may already have exited. */
          }
        }
        resolve(result)
      }
      const fail = (reason: string): void => finish(safeFallback(left, right, reason), true)
      const cancel = (): void => finish({ ok: false, reason: 'cancelled' }, true)
      const timer = setTimeout(() => fail('worker_timeout'), timeoutMs)
      child.on('error', () => fail('worker_start_failed'))
      child.stdin.on('error', () => fail('worker_input_failed'))
      child.stdout.on('error', () => fail('worker_output_failed'))
      child.stderr.on('error', () => fail('worker_output_failed'))
      signal?.addEventListener('abort', cancel, { once: true })
      // Recheck after registering so cancellation cannot be missed.
      if (signal?.aborted) {
        cancel()
        return
      }
      child.stderr.on('data', (chunk: Buffer) => {
        if (completed) return
        stderrBytes += chunk.length
        if (stderrBytes > MAX_OUTPUT_BYTES) fail('worker_output_too_large')
      })
      child.stdout.on('data', (chunk: Buffer) => {
        if (completed) return
        bytes += chunk.length
        if (bytes > MAX_OUTPUT_BYTES) {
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
          if (!value || typeof value !== 'object' || Array.isArray(value))
            throw new Error('invalid')
          const response = value as Record<string, unknown>
          const keys = Object.keys(response).sort().join(',')
          if (
            keys !== 'ok,overlaps,request_id,version' ||
            response.version !== 1 ||
            response.request_id !== REQUEST_ID ||
            response.ok !== true ||
            typeof response.overlaps !== 'boolean'
          )
            throw new Error('invalid')
          // Keep the experiment in shadow verification until it has real-world evidence.
          const reference = safeFallback(left, right)
          if (!reference.ok || response.overlaps !== reference.overlaps) {
            fail('worker_result_mismatch')
            return
          }
          finish({ ok: true, overlaps: response.overlaps, source: 'rust' }, false)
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
