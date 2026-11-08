import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exportPortableSettings } from './export-portable-settings.js'
import { parsePortableSettings } from '../src/shared/portable-settings.js'

const root = await mkdtemp(join(tmpdir(), 'app-r-portable-'))
const legacy = join(root, 'FastPrint')
const profileDirectory = join(legacy, 'profiles')
await mkdir(profileDirectory, { recursive: true })
const id = 'a'.repeat(32)
const preferencesPath = join(legacy, 'preferences.json')
const profilePath = join(profileDirectory, `${id}.json`)
const outputPath = join(root, 'portable.json')
const preferences = JSON.stringify({
  version: 1,
  defaultPrinter: 'Konica',
  optionPrinters: {},
  profiles: { Konica: { 'polaroid-8': id } }
})
const profile = JSON.stringify({
  id,
  name: 'A4',
  printer: 'Konica',
  driverSettings: 'SECRET_DRIVER_BYTES'
})
await writeFile(preferencesPath, preferences)
await writeFile(profilePath, profile)
const options = {
  fastPrintDirectory: legacy,
  outputPath,
  language: 'fr',
  theme: 'dark',
  performancePreset: 'low-end'
}
await assert.rejects(
  exportPortableSettings({ ...options, performancePreset: 'unsafe' }),
  /Invalid performance preset/
)
await assert.rejects(
  exportPortableSettings({
    ...options,
    outputPath: join(profileDirectory, `${'b'.repeat(32)}.json`)
  }),
  /outside the legacy/
)
const exportResult = await exportPortableSettings(options)
assert.equal(exportResult.unresolvedAssignments, 0)
assert.equal(exportResult.presetCount, 1)
const result = await readFile(outputPath, 'utf8')
assert(!result.includes('SECRET_DRIVER_BYTES'))
assert.equal(parsePortableSettings(result).presets[0].name, 'A4')
assert.equal(parsePortableSettings(result).preferences.performancePreset, 'low-end')
assert.equal(await readFile(preferencesPath, 'utf8'), preferences)
assert.equal(await readFile(profilePath, 'utf8'), profile)
await assert.rejects(exportPortableSettings(options), /EEXIST/)
assert.equal(await readFile(outputPath, 'utf8'), result)
await rm(outputPath)
await rm(profilePath)
const missingOutput = join(root, 'missing-preset.json')
const missing = await exportPortableSettings({ ...options, outputPath: missingOutput })
assert.equal(missing.unresolvedAssignments, 1)
assert.equal(missing.presetCount, 0)
assert.equal(await readFile(preferencesPath, 'utf8'), preferences)
await rm(missingOutput)
await rm(preferencesPath)
await rmdir(profileDirectory)
await rmdir(legacy)
await rmdir(root)
console.log('Portable settings file export passed.')
