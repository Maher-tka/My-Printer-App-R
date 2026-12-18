import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  AlertTriangle,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  LayoutGrid,
  LockKeyhole,
  Pin,
  PinOff,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Scroll,
  Trash2,
  Undo2,
  X
} from 'lucide-react'
import { ActionButton } from '@/components/ui/action-button'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import { cn } from '@/lib/utils'
import { MAX_MONTAGE_COPIES, MAX_SHEET_SIDE_MM } from '../montage/layout'
import { getPdfMemoryPolicy } from '../pdf-tools/memoryPolicy'
import { useDroppedToolFiles } from '../shared/useDroppedToolFiles'
import { validateToolFileDrop, type ToolFileDropProps } from '../shared/toolFileDrop'
import {
  arrangeRoll,
  DEFAULT_ROLL,
  effectivePpi,
  findPlacement,
  moveArtwork,
  resizeSelection,
  transformArtwork,
  updateArtwork,
  type RollArtwork,
  type RollDraft,
  type RollSettings
} from './roll'
import { loadRollFile } from './import'
import { selectRow, type ArtworkSelection } from './selection'
import { saveRoll } from './output'
import { labelOf, RollPreview } from './RollPreview'
import { measure, RollUnit, useRollUnitPreference } from './units'
import { BatchSizeControls, IconButton, Metric, SelectionControls } from './Controls'

const empty = arrangeRoll(DEFAULT_ROLL, [])
type Props = ToolFileDropProps & {
  draft: RollDraft | null
  fileInput: RefObject<HTMLInputElement>
  onDraftChange: (draft: RollDraft) => void
}

export function RollerMontagePage({ draft: current, fileInput, onDraftChange, ...drop }: Props) {
  const { t } = useLanguage()
  const draft = current ?? empty
  const { unit, chooseUnit } = useRollUnitPreference()
  const { items, settings, layout } = draft
  const [selection, setSelection] = useState<ArtworkSelection>(() => {
    const first = items[0]?.id ?? ''
    return { ids: new Set(first ? [first] : []), anchor: first, focus: first }
  })
  const order = items.map((i) => i.id)
  const chosen = items.filter((i) => selection.ids.has(i.id))
  const selected = chosen.find((i) => i.id === selection.focus) ?? chosen[0]
  const allPinned = !!chosen.length && chosen.every((i) => i.pinned)
  function select(id: string) {
    setSelection(selectRow(order, selection, id))
  }
  const slot = selected && findPlacement(layout, selected.id)
  const [busy, setBusy] = useState<'import' | 'export' | null>(null)
  const [progress, setProgress] = useState('')
  const [hover, setHover] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const history = useRef<{ past: RollDraft[]; future: RollDraft[] }>({ past: [], future: [] })
  const operation = useRef<AbortController | null>(null)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const placements = new Map(
    layout.sheets.flatMap((s) => s.placements.map((p) => [p.itemId, p] as const))
  )
  const importArtwork = () => fileInput.current?.click()
  const disabled = !!busy || !selected

  useEffect(() => () => operation.current?.abort(), [])
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: 'nearest' })
  }, [selection.focus])

  const explain = (cause: unknown) =>
    t(cause instanceof Error ? cause.message : 'Could not prepare the montage.')
  function commit(next: RollDraft) {
    if (draft === next) return
    const { past } = history.current
    history.current = { past: [...past.slice(-29), draft], future: [] }
    setError('')
    setNotice('')
    onDraftChange(next)
  }
  function change(update: () => RollDraft) {
    if (busy) return
    try {
      commit(update())
    } catch (cause) {
      setError(explain(cause))
    }
  }
  function undo(redo = false) {
    if (busy) return
    const { past, future } = history.current
    const next = (redo ? future : past).pop()
    if (!next) return
    ;(redo ? past : future).push(draft)
    const restored = next.items.filter((i) => selection.ids.has(i.id))
    const focus =
      restored.find((i) => i.id === selection.focus)?.id ??
      restored[0]?.id ??
      next.items[0]?.id ??
      ''
    setSelection({
      focus,
      anchor: focus,
      ids: new Set(restored.length ? restored.map((i) => i.id) : focus ? [focus] : [])
    })
    setError('')
    setNotice('')
    onDraftChange(next)
  }
  function configure(patch: Partial<RollSettings>) {
    change(() => arrangeRoll({ ...settings, ...patch }, items, layout, true))
  }
  function edit(patch: Partial<RollArtwork>) {
    change(() => updateArtwork(draft, selected.id, patch))
  }
  function transform(action: Parameters<typeof transformArtwork>[2]) {
    change(() => transformArtwork(draft, selection.ids, action))
  }
  function togglePins() {
    change(() =>
      arrangeRoll(
        settings,
        items.map((item) =>
          selection.ids.has(item.id)
            ? { ...item, pinned: !allPinned, rotation: placements.get(item.id)!.rotation }
            : item
        ),
        layout
      )
    )
  }
  function move(id: string, x: number, y: number) {
    change(() => moveArtwork(draft, id, x, y))
  }
  function duplicate() {
    const copies = chosen.map((item) => ({ ...item, id: crypto.randomUUID(), pinned: false }))
    change(() => arrangeRoll(settings, [...items, ...copies], layout))
    setSelection({
      ids: new Set(copies.map((i) => i.id)),
      anchor: copies[0].id,
      focus: copies[0].id
    })
  }
  function remove() {
    const remaining = items.filter((i) => !selection.ids.has(i.id))
    change(() => arrangeRoll(settings, remaining, layout))
    select(remaining[Math.min(items.indexOf(chosen[0]), remaining.length - 1)]?.id ?? '')
  }

  async function importFiles(files: File[]) {
    if (operation.current || !files.length) return
    const issue = validateToolFileDrop('roller-montage', files)
    if (issue) {
      setError(t(issue))
      return
    }
    const task = new AbortController()
    operation.current = task
    setBusy('import')
    setNotice('')
    setError('')
    const added: RollArtwork[] = []
    const failed: string[] = []
    try {
      const used = new Set(items.map((item) => item.file))
      let budget = getPdfMemoryPolicy().maxInputBytes
      for (const file of used) budget -= file.size
      for (const [i, file] of files.entries()) {
        if (task.signal.aborted) return
        const remaining = MAX_MONTAGE_COPIES - items.length - added.length
        if (remaining <= 0) {
          failed.push(t('Use at most 1,000 placements per montage.'))
          break
        }
        const progress = i + 1 + ' / ' + files.length + ' · ' + file.name
        setProgress(progress)
        try {
          const pages = await loadRollFile(
            file,
            remaining,
            budget,
            items.length + files.length > 12,
            task.signal,
            (page, count) => setProgress(progress + ' · ' + page + ' / ' + count)
          )
          added.push(...pages)
          budget -= pages[0].file.size
        } catch (cause) {
          failed.push(file.name + ' — ' + explain(cause))
        }
      }
      if (task.signal.aborted) return
      if (added.length) {
        const next = arrangeRoll(settings, [...items, ...added], layout)
        commit(next)
        select(next.layout.unplaced[0]?.id ?? added[0].id)
      }
      setError(failed.join('\n'))
    } catch (cause) {
      if (!task.signal.aborted) setError(explain(cause))
    } finally {
      operation.current = null
      if (!task.signal.aborted) setBusy(null)
    }
  }
  useDroppedToolFiles(drop, !!busy, importFiles)

  async function exportPdf() {
    if (operation.current || layout.unplaced.length || !items.length) return
    const task = new AbortController()
    operation.current = task
    setBusy('export')
    setNotice('')
    setError('')
    try {
      const saved = await saveRoll(draft, task.signal)
      if (!task.signal.aborted) setNotice(saved ? 'Montage PDF exported.' : 'Export save canceled.')
    } catch (cause) {
      if (!task.signal.aborted) setError(explain(cause))
    } finally {
      operation.current = null
      if (!task.signal.aborted) setBusy(null)
    }
  }

  return (
    <RollUnit.Provider value={unit}>
      <div
        className="workspace-shell relative mx-auto grid min-h-[34rem] max-w-[1920px] gap-3 lg:h-full lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)]"
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = busy ? 'none' : 'copy'
          setHover(!busy)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setHover(false)
          void importFiles(Array.from(e.dataTransfer.files))
        }}
        onKeyDown={(e) => {
          if (e.target instanceof HTMLInputElement || busy || e.defaultPrevented) return
          const mod = e.ctrlKey || e.metaKey
          if (mod && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
            e.preventDefault()
            undo(e.shiftKey || e.key.toLowerCase() === 'y')
          }
          if (selected && e.key === 'Delete') {
            e.preventDefault()
            remove()
          }
        }}
      >
        <input
          className="hidden"
          aria-label={t('Import artwork into Roller Montage')}
          type="file"
          ref={fileInput}
          accept=".jpg,.jpeg,.png,.pdf,.ai"
          multiple
          disabled={!!busy}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? [])
            e.currentTarget.value = ''
            void importFiles(files)
          }}
        />
        <aside className="ui-glass-surface flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border">
          <fieldset className="shrink-0 space-y-3 border-b p-4" disabled={!!busy}>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Scroll className="size-4 text-primary" />
              {t('Roll setup')}
              <span dir="ltr" className="ms-auto flex rounded-lg border bg-background/50 p-0.5">
                {(['cm', 'mm'] as const).map((u) => (
                  <Button
                    key={u}
                    type="button"
                    size="sm"
                    className="h-6 rounded-md px-2 text-xs"
                    aria-pressed={unit === u}
                    variant={unit === u ? 'default' : 'ghost'}
                    onClick={() => chooseUnit(u)}
                  >
                    {u}
                  </Button>
                ))}
              </span>
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <Metric
                label={t('Roll width')}
                min={1}
                max={MAX_SHEET_SIDE_MM}
                value={settings.width}
                onCommit={(width) => configure({ width })}
              />
              <Metric
                label={t('Max sheet length')}
                min={1}
                max={MAX_SHEET_SIDE_MM}
                value={settings.length}
                onCommit={(length) => configure({ length })}
              />
              <Metric
                label={t('Spacing')}
                max={MAX_SHEET_SIDE_MM}
                value={settings.gap}
                onCommit={(gap) => configure({ gap })}
              />
              <Metric
                label={t('Edge margin')}
                max={MAX_SHEET_SIDE_MM}
                value={settings.margin}
                onCommit={(margin) => configure({ margin })}
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-primary"
                checked={settings.autoRotate}
                onChange={(e) => configure({ autoRotate: e.currentTarget.checked })}
              />
              {t('Auto-rotate to save length')}
            </label>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              disabled={!items.length}
              onClick={() => configure({})}
            >
              <LayoutGrid />
              {t('Auto arrange')}
            </Button>
          </fieldset>
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3">
            <h2 className="text-sm font-semibold">
              {t('Artwork')}{' '}
              <span className="ms-1 font-normal tabular-nums text-muted-foreground">
                {items.length}
              </span>
            </h2>
            <div className="flex gap-1">
              {!!items.length && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() => {
                    change(() => arrangeRoll(settings, []))
                    select('')
                  }}
                >
                  {t('Clear')}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={importArtwork} disabled={!!busy}>
                <Plus />
                {t('Add')}
              </Button>
            </div>
          </div>
          <div
            className="min-h-0 flex-1 select-none space-y-1 overflow-auto px-2 pb-3 max-lg:max-h-48"
            role="group"
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && order.length) {
                e.preventDefault()
                setSelection({
                  ids: new Set(order),
                  anchor: order[0],
                  focus: selection.focus || order[0]
                })
              }
              if (e.key === 'Escape') select('')
            }}
            aria-label={t('Artwork')}
          >
            {!items.length && (
              <p className="px-2 py-1 text-xs leading-relaxed text-muted-foreground">
                {t('Each PDF page or AI artboard becomes a separate piece.')}
              </p>
            )}
            {items.map((item, index) => {
              const placement = placements.get(item.id)
              const ppi = effectivePpi(item)
              const isSelected = selection.ids.has(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  ref={item.id === selection.focus ? selectedRow : null}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg border border-transparent p-2 text-start hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    isSelected && 'border-primary/30 bg-primary/10'
                  )}
                  onClick={(e) =>
                    setSelection(
                      selectRow(order, selection, item.id, e.ctrlKey || e.metaKey, e.shiftKey)
                    )
                  }
                >
                  <span className="w-4 shrink-0 text-center text-[11px] tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <img
                    alt=""
                    src={item.preview}
                    loading="lazy"
                    draggable={false}
                    className="size-10 shrink-0 rounded border bg-white object-contain"
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-xs font-semibold"
                      dir="auto"
                      title={labelOf(item)}
                    >
                      {labelOf(item)}
                    </span>
                    {placement ? (
                      <span
                        className="mt-0.5 block truncate text-[11px] tabular-nums text-muted-foreground"
                        dir="ltr"
                      >
                        {measure(placement.width, unit)} × {measure(placement.height, unit)} {unit}{' '}
                        · {placement.rotation}°
                      </span>
                    ) : (
                      <span className="text-xs text-destructive">{t('Does not fit')}</span>
                    )}
                  </span>
                  {ppi !== null && ppi < 150 && placement && (
                    <span title={t('Low resolution') + ' · ' + ppi + ' ppi'}>
                      <AlertTriangle
                        className="size-4 text-destructive"
                        aria-label={t('Low resolution')}
                      />
                    </span>
                  )}
                  {!placement ? (
                    <AlertTriangle className="size-4 text-destructive" />
                  ) : item.pinned ? (
                    <Pin className="size-3.5 text-primary" aria-label={t('Pinned')} />
                  ) : item.rotation !== 'auto' ? (
                    <LockKeyhole className="size-3.5 text-primary" aria-label={t('Angle locked')} />
                  ) : null}
                </button>
              )
            })}
          </div>
          <p className="shrink-0 border-t px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            {t(
              items.length
                ? 'Drag to pin a position. Auto arrange keeps pinned positions and manual turns.'
                : 'Each sheet ends at the last design plus the margin. Longer jobs continue on a new sheet.'
            )}
          </p>
        </aside>
        <div className="ui-glass-surface flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border max-lg:min-h-[36rem]">
          <div
            role="toolbar"
            aria-label={t('Edit artwork')}
            className="flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-2"
          >
            <IconButton
              icon={Undo2}
              label="Undo"
              disabled={!!busy || !history.current.past.length}
              onClick={() => undo()}
            />
            <IconButton
              icon={Redo2}
              label="Redo"
              disabled={!!busy || !history.current.future.length}
              onClick={() => undo(true)}
            />
            <span className="mx-1 h-5 border-s" />
            <IconButton
              icon={RotateCcw}
              label="Rotate left 90°"
              disabled={disabled}
              onClick={() => transform('counterclockwise')}
            />
            <IconButton
              icon={RotateCw}
              label="Rotate right 90°"
              disabled={disabled}
              onClick={() => transform('clockwise')}
            />
            <IconButton
              icon={FlipHorizontal2}
              label="Flip horizontally"
              pressed={!!chosen.length && chosen.every((i) => i.flipX)}
              disabled={disabled}
              onClick={() => transform('flipX')}
            />
            <IconButton
              icon={FlipVertical2}
              label="Flip vertically"
              pressed={!!chosen.length && chosen.every((i) => i.flipY)}
              disabled={disabled}
              onClick={() => transform('flipY')}
            />
            <span className="mx-1 h-5 border-s" />
            <IconButton
              icon={allPinned ? PinOff : Pin}
              label={allPinned ? 'Unpin position' : 'Pin position'}
              disabled={disabled || chosen.some((i) => !placements.has(i.id))}
              pressed={allPinned}
              onClick={togglePins}
            />
            <IconButton
              icon={Copy}
              label="Duplicate artwork"
              disabled={disabled || items.length + chosen.length > MAX_MONTAGE_COPIES}
              onClick={duplicate}
            />
            <IconButton icon={Trash2} label="Remove artwork" disabled={disabled} onClick={remove} />
            <ActionButton
              action="export"
              className="ms-auto"
              variant="default"
              disabled={!!busy || !items.length || !!layout.unplaced.length}
              isBusy={busy === 'export'}
              busyLabel="Creating PDF…"
              onClick={() => void exportPdf()}
            />
          </div>
          {busy === 'import' && (
            <p role="status" className="truncate border-b px-4 py-2 text-xs">
              {t('Importing artwork…')} {progress}
            </p>
          )}
          {(error || notice) && (
            <div
              role={error ? 'alert' : 'status'}
              className={cn(
                'flex max-h-24 shrink-0 items-center justify-between gap-3 overflow-auto border-b px-4 py-1 text-xs',
                error ? 'text-destructive' : 'text-primary'
              )}
            >
              <span className="whitespace-pre-line break-all">{error || t(notice)}</span>
              <IconButton
                label="Dismiss"
                icon={X}
                onClick={() => {
                  setError('')
                  setNotice('')
                }}
              />
            </div>
          )}
          {!!layout.unplaced.length && (
            <button
              type="button"
              className="border-b bg-destructive/5 px-4 py-2 text-start text-xs text-destructive"
              onClick={() => select(layout.unplaced[0].id)}
            >
              {layout.unplaced.length} ·{' '}
              {t('These designs do not fit. Adjust their dimensions, rotation, or the sheet size.')}
            </button>
          )}
          <RollPreview
            draft={draft}
            selectedId={selection.focus}
            selectedIds={selection.ids}
            busy={!!busy}
            onSelect={select}
            onMove={move}
            onImport={importArtwork}
          />
          {chosen.length > 1 && (
            <BatchSizeControls
              key={chosen.map((item) => item.id).join(',')}
              items={chosen}
              placements={placements}
              disabled={!!busy}
              onApply={(size) => change(() => resizeSelection(draft, selection.ids, size))}
            />
          )}
          {chosen.length === 1 && (
            <SelectionControls
              key={selected.id}
              item={selected}
              slot={slot}
              disabled={!!busy}
              onPatch={edit}
              onMove={(x, y) => move(selected.id, x, y)}
            />
          )}
        </div>
        {hover && (
          <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-card/90 text-base font-semibold text-primary">
            {t('Drop artwork onto the roll')}
          </div>
        )}
      </div>
    </RollUnit.Provider>
  )
}
