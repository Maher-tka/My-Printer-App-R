import type { PerformanceSettings } from './performanceTypes'

export function getCanvasPixelBudget(settings: PerformanceSettings, purpose: string): number {
  return isExportPurpose(purpose)
    ? settings.memory.exportCanvasPixelBudget
    : settings.memory.previewCanvasPixelBudget
}

export function assertWithinCanvasBudget(
  width: number,
  height: number,
  purpose: string,
  settings: PerformanceSettings
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid image dimensions while ${purpose}.`)
  }
  const pixelCount = width * height
  const budget = getCanvasPixelBudget(settings, purpose)

  if (pixelCount > budget) {
    throw new Error(
      `Out of memory risk while ${purpose}. Reduce image dimensions or preview quality.`
    )
  }
}

function isExportPurpose(purpose: string): boolean {
  return /export/i.test(purpose)
}
