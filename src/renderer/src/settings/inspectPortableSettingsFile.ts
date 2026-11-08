import {
  parsePortableSettings,
  previewPortableSettings,
  type PortableSettings
} from '../../../shared/portable-settings'

const MAX_SETTINGS_FILE_BYTES = 2_000_000

export interface SettingsInspection {
  settings: PortableSettings
  printerNames: string[]
  unresolvedAssignmentCount: number
  unresolvedAssignments: ReturnType<typeof previewPortableSettings>['unresolvedAssignments']
}

/** Read only the explicitly selected file. No app settings or printers are accessed. */
export async function inspectPortableSettingsFile(
  file: Pick<File, 'size' | 'text'>
): Promise<SettingsInspection> {
  if (file.size > MAX_SETTINGS_FILE_BYTES) throw new Error('Settings file is too large.')
  const content = await file.text()
  let settings: PortableSettings
  try {
    settings = parsePortableSettings(content)
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('The settings file is not valid JSON.')
    throw error
  }
  const printing = settings.preferences.printing
  const printerNames = [
    ...new Set([
      ...(printing.defaultPrinter ? [printing.defaultPrinter] : []),
      ...Object.values(printing.optionPrinters),
      ...Object.keys(printing.profiles),
      ...settings.presets.map((preset) => preset.printer)
    ])
  ]
  // Empty inventory is used only to inspect the assignments themselves; never
  // present its missing-printer list as the result of a hardware check.
  const unresolvedAssignments = previewPortableSettings(settings, []).unresolvedAssignments
  return {
    settings,
    printerNames,
    unresolvedAssignmentCount: unresolvedAssignments.length,
    unresolvedAssignments
  }
}
