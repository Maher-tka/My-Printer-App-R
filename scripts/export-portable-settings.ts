import { constants } from 'node:fs'
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createPortableSettings, previewPortableSettings } from '../src/shared/portable-settings.js'

const MAX_FILE_BYTES = 2_000_000

async function readLimitedJson(filePath: string): Promise<unknown> {
  const info = await stat(filePath)
  if (!info.isFile() || info.size > MAX_FILE_BYTES)
    throw new Error(`Invalid file size: ${filePath}`)
  return JSON.parse(await readFile(filePath, 'utf8')) as unknown
}

/** Read legacy Fast Print files without altering them; write a new file exclusively. */
export async function exportPortableSettings(options: {
  fastPrintDirectory: string
  outputPath: string
  language: string
  theme: string
  performancePreset?: string
}): Promise<{ unresolvedAssignments: number; presetCount: number }> {
  // A new JSON file inside the legacy tree could be mistaken for a real preset.
  // Resolve existing parents so junctions and symbolic links cannot evade this check.
  const legacyRoot = await realpath(options.fastPrintDirectory)
  const outputParent = await realpath(dirname(resolve(options.outputPath)))
  const relativeParent = relative(legacyRoot, outputParent)
  if (
    relativeParent === '' ||
    (!isAbsolute(relativeParent) &&
      relativeParent !== '..' &&
      !relativeParent.startsWith(`..${sep}`))
  ) {
    throw new Error('Choose an output folder outside the legacy Fast Print folder.')
  }
  const printing = await readLimitedJson(join(options.fastPrintDirectory, 'preferences.json'))
  const profileDirectory = join(options.fastPrintDirectory, 'profiles')
  let names: string[]
  try {
    names = (await readdir(profileDirectory)).filter((name) => /^[a-f0-9]{32}\.json$/.test(name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    names = []
  }
  if (names.length > 1000) throw new Error('Too many saved presets to export.')
  const presets: Array<{ id: unknown; name: unknown; printer: unknown }> = []
  for (const name of names.sort()) {
    const value = await readLimitedJson(join(profileDirectory, name))
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error(`Invalid saved preset: ${name}`)
    const record = value as Record<string, unknown>
    if (record.id !== name.slice(0, -5)) throw new Error(`Invalid saved preset: ${name}`)
    presets.push({ id: record.id, name: record.name, printer: record.printer })
  }
  const settings = createPortableSettings({
    language: options.language,
    theme: options.theme,
    performancePreset: options.performancePreset,
    printing,
    presets
  })
  // Exclusive creation prevents replacement of any existing file, including legacy settings.
  const handle = await open(
    options.outputPath,
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
    0o600
  )
  try {
    await handle.writeFile(`${JSON.stringify(settings, null, 2)}\n`, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  return {
    unresolvedAssignments: previewPortableSettings(settings, []).unresolvedAssignments.length,
    presetCount: settings.presets.length
  }
}

async function main(): Promise<void> {
  const [fastPrintDirectory, outputPath, language, theme, performancePreset] = process.argv.slice(2)
  if (
    !fastPrintDirectory ||
    !outputPath ||
    !language ||
    !theme ||
    process.argv.length < 6 ||
    process.argv.length > 7
  ) {
    throw new Error(
      'Usage: tsx scripts/export-portable-settings.ts <FastPrint folder> <new output.json> <en|fr|ar> <light|dark|system> [low-end|balanced|high-quality]'
    )
  }
  const result = await exportPortableSettings({
    fastPrintDirectory,
    outputPath,
    language,
    theme,
    performancePreset
  })
  console.log(
    `Saved portable settings to ${outputPath}. Driver presets must be captured again on the destination.`
  )
  if (result.unresolvedAssignments > 0) {
    console.warn(
      `${result.unresolvedAssignments} preset assignment(s) have missing or mismatched descriptions; review before transfer.`
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Export failed.')
    process.exitCode = 1
  })
}
