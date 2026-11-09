import assert from 'node:assert/strict'
import {
  createPortableSettings,
  getPortableSourcePrinters,
  planPrinterTransfer
} from './portable-settings.js'
import {
  emptyPrinterPreferences,
  type DriverPresetSummary,
  type PrinterSettingsSnapshot
} from './printer-preferences.js'

const oldId = '1'.repeat(32)
const localId = '2'.repeat(32)
const existingId = '3'.repeat(32)
const input = createPortableSettings({
  language: 'en',
  theme: 'dark',
  printing: {
    version: 1,
    defaultPrinter: 'Old printer',
    optionPrinters: { 'polaroid-8': 'Old printer', 'app-print': 'Skipped printer' },
    profiles: { 'Old printer': { 'polaroid-8': oldId, 'fast:A3:mono:1': oldId } },
    idDefaultPreset: oldId
  },
  presets: [{ id: oldId, printer: 'Old printer', name: 'Matte A4', driverSettings: 'private blob' }]
})
const localPreset: DriverPresetSummary = {
  id: localId,
  name: 'Matte A4',
  printer: 'App-R printer',
  paper: 'A4',
  color: true,
  landscape: false,
  tray: '',
  duplex: '',
  paperWidthMm: 210,
  paperHeightMm: 297,
  copies: 1,
  savedAt: '',
  usable: true
}
const local: PrinterSettingsSnapshot = {
  preferences: {
    ...emptyPrinterPreferences(),
    defaultPrinter: 'Current',
    optionPrinters: { 'app-print': 'Current' },
    profiles: { Current: { 'app-print': existingId } }
  },
  devices: [
    { name: 'App-R printer', papers: ['A4'], color: true },
    { name: 'Current', papers: ['A4'], color: true }
  ],
  presets: [localPreset]
}
const mappings = { 'Old printer': 'App-R printer', 'Skipped printer': null }
assert.deepEqual(getPortableSourcePrinters(input), ['Old printer', 'Skipped printer'])
assert.equal('driverSettings' in input.presets[0], false)
const noLinks = planPrinterTransfer(input, local, mappings, false)
assert.equal(noLinks.assignments, 2)
assert.equal(noLinks.linkedPresets, 0)
assert.equal(noLinks.skippedPresets, 3)
assert.deepEqual(noLinks.preferences.optionPrinters, {
  'app-print': 'Current',
  'polaroid-8': 'App-R printer'
})
assert.deepEqual(noLinks.preferences.profiles, local.preferences.profiles)

const linked = planPrinterTransfer(input, local, mappings, true)
assert.equal(linked.linkedPresets, 2)
assert.equal(linked.skippedPresets, 1)
assert.equal(linked.preferences.idDefaultPreset, localId)
assert.deepEqual(linked.preferences.profiles, {
  Current: { 'app-print': existingId },
  'App-R printer': { 'polaroid-8': localId }
})
assert.equal(local.preferences.defaultPrinter, 'Current')
assert.equal(
  planPrinterTransfer(
    input,
    { ...local, presets: [localPreset, { ...localPreset, id: '4'.repeat(32) }] },
    mappings,
    true
  ).linkedPresets,
  0
)
assert.equal(
  planPrinterTransfer(
    input,
    { ...local, presets: [{ ...localPreset, usable: false }] },
    mappings,
    true
  ).linkedPresets,
  0
)
assert.throws(
  () => planPrinterTransfer(input, local, { ...mappings, 'Old printer': 'Missing' }, true),
  /not installed/
)
console.log(
  'Printer transfer merges reviewed destinations and links only unique, compatible local driver presets.'
)
