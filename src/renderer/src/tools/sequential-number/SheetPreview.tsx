import { useState } from 'react'
import { ChevronLeft, ChevronRight, Crosshair, Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import type { SequentialProject, SequentialSettings } from './types'
import { formatSequenceNumber, getSequentialLayout } from './lib/layout'
import { resizeTickets, sheetFits, ticketAspect } from './lib/sizing'
import { TicketSheet } from './TicketSheet'
import { CanvasZoom } from './CanvasZoom'

export function SheetPreview({
  project,
  sheetIndex,
  setSheetIndex,
  side,
  setSide,
  busy,
  onChange
}: {
  project: SequentialProject
  sheetIndex: number
  setSheetIndex: (index: number) => void
  side: 'front' | 'back'
  setSide: (value: 'front' | 'back') => void
  busy: boolean
  onChange: (next: SequentialProject) => void
}) {
  const { t } = useLanguage()
  // Preview the slider against the unmodified template. Commit only on release so
  // moving through a very small size cannot accumulate rounding or font clipping.
  const [draft, setDraft] = useState<SequentialProject | null>(null)
  const [zoom, setZoom] = useState(1)
  const shown = draft ?? project
  const s = shown.settings
  const layout = getSequentialLayout(s)
  const sheet = Math.min(sheetIndex, Math.max(0, layout.sheetCount - 1))
  const ratio = ticketAspect(project)
  const fits = sheetFits(s, ratio).slice(0, 10)
  const largest = fits[0]
  const selected = fits.find(
    (f) =>
      Math.abs(f.ticketWidthMm - s.ticketWidthMm) < 0.001 &&
      Math.abs(f.ticketHeightMm - s.ticketHeightMm) < 0.001
  )
  const move = (offset: Partial<SequentialSettings>) =>
    onChange({ ...project, settings: { ...project.settings, ...offset } })
  const at = (index: number) =>
    formatSequenceNumber(s, index * (s.order === 'stack' ? 1 : layout.capacity))
  return (
    <section className="ui-glass-panel space-y-2 rounded-[var(--ui-radius-lg)] border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Layers className="size-4 text-primary" />
            <bdi>{layout.capacity}</bdi> {t('items per sheet')}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {layout.sheetCount} {t('physical sheets')} · {layout.pdfPageCount} {t('PDF pages')}
          </p>
        </div>
        <CanvasZoom zoom={zoom} onChange={setZoom} />
        <div className="flex flex-wrap items-center gap-2">
          {s.backMode !== 'none' &&
            (['front', 'back'] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={side === value ? 'selected' : 'outline'}
                aria-pressed={side === value}
                onClick={() => setSide(value)}
              >
                {t(value === 'front' ? 'Front' : 'Back')}
              </Button>
            ))}
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t('Previous sheet')}
            disabled={sheet === 0}
            onClick={() => setSheetIndex(sheet - 1)}
          >
            <ChevronLeft className="rtl:rotate-180" />
          </Button>
          <span className="text-xs tabular-nums">
            {t('Sheet')} {layout.sheetCount ? sheet + 1 : 0} / {layout.sheetCount}
            {s.backMode !== 'none' && (
              <span className="block text-muted-foreground">
                {t('PDF page')} {sheet * 2 + (side === 'front' ? 1 : 2)}
              </span>
            )}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t('Next sheet')}
            disabled={sheet >= layout.sheetCount - 1}
            onClick={() => setSheetIndex(sheet + 1)}
          >
            <ChevronRight className="rtl:rotate-180" />
          </Button>
        </div>
      </div>
      <fieldset
        disabled={busy || !largest}
        className="flex flex-wrap items-center gap-3 border-t pt-2"
      >
        <label className="flex min-w-40 flex-1 flex-col text-xs">
          <span className="flex flex-wrap justify-between gap-x-2">
            {t('Ticket size')}
            <bdi className="tabular-nums text-muted-foreground">
              {+s.ticketWidthMm.toFixed(2)} × {+s.ticketHeightMm.toFixed(2)} mm
            </bdi>
          </span>
          <input
            className="h-5 w-full cursor-pointer accent-primary"
            aria-label={t('Ticket size')}
            type="range"
            min={Math.max(1, ratio, Math.min(20, (largest?.ticketWidthMm ?? 1) / 10))}
            max={largest?.ticketWidthMm ?? 1}
            step="any"
            value={s.ticketWidthMm}
            aria-valuetext={`${s.ticketWidthMm} × ${s.ticketHeightMm} mm`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              setDraft(project)
            }}
            onChange={(e) => {
              const width = Math.floor(Number(e.target.value) * 1000 + 1e-7) / 1000
              const next = resizeTickets(project, {
                ticketWidthMm: width,
                ticketHeightMm: width / ratio
              })
              if (draft) setDraft(next)
              else onChange(next)
            }}
            onPointerUp={() => {
              if (draft) onChange(draft)
              setDraft(null)
            }}
            onLostPointerCapture={() => setDraft(null)}
            onPointerCancel={() => setDraft(null)}
          />
        </label>
        <select
          aria-label={t('Fit tickets per sheet')}
          className="h-9 max-w-full rounded-xl border bg-background px-2 text-[13px]"
          value={selected?.capacity ?? ''}
          onChange={(e) => {
            const fit = fits.find((f) => f.capacity === Number(e.target.value))
            if (fit) onChange(resizeTickets(project, fit))
          }}
        >
          <option value="" disabled>
            {t('Fit tickets per sheet')}
          </option>
          {fits.map((f) => (
            <option key={f.capacity} value={f.capacity}>
              {f.capacity} {t('per sheet')} · {f.columns} × {f.rows}
            </option>
          ))}
        </select>
        <Button variant="outline" size="sm" onClick={() => move({ offsetXMm: 0, offsetYMm: 0 })}>
          <Crosshair />
          {t('Center')}
        </Button>
      </fieldset>
      {layout.errors.length === 0 && project.front && side === 'front' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-primary/5 px-3 py-2 text-xs">
          <strong className="text-primary">
            {t(s.order === 'stack' ? 'Cut & stack' : 'Across each sheet')}
          </strong>
          <span>
            {t('Top left')} ·{' '}
            <bdi className="break-all font-semibold tabular-nums">{at(sheet)}</bdi>
          </span>
          {sheet + 1 < layout.sheetCount && (
            <span>
              {t('Next sheet')} ·{' '}
              <bdi className="break-all font-semibold tabular-nums">{at(sheet + 1)}</bdi>
            </span>
          )}
        </div>
      )}
      <TicketSheet
        zoom={zoom}
        project={shown}
        side={side}
        layout={layout}
        sheet={sheet}
        disabled={busy}
        onMove={move}
      />
      <p className="text-xs leading-5 text-muted-foreground">
        {side === 'front' && t('Drag the grid within the margins. Every sheet follows.')}{' '}
        {t('Print at actual size (100%).')}
      </p>
    </section>
  )
}
