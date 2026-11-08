import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import {
  DEFAULT_CREEP_SETTINGS,
  calculateTotalCreep,
  getSlotCreepTranslationMm
} from '../src/renderer/src/tools/booklet-montage/lib/creepCompensation.js'

const worker = resolve('tmp', 'cargo-target', 'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry')
for (const mode of ['manual', 'measured', 'automatic'] as const) {
  for (const enabled of [false, true]) {
    for (const sheetCount of [0, 1, 2, 11, 128]) {
      const settings = { ...DEFAULT_CREEP_SETTINGS, mode, enabled, measuredTotalCreepMm: 1.8,
        manualTotalCreepMm: 3.2, paperCaliperMm: 0.11, calibrationMultiplier: 1.2 }
      const run = spawnSync(worker, [], { input: JSON.stringify({version: 1, request_id: 1,
        operation: 'booklet_creep', sheet_count: sheetCount, enabled, mode,
        measured_total_mm: settings.measuredTotalCreepMm, manual_total_mm: settings.manualTotalCreepMm,
        paper_caliper_mm: settings.paperCaliperMm, calibration_multiplier: settings.calibrationMultiplier
      }), encoding: 'utf8', windowsHide: true, timeout: 5000 })
      assert.equal(run.status, 0, run.error?.message ?? run.stderr)
      const result = JSON.parse(run.stdout)
      assert.equal(result.ok, true)
      assert.ok(Math.abs(result.total_mm - calculateTotalCreep(settings, sheetCount)) < 1e-12)
      assert.equal(result.shifts_mm.length, sheetCount)
      for (let i = 0; i < sheetCount; i++) {
        const side = {physicalSheetIndex: i, physicalSheetCount: sheetCount}
        assert.ok(Math.abs(result.shifts_mm[i][0] - getSlotCreepTranslationMm(side, 'left', settings)) < 1e-12)
        assert.ok(Math.abs(result.shifts_mm[i][1] - getSlotCreepTranslationMm(side, 'right', settings)) < 1e-12)
      }
    }
  }
}
console.log('Rust worker creep calculations match TypeScript for all modes and sheet counts tested.')
