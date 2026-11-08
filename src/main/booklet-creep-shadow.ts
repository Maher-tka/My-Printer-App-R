import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

export interface CreepShadowRequest {
  sheetCount: number
  enabled: boolean
  mode: 'automatic' | 'manual' | 'measured'
  measuredTotalMm: number
  paperCaliperMm: number
  calibrationMultiplier: number
  manualTotalMm: number
  referenceTotalMm: number
  referenceShiftsMm: number[][]
}

export type BookletCreepCheck =
  | { status: 'matched'; shiftsMm: [number, number][] }
  | { status: 'invalid' }
  | { status: 'fallback'; warning: string }

/** Only expose worker shifts after comparing every slot with the TypeScript reference. */
export async function runBookletCreepCheck(
  value: unknown,
  path: string
): Promise<BookletCreepCheck> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !isAbsolute(path))
    return { status: 'invalid' }
  const r = value as CreepShadowRequest
  const nums = [
    r.measuredTotalMm,
    r.paperCaliperMm,
    r.calibrationMultiplier,
    r.manualTotalMm,
    r.referenceTotalMm
  ]
  if (
    !Number.isInteger(r.sheetCount) ||
    r.sheetCount < 0 ||
    r.sheetCount > 128 ||
    typeof r.enabled !== 'boolean' ||
    !['automatic', 'manual', 'measured'].includes(r.mode) ||
    !nums.every((v) => typeof v === 'number' && Number.isFinite(v)) ||
    !Array.isArray(r.referenceShiftsMm) ||
    r.referenceShiftsMm.length !== r.sheetCount ||
    r.referenceShiftsMm.some(
      (pair) =>
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !pair.every((v) => typeof v === 'number' && Number.isFinite(v))
    )
  )
    return { status: 'invalid' }
  const input = JSON.stringify({
    version: 1,
    request_id: 1,
    operation: 'booklet_creep',
    sheet_count: r.sheetCount,
    enabled: r.enabled,
    mode: r.mode,
    measured_total_mm: r.measuredTotalMm,
    paper_caliper_mm: r.paperCaliperMm,
    calibration_multiplier: r.calibrationMultiplier,
    manual_total_mm: r.manualTotalMm
  })
  // Snapshot baseline before asynchronous work.
  const total = r.referenceTotalMm
  const shifts = r.referenceShiftsMm.map((pair) => [...pair])
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(path, [], { stdio: 'pipe', windowsHide: true })
    } catch {
      resolve({ status: 'fallback', warning: 'worker_start_failed' })
      return
    }
    let done = false,
      bytes = 0
    const chunks: Buffer[] = []
    const finish = (result: BookletCreepCheck) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (result.status !== 'matched') child.kill()
      resolve(result)
    }
    const fallback = (warning: string) => finish({ status: 'fallback', warning })
    const timer = setTimeout(() => fallback('worker_timeout'), 2000)
    child.on('error', () => fallback('worker_failed'))
    child.stdin?.on('error', () => fallback('worker_failed'))
    child.stdout?.on('error', () => fallback('worker_failed'))
    child.stderr?.on('error', () => fallback('worker_failed'))
    child.stderr?.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 65536) fallback('worker_output_too_large')
    })
    child.stdout?.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 65536) fallback('worker_output_too_large')
      else chunks.push(chunk)
    })
    child.on('close', (code) => {
      if (done) return
      try {
        if (code !== 0) throw new Error('exit')
        const response: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!response || typeof response !== 'object' || Array.isArray(response))
          throw new Error('shape')
        const result = response as Record<string, unknown>
        const near = (a: unknown, b: number) =>
          typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= 1e-9
        if (
          Object.keys(result).sort().join(',') !== 'ok,request_id,shifts_mm,total_mm,version' ||
          result.version !== 1 ||
          result.request_id !== 1 ||
          result.ok !== true ||
          !near(result.total_mm, total) ||
          !Array.isArray(result.shifts_mm) ||
          result.shifts_mm.length !== shifts.length ||
          result.shifts_mm.some(
            (pair, i) =>
              !Array.isArray(pair) ||
              pair.length !== 2 ||
              !near(pair[0], shifts[i][0]) ||
              !near(pair[1], shifts[i][1])
          )
        )
          throw new Error('mismatch')
        finish({ status: 'matched', shiftsMm: result.shifts_mm })
      } catch {
        fallback('worker_invalid_or_mismatched_response')
      }
    })
    child.stdin?.end(input)
  })
}

export async function checkCreepShadow(
  value: unknown,
  path: string
): Promise<{ status: string; warning?: string }> {
  const result = await runBookletCreepCheck(value, path)
  return result.status === 'matched' ? { status: 'matched' } : result
}
