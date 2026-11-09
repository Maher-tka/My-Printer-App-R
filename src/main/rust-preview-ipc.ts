import { BrowserWindow, ipcMain } from 'electron'
import { runBookletShadowCheck, runBookletExportCheck } from './booklet-shadow-check.js'
import { checkCreepShadow, runBookletCreepCheck } from './booklet-creep-shadow.js'
import { checkRustCutterOverlaps } from './cutter-overlap-bridge.js'

let busy = false

/** Run bounded Rust checks against the layout supplied by the renderer. */
export function registerRustPreviewHandlers(
  workerPath: string,
  bookletExportEnabled: boolean,
  bookletShadowEnabled: boolean,
  cutterEnabled: boolean
): void {
  const register = (
    channel: string,
    check: (value: unknown, path: string) => Promise<{ status: string }>,
    enabled: boolean
  ) =>
    ipcMain.handle(channel, async (event, value: unknown) => {
      if (!enabled) return { status: 'disabled' }
      const owner = BrowserWindow.fromWebContents(event.sender)
      if (!owner || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid window.')
      if (busy) return { status: 'busy' }
      busy = true
      try {
        return await check(value, workerPath)
      } catch {
        return { status: 'invalid' }
      } finally {
        busy = false
      }
    })
  register('booklet:rust-shadow', runBookletShadowCheck, bookletShadowEnabled)
  register('booklet:rust-creep-shadow', checkCreepShadow, bookletShadowEnabled)
  register('booklet:rust-export-preview', runBookletExportCheck, bookletExportEnabled)
  register('booklet:rust-export-creep', runBookletCreepCheck, bookletExportEnabled)
  register(
    'cutter:rust-overlaps',
    async (value, path) => {
      const result = await checkRustCutterOverlaps(value, path)
      return { ...result, status: result.pairs ? 'matched' : 'fallback' }
    },
    cutterEnabled
  )
}
