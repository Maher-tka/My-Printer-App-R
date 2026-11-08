import assert from 'node:assert/strict'
import { parsePortableSettings } from '../../../shared/portable-settings'
import { exportPortablePreferences } from './exportPortablePreferences'
import { inspectPortableSettingsFile } from './inspectPortableSettingsFile'
import { restorePortablePreferences, undoPortablePreferences } from './restorePortablePreferences'

const json = exportPortablePreferences({
  language: 'fr',
  theme: 'dark',
  performancePreset: 'low-end'
})
const result = parsePortableSettings(json)
assert.equal(result.preferences.language, 'fr')
assert.equal(result.preferences.theme, 'dark')
assert.equal(result.preferences.performancePreset, 'low-end')
assert.equal(result.preferences.printing.defaultPrinter, null)
assert.deepEqual(result.presets, [])
assert.throws(() =>
  exportPortablePreferences({ language: 'bad', theme: 'dark', performancePreset: 'balanced' })
)
// Simulate transferring the exported file to another PC and undoing the import.
const inspection = await inspectPortableSettingsFile({
  size: new TextEncoder().encode(json).byteLength,
  text: async () => json
})
const values = new Map([
  ['my-printer-app.language.v1', 'en'],
  ['my-printer-app.appearance.v1', 'light'],
  ['my-printer-app.performance-preset', 'high-quality'],
  ['printer-setting', 'untouched']
])
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value) },
  removeItem: (key: string) => { values.delete(key) }
}
assert.equal(restorePortablePreferences(storage, inspection.settings, { includePerformance: false }).ok, true)
assert.equal(values.get('my-printer-app.language.v1'), 'fr')
assert.equal(values.get('my-printer-app.appearance.v1'), 'dark')
assert.equal(values.get('my-printer-app.performance-preset'), 'high-quality')
assert.equal(values.get('printer-setting'), 'untouched')
assert.equal(undoPortablePreferences(storage).ok, true)
assert.equal(values.get('my-printer-app.language.v1'), 'en')
assert.equal(values.get('my-printer-app.appearance.v1'), 'light')
assert.equal(values.get('my-printer-app.performance-preset'), 'high-quality')
assert.equal(values.get('printer-setting'), 'untouched')
console.log('Portable appearance preference export passed.')
