export const MAX_PRESET_TRANSFER_BYTES = 2 * 1024 * 1024
export type DriverPresetSource = 'app-r' | 'legacy'

interface PortablePresetSummary {
  paper: string
  color: boolean
  landscape: boolean
  tray: string
  trayId: number
  duplex: string
  paperWidthMm: number
  paperHeightMm: number
  copies: number
}

export interface DriverPresetTransferRow {
  id: string
  name: string
  printer: string
  driver: string
  summary: PortablePresetSummary
}

interface PortableDriverPreset extends DriverPresetTransferRow {
  ticket: string
  notes: string
  bypass: boolean
}

interface DriverPresetBundle {
  schema: 'my-printer-app.driver-presets'
  version: 1
  presets: PortableDriverPreset[]
}

export interface DriverPresetTransferReview {
  id: string
  presets: DriverPresetTransferRow[]
  printers: { name: string; driver: string }[]
}

export interface DriverPresetTransferOutcome {
  name: string
  printer: string
  reason: 'imported' | 'driverMismatch' | 'duplicate' | 'settingsChanged' | 'unavailable'
}

export interface DriverPresetTransferApi {
  exportFile(source: DriverPresetSource): Promise<{
    saved: number
    skipped: DriverPresetTransferOutcome[]
  } | null>
  reviewFile(): Promise<DriverPresetTransferReview | null>
  importPresets(
    reviewId: string,
    mappings: { source: string; target: string }[]
  ): Promise<DriverPresetTransferOutcome[]>
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const label = (value: unknown, limit: number): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= limit &&
  !/[\x00-\x1f\x7f]/.test(value)
const dimension = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10000
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

export function validateDriverPresetBundle(value: unknown): DriverPresetBundle {
  const invalid = () => new Error('Choose a valid App-R printer preset file.')
  if (
    !record(value) ||
    value.schema !== 'my-printer-app.driver-presets' ||
    value.version !== 1 ||
    !Array.isArray(value.presets) ||
    value.presets.length < 1 ||
    value.presets.length > 200
  )
    throw invalid()

  const ids = new Set<string>()
  const drivers = new Map<string, string>()
  const presets = value.presets.map((preset: unknown): PortableDriverPreset => {
    if (
      !record(preset) ||
      typeof preset.id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(preset.id) ||
      ids.has(preset.id) ||
      !label(preset.name, 100) ||
      !label(preset.printer, 512) ||
      !label(preset.driver, 512) ||
      (drivers.has(preset.printer) && drivers.get(preset.printer) !== preset.driver) ||
      typeof preset.ticket !== 'string' ||
      !preset.ticket.trim() ||
      preset.ticket.length > 128 * 1024 ||
      typeof preset.notes !== 'string' ||
      preset.notes.length > 1000 ||
      typeof preset.bypass !== 'boolean' ||
      !record(preset.summary)
    )
      throw invalid()

    const { paper, color, landscape, tray, trayId, duplex, paperWidthMm, paperHeightMm, copies } =
      preset.summary
    if (
      !label(paper, 128) ||
      typeof color !== 'boolean' ||
      typeof landscape !== 'boolean' ||
      typeof tray !== 'string' ||
      tray.length > 512 ||
      !integer(trayId, -32768, 65535) ||
      !label(duplex, 64) ||
      !dimension(paperWidthMm) ||
      !dimension(paperHeightMm) ||
      !integer(copies, 1, 32767)
    )
      throw invalid()
    ids.add(preset.id)
    drivers.set(preset.printer, preset.driver)
    return {
      id: preset.id,
      name: preset.name.trim(),
      printer: preset.printer,
      driver: preset.driver,
      ticket: preset.ticket,
      notes: preset.notes,
      bypass: preset.bypass,
      summary: {
        paper,
        color,
        landscape,
        tray,
        trayId,
        duplex,
        paperWidthMm,
        paperHeightMm,
        copies
      }
    }
  })
  return { schema: value.schema, version: value.version, presets }
}

export function compatiblePresetPrinters(
  driver: string,
  printers: DriverPresetTransferReview['printers']
): string[] {
  return printers
    .filter((printer) => printer.driver.toLowerCase() === driver.toLowerCase())
    .map((printer) => printer.name)
}
