import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { createPortableSettings } from '../shared/portable-settings.js'
import { appRPrinterStoragePaths, prepareAppRPrinterPreferences } from './app-r-printer-storage.js'

const root = resolve('synthetic-app-r-data')
const paths = appRPrinterStoragePaths(root)
assert.equal(paths.preferences, join(root, 'printer-settings', 'preferences.json'))
assert.equal(paths.profiles, join(root, 'printer-settings', 'profiles'))
assert.throws(() => appRPrinterStoragePaths('relative'))

const id = 'a'.repeat(32)
const settings = createPortableSettings({
  language: 'en',
  theme: 'dark',
  printing: {
    version: 1,
    defaultPrinter: 'Old printer',
    optionPrinters: { 'tool:booklet-montage': 'Old printer' },
    profiles: { 'Old printer': { 'polaroid-8': id } }
  },
  presets: [{ id, name: 'A4', printer: 'Old printer', driverSettings: 'secret' }]
})
const plan = prepareAppRPrinterPreferences(settings, ['New printer'], {
  'Old printer': 'New printer'
})
assert.equal(plan.preferences.defaultPrinter, 'New printer')
assert.equal(plan.preferences.optionPrinters['tool:booklet-montage'], 'New printer')
assert.deepEqual(plan.preferences.profiles, {})
assert.equal(plan.clearedPresetAssignments, 1)
assert.equal(plan.requiresReview, true)
assert(!JSON.stringify(plan).includes('secret'))
assert.deepEqual(prepareAppRPrinterPreferences(settings, [], {}).unmappedPrinters, ['Old printer'])
assert.throws(() => prepareAppRPrinterPreferences(settings, ['new', 'NEW'], {}))
assert.throws(() => prepareAppRPrinterPreferences(settings, [], { 'Old printer': 'Absent' }))
assert.equal(settings.preferences.printing.defaultPrinter, 'Old printer')
console.log('App-R printer storage and review-only mapping passed.')
