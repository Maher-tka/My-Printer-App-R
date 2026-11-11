import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import type { AppUpdateActionResult, AppUpdateSnapshot } from '../shared/update-types.js'

const source = ts.transpileModule(
  readFileSync(new URL('./app-updater.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }
).outputText

function createHarness({ packaged = true, portable = false, currentVersion = '0.3.9' } = {}) {
  const ipc = new Map<string, () => unknown>()
  const intervals: { callback: () => void; delay: number }[] = []
  const sentStates: AppUpdateSnapshot[] = []
  const errors: unknown[] = []
  const opened: string[] = []
  const notifications: EventEmitter[] = []
  const read = {
    calls: 0,
    latest: async () => ({ version: '0.3.10', published_at: '2026-11-10T09:04:14Z' })
  }
  const module = { exports: {} as { registerAppUpdaterHandlers: (preview: boolean) => void } }
  runInNewContext(source, {
    module,
    exports: module.exports,
    process: { env: portable ? { PORTABLE_EXECUTABLE_FILE: 'app-r-portable.exe' } : {} },
    setInterval(callback: () => void, delay: number) {
      intervals.push({ callback, delay })
      return { unref() {} }
    },
    require(name: string) {
      switch (name) {
        case 'electron':
          return {
            app: { isPackaged: packaged, getVersion: () => currentVersion },
            BrowserWindow: {
              getAllWindows: () => [
                {
                  isDestroyed: () => false,
                  webContents: {
                    send: (_channel: string, state: AppUpdateSnapshot) => sentStates.push(state)
                  }
                }
              ]
            },
            ipcMain: {
              handle: (channel: string, handler: () => unknown) => ipc.set(channel, handler)
            },
            shell: { openExternal: async (url: string) => void opened.push(url) },
            Notification: class extends EventEmitter {
              static isSupported() {
                return true
              }
              show() {
                notifications.push(this)
              }
              close() {
                this.emit('close')
              }
            }
          }
        case './online-account.js':
          return {
            readAppRRelease: () => {
              read.calls++
              return read.latest()
            }
          }
        case './release-runtime.js':
          return { recordAppError: (_area: string, error: unknown) => errors.push(error) }
        default:
          throw new Error(`Unexpected updater dependency: ${name}`)
      }
    }
  })
  return {
    register: module.exports.registerAppUpdaterHandlers,
    state: () => ipc.get('updates:get-state')!() as AppUpdateSnapshot,
    check: () => ipc.get('updates:check')!() as Promise<AppUpdateActionResult>,
    open: () => ipc.get('updates:open-release')!() as Promise<AppUpdateActionResult>,
    read,
    intervals,
    sentStates,
    notifications,
    opened,
    errors
  }
}

const installed = createHarness()
installed.register(false)
assert.equal(installed.read.calls, 1, 'Check immediately on launch')
assert.equal(installed.state().status, 'checking')
assert.equal(installed.intervals[0].delay, 6 * 60 * 60 * 1_000)
assert.equal(installed.check(), installed.check(), 'Concurrent checks share the startup request')
installed.register(false)
assert.equal(installed.read.calls, 1)
assert.equal((await installed.check()).state.availableVersion, '0.3.10')
assert.equal(installed.notifications.length, 1)
assert.equal(installed.opened.length, 0, 'A background check does not open a browser')
const releaseUrl = 'https://github.com/Maher-tka/My-Printer-App-R/releases/tag/v0.3.10'
assert.equal((await installed.open()).ok, true)
installed.notifications[0].emit('click')
assert.deepEqual(installed.opened, [releaseUrl, releaseUrl])
installed.intervals[0].callback()
await installed.check()
assert.equal(installed.read.calls, 2)
assert.equal(
  installed.notifications.length,
  1,
  'The periodic check does not repeat the notification'
)
assert.ok(installed.sentStates.some((state) => state.status === 'available'))

installed.read.latest = async () => {
  throw new Error('Offline')
}
assert.equal((await installed.check()).ok, false)
assert.equal(installed.state().status, 'error')
assert.equal(
  installed.state().availableVersion,
  '0.3.10',
  'Keep the last verified link when offline'
)
assert.equal(installed.errors.length, 1)
installed.read.latest = async () => ({ version: '0.3.8', published_at: '2026-11-10T09:04:14Z' })
assert.equal((await installed.check()).ok, true)
assert.equal(installed.state().status, 'up-to-date', 'A release older than the app is not offered')
assert.equal((await installed.open()).ok, false)

const invalid = createHarness()
invalid.read.latest = async () => ({ version: '0.3.10/../../other', published_at: '2026-11-10' })
invalid.register(false)
assert.equal((await invalid.check()).ok, false)
assert.equal((await invalid.open()).ok, false)
assert.equal(invalid.notifications.length, 0)

const portable = createHarness({ portable: true, currentVersion: '0.3.10' })
portable.register(false)
assert.equal((await portable.check()).state.status, 'up-to-date')
assert.equal(portable.notifications.length, 0)

for (const [options, preview] of [
  [{ packaged: false }, false],
  [{ packaged: true }, true]
] as const) {
  const disabled = createHarness(options)
  disabled.register(preview)
  assert.equal(disabled.state().enabled, false)
  assert.equal(disabled.read.calls, 0)
  assert.equal(disabled.intervals.length, 0)
  assert.equal((await disabled.check()).ok, false)
}

console.log(
  'App-R startup, periodic and manual update checks, private release links, and offline recovery passed.'
)
