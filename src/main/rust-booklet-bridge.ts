import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

export type BookletDirection = 'ltr' | 'rtl'
export type BookletPositions = Array<[number, number, number, number]>

/** Disconnected shadow check; caller must supply the existing TS page ordering. */
export async function checkRustBooklet(
  workerPath: string,
  pageCount: number,
  direction: BookletDirection,
  reference: BookletPositions,
  options: { enabled: boolean; signal?: AbortSignal; timeoutMs?: number }
): Promise<{ positions: BookletPositions; source: 'typescript' | 'rust'; warning?: string }> {
  if (
    !Number.isInteger(pageCount) ||
    pageCount < 0 ||
    pageCount > 512 ||
    pageCount % 4 ||
    !['ltr', 'rtl'].includes(direction)
  )
    throw new Error('Invalid booklet request.')
  const baseline = reference.map((sheet) => [...sheet] as [number, number, number, number])
  if (
    baseline.length !== pageCount / 4 ||
    baseline.some(
      (sheet) =>
        sheet.length !== 4 || sheet.some((n) => !Number.isInteger(n) || n < 1 || n > pageCount)
    )
  )
    throw new Error('Invalid TypeScript reference.')
  if (options.signal?.aborted) throw new Error('Booklet check cancelled.')
  if (!options.enabled) return { positions: baseline, source: 'typescript' }
  if (!isAbsolute(workerPath)) throw new Error('Worker path must be absolute.')
  const timeout = options.timeoutMs ?? 2000
  if (!Number.isInteger(timeout) || timeout < 10 || timeout > 30000)
    throw new Error('Invalid worker timeout.')
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(workerPath, [], { stdio: 'pipe', windowsHide: true })
    } catch {
      resolve({ positions: baseline, source: 'typescript', warning: 'worker_start_failed' })
      return
    }
    let done = false,
      bytes = 0
    const chunks: Buffer[] = []
    const finish = (warning?: string, verified?: BookletPositions) => {
      if (done) return
      done = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
      if (warning) child.kill()
      resolve({
        positions: verified ?? baseline,
        source: warning ? 'typescript' : 'rust',
        ...(warning ? { warning } : {})
      })
    }
    const cancel = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill()
      reject(new Error('Booklet check cancelled.'))
    }
    const timer = setTimeout(() => finish('worker_timeout'), timeout)
    child.on('error', () => finish('worker_failed'))
    child.stdin?.on('error', () => finish('worker_failed'))
    child.stdout?.on('error', () => finish('worker_failed'))
    child.stderr?.on('error', () => finish('worker_failed'))
    child.stderr?.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 65536) finish('worker_output_too_large')
    })
    child.stdout?.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 65536) finish('worker_output_too_large')
      else chunks.push(chunk)
    })
    options.signal?.addEventListener('abort', cancel, { once: true })
    if (options.signal?.aborted) {
      cancel()
      return
    }
    child.on('close', (code) => {
      if (done) return
      try {
        if (code !== 0) throw new Error('exit')
        const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('shape')
        const response = result as Record<string, unknown>
        if (
          Object.keys(response).sort().join(',') !== 'ok,request_id,sheets,version' ||
          response.version !== 1 ||
          response.request_id !== 1 ||
          response.ok !== true ||
          JSON.stringify(response.sheets) !== JSON.stringify(baseline)
        )
          throw new Error('mismatch')
        finish(undefined, response.sheets as BookletPositions)
      } catch {
        finish('worker_invalid_or_mismatched_response')
      }
    })
    child.stdin?.end(
      JSON.stringify({
        version: 1,
        request_id: 1,
        operation: 'booklet_impose',
        page_count: pageCount,
        direction
      })
    )
  })
}
