import { createPortableSettings } from '../../../shared/portable-settings'
import { emptyPrinterPreferences } from '../../../shared/printer-preferences'

/** Export only the explicitly supplied appearance preferences, never device data. */
export function exportPortablePreferences(input: {
  language: unknown
  theme: unknown
  performancePreset: unknown
}): string {
  return `${JSON.stringify(
    createPortableSettings({ ...input, printing: emptyPrinterPreferences(), presets: [] }),
    null,
    2
  )}\n`
}
