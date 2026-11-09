import {
  PRINTING_OPTIONS,
  validatePrinterPreferences,
  type DriverPresetSummary,
  type PrinterPreferences,
  type PrinterSettingsSnapshot
} from './printer-preferences.js'

// A portable description only: Windows-encrypted driver data is deliberately excluded.
export interface PortablePreset {
  id: string
  name: string
  printer: string
}

export type PortablePerformancePreset = 'low-end' | 'balanced' | 'high-quality'

export interface PortableSettings {
  schema: 'my-printer-app.portable-settings'
  version: 1
  preferences: {
    language: 'en' | 'fr' | 'ar'
    theme: 'light' | 'dark' | 'system'
    performancePreset?: PortablePerformancePreset
    printing: PrinterPreferences
  }
  presets: PortablePreset[]
}

export interface PortablePrinterTransferRequest {
  settingsJson: string
  mappings: Record<string, string | null>
  linkPresets: boolean
  expected: PrinterPreferences
  proposed: PrinterPreferences
}

export function getPortableSourcePrinters(settings: PortableSettings): string[] {
  const source = settings.preferences.printing
  const defaultPresetPrinter = settings.presets.find(
    ({ id }) => id === source.idDefaultPreset
  )?.printer
  return [
    ...new Set([
      ...(source.defaultPrinter ? [source.defaultPrinter] : []),
      ...Object.values(source.optionPrinters),
      ...Object.keys(source.profiles),
      ...(defaultPresetPrinter ? [defaultPresetPrinter] : [])
    ])
  ]
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const validText = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= max &&
  !/[\x00-\x1f\x7f]/.test(value)

/** Whitelist fields explicitly so credentials and encrypted driver blobs cannot leak into exports. */
export function createPortableSettings(input: {
  language: unknown
  theme: unknown
  performancePreset?: unknown
  printing: unknown
  presets: unknown
}): PortableSettings {
  if (!['en', 'fr', 'ar'].includes(input.language as string)) throw new Error('Invalid language.')
  if (!['light', 'dark', 'system'].includes(input.theme as string))
    throw new Error('Invalid theme.')
  if (
    input.performancePreset !== undefined &&
    input.performancePreset !== 'low-end' &&
    input.performancePreset !== 'balanced' &&
    input.performancePreset !== 'high-quality'
  )
    throw new Error('Invalid performance preset.')
  const printing = validatePrinterPreferences(input.printing)
  if (!Array.isArray(input.presets) || input.presets.length > 1000)
    throw new Error('Invalid preset list.')
  const ids = new Set<string>()
  const presets = input.presets.map((preset: unknown): PortablePreset => {
    if (
      !object(preset) ||
      typeof preset.id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(preset.id) ||
      !validText(preset.name, 100) ||
      !validText(preset.printer, 512) ||
      ids.has(preset.id)
    )
      throw new Error('Invalid or duplicate preset.')
    ids.add(preset.id)
    return { id: preset.id, name: preset.name, printer: preset.printer }
  })
  // validatePrinterPreferences retains unknown keys; clone only the documented fields.
  return {
    schema: 'my-printer-app.portable-settings',
    version: 1,
    preferences: {
      language: input.language as 'en' | 'fr' | 'ar',
      theme: input.theme as 'light' | 'dark' | 'system',
      ...(input.performancePreset === undefined
        ? {}
        : { performancePreset: input.performancePreset as PortablePerformancePreset }),
      printing: {
        version: 1,
        defaultPrinter: printing.defaultPrinter,
        optionPrinters: printing.optionPrinters,
        profiles: printing.profiles,
        ...(printing.idDefaultPreset ? { idDefaultPreset: printing.idDefaultPreset } : {})
      }
    },
    presets
  }
}

export function parsePortableSettings(json: string): PortableSettings {
  if (json.length > 2_000_000) throw new Error('Settings file is too large.')
  // Windows-created UTF-8 JSON files may begin with a byte-order mark.
  const data: unknown = JSON.parse(json.startsWith('\uFEFF') ? json.slice(1) : json)
  if (
    !object(data) ||
    data.schema !== 'my-printer-app.portable-settings' ||
    data.version !== 1 ||
    !object(data.preferences)
  )
    throw new Error('Unsupported settings file.')
  return createPortableSettings({
    language: data.preferences.language,
    theme: data.preferences.theme,
    performancePreset: data.preferences.performancePreset,
    printing: data.preferences.printing,
    presets: data.presets
  })
}

/** Preview only. Never automatically apply printer mappings or driver preset IDs. */
export function previewPortableSettings(settings: PortableSettings, installedPrinters: string[]) {
  const names = new Set(installedPrinters)
  const requested = new Set([
    ...(settings.preferences.printing.defaultPrinter
      ? [settings.preferences.printing.defaultPrinter]
      : []),
    ...Object.values(settings.preferences.printing.optionPrinters),
    ...Object.keys(settings.preferences.printing.profiles)
  ])
  const presetsById = new Map(settings.presets.map((preset) => [preset.id, preset]))
  const unresolvedAssignments: Array<{
    printer: string | null
    option: string
    presetId: string
    reason: 'missing' | 'printer-mismatch'
  }> = []
  for (const [printer, assignments] of Object.entries(settings.preferences.printing.profiles)) {
    for (const [option, presetId] of Object.entries(assignments)) {
      const preset = presetsById.get(presetId)
      if (!preset || preset.printer !== printer) {
        unresolvedAssignments.push({
          printer,
          option,
          presetId,
          reason: preset ? 'printer-mismatch' : 'missing'
        })
      }
    }
  }
  const defaultId = settings.preferences.printing.idDefaultPreset
  if (defaultId && !presetsById.has(defaultId)) {
    unresolvedAssignments.push({
      printer: null,
      option: 'id-default',
      presetId: defaultId,
      reason: 'missing'
    })
  }
  return {
    availablePrinters: [...requested].filter((name) => names.has(name)),
    missingPrinters: [...requested].filter((name) => !names.has(name)),
    presetsRequiringRecapture: settings.presets,
    unresolvedAssignments,
    hasPresetAssignments:
      Object.values(settings.preferences.printing.profiles).some(
        (v) => Object.keys(v).length > 0
      ) || Boolean(settings.preferences.printing.idDefaultPreset)
  }
}

/**
 * Prepare an import for explicit review. Printer names are only accepted if
 * present on the destination. Saved driver preset IDs are intentionally cleared:
 * their Windows-encrypted contents cannot be assumed usable on a different PC.
 * This function does not write files, settings, or printer drivers.
 */
export function planPortableRestore(
  settings: PortableSettings,
  installedPrinters: string[],
  requestedMappings: Record<string, string | null>
) {
  const validated = createPortableSettings({
    language: settings.preferences.language,
    theme: settings.preferences.theme,
    performancePreset: settings.preferences.performancePreset,
    printing: settings.preferences.printing,
    presets: settings.presets
  })
  const source = validated.preferences.printing
  const available = new Set(installedPrinters)
  const sourceNames = new Set(getPortableSourcePrinters(validated))
  for (const [name, target] of Object.entries(requestedMappings)) {
    if (!sourceNames.has(name)) throw new Error('Mapping contains an unknown source printer.')
    if (target !== null && !available.has(target))
      throw new Error('Mapped printer is not installed.')
  }
  const resolvePrinter = (name: string): string | null => {
    if (Object.prototype.hasOwnProperty.call(requestedMappings, name)) {
      return requestedMappings[name]
    }
    return available.has(name) ? name : null
  }
  const defaultPrinter = source.defaultPrinter ? resolvePrinter(source.defaultPrinter) : null
  const optionPrinters: Record<string, string> = {}
  for (const [option, printer] of Object.entries(source.optionPrinters)) {
    const mapped = resolvePrinter(printer)
    if (mapped) optionPrinters[option] = mapped
  }
  return {
    language: validated.preferences.language,
    theme: validated.preferences.theme,
    ...(validated.preferences.performancePreset === undefined
      ? {}
      : { performancePreset: validated.preferences.performancePreset }),
    printing: { version: 1 as const, defaultPrinter, optionPrinters, profiles: {} },
    unmappedPrinters: [...sourceNames].filter((name) => !resolvePrinter(name)),
    clearedPresetAssignments:
      Object.values(source.profiles).reduce(
        (sum, options) => sum + Object.keys(options).length,
        0
      ) + (source.idDefaultPreset ? 1 : 0)
  }
}

/** Merge reviewed choices into App-R's settings. Profiles are matched against
 * captures already validated by the destination Windows driver. */
export function planPrinterTransfer(
  settings: PortableSettings,
  snapshot: PrinterSettingsSnapshot,
  mappings: Record<string, string | null>,
  linkPresets: boolean
): {
  preferences: PrinterPreferences
  assignments: number
  linkedPresets: number
  skippedPresets: number
} {
  if (!object(mappings) || typeof linkPresets !== 'boolean')
    throw new Error('Invalid printer transfer.')
  const installed = snapshot.devices.map(({ name }) => name)
  const plan = planPortableRestore(settings, installed, mappings)
  const source = settings.preferences.printing
  const previous = validatePrinterPreferences(snapshot.preferences)
  const profiles = new Map(Object.entries(previous.profiles))
  const portableById = new Map(settings.presets.map((preset) => [preset.id, preset]))
  const resolvePrinter = (name: string) =>
    Object.prototype.hasOwnProperty.call(mappings, name)
      ? mappings[name]
      : installed.includes(name)
        ? name
        : null
  const matchPreset = (
    sourceId: string,
    sourcePrinter: string,
    accepts: (preset: DriverPresetSummary) => boolean
  ) => {
    const description = portableById.get(sourceId)
    const printer = resolvePrinter(sourcePrinter)
    if (!printer || description?.printer !== sourcePrinter) return null
    const found = snapshot.presets.filter(
      (preset) =>
        preset.usable &&
        preset.printer === printer &&
        preset.name === description.name &&
        accepts(preset)
    )
    return found.length === 1 ? found[0] : null
  }
  let linkedPresets = 0
  let idDefaultPreset = previous.idDefaultPreset
  if (linkPresets) {
    const proposed = new Map<string, Map<string, Set<string>>>()
    for (const [sourcePrinter, assignments] of Object.entries(source.profiles)) {
      for (const [optionId, presetId] of Object.entries(assignments)) {
        const option = PRINTING_OPTIONS.find(({ id }) => id === optionId)
        if (!option) continue
        const match = matchPreset(
          presetId,
          sourcePrinter,
          (preset) =>
            (!option.paper || option.paper === preset.paper) &&
            (option.color === undefined || option.color === preset.color)
        )
        if (!match) continue
        const byOption = proposed.get(match.printer) ?? new Map<string, Set<string>>()
        const candidates = byOption.get(optionId) ?? new Set<string>()
        candidates.add(match.id)
        byOption.set(optionId, candidates)
        proposed.set(match.printer, byOption)
      }
    }
    for (const [printer, options] of proposed) {
      const updated = { ...profiles.get(printer) }
      for (const [option, candidates] of options) {
        if (candidates.size !== 1) continue
        updated[option] = [...candidates][0]
        linkedPresets += 1
      }
      if (Object.keys(updated).length) profiles.set(printer, updated)
    }
    if (source.idDefaultPreset) {
      const description = portableById.get(source.idDefaultPreset)
      const match =
        description &&
        matchPreset(source.idDefaultPreset, description.printer, (preset) =>
          ['A4', 'A3'].includes(preset.paper)
        )
      if (match) {
        idDefaultPreset = match.id
        linkedPresets += 1
      }
    }
  }
  return {
    preferences: validatePrinterPreferences({
      ...previous,
      version: 1,
      defaultPrinter: plan.printing.defaultPrinter ?? previous.defaultPrinter,
      optionPrinters: { ...previous.optionPrinters, ...plan.printing.optionPrinters },
      profiles: Object.fromEntries(profiles),
      ...(idDefaultPreset ? { idDefaultPreset } : {})
    }),
    assignments:
      Number(Boolean(plan.printing.defaultPrinter)) +
      Object.keys(plan.printing.optionPrinters).length,
    linkedPresets,
    skippedPresets: plan.clearedPresetAssignments - linkedPresets
  }
}
