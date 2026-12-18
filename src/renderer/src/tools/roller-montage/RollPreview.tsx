import { measure, RollUnit } from './units'
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent
} from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus, Scan, Upload, Pin, Scissors } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import { cn } from '@/lib/utils'
import type { Placement } from '../montage/layout'
import { canPlace, totalLength, type RollArtwork, type RollDraft } from './roll'

const mm = (n: number) => Number(n.toFixed(2))
export const labelOf = (item: RollArtwork) =>
  item.name + (item.pageCount > 1 ? ' · ' + item.page + '/' + item.pageCount : '')

interface Props {
  draft: RollDraft
  selectedId: string
  selectedIds: ReadonlySet<string>
  busy: boolean
  onSelect: (id: string) => void
  onImport: () => void
  onMove: (id: string, x: number, y: number) => void
}

function DropRoll({ onImport, disabled }: { onImport: () => void; disabled: boolean }) {
  const { t } = useLanguage()
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onImport}
      className="group mx-6 flex max-w-md flex-col items-center rounded-2xl border border-dashed border-primary/40 bg-card/80 px-8 py-9 text-center transition-colors hover:border-primary hover:bg-card"
    >
      <svg viewBox="0 0 156 108" className="mb-4 w-36 text-primary" fill="none" aria-hidden="true">
        <path
          d="M26 23Q26 12 38 12H131V34H26Z"
          fill="currentColor"
          fillOpacity=".14"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle
          cx="131"
          cy="23"
          r="11"
          fill="hsl(var(--card))"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="131" cy="23" r="4" fill="currentColor" fillOpacity=".35" />
        <path
          d="M26 23Q26 12 38 12H126Q113 12 113 24V80Q113 96 101 96H14Q26 94 26 80Z"
          fill="hsl(var(--card))"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <rect x="34" y="21" width="41" height="39" rx="3" fill="currentColor" fillOpacity=".22" />
        <path
          d="m34 52 13-13 8 8 8-8 12 12v6q0 3-3 3H37q-3 0-3-3Z"
          fill="currentColor"
          fillOpacity=".7"
        />
        <circle cx="59" cy="31" r="5" fill="currentColor" />
        <rect x="80" y="21" width="25" height="39" rx="3" fill="currentColor" fillOpacity=".5" />
        <rect x="34" y="65" width="71" height="23" rx="3" fill="currentColor" fillOpacity=".15" />
        <path
          d="M128 50v38m-4-34 4-4 4 4m-8 30 4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <strong className="text-base font-semibold">{t('Drop artwork onto the roll')}</strong>
      <span className="mt-1 text-sm text-muted-foreground" dir="ltr">
        JPG · PNG · PDF · AI
      </span>
      <span className="mt-5 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground group-hover:bg-primary/90">
        <Upload className="size-4" />
        {t('Add artwork')}
      </span>
    </button>
  )
}

// Unchanged pieces reuse their DOM and image while another piece is dragged.
const RollPiece = memo(function RollPiece({
  item,
  slot,
  selected,
  moving,
  movingOk,
  scale,
  busy,
  onSelect,
  onMove,
  onStart,
  onCancel
}: Pick<Props, 'busy' | 'onSelect' | 'onMove'> & {
  item: RollArtwork
  slot: Placement
  selected: boolean
  moving: Placement | null
  movingOk: boolean
  scale: number
  onStart: (event: PointerEvent<HTMLButtonElement>, slot: Placement) => void
  onCancel: () => void
}) {
  const dragged = moving?.itemId === slot.itemId
  const shown = dragged ? moving : slot
  return (
    <button
      key={item.id}
      type="button"
      disabled={busy}
      data-roll-item={item.id}
      aria-pressed={selected}
      aria-label={labelOf(item)}
      title={labelOf(item)}
      className={cn(
        'absolute touch-none select-none overflow-hidden outline outline-1 -outline-offset-1 outline-slate-400/60 hover:outline-sky-500 focus-visible:z-20',
        selected && 'z-10 outline-2 outline-sky-600',
        dragged ? 'cursor-grabbing shadow-lg' : 'cursor-grab',
        dragged && !movingOk && 'outline-red-600'
      )}
      style={{
        left: slot.x * scale,
        top: slot.y * scale,
        width: slot.width * scale,
        height: slot.height * scale,
        transform:
          'translate(' + (shown.x - slot.x) * scale + 'px,' + (shown.y - slot.y) * scale + 'px)'
      }}
      onClick={() => onSelect(item.id)}
      onPointerDown={(e) => onStart(e, slot)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onCancel()
          return
        }
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0
        const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0
        if (dx || dy) {
          e.preventDefault()
          onSelect(item.id)
          onMove(item.id, slot.x + dx, slot.y + dy)
        }
      }}
    >
      <img
        src={item.preview}
        alt=""
        draggable={false}
        className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
        style={{
          width: item.width * scale,
          height: item.height * scale,
          transform:
            'translate(-50%, -50%) scale(' +
            (item.flipX ? -1 : 1) +
            ',' +
            (item.flipY ? -1 : 1) +
            ') rotate(' +
            slot.rotation +
            'deg)'
        }}
      />
      {item.pinned && Math.min(slot.width, slot.height) * scale > 30 && (
        <Pin className="absolute left-1 top-1 size-5 rounded bg-slate-800/80 p-1 text-white" />
      )}
      {dragged && !movingOk && <span className="absolute inset-0 bg-red-500/30" />}
    </button>
  )
})

interface Gesture {
  pointer: number
  startX: number
  startY: number
  slot: Placement
  scale: number
  moved?: Placement
}

export function RollPreview({
  draft,
  selectedId,
  selectedIds,
  busy,
  onSelect,
  onImport,
  onMove
}: Props) {
  const { t } = useLanguage()
  const { settings, layout, items } = draft
  const unit = useContext(RollUnit)
  const distance = (n: number) => measure(n, unit) + ' ' + unit
  const viewport = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState({ width: 600, height: 400 })
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(0)
  const gesture = useRef<Gesture | null>(null)
  const [moving, setMoving] = useState<Placement | null>(null)
  const sheets = layout.sheets
  const index = Math.min(page, Math.max(0, sheets.length - 1))
  const sheet = sheets[index]
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const length = totalLength(layout)
  const area = sheets.reduce(
    (sum, s) => sum + s.placements.reduce((a, p) => a + p.width * p.height, 0),
    0
  )
  const activePage = sheets.findIndex((s) => s.placements.some((p) => p.itemId === selectedId))
  useLayoutEffect(() => {
    if (activePage >= 0) setPage(activePage)
  }, [selectedId, activePage])
  useLayoutEffect(() => {
    const node = viewport.current!
    const observer = new ResizeObserver(() =>
      setSpace({ width: node.clientWidth, height: node.clientHeight })
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    viewport.current?.scrollTo(0, 0)
  }, [index, zoom === 1])
  useEffect(() => {
    gesture.current = null
    setMoving(null)
  }, [draft, busy, zoom, index])

  const width = settings.width
  const height = sheet?.height ?? 1
  const scale =
    Math.max(0.001, Math.min((space.width - 84) / width, (space.height - 98) / height)) * zoom
  const start = useCallback(
    (e: PointerEvent<HTMLButtonElement>, slot: Placement) => {
      if (e.button !== 0 || gesture.current || !paper.current) return
      e.currentTarget.setPointerCapture(e.pointerId)
      const box = paper.current.getBoundingClientRect()
      gesture.current = {
        pointer: e.pointerId,
        slot,
        scale,
        startX: e.clientX - box.left,
        startY: e.clientY - box.top
      }
      onSelect(slot.itemId)
    },
    [scale, onSelect]
  )
  const cancel = useCallback(() => {
    gesture.current = null
    setMoving(null)
  }, [])
  const movingOk = !moving || (sheet && canPlace(moving, sheet.placements, settings))
  const displayedLength = moving
    ? Math.max(height, moving.y + moving.height + settings.margin)
    : height
  const pageTo = (i: number) => {
    setPage(i)
    onSelect(sheets[i].placements[0].itemId)
  }
  function drag(e: PointerEvent<HTMLElement>) {
    const current = gesture.current
    if (!current || current.pointer !== e.pointerId || !paper.current) return
    const rect = paper.current.getBoundingClientRect()
    const dx = e.clientX - rect.left - current.startX
    const dy = e.clientY - rect.top - current.startY
    if (!current.moved && Math.hypot(dx, dy) < 3) return
    const { slot, scale } = current
    const { margin, gap } = settings
    const clamp = (value: number, max: number) => Math.min(max - margin, Math.max(margin, value))
    let x = clamp(mm(slot.x + dx / scale), width - slot.width)
    let y = clamp(mm(slot.y + dy / scale), settings.length - slot.height)
    if (!e.altKey) {
      // Snap to aligned edges and to the requested gutter, in screen pixels.
      const near = (value: number, points: number[]) => {
        const closest = points.reduce((best, p) =>
          Math.abs(p - value) < Math.abs(best - value) ? p : best
        )
        return Math.abs(closest - value) < 6 / scale ? closest : value
      }
      const xs = [margin, width - margin - slot.width]
      const ys = [margin, settings.length - margin - slot.height]
      for (const p of sheet.placements) {
        if (p === slot) continue
        xs.push(p.x, p.x + p.width - slot.width, p.x - gap - slot.width, p.x + p.width + gap)
        ys.push(p.y, p.y + p.height - slot.height, p.y - gap - slot.height, p.y + p.height + gap)
      }
      const sx = clamp(near(x, xs), width - slot.width)
      const sy = clamp(near(y, ys), settings.length - slot.height)
      // An alignment guide must not pull an otherwise valid drop into a neighbour.
      const valid = (x: number, y: number) =>
        canPlace({ ...slot, x, y }, sheet.placements, settings)
      if (valid(sx, sy) || !valid(x, y)) {
        x = sx
        y = sy
      }
    }
    current.moved = { ...slot, x, y }
    setMoving(current.moved)
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t('Sheet preview')}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs tabular-nums">
        <div className="flex items-center gap-2">
          <strong className="text-[13px] font-semibold">{t('Roll preview')}</strong>
          <span dir="ltr" className="text-muted-foreground">
            {distance(width)}
            {sheet && ' × ' + distance(displayedLength)}
          </span>
        </div>
        {sheet && (
          <div className="flex items-center gap-1">
            {sheets.length > 1 && (
              <>
                <Button
                  variant="toolbar"
                  size="icon-sm"
                  aria-label={t('Previous sheet')}
                  disabled={index === 0}
                  onClick={() => pageTo(index - 1)}
                >
                  <ChevronLeft className="rtl:rotate-180" />
                </Button>
                <span dir="ltr">
                  {index + 1} / {sheets.length}
                </span>
                <Button
                  variant="toolbar"
                  size="icon-sm"
                  aria-label={t('Next sheet')}
                  disabled={index === sheets.length - 1}
                  onClick={() => pageTo(index + 1)}
                >
                  <ChevronRight className="rtl:rotate-180" />
                </Button>
                <span className="mx-1 h-4 border-s" />
              </>
            )}
            <Button
              size="icon-sm"
              variant="toolbar"
              aria-label={t('Zoom out')}
              disabled={zoom <= 0.5}
              onClick={() => setZoom((z) => Math.max(0.5, z / 1.5))}
            >
              <Minus />
            </Button>
            <span className="min-w-11 text-center">{Math.round(zoom * 100)}%</span>
            <Button
              size="icon-sm"
              variant="toolbar"
              aria-label={t('Zoom in')}
              disabled={zoom >= 12}
              onClick={() => setZoom((z) => Math.min(12, z * 1.5))}
            >
              <Plus />
            </Button>
            <Button
              size="icon-sm"
              variant="toolbar"
              aria-label={t('Fit view')}
              title={t('Fit view')}
              onClick={() => setZoom(1)}
            >
              <Scan />
            </Button>
          </div>
        )}
      </div>
      <div
        className="relative min-h-[16rem] flex-1 overflow-auto bg-muted/50"
        ref={viewport}
        onPointerMove={drag}
        onPointerUp={(e) => {
          const current = gesture.current
          if (!current || current.pointer !== e.pointerId) return
          drag(e)
          gesture.current = null
          setMoving(null)
          if (current.moved) onMove(current.slot.itemId, current.moved.x, current.moved.y)
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={(e) => {
          if (gesture.current?.pointer === e.pointerId) cancel()
        }}
        style={{
          backgroundImage:
            'radial-gradient(hsl(var(--muted-foreground) / 0.17) 0.8px, transparent 1px)',
          backgroundSize: '16px 16px'
        }}
      >
        {!sheet ? (
          <div className="absolute inset-0 grid place-items-center">
            {!items.length ? (
              <DropRoll disabled={busy} onImport={onImport} />
            ) : (
              <p className="px-6 text-center text-muted-foreground">
                {t('Adjust the settings to preview the sheet.')}
              </p>
            )}
          </div>
        ) : (
          <div
            dir="ltr"
            data-production-canvas=""
            className="flex min-h-full min-w-full flex-col items-center justify-center"
            style={{ width: width * scale + 84, height: height * scale + 98 }}
          >
            <div
              ref={paper}
              className="relative shrink-0 bg-white shadow-md ring-1 ring-black/10"
              style={{ width: width * scale, height: height * scale }}
            >
              <div className="absolute -top-5 left-0 flex h-2 w-full items-center justify-center border-x border-muted-foreground/60 text-[11px] text-muted-foreground">
                <div className="absolute w-full border-t border-muted-foreground/50" />
                <span className="relative whitespace-nowrap rounded-md bg-card px-2 tabular-nums">
                  {distance(width)}
                </span>
              </div>
              {displayedLength > height && (
                <div
                  className="absolute left-0 top-full w-full bg-white/80"
                  style={{ height: (displayedLength - height) * scale }}
                />
              )}
              {settings.margin > 0 && (
                <div
                  className="pointer-events-none absolute border border-dashed border-slate-400/60"
                  style={{ inset: settings.margin * scale }}
                />
              )}
              {sheet.placements.map((slot) => (
                <RollPiece
                  key={slot.itemId}
                  item={byId.get(slot.itemId)!}
                  slot={slot}
                  selected={selectedIds.has(slot.itemId)}
                  moving={moving?.itemId === slot.itemId ? moving : null}
                  movingOk={moving?.itemId !== slot.itemId || movingOk}
                  scale={scale}
                  busy={busy}
                  onSelect={onSelect}
                  onMove={onMove}
                  onStart={start}
                  onCancel={cancel}
                />
              ))}
              <div
                className="pointer-events-none absolute left-0 w-full border-t border-dashed border-primary/80"
                style={{ top: displayedLength * scale }}
              >
                <Scissors className="absolute -left-6 -top-2 size-4 text-primary" />
                <span className="absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-card px-2 text-[11px] tabular-nums text-muted-foreground">
                  {distance(displayedLength)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
      <footer className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-1 border-t px-4 py-2 text-xs tabular-nums text-muted-foreground">
        {moving ? (
          <span className={cn(!movingOk && 'text-destructive')}>
            {movingOk
              ? 'X ' + distance(moving.x) + ' · Y ' + distance(moving.y)
              : t('Leave enough space between designs and inside the margins.')}
          </span>
        ) : (
          <>
            <span>
              {t('Total length')}{' '}
              <strong className="ms-1 text-foreground">{distance(length)}</strong>
            </span>
            <span>
              {t('Coverage')}{' '}
              <strong className="ms-1 text-foreground">
                {length ? Math.round((100 * area) / (length * width)) : 0}%
              </strong>
            </span>
            <span>
              {t('Sheets')} <strong className="ms-1 text-foreground">{sheets.length}</strong>
            </span>
          </>
        )}
      </footer>
    </section>
  )
}
