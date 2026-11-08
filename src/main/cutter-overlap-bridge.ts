import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import {
  MAX_RUST_CUTTER_PIECES,
  type CutterOverlapRequest
} from '../shared/cutter-overlap-request.js'

export async function checkRustCutterOverlaps(
  value: unknown,
  workerPath: string
): Promise<{ pairs?: [number, number][] }> {
  if (!isAbsolute(workerPath) || !value || typeof value !== 'object') return {}
  const { pieces, reference } = value as CutterOverlapRequest
  if (
    !Array.isArray(pieces) ||
    pieces.length < 2 ||
    pieces.length > MAX_RUST_CUTTER_PIECES ||
    !Array.isArray(reference) ||
    reference.length > (pieces.length * (pieces.length - 1)) / 2
  )
    return {}

  for (const piece of pieces) {
    if (!piece || !Number.isInteger(piece.sheet) || piece.sheet < 0 || piece.sheet > 0xffffffff)
      return {}
    const bounds = piece.bounds
    if (
      !bounds ||
      ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) ||
      bounds.width <= 0 ||
      bounds.height <= 0 ||
      !Number.isFinite(bounds.x + bounds.width) ||
      !Number.isFinite(bounds.y + bounds.height)
    )
      return {}
  }
  if (
    reference.some(
      (pair) =>
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !pair.every(Number.isInteger) ||
        pair[0] < 0 ||
        pair[0] >= pair[1] ||
        pair[1] >= pieces.length
    )
  )
    return {}

  const expected = JSON.stringify(reference)
  const input = JSON.stringify({ version: 1, request_id: 1, operation: 'cutter_overlaps', pieces })
  if (Buffer.byteLength(input) > 8192) return {}
  return new Promise((resolve) => {
    const worker = spawn(workerPath, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    const chunks: Buffer[] = []
    let size = 0
    let complete = false
    const finish = (result: { pairs?: [number, number][] } = {}) => {
      if (complete) return
      complete = true
      clearTimeout(timer)
      if (worker.exitCode === null) worker.kill()
      resolve(result)
    }
    const timer = setTimeout(() => finish(), 1500)
    worker.on('error', () => finish())
    worker.stdin.on('error', () => finish())
    worker.stdout.on('error', () => finish())
    worker.stdout.on('data', (chunk: Buffer) => {
      if (complete) return
      size += chunk.length
      if (size > 32_768) finish()
      else chunks.push(chunk)
    })
    worker.on('close', (code) => {
      if (complete || code !== 0) return finish()
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (
          result.version === 1 &&
          result.request_id === 1 &&
          result.ok === true &&
          JSON.stringify(result.pairs) === expected
        )
          return finish({ pairs: result.pairs })
      } catch {
        // Invalid output uses the established TypeScript report.
      }
      finish()
    })
    worker.stdin.end(input)
  })
}
