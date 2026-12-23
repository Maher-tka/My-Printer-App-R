import { useId, useRef, useState } from 'react'
import { useLanguage } from '@/i18n/useLanguage'
import type { SequentialLayout, SequentialProject, SequentialSettings } from './types'
import {
  getGutterCutLines,
  getNumberSlots,
  gridOffset,
  GUTTER_LINE_WIDTH_MM,
  positionLabel
} from './lib/layout'
import { TicketLabel } from './TicketLabel'

type Shift = ReturnType<typeof gridOffset>
export function TicketSheet({
  zoom,
  project,
  side,
  sheet,
  layout,
  disabled,
  onMove
}: {
  project: SequentialProject
  zoom: number
  side: 'front' | 'back'
  sheet: number
  layout: SequentialLayout
  disabled: boolean
  onMove: (offset: Shift) => void
}) {
  const { t } = useLanguage()
  const imageId = useId()
  const s = project.settings
  const front = side === 'front'
  const art = project[side]
  const movable = front && !disabled && !layout.errors.length
  const drag = useRef<{ pointer: number; x: number; y: number; shift: Shift } | null>(null)
  const [draft, setDraft] = useState<Shift | null>(null)
  const current: SequentialSettings = draft ? { ...s, ...draft } : s
  const slots = !front && s.backMode === 'blank' ? [] : getNumberSlots(current, sheet, side)
  const width = Math.max(1, s.sheetWidthMm)
  const height = Math.max(1, s.sheetHeightMm)
  const move = (shift: Shift, dx: number, dy: number) =>
    gridOffset({ ...s, offsetXMm: shift.offsetXMm + dx, offsetYMm: shift.offsetYMm + dy }, layout)
  const reset = () => {
    drag.current = null
    setDraft(null)
  }
  return (
    <div className="flex h-[clamp(270px,calc(100vh-530px),840px)] overflow-auto rounded-[14px] bg-muted/50 p-3 [container-type:size]">
      <svg
        role="img"
        tabIndex={movable ? 0 : undefined}
        aria-label={`${t(front ? 'Front' : 'Back')}, ${t('Sheet')} ${sheet + 1}`}
        viewBox={`0 0 ${width} ${height}`}
        className="m-auto max-w-none shrink-0 select-none bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
        style={{
          height: 'auto',
          width: `min(${100 * zoom}%, ${(100 * zoom * width) / height}cqh)`,
          aspectRatio: `${width}/${height}`,
          cursor: movable ? (draft ? 'grabbing' : 'grab') : undefined,
          touchAction: movable ? 'none' : undefined
        }}
        onPointerDown={(e) => {
          if (!movable || e.button !== 0 || !e.isPrimary || drag.current) return
          drag.current = {
            pointer: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            shift: gridOffset(s, layout)
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.focus({ preventScroll: true })
        }}
        onPointerMove={(e) => {
          const d = drag.current
          const scale = e.currentTarget.getScreenCTM()?.a
          if (!d || !scale || d.pointer !== e.pointerId) return
          setDraft(move(d.shift, (e.clientX - d.x) / scale, (e.clientY - d.y) / scale))
        }}
        onPointerUp={(e) => {
          if (drag.current?.pointer !== e.pointerId) return
          if (draft && movable) onMove(draft)
          reset()
        }}
        onLostPointerCapture={reset}
        onPointerCancel={reset}
        onKeyDown={(e) => {
          if (e.key === 'Escape') reset()
          if (
            !movable ||
            drag.current ||
            !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
          )
            return
          e.preventDefault()
          const step = e.shiftKey ? 1 : 0.1
          onMove(
            move(
              gridOffset(s, layout),
              e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
              e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
            )
          )
        }}
      >
        {art && (
          <defs>
            <image
              id={imageId}
              href={art.previewDataUrl}
              width={s.ticketWidthMm}
              height={s.ticketHeightMm}
              preserveAspectRatio={front || s.lockAspectRatio === false ? 'none' : 'xMidYMid meet'}
            />
          </defs>
        )}
        {slots.map((slot) => (
          <g key={slot.slotIndex} transform={`translate(${slot.xMm} ${slot.yMm})`}>
            <rect
              width={s.ticketWidthMm}
              height={s.ticketHeightMm}
              fill="white"
              stroke="#cbd5e1"
              strokeWidth="0.15"
            />
            {slot.label !== null && (
              <>
                {art && <use href={`#${imageId}`} />}
                {(front || s.numberBack) &&
                  project.positions.map((pos) => (
                    <TicketLabel
                      key={pos.id}
                      position={pos}
                      label={positionLabel(pos, slot.label!)}
                    />
                  ))}
              </>
            )}
          </g>
        ))}
        {sheet === 0 &&
          front &&
          getGutterCutLines(current, slots).map((line, i) => (
            <line
              key={i}
              {...line}
              stroke={s.cuttingLineColor ?? '#000000'}
              strokeWidth={GUTTER_LINE_WIDTH_MM}
            />
          ))}
      </svg>
    </div>
  )
}
