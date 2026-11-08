import assert from 'node:assert/strict'
import {
  createPortableSettings,
  parsePortableSettings,
  previewPortableSettings,
  planPortableRestore
} from './portable-settings.js'

const id = 'a'.repeat(32)
const input = {
  language: 'fr',
  theme: 'dark',
  printing: {
    version: 1,
    defaultPrinter: 'Konica',
    optionPrinters: { 'tool:booklet-montage': 'Epson' },
    profiles: { Konica: { 'polaroid-8': id } },
    token: 'secret'
  },
  presets: [
    { id, name: 'A4 color', printer: 'Konica', driverSettings: 'encrypted-secret', token: 'secret' }
  ]
}
const exported = createPortableSettings(input)
const json = JSON.stringify(exported)
assert(!json.includes('secret'))
assert.deepEqual(parsePortableSettings(json), exported)
assert.deepEqual(
  parsePortableSettings(`\uFEFF${json}`),
  exported,
  'UTF-8 BOM files work across Windows PCs'
)
assert.equal('performancePreset' in exported.preferences, false, 'Old files remain unchanged')
for (const preset of ['low-end', 'balanced', 'high-quality'] as const) {
  const withPreset = createPortableSettings({ ...input, performancePreset: preset })
  const restored = parsePortableSettings(JSON.stringify(withPreset))
  assert.equal(restored.preferences.performancePreset, preset)
  assert.equal(planPortableRestore(restored, [], {}).performancePreset, preset)
}
assert.throws(
  () => createPortableSettings({ ...input, performancePreset: 'turbo' }),
  /Invalid performance preset/
)
assert.throws(
  () => createPortableSettings({ ...input, performancePreset: null }),
  /Invalid performance preset/
)
assert.throws(
  () =>
    parsePortableSettings(
      JSON.stringify({
        ...exported,
        preferences: { ...exported.preferences, performancePreset: 'turbo' }
      })
    ),
  /Invalid performance preset/
)
const preview = previewPortableSettings(exported, ['Konica'])
assert.deepEqual(preview.availablePrinters, ['Konica'])
assert.deepEqual(preview.missingPrinters, ['Epson'])
assert.equal(preview.presetsRequiringRecapture.length, 1)
assert.equal(preview.hasPresetAssignments, true)
assert.deepEqual(preview.unresolvedAssignments, [])
const plan = planPortableRestore(exported, ['Konica', 'New Epson'], { Epson: 'New Epson' })
assert.equal(plan.printing.defaultPrinter, 'Konica')
assert.equal(plan.printing.optionPrinters['tool:booklet-montage'], 'New Epson')
assert.deepEqual(plan.printing.profiles, {})
assert.equal(plan.clearedPresetAssignments, 1)
assert.deepEqual(plan.unmappedPrinters, [])
assert.deepEqual(planPortableRestore(exported, [], {}).unmappedPrinters, ['Konica', 'Epson'])
assert.throws(() => planPortableRestore(exported, ['Konica'], { Epson: 'Not installed' }))
assert.throws(() => planPortableRestore(exported, [], { Unknown: null }))
assert.deepEqual(
  planPortableRestore(exported, ['Konica'], { Konica: null }).printing.defaultPrinter,
  null
)
const incomplete = createPortableSettings({ ...input, presets: [] })
assert.deepEqual(previewPortableSettings(incomplete, []).unresolvedAssignments, [
  { printer: 'Konica', option: 'polaroid-8', presetId: id, reason: 'missing' }
])
const mismatched = createPortableSettings({
  ...input,
  presets: [{ ...input.presets[0], printer: 'Other printer' }]
})
assert.equal(
  previewPortableSettings(mismatched, []).unresolvedAssignments[0].reason,
  'printer-mismatch'
)
assert.throws(() => parsePortableSettings(JSON.stringify({ ...exported, version: 2 })))
assert.throws(() =>
  createPortableSettings({ ...input, presets: [...input.presets, ...input.presets] })
)
assert.throws(() => createPortableSettings({ ...input, language: 'invalid' }))
assert.throws(() => parsePortableSettings('x'.repeat(2_000_001)))
console.log('Portable settings validation and preview passed.')
