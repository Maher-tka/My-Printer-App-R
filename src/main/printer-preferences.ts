import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdtemp, open, writeFile, rm } from 'node:fs/promises'
import { writeJsonAtomically } from './atomic-json.js'
import { PrinterPreferencesStore } from './printer-preferences-store.js'
import { runPrinterScript } from './printer-driver-runtime.js'
import {
  compatiblePresetPrinters,
  MAX_PRESET_TRANSFER_BYTES,
  validateDriverPresetBundle,
  type DriverPresetSource,
  type DriverPresetTransferOutcome,
  type DriverPresetTransferReview
} from '../shared/driver-preset-transfer.js'
import {
  parsePortableSettings,
  planPrinterTransfer,
  type PortablePrinterTransferRequest
} from '../shared/portable-settings.js'
import {
  PRINTING_OPTIONS,
  validatePrinterPreferences,
  type CaptureDriverPresetRequest,
  type DriverPresetSummary,
  type PrinterDevice,
  type PrinterPreferences,
  type PrinterSettingsSnapshot
} from '../shared/printer-preferences.js'

export function printerPreferencesStore(): PrinterPreferencesStore {
  return new PrinterPreferencesStore(
    join(
      process.env.LOCALAPPDATA || join(app.getPath('appData'), '..', 'Local'),
      'MaherTkaAppR',
      'FastPrint',
      'preferences.json'
    )
  )
}
export async function getPrinterSettings(): Promise<PrinterSettingsSnapshot> {
  if (process.platform !== 'win32') throw new Error('Driver presets are available on Windows.')
  const [preferences, devices, presets] = await Promise.all([
    printerPreferencesStore().read(),
    runPrinterScript('fast-print-menu.ps1', ['-Action', 'List']).then(
      (text) => JSON.parse(text) as PrinterDevice[]
    ),
    runPrinterScript('printer-preferences.ps1', ['-Action', 'List']).then(
      (text) => JSON.parse(text) as DriverPresetSummary[]
    )
  ])
  return { preferences, devices, presets }
}
function validateAssignments(
  preferences: PrinterPreferences,
  presets: DriverPresetSummary[],
  previous: PrinterPreferences
): void {
  if (preferences.idDefaultPreset && preferences.idDefaultPreset !== previous.idDefaultPreset) {
    const preset = presets.find((item) => item.id === preferences.idDefaultPreset)
    if (!preset || !preset.usable || !['A4', 'A3'].includes(preset.paper))
      throw new Error('Choose an available A4 or A3 driver preset for ID cards.')
  }
  for (const [printer, assignments] of Object.entries(preferences.profiles))
    for (const [optionId, id] of Object.entries(assignments)) {
      const preset = presets.find((item) => item.id === id)
      const option = PRINTING_OPTIONS.find((item) => item.id === optionId)!
      const unchanged = previous.profiles[printer]?.[optionId] === id
      if (
        !unchanged &&
        (!preset || preset.printer !== printer || (option.paper && preset.paper !== option.paper))
      )
        throw new Error('Choose a matching driver preset for this printer and paper.')
    }
}
export async function withPrinterRequest(
  action: 'Capture' | 'Delete' | 'Export' | 'Review' | 'Import',
  request: object,
  script: 'printer-preferences.ps1' | 'printer-preset-transfer.ps1' = 'printer-preferences.ps1'
): Promise<string> {
  const folder = await mkdtemp(join(app.getPath('temp'), 'maher-driver-settings-'))
  try {
    const file = join(folder, 'request.json')
    await writeFile(file, JSON.stringify(request))
    return await runPrinterScript(script, ['-Action', action, '-RequestPath', file])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
let capturing = false
let printerMutation: Promise<unknown> = Promise.resolve()
const presetFileType = [{ name: 'App-R printer presets', extensions: ['aprpresets'] }]
const presetReviews = new WeakMap<
  BrowserWindow,
  { review: DriverPresetTransferReview; bundle: ReturnType<typeof validateDriverPresetBundle> }
>()

async function readPresetFile(path: string): Promise<unknown> {
  const file = await open(path, 'r')
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size < 1 || info.size > MAX_PRESET_TRANSFER_BYTES) {
      throw new Error('Choose an App-R preset file smaller than 2 MB.')
    }
    const buffer = Buffer.alloc(info.size)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) throw new Error('The preset file changed while it was being read.')
      offset += bytesRead
    }
    try {
      return JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('Choose a valid App-R printer preset file.')
    }
  } finally {
    await file.close()
  }
}

function mutatePrinterSettings<T>(work: () => Promise<T>): Promise<T> {
  const next = printerMutation.then(work, work)
  printerMutation = next
  return next
}

export function registerPrinterPreferenceHandlers(): void {
  const authorize = (event: IpcMainInvokeEvent) => {
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || event.senderFrame !== event.sender.mainFrame)
      throw new Error('Printing settings are unavailable in this window.')
    return owner
  }
  ipcMain.handle('printers:get', async (event) => {
    authorize(event)
    return getPrinterSettings()
  })
  ipcMain.handle('printers:export-presets', async (event, source: DriverPresetSource) => {
    const owner = authorize(event)
    if (source !== 'app-r' && source !== 'legacy') throw new Error('Choose a preset source.')
    const { bundle: exported, skipped } = JSON.parse(
      await withPrinterRequest('Export', { source }, 'printer-preset-transfer.ps1')
    ) as { bundle: { presets: unknown[] }; skipped: DriverPresetTransferOutcome[] }
    if (!exported.presets.length) return { saved: 0, skipped }
    const bundle = validateDriverPresetBundle(exported)
    if (Buffer.byteLength(JSON.stringify(bundle, null, 2)) + 1 > MAX_PRESET_TRANSFER_BYTES)
      throw new Error('The presets exceed the 2 MB transfer limit.')
    const { canceled, filePath } = await dialog.showSaveDialog(owner, {
      title: 'Export printer presets',
      defaultPath: 'My Printer App-R.aprpresets',
      filters: presetFileType
    })
    if (canceled || !filePath) return null
    if (!filePath.toLowerCase().endsWith('.aprpresets'))
      throw new Error('Save the file with the .aprpresets extension.')
    await writeJsonAtomically(filePath, bundle)
    return { saved: bundle.presets.length, skipped }
  })
  ipcMain.handle('printers:review-presets', async (event) => {
    const owner = authorize(event)
    presetReviews.delete(owner)
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: 'Import printer presets',
      properties: ['openFile'],
      filters: presetFileType
    })
    if (canceled || !filePaths[0]) return null
    const bundle = validateDriverPresetBundle(await readPresetFile(filePaths[0]))
    let printers: DriverPresetTransferReview['printers']
    try {
      const result = await withPrinterRequest('Review', bundle, 'printer-preset-transfer.ps1')
      printers = JSON.parse(result).printers
    } catch {
      throw new Error('The preset file or installed drivers could not be reviewed.')
    }
    const review = {
      id: randomUUID(),
      presets: bundle.presets.map(({ id, name, printer, driver, summary }) => ({
        id,
        name,
        printer,
        driver,
        summary
      })),
      printers
    }
    presetReviews.set(owner, { review, bundle })
    return review
  })
  ipcMain.handle('printers:import-presets', (event, reviewId: unknown, mappings: unknown) => {
    const owner = authorize(event)
    return mutatePrinterSettings(async () => {
      const pending = presetReviews.get(owner)
      if (!pending || reviewId !== pending.review.id)
        throw new Error('Open the preset file again to review it before importing.')
      if (!Array.isArray(mappings) || mappings.length < 1 || mappings.length > 200)
        throw new Error('Choose at least one compatible printer.')
      const drivers = new Map(
        pending.bundle.presets.map(({ printer, driver }) => [printer, driver])
      )
      const targets = new Map<string, string>()
      for (const mapping of mappings) {
        const driver = drivers.get(mapping?.source)
        if (
          !driver ||
          targets.has(mapping.source) ||
          !compatiblePresetPrinters(driver, pending.review.printers).includes(mapping.target)
        )
          throw new Error('Choose a compatible printer for each selected queue.')
        targets.set(mapping.source, mapping.target)
      }
      const entries = pending.bundle.presets.flatMap((preset) => {
        const printer = targets.get(preset.printer)
        return printer ? [{ preset, printer }] : []
      })
      const result = await withPrinterRequest('Import', { entries }, 'printer-preset-transfer.ps1')
      if (presetReviews.get(owner) === pending) presetReviews.delete(owner)
      return (JSON.parse(result) as { outcomes: DriverPresetTransferOutcome[] }).outcomes
    })
  })
  ipcMain.handle('printers:save', async (event, value: unknown) => {
    authorize(event)
    const preferences = validatePrinterPreferences(value)
    return mutatePrinterSettings(async () => {
      const snapshot = await getPrinterSettings()
      validateAssignments(preferences, snapshot.presets, snapshot.preferences)
      await printerPreferencesStore().save(preferences)
      return { ...snapshot, preferences }
    })
  })
  ipcMain.handle('printers:apply-transfer', (event, request: PortablePrinterTransferRequest) => {
    authorize(event)
    if (typeof request?.settingsJson !== 'string') throw new Error('Invalid printer transfer.')
    const settings = parsePortableSettings(request.settingsJson)
    return mutatePrinterSettings(async () => {
      const snapshot = await getPrinterSettings()
      const { preferences, assignments, linkedPresets } = planPrinterTransfer(
        settings,
        snapshot,
        request.mappings,
        request.linkPresets
      )
      if (
        JSON.stringify(snapshot.preferences) !== JSON.stringify(request.expected) ||
        JSON.stringify(preferences) !== JSON.stringify(request.proposed)
      ) {
        throw new Error(
          'Printer settings changed. Refresh the printer list and review the transfer again.'
        )
      }
      if (!assignments && !linkedPresets)
        throw new Error('Select at least one printer assignment or compatible preset.')
      validateAssignments(preferences, snapshot.presets, snapshot.preferences)
      if (JSON.stringify(snapshot.preferences) !== JSON.stringify(preferences)) {
        await printerPreferencesStore().save(preferences)
      }
      return { ...snapshot, preferences }
    })
  })
  ipcMain.handle('printers:capture', async (event, request: CaptureDriverPresetRequest) => {
    const owner = authorize(event)
    if (capturing) throw new Error('A printer driver dialog is already open.')
    if (
      !request ||
      typeof request.printer !== 'string' ||
      typeof request.name !== 'string' ||
      !request.name.trim() ||
      request.name.trim().length > 100 ||
      (request.id !== undefined && !/^[a-f0-9]{32}$/.test(request.id))
    )
      throw new Error('Choose a printer and give the preset a name.')
    capturing = true
    try {
      const handle = owner.getNativeWindowHandle()
      const nativeOwner =
        handle.length >= 8 ? handle.readBigUInt64LE().toString() : handle.readUInt32LE().toString()
      const result = JSON.parse(
        await withPrinterRequest('Capture', {
          printer: request.printer,
          id: request.id,
          name: request.name.trim(),
          owner: nativeOwner
        })
      ) as { canceled?: boolean; profile?: DriverPresetSummary }
      if (result.canceled) return { canceled: true }
      return await mutatePrinterSettings(async () => {
        const snapshot = await getPrinterSettings()
        let changed = false
        for (const assignments of Object.values(snapshot.preferences.profiles))
          for (const [key, value] of Object.entries(assignments)) {
            const option = PRINTING_OPTIONS.find((item) => item.id === key)
            if (
              value === result.profile?.id &&
              option?.paper &&
              result.profile.paper !== option.paper
            ) {
              delete assignments[key]
              changed = true
            }
          }
        if (changed) await printerPreferencesStore().save(snapshot.preferences)
        return { snapshot }
      })
    } finally {
      capturing = false
      if (!owner.isDestroyed()) owner.focus()
    }
  })
  ipcMain.handle('printers:remove', async (event, id: string) => {
    authorize(event)
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id))
      throw new Error('Invalid driver preset.')
    return mutatePrinterSettings(async () => {
      const preferences = await printerPreferencesStore().read()
      if (preferences.idDefaultPreset === id) delete preferences.idDefaultPreset
      for (const assignments of Object.values(preferences.profiles))
        for (const [key, value] of Object.entries(assignments))
          if (value === id) delete assignments[key]
      // Commit cleared assignments first: a failed removal leaves a reusable preset, never a dangling preference.
      await printerPreferencesStore().save(preferences)
      await withPrinterRequest('Delete', { id })
      return getPrinterSettings()
    })
  })
}
