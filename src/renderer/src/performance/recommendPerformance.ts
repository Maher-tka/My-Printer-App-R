import type { PerformancePresetId } from './performanceTypes'

const GIB = 1024 ** 3

/** A conservative starting point, not a measurement of actual performance. */
export function recommendPerformance(
  totalBytes: number | undefined,
  logicalCores: number | undefined
): PerformancePresetId | null {
  const ram = Number.isFinite(totalBytes) && totalBytes! > 0 ? totalBytes! / GIB : null
  const cores = Number.isInteger(logicalCores) && logicalCores! > 0 ? logicalCores! : null

  if ((ram !== null && ram < 6) || (cores !== null && cores <= 4)) return 'low-end'
  if (ram === null || cores === null) return null
  if (ram >= 15 && cores >= 8) return 'high-quality'
  return 'balanced'
}
