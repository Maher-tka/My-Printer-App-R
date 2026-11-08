import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPortableSettings } from '../src/shared/portable-settings.js'
import { inspectPortableSettings } from './inspect-portable-settings.js'

const root = await mkdtemp(join(tmpdir(), 'app-r-inspect-'))
const settingsPath = join(root, 'portable.json')
const inventoryPath = join(root, 'inventory.json')
const mappingsPath = join(root, 'mappings.json')
const id = 'a'.repeat(32)
const settings = createPortableSettings({
  language: 'fr',
  theme: 'dark',
  printing: {
    version: 1,
    defaultPrinter: 'Old',
    optionPrinters: { 'polaroid-8': 'Old' },
    profiles: { Old: { 'polaroid-8': id } }
  },
  presets: [{ id, printer: 'Old', name: 'Glossy', driverSettings: 'secret' }]
})
await writeFile(settingsPath, JSON.stringify(settings))
await writeFile(inventoryPath, JSON.stringify(['New']))
await writeFile(mappingsPath, JSON.stringify({ Old: 'New' }))
const before = await readFile(settingsPath, 'utf8')
const result = await inspectPortableSettings(settingsPath, inventoryPath, mappingsPath)
assert.deepEqual(result.preview.missingPrinters, ['Old'])
assert.equal(result.plan.printing.defaultPrinter, 'New')
assert.equal(result.plan.printing.optionPrinters['polaroid-8'], 'New')
assert.deepEqual(result.plan.printing.profiles, {})
assert.equal(result.plan.clearedPresetAssignments, 1)
assert(!JSON.stringify(result).includes('secret'))
assert.equal(await readFile(settingsPath, 'utf8'), before)
await writeFile(inventoryPath, JSON.stringify(['New', 'New']))
await assert.rejects(inspectPortableSettings(settingsPath, inventoryPath), /unique printer names/)
await writeFile(inventoryPath, JSON.stringify(['New']))
await writeFile(mappingsPath, JSON.stringify({ Old: 'Unavailable' }))
await assert.rejects(
  inspectPortableSettings(settingsPath, inventoryPath, mappingsPath),
  /not installed/
)
await rm(settingsPath)
await rm(inventoryPath)
await rm(mappingsPath)
await rmdir(root)
console.log('Portable settings file preview passed.')
