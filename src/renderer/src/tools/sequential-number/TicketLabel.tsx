import type { PointerEventHandler } from 'react'
import type { NumberPosition } from './types'
import { labelGeometry } from './lib/labels'

export function TicketLabel({
  position: p,
  label,
  selected,
  name,
  onPointerDown
}: {
  position: NumberPosition
  label: string
  selected?: boolean
  name?: string
  onPointerDown?: PointerEventHandler<SVGGElement>
}) {
  const g = labelGeometry(p, label)
  return (
    <g
      transform={`translate(${p.xMm} ${p.yMm}) rotate(${p.rotation ?? 0})`}
      aria-label={name}
      style={{ cursor: onPointerDown ? 'move' : undefined }}
      onPointerDown={onPointerDown}
    >
      {p.box && (
        <rect
          x={g.left - g.pad}
          y={-g.pad}
          width={g.width + 2 * g.pad}
          height={g.height + 2 * g.pad}
          fill={p.box.color}
        />
      )}
      <text
        x={g.left}
        y={g.baseline}
        fontSize={g.size}
        direction="ltr"
        fontFamily="Helvetica, Arial, sans-serif"
        fill={p.color}
        style={{ whiteSpace: 'pre' }}
      >
        {label}
      </text>
      {onPointerDown && (
        <rect
          x={g.left - g.pad - 0.6}
          y={-g.pad - 0.6}
          width={g.width + 2 * g.pad + 1.2}
          height={g.height + 2 * g.pad + 1.2}
          fill="transparent"
          stroke={selected ? '#38bdf8' : 'none'}
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </g>
  )
}
