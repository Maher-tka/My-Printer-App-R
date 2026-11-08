import assert from 'node:assert/strict'
import { createPortableSettings } from '../../../shared/portable-settings'
import {
  PREVIOUS_PREFERENCES_KEY,
  restorePortablePreferences,
  undoPortablePreferences
} from './restorePortablePreferences'

const language = 'my-printer-app.language.v1'
const theme = 'my-printer-app.appearance.v1'
const performance = 'my-printer-app.performance-preset'
const settings = createPortableSettings({
  language: 'fr',
  theme: 'dark',
  performancePreset: 'low-end',
  printing: { version: 1, defaultPrinter: 'Konica', optionPrinters: {}, profiles: {} },
  presets: []
})
const makeStorage = () => {
  const values = new Map<string, string>([
    [language, 'en'],
    [theme, 'light'],
    [performance, 'balanced'],
    ['printer', 'unchanged']
  ])
  let failKey = ''
  return {
    values,
    fail: (key: string) => {
      failKey = key
    },
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key === failKey) {
        failKey = ''
        throw new Error('disk full')
      }
      values.set(key, value)
    },
    removeItem: (key: string) => {
      values.delete(key)
    }
  }
}
const store = makeStorage()
assert.deepEqual(restorePortablePreferences(store, settings, { includePerformance: true }), {
  ok: true
})
assert.equal(store.values.get(language), 'fr')
assert.equal(store.values.get(theme), 'dark')
assert.equal(store.values.get(performance), 'low-end')
assert.equal(store.values.get('printer'), 'unchanged')
assert.equal(JSON.parse(store.values.get(PREVIOUS_PREFERENCES_KEY)!).values[language], 'en')
assert.deepEqual(undoPortablePreferences(store), {
  ok: true,
  language: 'en',
  theme: 'light',
  performancePreset: 'balanced'
})
assert.equal(store.values.get(language), 'en')
assert.equal(store.values.get(theme), 'light')
assert.equal(store.values.get(performance), 'balanced')
assert.equal(store.values.get('printer'), 'unchanged')
assert.equal(store.values.has(PREVIOUS_PREFERENCES_KEY), false)
assert.equal(undoPortablePreferences(store).ok, false)
assert.equal(restorePortablePreferences(store, settings).ok, true)
store.fail(theme)
assert.equal(undoPortablePreferences(store).ok, false)
assert.equal(store.values.get(language), 'fr')
assert.equal(store.values.get(theme), 'dark')
assert.equal(store.values.has(PREVIOUS_PREFERENCES_KEY), true)
assert.equal(undoPortablePreferences(store).ok, true)
store.values.set(
  PREVIOUS_PREFERENCES_KEY,
  JSON.stringify({ version: 1, values: { [language]: 'invalid', [theme]: 'dark' } })
)
assert.equal(undoPortablePreferences(store).ok, false)
assert.equal(store.values.get('printer'), 'unchanged')
const failed = makeStorage()
failed.values.set(PREVIOUS_PREFERENCES_KEY, 'previous backup')
failed.fail(theme)
assert.equal(restorePortablePreferences(failed, settings).ok, false)
assert.equal(failed.values.get(language), 'en')
assert.equal(failed.values.get(theme), 'light')
assert.equal(failed.values.get(performance), 'balanced')
assert.equal(failed.values.get(PREVIOUS_PREFERENCES_KEY), 'previous backup')
const failedWithoutBackup = makeStorage()
failedWithoutBackup.fail(theme)
assert.equal(restorePortablePreferences(failedWithoutBackup, settings).ok, false)
assert.equal(failedWithoutBackup.values.has(PREVIOUS_PREFERENCES_KEY), false)
const brokenRollback = makeStorage()
const setBeforeFailure = brokenRollback.setItem
brokenRollback.setItem = (key, value) => {
  if (key === theme) throw new Error('storage unavailable')
  setBeforeFailure(key, value)
}
const brokenResult = restorePortablePreferences(brokenRollback, settings)
assert.equal(brokenResult.ok, false)
assert.equal(
  JSON.parse(brokenRollback.values.get(PREVIOUS_PREFERENCES_KEY)!).values[theme],
  'light'
)
const backupFailure = makeStorage()
backupFailure.fail(PREVIOUS_PREFERENCES_KEY)
assert.equal(restorePortablePreferences(backupFailure, settings).ok, false)
assert.equal(backupFailure.values.get(language), 'en')
const noPerformance = createPortableSettings({
  language: 'ar',
  theme: 'system',
  printing: settings.preferences.printing,
  presets: []
})
assert.equal(restorePortablePreferences(store, noPerformance).ok, true)
assert.equal(store.values.get(performance), 'balanced')
const localPerformance = makeStorage()
assert.equal(restorePortablePreferences(localPerformance, settings).ok, true)
assert.equal(localPerformance.values.get(language), 'fr')
assert.equal(localPerformance.values.get(theme), 'dark')
assert.equal(localPerformance.values.get(performance), 'balanced', 'destination mode is retained')
assert.equal(undoPortablePreferences(localPerformance).ok, true)
assert.equal(
  localPerformance.values.get(performance),
  'balanced',
  'undo does not change destination mode'
)
console.log('Portable preference restore, backup and rollback passed.')
