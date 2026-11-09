import { createPortableSettings } from '../../../shared/portable-settings'
import {
  emptyPrinterPreferences,
  type PrinterSettingsSnapshot
} from '../../../shared/printer-preferences'

/** Printer assignments are optional. The allowlist excludes captured driver bytes. */
export function exportPortablePreferences(
  input: {
    language: unknown
    theme: unknown
    performancePreset: unknown
  },
  printerSettings?: PrinterSettingsSnapshot
): string {
  return `${JSON.stringify(
    createPortableSettings({
      ...input,
      printing: printerSettings?.preferences ?? emptyPrinterPreferences(),
      presets: printerSettings?.presets ?? []
    }),
    null,
    2
  )}\n`
}
