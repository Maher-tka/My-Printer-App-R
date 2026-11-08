import assert from 'node:assert/strict'
import { createPortableSettings } from '../../../shared/portable-settings'
import { inspectPortableSettingsFile } from './inspectPortableSettingsFile'

const missingId = 'a'.repeat(32)
const fileData = createPortableSettings({
  language: 'fr',
  theme: 'dark',
  performancePreset: 'low-end',
  printing: {
    version: 1,
    defaultPrinter: 'Konica',
    optionPrinters: { 'polaroid-8': 'Epson' },
    profiles: { Konica: { 'polaroid-8': missingId } }
  },
  presets: []
})
const json = JSON.stringify(fileData)
const result = await inspectPortableSettingsFile({
  size: new TextEncoder().encode(json).byteLength,
  text: async () => json
})
assert.equal(result.settings.preferences.performancePreset, 'low-end')
const withBom = await inspectPortableSettingsFile({
  size: json.length + 3,
  text: async () => `\uFEFF${json}`
})
assert.deepEqual(withBom.settings, result.settings)
assert.deepEqual(result.printerNames, ['Konica', 'Epson'])
assert.equal(result.unresolvedAssignmentCount, 1)
assert.deepEqual(result.unresolvedAssignments, [
  { printer: 'Konica', option: 'polaroid-8', presetId: missingId, reason: 'missing' }
])
let called = false
await assert.rejects(
  inspectPortableSettingsFile({
    size: 2_000_001,
    text: async () => {
      called = true
      return json
    }
  }),
  /too large/
)
assert.equal(called, false, 'Oversized files must be rejected before they are read')
await assert.rejects(
  inspectPortableSettingsFile({ size: 3, text: async () => '{x}' }),
  /The settings file is not valid JSON/
)
await assert.rejects(
  inspectPortableSettingsFile({ size: 2, text: async () => '{}' }),
  /Unsupported settings file/
)
await assert.rejects(
  inspectPortableSettingsFile({
    size: 2,
    text: async () => {
      throw new Error('read failed')
    }
  }),
  /read failed/
)
console.log('Portable settings file inspection passed.')
