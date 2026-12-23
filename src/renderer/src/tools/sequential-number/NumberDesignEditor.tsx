import { useLanguage } from '@/i18n/useLanguage'
import { useEffect, useRef, useState } from 'react'
import type { NumberPosition, SequentialProject } from './types'
import { formatSequenceNumber, positionLabel } from './lib/layout'
import { TicketLabel } from './TicketLabel'
import { CanvasZoom } from './CanvasZoom'
import { keepInside, placeAt } from './lib/labels'
import { moveNumberPosition } from './lib/positioning'

export function NumberDesignEditor({
  project,
  selected,
  onSelect,
  onChange: onPositionsChange,
  disabled
}: {
  project: SequentialProject
  selected: string
  onSelect: (id: string) => void
  onChange: (positions: NumberPosition[]) => void
  disabled: boolean
}): JSX.Element {
  const { t } = useLanguage()

  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{
    id: string
    pointer: number
    x: number
    y: number
    before: NumberPosition[]
    width: number
    height: number
  } | null>(null)
  const [snap, setSnap] = useState(false)
  const [zoom, setZoom] = useState(1)
  const history = useRef<NumberPosition[][]>([])
  const future = useRef<NumberPosition[][]>([])
  const expected = useRef(project.positions)
  const onChange = (positions: NumberPosition[]) => {
    expected.current = positions
    onPositionsChange(positions)
  }
  useEffect(() => {
    if (project.positions !== expected.current) {
      history.current = []
      future.current = []
      expected.current = project.positions
    }
  }, [project.positions])
  const [draft, setDraft] = useState<NumberPosition[] | null>(null)
  const { ticketWidthMm: width, ticketHeightMm: height } = project.settings
  const checkpoint = (positions: NumberPosition[]) => {
    history.current = [...history.current.slice(-49), positions]
    future.current = []
  }
  const endDrag = (cancel: boolean) => {
    const active = drag.current
    if (!active) return
    drag.current = null
    if (!cancel && draft) {
      checkpoint(active.before)
      onChange(draft)
    }
    setDraft(null)
    if (svg.current?.hasPointerCapture(active.pointer))
      svg.current.releasePointerCapture(active.pointer)
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
          {t('Snap to 1 mm')}
        </label>
        <CanvasZoom zoom={zoom} onChange={setZoom} />
        <span>{t('Click to place or drag a number. Arrow keys move it by 0.1 mm.')}</span>
      </div>
      <div className="max-h-[calc(100vh-340px)] min-h-64 overflow-auto rounded-[14px] border border-border/60 bg-muted/40 p-4">
        <svg
          ref={svg}
          tabIndex={0}
          role="group"
          aria-label="Number and fixed text editor"
          viewBox={`0 0 ${Math.max(1, width)} ${Math.max(1, height)}`}
          className="block touch-none select-none bg-white shadow-sm outline-none focus:ring-2 focus:ring-primary"
          style={{
            cursor: selected && !disabled ? 'crosshair' : undefined,
            marginInline: 'auto',
            width: `min(${zoom * 100}%, calc(max(224px, 100vh - 372px) * ${(zoom * width) / height}))`,
            maxWidth: 'none',
            aspectRatio: `${Math.max(1, width)}/${Math.max(1, height)}`
          }}
          onPointerDown={(e) => {
            if (disabled || !selected || drag.current || e.button !== 0 || !e.isPrimary) return
            const matrix = e.currentTarget.getScreenCTM()
            if (!matrix) return
            const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
            const x = snap ? Math.round(pt.x) : pt.x
            const y = snap ? Math.round(pt.y) : pt.y
            checkpoint(project.positions)
            onChange(
              project.positions.map((p) =>
                p.id === selected ? placeAt(p, project.settings, { x, y }) : p
              )
            )
            e.currentTarget.focus({ preventScroll: true })
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d || e.pointerId !== d.pointer) return
            const dx = ((e.clientX - d.x) * width) / d.width,
              dy = ((e.clientY - d.y) * height) / d.height
            setDraft(
              d.before.map((p) =>
                p.id === d.id
                  ? keepInside(
                      moveNumberPosition(p, dx, dy, width, height, e.shiftKey, snap),
                      project.settings
                    )
                  : p
              )
            )
          }}
          onPointerUp={(e) => e.pointerId === drag.current?.pointer && endDrag(false)}
          onPointerCancel={(e) => e.pointerId === drag.current?.pointer && endDrag(true)}
          onLostPointerCapture={(e) => e.pointerId === drag.current?.pointer && endDrag(true)}
          onKeyDown={(e) => {
            if (disabled) return
            if (e.key === 'Escape') {
              e.preventDefault()
              endDrag(true)
              return
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
              e.preventDefault()
              if (drag.current) return
              const source = e.shiftKey ? future : history,
                destination = e.shiftKey ? history : future
              const previous = source.current.pop()
              if (previous) {
                destination.current.push(project.positions)
                onChange(previous)
              }
              return
            }
            if (
              !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) ||
              !selected ||
              drag.current
            )
              return
            e.preventDefault()
            const step = e.shiftKey ? 1 : 0.1
            checkpoint(project.positions)
            onChange(
              project.positions.map((p) =>
                p.id === selected
                  ? keepInside(
                      moveNumberPosition(
                        p,
                        e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
                        e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
                        width,
                        height,
                        false,
                        false
                      ),
                      project.settings
                    )
                  : p
              )
            )
          }}
        >
          {project.front && (
            <image
              href={project.front.previewDataUrl}
              width={width}
              height={height}
              preserveAspectRatio="none"
              pointerEvents="none"
            />
          )}
          {(draft ?? project.positions).map((p, i) => (
            <TicketLabel
              key={p.id}
              position={p}
              selected={p.id === selected}
              name={`${t(p.kind === 'text' ? 'Fixed text' : 'Number')} ${i + 1}`}
              label={positionLabel(p, formatSequenceNumber(project.settings, 0)) || t('Fixed text')}
              onPointerDown={
                disabled
                  ? undefined
                  : (e) => {
                      if (drag.current || e.button !== 0 || !e.isPrimary) return
                      e.preventDefault()
                      e.stopPropagation()
                      onSelect(p.id)
                      svg.current?.focus({ preventScroll: true })
                      const box = svg.current!.getBoundingClientRect()
                      drag.current = {
                        id: p.id,
                        pointer: e.pointerId,
                        x: e.clientX,
                        y: e.clientY,
                        before: project.positions,
                        width: box.width,
                        height: box.height
                      }
                      svg.current!.setPointerCapture(e.pointerId)
                    }
              }
            />
          ))}
        </svg>
      </div>
    </div>
  )
}
