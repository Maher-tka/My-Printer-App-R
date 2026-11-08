import { mkdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { writeJsonAtomically } from './atomic-json.js'
import {
  createPortableSettings,
  parsePortableSettings,
  planPortableRestore
} from '../shared/portable-settings.js'

type RestorePlan = ReturnType<typeof planPortableRestore>

/** A staged file can be edited externally; never trust it as an already-reviewed plan. */
function validateStagedPlan(value: unknown): RestorePlan {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid staged settings.')
  const record = value as Record<string, unknown>
  const portable = createPortableSettings({
    language: record.language,
    theme: record.theme,
    performancePreset: record.performancePreset,
    printing: record.printing,
    presets: []
  })
  const printing = portable.preferences.printing
  if (Object.keys(printing.profiles).length || printing.idDefaultPreset) {
    throw new Error('Staged settings cannot include driver preset assignments.')
  }
  if (
    !Array.isArray(record.unmappedPrinters) ||
    record.unmappedPrinters.length > 1000 ||
    record.unmappedPrinters.some(
      (name: unknown) =>
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 512 ||
        /[\x00-\x1f\x7f]/.test(name)
    ) ||
    new Set(record.unmappedPrinters).size !== record.unmappedPrinters.length ||
    !Number.isSafeInteger(record.clearedPresetAssignments) ||
    (record.clearedPresetAssignments as number) < 0 ||
    (record.clearedPresetAssignments as number) > 100_000
  ) {
    throw new Error('Invalid staged settings summary.')
  }
  return {
    language: portable.preferences.language,
    theme: portable.preferences.theme,
    ...(portable.preferences.performancePreset === undefined
      ? {}
      : { performancePreset: portable.preferences.performancePreset }),
    printing: {
      version: 1,
      defaultPrinter: printing.defaultPrinter,
      optionPrinters: printing.optionPrinters,
      profiles: {}
    },
    unmappedPrinters: record.unmappedPrinters as string[],
    clearedPresetAssignments: record.clearedPresetAssignments as number
  }
}

/**
 * Save an import proposal in the caller's isolated app-data directory. This
 * never applies a printer assignment, changes a driver, or changes UI settings.
 * The actual application of a reviewed plan will be a separate integration.
 */
export async function stagePortableRestore(
  isolatedDataDirectory: string,
  json: string,
  installedPrinters: string[],
  mappings: Record<string, string | null>
): Promise<ReturnType<typeof planPortableRestore>> {
  const settings = parsePortableSettings(json)
  const plan = planPortableRestore(settings, installedPrinters, mappings)
  await mkdir(isolatedDataDirectory, { recursive: true })
  await writeJsonAtomically(join(isolatedDataDirectory, 'staged-portable-settings.json'), plan, {
    backupExisting: true
  })
  return plan
}

export async function readStagedPortableRestore(
  isolatedDataDirectory: string
): Promise<RestorePlan> {
  const filePath = join(isolatedDataDirectory, 'staged-portable-settings.json')
  if ((await stat(filePath)).size > 2_000_000) throw new Error('Staged settings file is too large.')
  const bytes = await readFile(filePath)
  if (bytes.length > 2_000_000) throw new Error('Staged settings file is too large.')
  return validateStagedPlan(JSON.parse(bytes.toString('utf8')) as unknown)
}
