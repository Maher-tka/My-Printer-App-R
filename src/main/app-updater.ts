import { app, BrowserWindow, ipcMain, Notification } from 'electron'
import type { AppUpdateActionResult, AppUpdateSnapshot } from '../shared/update-types.js'
import { readAppRRelease } from './online-account.js'
import { recordAppError } from './release-runtime.js'

import {
  downloadRelease,
  verifyDownload,
  launchInstaller,
  missingCli,
  accessError,
  invalidDownload,
  type Download
} from './update-download.js'
import { hasUnsavedProject } from './project-persistence.js'

let ready: Download | undefined
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000
const STATE_EVENT = 'updates:state-changed'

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
  ipcMain.handle('updates:install', installUpdate)

  if (!enabled) return
  void checkForUpdates()
  setInterval(() => void checkForUpdates(), CHECK_INTERVAL_MS).unref()
}

async function installUpdate(): Promise<AppUpdateActionResult> {
  const version = state.availableVersion
  if (
    !state.enabled ||
    !version ||
    checkInProgress ||
    state.status === 'downloading' ||
    state.status === 'installing'
  ) {
    return { ok: false, state: { ...state }, error: state.message }
  }
  try {
    if (!ready) {
      updateState({
        status: 'downloading',
        progress: 0,
        message: 'Downloading and verifying the update…'
      })
      ready = await downloadRelease(version, (progress) => {
        if (state.status === 'downloading') updateState({ progress })
      })
      updateState({
        status: 'ready',
        progress: undefined,
        message: 'Update verified. Finish your work before restarting.'
      })
    } else {
      if (BrowserWindow.getAllWindows().some(hasUnsavedProject)) {
        const message = 'Save your project before restarting.'
        updateState({ message })
        return { ok: false, state: { ...state }, error: message }
      }
      updateState({ status: 'installing', message: 'Restarting to install the update…' })
      await verifyDownload(ready.path, ready.hash)
      await launchInstaller(ready, app.getPath('userData'))
      app.quit()
    }
    return { ok: true, state: { ...state } }
  } catch (error) {
    const known =
      error instanceof Error && [missingCli, accessError, invalidDownload].includes(error.message)
    const message = known
      ? error.message
      : 'Update failed. Check your connection and disk space, then try again.'
    recordAppError('app-updater-install', new Error(message))
    ready = undefined
    updateState({ status: 'error', message, progress: undefined })
    return { ok: false, state: { ...state }, error: message }
  }
}

function checkForUpdates(): Promise<AppUpdateActionResult> {
  if (!state.enabled) {
    return Promise.resolve({ ok: false, state: { ...state }, error: state.message })
  }
  if (ready || state.status === 'downloading' || state.status === 'installing')
    return Promise.resolve({ ok: true, state: { ...state } })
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
        message: 'Download the update here, then restart when ready.',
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
      body: `Version ${version} is available. Click to download the update.`
    })
    notification.once('click', () => {
      if (state.availableVersion === version && !ready) {
        void installUpdate()
          .then((result) => {
            if (!result.ok && result.state.status === 'downloading') return
            const notice = new Notification({
              title: 'My Printer App-R · ' + version,
              body: result.ok
                ? 'Update verified. Go to Settings → App updates to restart.'
                : result.state.message
            })
            updateNotification = notice
            notice.show()
          })
          .catch((error) => recordAppError('app-updater-notification', error))
      }
      const window = BrowserWindow.getAllWindows()[0]
      window?.show()
      window?.focus()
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
