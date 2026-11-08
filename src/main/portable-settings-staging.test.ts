import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPortableSettings } from '../shared/portable-settings.js'
import { readStagedPortableRestore, stagePortableRestore } from './portable-settings-staging.js'

const dir = await mkdtemp(join(tmpdir(), 'app-r-stage-'))
const file = join(dir, 'staged-portable-settings.json')
const backup = `${file}.bak`
const id = 'a'.repeat(32)
const settings = createPortableSettings({
  language: 'fr',
  theme: 'dark',
  performancePreset: 'low-end',
  printing: {
    version: 1,
    defaultPrinter: 'Old',
    optionPrinters: {},
    profiles: { Old: { 'polaroid-8': id } }
  },
  presets: [{ id, name: 'A4', printer: 'Old' }]
})
const json = JSON.stringify(settings)
const first = await stagePortableRestore(dir, json, ['New'], { Old: 'New' })
assert.equal(first.printing.defaultPrinter, 'New')
assert.equal(first.performancePreset, 'low-end')
assert.deepEqual(first.printing.profiles, {})
assert.deepEqual(await readStagedPortableRestore(dir), first)
const previous = await readFile(file, 'utf8')
await assert.rejects(stagePortableRestore(dir, json, [], { Old: 'Missing' }))
assert.equal(await readFile(file, 'utf8'), previous)
await stagePortableRestore(dir, json, [], {})
assert.equal(await readFile(backup, 'utf8'), previous)
await writeFile(
  file,
  JSON.stringify({ ...first, printing: { ...first.printing, idDefaultPreset: id } })
)
await assert.rejects(readStagedPortableRestore(dir), /driver preset assignments/)
await writeFile(file, JSON.stringify({ ...first, clearedPresetAssignments: -1 }))
await assert.rejects(readStagedPortableRestore(dir), /Invalid staged settings summary/)
await writeFile(file, JSON.stringify({ ...first, performancePreset: 'turbo' }))
await assert.rejects(readStagedPortableRestore(dir), /Invalid performance preset/)
const { performancePreset: _discard, ...oldPlan } = first
await writeFile(file, JSON.stringify(oldPlan))
assert.deepEqual(await readStagedPortableRestore(dir), oldPlan)
await rm(backup)
await rm(file)
await rmdir(dir)
console.log('Portable settings staging and backup passed.')
