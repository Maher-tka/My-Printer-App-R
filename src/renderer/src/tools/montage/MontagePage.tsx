import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'
import { ArrowDown, ArrowUp, Copy, Grid2X2, LayoutGrid, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLanguage } from '@/i18n/useLanguage'
import type { AppRoute } from '@/types/navigation'
import { downloadBlob } from '../booklet-montage/lib/download'
import { getPdfMemoryPolicy } from '../pdf-tools/memoryPolicy'
import { ToolHeader } from '../shared/ToolHeader'
import type { ToolFileDropProps } from '../shared/toolFileDrop'
import { useDroppedToolFiles } from '../shared/useDroppedToolFiles'
import {
  changeMontagePage,
  loadMontageArtwork,
  setArtworkSizeMode,
  type MontageArtwork,
  type MontageDraft
} from './artwork'
import { exportMontagePdf } from './exportPdf'
import {
  arrangeMontage,
  CARD_PRESET,
  getArtworkSize,
  getMontageCentering,
  MAX_MONTAGE_COPIES,
  MAX_SHEET_SIDE_MM,
  type ArtworkSizeMode,
  type MontageSettings,
  type SheetSize
} from './layout'
import { MontagePreview } from './MontagePreview'
import { MontagePageRangeError, type PdfPageMode } from './pdfPages'

const panel = 'ui-glass-surface min-w-0 space-y-3 rounded-xl border p-4'
const selectClass =
  'h-[var(--ui-control-standard)] w-full rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] bg-secondary/80 px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const checkClass = 'size-4 shrink-0 accent-primary focus-visible:outline-primary'

function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  step = 'any'
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number | 'any'
}): JSX.Element {
  return (
    <label className="block min-w-0 space-y-1 text-xs font-medium">
      <span>{label}</span>
      <Input
        type="number"
        dir="ltr"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? Number(value.toFixed(6)) : ''}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  )
}

export function MontagePage({
  draft,
  fileInput,
  onDraftChange,
  onNavigate,
  ...drop
}: ToolFileDropProps & {
  draft: MontageDraft
  fileInput: RefObject<HTMLInputElement>
  onDraftChange: Dispatch<SetStateAction<MontageDraft>>
  onNavigate: (route: AppRoute) => void
}): JSX.Element {
  const { t } = useLanguage()
  const { items, settings } = draft
  const [selectedId, setSelectedId] = useState('')
  const [sheetIndex, setSheetIndex] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<'import' | 'page' | 'export' | null>(null)
  const [pdfPageMode, setPdfPageMode] = useState<PdfPageMode>('all')
  const [pdfPageRange, setPdfPageRange] = useState('')
  const [pageRangeError, setPageRangeError] = useState('')
  const pageRangeHintId = useId()
  const [importProgress, setImportProgress] = useState({ completed: 0, total: 1 })
  const operation = useRef(0)
  const selected = items.find((item) => item.id === selectedId) ?? items[0]
  const selectedIndex = items.indexOf(selected)
  const isCards = settings.mode === 'cards'
  const isCustomSheet = settings.sheetSize === 'custom'
  const centering = getMontageCentering(settings)
  const usedCopies = items.reduce(
    (total, { copies }) => total + (Number.isInteger(copies) && copies > 0 ? copies : 1),
    0
  )
  const { layout, layoutError } = useMemo(() => {
    try {
      return { layout: arrangeMontage(settings, items), layoutError: '' }
    } catch (cause) {
      return {
        layout: null,
        layoutError: cause instanceof Error ? cause.message : 'Invalid layout.'
      }
    }
  }, [settings, items])

  useEffect(
    () => () => {
      operation.current += 1
    },
    []
  )

  function updateSettings(patch: Partial<MontageSettings>): void {
    if (patch.mode !== undefined || patch.sheetSize !== undefined) setSheetIndex(0)
    setMessage('')
    onDraftChange((draft) => ({ ...draft, settings: { ...draft.settings, ...patch } }))
  }

  function updateItems(update: (items: MontageArtwork[]) => MontageArtwork[]): void {
    setMessage('')
    onDraftChange((draft) => ({ ...draft, items: update(draft.items) }))
  }

  function changeItem(id: string, patch: Partial<MontageArtwork>): void {
    updateItems((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  function selectArtwork(id: string): void {
    setSelectedId(id)
    const index = layout?.sheets.findIndex((sheet) =>
      sheet.placements.some((placement) => placement.itemId === id)
    )
    if (index !== undefined && index >= 0) setSheetIndex(index)
  }

  function changeArtworkSizing(item: MontageArtwork, mode: ArtworkSizeMode): void {
    const patch = setArtworkSizeMode(item, mode)
    if (mode === 'custom' && item.sizeMode === 'layout') {
      const placement = layout?.sheets
        .flatMap(({ placements }) => placements)
        .find(({ itemId }) => itemId === item.id)
      if (placement) {
        const [width, height] = getArtworkSize(placement)
        patch.width = width
        patch.height = height
      }
    }
    changeItem(item.id, patch)
  }

  async function importFiles(files: File[]): Promise<void> {
    if (busy || !files.length) return
    const current = ++operation.current
    setBusy('import')
    setError('')
    setPageRangeError('')
    setImportProgress({ completed: 0, total: files.length })
    const added: MontageArtwork[] = []
    const failures: string[] = []
    const rangeFailures: string[] = []
    const pdfFiles = new Set(items.filter(({ kind }) => kind === 'pdf').map(({ file }) => file))
    const maxPdfBytes = getPdfMemoryPolicy().maxInputBytes
    let remainingPdfBytes = maxPdfBytes
    for (const pdf of pdfFiles) remainingPdfBytes -= pdf.size
    for (const [index, file] of files.entries()) {
      if (current !== operation.current) return
      const remaining = MAX_MONTAGE_COPIES - usedCopies - added.length
      if (remaining <= 0) {
        failures.push(t('Use at most 1,000 placements per montage.'))
        break
      }
      let selectedPages = 0
      let importedPages = 0
      let truncated = false
      try {
        for await (const artwork of loadMontageArtwork(file, {
          mode: pdfPageMode,
          range: pdfPageRange,
          remaining,
          pdfBytesLimit: pdfFiles.has(file) ? maxPdfBytes : remainingPdfBytes,
          compactPreview: files.length > 20,
          onPdfSelection: (total, limited) => {
            selectedPages = total
            truncated = limited
            if (current === operation.current && files.length === 1)
              setImportProgress({ completed: 0, total })
          }
        })) {
          if (current !== operation.current) return
          added.push(artwork)
          if (artwork.kind === 'pdf' && !pdfFiles.has(file)) {
            pdfFiles.add(file)
            remainingPdfBytes -= file.size
          }
          importedPages += 1
          if (files.length === 1 && selectedPages > 0)
            setImportProgress({ completed: importedPages, total: selectedPages })
        }
      } catch (cause) {
        const messages = cause instanceof MontagePageRangeError ? rangeFailures : failures
        messages.push(
          file.name +
            ' — ' +
            t(cause instanceof Error ? cause.message : 'Could not read the dropped files.')
        )
      }
      if (current !== operation.current) return
      if (truncated) {
        failures.push(file.name + ' — ' + t('Use at most 1,000 placements per montage.'))
        break
      }
      if (files.length > 1) setImportProgress({ completed: index + 1, total: files.length })
    }
    if (current !== operation.current) return
    if (added.length) {
      updateItems((items) => [...items, ...added])
      if (!selected) setSelectedId(added[0].id)
    }
    setError(failures.join('\n'))
    setPageRangeError(rangeFailures.join('\n'))
    setBusy(null)
  }

  useDroppedToolFiles(drop, Boolean(busy), importFiles)

  async function selectPage(item: MontageArtwork, page: number): Promise<void> {
    if (busy || page === item.page) return
    if (!Number.isInteger(page) || page < 1 || page > item.pageCount) {
      setError(t('Choose a valid PDF page number.'))
      return
    }
    const current = ++operation.current
    setBusy('page')
    setError('')
    try {
      const changed = await changeMontagePage(item, page)
      if (current === operation.current) changeItem(item.id, changed)
    } catch (cause) {
      if (current === operation.current)
        setError(t(cause instanceof Error ? cause.message : 'Could not prepare the PDF preview.'))
    } finally {
      if (current === operation.current) setBusy(null)
    }
  }

  function duplicate(item: MontageArtwork): void {
    const id = crypto.randomUUID()
    updateItems((items) => {
      const index = items.findIndex(({ id }) => id === item.id)
      return [...items.slice(0, index + 1), { ...item, id, copies: 1 }, ...items.slice(index + 1)]
    })
    setSelectedId(id)
  }

  function moveItem(from: number, to: number): void {
    updateItems((items) => {
      const reordered = [...items]
      const moved = reordered[from]
      reordered[from] = reordered[to]
      reordered[to] = moved
      return reordered
    })
  }

  async function exportPdf(): Promise<void> {
    if (busy || !layout?.sheets.length || layout.unplaced.length) return
    const current = ++operation.current
    setBusy('export')
    setError('')
    setMessage('')
    try {
      const bytes = await exportMontagePdf(layout, items)
      if (current !== operation.current) return
      const suggestedName = 'Montage.pdf'
      if (window.printerApp?.saveFile) {
        const result = await window.printerApp.saveFile({
          suggestedName,
          bytes,
          filters: [{ name: 'PDF document', extensions: ['pdf'] }]
        })
        if (current !== operation.current) return
        if (result.canceled) {
          setMessage(t('Export save canceled.'))
          return
        }
        if (!result.ok) throw new Error(result.error || 'Could not save the PDF.')
      } else {
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), suggestedName)
      }
      setMessage(t('Montage PDF exported.'))
    } catch (cause) {
      if (current === operation.current)
        setError(t(cause instanceof Error ? cause.message : 'Could not prepare the montage.'))
    } finally {
      if (current === operation.current) setBusy(null)
    }
  }

  return (
    <div className="workspace-shell mx-auto max-w-[1600px] space-y-4">
      <ToolHeader
        title={t('Montage')}
        onBack={() => onNavigate('dashboard')}
        backDisabled={Boolean(busy)}
        exportPdf={{
          onExport: () => void exportPdf(),
          disabled: Boolean(busy || !layout?.sheets.length || layout.unplaced.length),
          isBusy: busy === 'export'
        }}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <fieldset className={panel} disabled={Boolean(busy)} aria-label={t('Sheet setup')}>
            <h2 className="text-sm font-semibold">{t('Sheet setup')}</h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0 space-y-1 text-xs font-medium">
                <span>{t('Sheet size')}</span>
                <select
                  className={selectClass}
                  value={settings.sheetSize}
                  onChange={(event) => {
                    const sheetSize = event.target.value as SheetSize
                    updateSettings({ sheetSize, mode: sheetSize === 'A4' ? settings.mode : 'auto' })
                  }}
                >
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                  <option value="custom">{t('Custom')}</option>
                </select>
              </label>
              {settings.sheetSize !== 'custom' && (
                <label className="block min-w-0 space-y-1 text-xs font-medium">
                  <span>{t('Orientation')}</span>
                  <select
                    className={selectClass}
                    disabled={isCards}
                    value={settings.landscape ? 'landscape' : 'portrait'}
                    onChange={(event) =>
                      updateSettings({
                        landscape: event.target.value === 'landscape',
                        mode: 'auto'
                      })
                    }
                  >
                    <option value="portrait">{t('Portrait')}</option>
                    <option value="landscape">{t('Landscape')}</option>
                  </select>
                </label>
              )}
            </div>
            {isCustomSheet && (
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label={t('Sheet width (mm)')}
                  value={settings.customWidth}
                  min={0.01}
                  max={MAX_SHEET_SIDE_MM}
                  onChange={(customWidth) => updateSettings({ customWidth })}
                />
                <NumberField
                  label={t(settings.trimLength ? 'Maximum roll length (mm)' : 'Sheet height (mm)')}
                  value={settings.customHeight}
                  min={0.01}
                  max={MAX_SHEET_SIDE_MM}
                  onChange={(customHeight) => updateSettings({ customHeight })}
                />
              </div>
            )}
            <div className="grid gap-2" role="group" aria-label={t('Layout mode')}>
              <Button
                type="button"
                variant={isCards ? 'outline' : 'selected'}
                aria-pressed={!isCards}
                className="justify-start whitespace-normal"
                onClick={() => updateSettings({ mode: 'auto' })}
              >
                <LayoutGrid aria-hidden="true" /> {t('Auto arrange')}
              </Button>
              <Button
                type="button"
                variant={isCards ? 'selected' : 'outline'}
                aria-pressed={isCards}
                className="justify-start whitespace-normal"
                onClick={() => {
                  if (!isCards)
                    updateSettings({
                      sheetSize: 'A4',
                      landscape: false,
                      mode: 'cards',
                      gapX: CARD_PRESET.gapX,
                      gapY: CARD_PRESET.gapY,
                      margin: CARD_PRESET.margin
                    })
                }}
              >
                <Grid2X2 aria-hidden="true" /> {t('A4 · 10 cards · 88 × 56 mm')}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label={t('Horizontal gap (mm)')}
                value={settings.gapX}
                onChange={(gapX) => updateSettings({ gapX })}
              />
              <NumberField
                label={t('Vertical gap (mm)')}
                value={settings.gapY}
                onChange={(gapY) => updateSettings({ gapY })}
              />
              <NumberField
                label={t('Minimum margin (mm)')}
                value={settings.margin}
                onChange={(margin) => updateSettings({ margin })}
              />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className={checkClass}
                  checked={centering.horizontal}
                  onChange={(event) => updateSettings({ centerHorizontal: event.target.checked })}
                />
                {t('Center horizontally')}
              </label>
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className={checkClass}
                  checked={centering.vertical}
                  onChange={(event) => updateSettings({ centerVertical: event.target.checked })}
                />
                {t('Center vertically')}
              </label>
            </div>
            {isCustomSheet && (
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className={checkClass}
                  checked={settings.trimLength}
                  onChange={(event) => updateSettings({ trimLength: event.target.checked })}
                />
                {t('Trim unused roll length')}
              </label>
            )}
            {isCards && (
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className={checkClass}
                  checked={settings.fillCards}
                  onChange={(event) => updateSettings({ fillCards: event.target.checked })}
                />
                {t('Repeat designs to fill the last sheet')}
              </label>
            )}
            {layoutError && (
              <p role="alert" className="text-sm text-destructive">
                {t(layoutError)}
              </p>
            )}
          </fieldset>

          <fieldset
            className={panel}
            disabled={Boolean(busy)}
            aria-label={t('Artwork')}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
            }}
            onDrop={(event) => {
              if (!event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              if (!busy) void importFiles(Array.from(event.dataTransfer.files))
            }}
          >
            <h2 className="text-sm font-semibold">{t('Artwork')}</h2>
            <label className="block min-w-0 space-y-1 text-xs font-medium">
              <span>{t('PDF pages')}</span>
              <select
                className={selectClass}
                value={pdfPageMode}
                onChange={(event) => {
                  setPdfPageMode(event.target.value as PdfPageMode)
                  setPageRangeError('')
                }}
              >
                <option value="all">{t('All pages')}</option>
                <option value="first">{t('First page')}</option>
                <option value="range">{t('Page range')}</option>
              </select>
            </label>
            {pdfPageMode === 'range' && (
              <div className="space-y-1">
                <label className="block min-w-0 space-y-1 text-xs font-medium">
                  <span>{t('Page range')}</span>
                  <Input
                    dir="ltr"
                    autoComplete="off"
                    spellCheck={false}
                    value={pdfPageRange}
                    placeholder="1-8;11-18"
                    aria-describedby={pageRangeHintId}
                    aria-invalid={Boolean(pageRangeError)}
                    onChange={(event) => {
                      setPdfPageRange(event.target.value)
                      setPageRangeError('')
                    }}
                  />
                </label>
                <p
                  id={pageRangeHintId}
                  role={pageRangeError ? 'alert' : undefined}
                  className={
                    pageRangeError
                      ? 'whitespace-pre-line break-words text-xs text-destructive'
                      : 'text-xs text-muted-foreground'
                  }
                >
                  {pageRangeError || t('Separate ranges with semicolons or commas.')}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
                <Upload aria-hidden="true" />{' '}
                {t(busy === 'import' ? 'Importing artwork…' : 'Add artwork')}
              </Button>
              <span className="text-xs text-muted-foreground">PDF, PNG, JPEG</span>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                multiple
                hidden
                aria-label={t('Add artwork')}
                onChange={(event) => {
                  void importFiles(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
            </div>
            {busy === 'import' && (
              <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                <progress
                  className="min-w-0 flex-1 accent-primary"
                  aria-label={t('Importing artwork…')}
                  value={importProgress.completed}
                  max={importProgress.total}
                />
                <span dir="ltr">
                  {importProgress.completed} / {importProgress.total}
                </span>
              </div>
            )}
            {selected && (
              <>
                <label className="block min-w-0 space-y-1 text-xs font-medium">
                  <span>{t('Select artwork')}</span>
                  <select
                    className={selectClass}
                    value={selected.id}
                    onChange={(event) => selectArtwork(event.target.value)}
                  >
                    {items.map((item, index) => (
                      <option key={item.id} value={item.id}>
                        {index + 1}. {item.name}
                        {item.pageCount > 1 ? ' · ' + t('Page') + ' ' + item.page : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-3 rounded-lg border border-border p-2">
                  <img
                    src={selected.preview}
                    alt=""
                    className="size-12 rounded bg-white object-contain"
                  />
                  <div className="min-w-0">
                    <p title={selected.name} dir="auto" className="truncate text-sm font-medium">
                      {selected.name}
                    </p>
                    <p dir="auto" className="text-xs text-muted-foreground">
                      {t('Original size')} · {Number(selected.nativeWidth.toFixed(2))} ×{' '}
                      {Number(selected.nativeHeight.toFixed(2))} mm
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label={t('Copies')}
                    value={selected.copies}
                    min={1}
                    max={MAX_MONTAGE_COPIES}
                    step={1}
                    onChange={(copies) => changeItem(selected.id, { copies })}
                  />
                  {selected.pageCount > 1 && (
                    <label className="block min-w-0 space-y-1 text-xs font-medium">
                      <span>
                        {t('PDF page')} / {selected.pageCount}
                      </span>
                      <Input
                        key={selected.id + ':' + selected.page}
                        type="number"
                        dir="ltr"
                        min={1}
                        max={selected.pageCount}
                        defaultValue={selected.page}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.currentTarget.blur()
                        }}
                        onBlur={(event) => {
                          const page = event.currentTarget.valueAsNumber
                          event.currentTarget.value = String(selected.page)
                          void selectPage(selected, page)
                        }}
                      />
                    </label>
                  )}
                  <label className="col-span-2 block min-w-0 space-y-1 text-xs font-medium">
                    <span>{t('Artwork sizing')}</span>
                    <select
                      className={selectClass}
                      value={selected.sizeMode}
                      onChange={(event) =>
                        changeArtworkSizing(selected, event.target.value as ArtworkSizeMode)
                      }
                    >
                      <option value="layout">
                        {t(isCards ? 'Preset size (88 × 56 mm)' : 'Fit to sheet if needed')}
                      </option>
                      <option value="original">{t('Use original size')}</option>
                      <option value="custom">{t('Custom artwork size')}</option>
                    </select>
                  </label>
                  {selected.sizeMode === 'custom' && (
                    <>
                      <NumberField
                        label={t('Artwork width (mm)')}
                        value={selected.width}
                        min={0.01}
                        onChange={(width) => changeItem(selected.id, { width })}
                      />
                      <NumberField
                        label={t('Artwork height (mm)')}
                        value={selected.height}
                        min={0.01}
                        onChange={(height) => changeItem(selected.id, { height })}
                      />
                    </>
                  )}
                  <label className="block min-w-0 space-y-1 text-xs font-medium">
                    <span>{t('Rotation')}</span>
                    <select
                      className={selectClass}
                      value={selected.rotation === 'auto' && isCards ? 0 : selected.rotation}
                      onChange={(event) =>
                        changeItem(selected.id, {
                          rotation:
                            event.target.value === 'auto'
                              ? 'auto'
                              : (Number(event.target.value) as MontageArtwork['rotation'])
                        })
                      }
                    >
                      {!isCards && <option value="auto">{t('Auto (0° or 90°)')}</option>}
                      {[0, 90, 180, 270].map((value) => (
                        <option key={value} value={value}>
                          {value}°
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className={checkClass}
                    checked={selected.contour}
                    onChange={(event) => changeItem(selected.id, { contour: event.target.checked })}
                  />
                  {t('Rectangular CutContour')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {isCards && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={t('Move artwork earlier')}
                        title={t('Move artwork earlier')}
                        disabled={selectedIndex <= 0}
                        onClick={() => moveItem(selectedIndex, selectedIndex - 1)}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={t('Move artwork later')}
                        title={t('Move artwork later')}
                        disabled={selectedIndex >= items.length - 1}
                        onClick={() => moveItem(selectedIndex, selectedIndex + 1)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={t('Duplicate artwork')}
                    title={t('Duplicate artwork')}
                    disabled={usedCopies >= MAX_MONTAGE_COPIES}
                    onClick={() => duplicate(selected)}
                  >
                    <Copy aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={t('Remove artwork')}
                    title={t('Remove artwork')}
                    onClick={() => {
                      updateItems((items) => items.filter((item) => item.id !== selected.id))
                      setSelectedId(
                        items[selectedIndex + 1]?.id ?? items[selectedIndex - 1]?.id ?? ''
                      )
                      setError('')
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </>
            )}
            {layout && layout.unplaced.length > 0 && (
              <p role="alert" className="break-words text-sm text-destructive">
                {t(
                  isCards
                    ? 'These designs do not fit their card slots. Change their size or rotation.'
                    : 'These designs do not fit. Adjust their dimensions, rotation, or the sheet size.'
                )}{' '}
                {layout.unplaced.map((item) => item.name).join(', ')}
              </p>
            )}
            {error && (
              <p role="alert" className="whitespace-pre-line break-words text-sm text-destructive">
                {error}
              </p>
            )}
            {busy === 'page' && (
              <p role="status" className="text-sm text-muted-foreground">
                {t('Loading PDF page…')}
              </p>
            )}
            {message && (
              <p role="status" className="text-sm">
                {message}
              </p>
            )}
          </fieldset>
        </div>
        <MontagePreview
          layout={layout}
          items={items}
          selectedId={selected?.id}
          showUsedLength={isCustomSheet}
          sheetIndex={sheetIndex}
          onChangeSheet={setSheetIndex}
        />
      </div>
    </div>
  )
}
