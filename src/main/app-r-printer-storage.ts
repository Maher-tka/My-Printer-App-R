import { isAbsolute, join, resolve } from 'node:path'
import { planPortableRestore, type PortableSettings } from '../shared/portable-settings.js'

/**
 * Pure path construction. The caller must supply App-R's already verified,
 * isolated userData directory; never accept this path from renderer input.
 * No directories are created and no legacy Fast Print path is accessed.
 */
export function appRPrinterStoragePaths(verifiedAppRUserData: string) {
  if (typeof verifiedAppRUserData !== 'string' || !isAbsolute(verifiedAppRUserData)) {
    throw new Error('An absolute, verified App-R data directory is required.')
  }
  const root = join(resolve(verifiedAppRUserData), 'printer-settings')
  return {
    root,
    preferences: join(root, 'preferences.json'),
    profiles: join(root, 'profiles'),
    presetOrder: join(root, 'preset-order.json')
  }
}

/**
 * Build a review-only mapping using a fresh, trusted printer inventory.
 * No settings are stored, drivers invoked, or print jobs submitted.
 */
export function prepareAppRPrinterPreferences(
  settings: PortableSettings,
  installedPrinters: readonly string[],
  mappings: Record<string, string | null>
) {
  if (!Array.isArray(installedPrinters) || installedPrinters.length > 200) {
    throw new Error('Invalid printer inventory.')
  }
  const seen = new Set<string>()
  for (const name of installedPrinters) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 512 ||
      /[\x00-\x1f\x7f]/.test(name) ||
      seen.has(name.toLowerCase())
    ) {
      throw new Error('Invalid or duplicate installed printer name.')
    }
    seen.add(name.toLowerCase())
  }
  if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) {
    throw new Error('Invalid printer mappings.')
  }
  const plan = planPortableRestore(settings, [...installedPrinters], mappings)
  return {
    preferences: plan.printing,
    unmappedPrinters: plan.unmappedPrinters,
    clearedPresetAssignments: plan.clearedPresetAssignments,
    requiresReview: plan.unmappedPrinters.length > 0 || plan.clearedPresetAssignments > 0
  }
}
