import assert from 'node:assert/strict'
import type { PerformancePresetId } from './performanceTypes'

let stored: string | null = 'toString'
Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value }
    }
  },
  configurable: true
})

const settings = await import('./performanceSettings')
assert.equal(settings.getPerformancePreset(), 'balanced', 'invalid stored values use the default')
assert.equal(settings.getPerformanceSettingsSnapshot().preset, 'balanced')
let notifications = 0
const unsubscribe = settings.subscribePerformanceSettings(() => notifications++)
settings.setPerformancePreset('__proto__' as PerformancePresetId)
assert.equal(settings.getPerformancePreset(), 'balanced')
assert.equal(notifications, 0)
settings.setPerformancePreset('high-quality')
assert.equal(settings.getPerformancePreset(), 'high-quality')
assert.equal(stored, 'high-quality')
assert.equal(notifications, 1)
unsubscribe()
console.log('Performance presets reject invalid values and retain valid changes.')
