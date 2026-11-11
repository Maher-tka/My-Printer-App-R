import { app, BrowserWindow, ipcMain, Notification, shell } from 'electron'
import type { AppUpdateActionResult, AppUpdateSnapshot } from '../shared/update-types.js'
import { readAppRRelease } from './online-account.js'
import { recordAppError } from './release-runtime.js'

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000
const STATE_EVENT = 'updates:state-changed'
const RELEASES = 'https://github.com/Maher-tka/My-Printer-App-R/releases/tag/v'
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/

let state: AppUpdateSnapshot
let checkInProgress: Promise<AppUpdateActionResult> | undefined
let notifiedVersion: string | undefined
let updateNotification: Notification | undefined

export function registerAppUpdaterHandlers(previewOnly: boolean): void {
  if (state) return
  const enabled = app.isPackaged && !previewOnly
  state = {
    enabled,
    status: enabled ? 'idle' : 'disabled',
    currentVersion: app.getVersion(),
    message: enabled
      ? 'Updates are checked automatically on launch.'
      : 'Automatic updates are available in the full App-R build.'
  }

  ipcMain.handle('updates:get-state', () => ({ ...state }))
  ipcMain.handle('updates:check', checkForUpdates)
  ipcMain.handle('updates:open-release', async (): Promise<AppUpdateActionResult> => {
    const version = state.availableVersion
    if (!version) return { ok: false, state: { ...state }, error: 'No update is available.' }
    try {
      await shell.openExternal(RELEASES + version)
      return { ok: true, state: { ...state } }
    } catch (error) {
      recordAppError('app-updater-open', error)
      return {
        ok: false,
        state: { ...state },
        error: 'Could not open the App-R release in your browser.'
      }
    }
  })

  if (!enabled) return
  void checkForUpdates()
  setInterval(() => void checkForUpdates(), CHECK_INTERVAL_MS).unref()
}

function checkForUpdates(): Promise<AppUpdateActionResult> {
  if (!state.enabled) {
    return Promise.resolve({ ok: false, state: { ...state }, error: state.message })
  }
  checkInProgress ??= runUpdateCheck().finally(() => {
    checkInProgress = undefined
  })
  return checkInProgress
}

async function runUpdateCheck(): Promise<AppUpdateActionResult> {
  updateState({ status: 'checking', message: 'Checking for updates…' })
  try {
    const release = await readAppRRelease()
    const latest = typeof release.version === 'string' ? VERSION.exec(release.version) : null
    const installed = VERSION.exec(state.currentVersion)
    if (
      !latest ||
      !installed ||
      latest[0] !== release.version ||
      installed[0] !== state.currentVersion ||
      typeof release.published_at !== 'string' ||
      !Number.isFinite(Date.parse(release.published_at))
    )
      throw new Error('Invalid App-R release metadata.')

    const difference = [1, 2, 3]
      .map((index) => Number(latest[index]) - Number(installed[index]))
      .find((part) => part !== 0)
    const version = latest[0]
    const lastCheckedAt = new Date().toISOString()
    if (difference !== undefined && difference > 0) {
      updateState({
        status: 'available',
        availableVersion: version,
        message: 'Open the release to download the update.',
        lastCheckedAt
      })
      notifyAboutRelease(version)
    } else {
      updateState({
        status: 'up-to-date',
        availableVersion: undefined,
        message: 'You’re running the latest available version.',
        lastCheckedAt
      })
    }
    return { ok: true, state: { ...state } }
  } catch (error) {
    recordAppError('app-updater-check', error)
    const message = 'Could not check for updates. Try again from Settings.'
    updateState({ status: 'error', message, lastCheckedAt: new Date().toISOString() })
    return { ok: false, state: { ...state }, error: message }
  }
}

function updateState(changes: Partial<AppUpdateSnapshot>): void {
  state = { ...state, ...changes }
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(STATE_EVENT, { ...state })
  }
}

function notifyAboutRelease(version: string): void {
  if (notifiedVersion === version || !Notification.isSupported()) return
  try {
    const notification = new Notification({
      title: 'My Printer App-R update available',
      body: `Version ${version} is available. Click to open the release.`
    })
    notification.once('click', () => {
      void shell.openExternal(RELEASES + version).catch((error) => {
        recordAppError('app-updater-open', error)
      })
    })
    notification.once('close', () => {
      if (updateNotification === notification) updateNotification = undefined
    })
    updateNotification?.close()
    updateNotification = notification
    notification.show()
    notifiedVersion = version
  } catch (error) {
    recordAppError('app-updater-notification', error)
  }
}
