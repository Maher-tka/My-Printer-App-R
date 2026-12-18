import { useContext, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Link2,
  LockKeyhole,
  RotateCcw,
  UnlockKeyhole,
  type LucideIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLanguage } from '@/i18n/useLanguage'
import { cn } from '@/lib/utils'
import type { Placement } from '../montage/layout'
import { effectivePpi, sizeAt, type RollArtwork, type BatchSize } from './roll'
import { labelOf } from './RollPreview'
import { measure, RollUnit } from './units'

export function IconButton({
  icon: Icon,
  label,
  disabled,
  pressed,
  onClick
}: {
  icon: LucideIcon
  label: string
  disabled?: boolean
  pressed?: boolean
  onClick: () => void
}) {
  const { t } = useLanguage()
  return (
    <Button
      type="button"
      size="icon-sm"
      variant={pressed ? 'selected' : 'toolbar'}
      title={t(label)}
      aria-label={t(label)}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}

// Repack once per edit, never on each digit of a partially entered width.
export function Metric({
  label,
  value,
  min = 0,
  max,
  disabled,
  onCommit
}: {
  label: string
  value: number
  min?: number
  max?: number
  disabled?: boolean
  onCommit: (n: number) => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const unit = useContext(RollUnit)
  const factor = unit === 'cm' ? 10 : 1
  const display = measure(value, unit)
  return (
    <label className="block min-w-0 space-y-1 text-xs">
      <span>{label}</span>
      <span className="relative block" dir="ltr">
        <Input
          type="number"
          disabled={disabled}
          min={min / factor}
          max={max === undefined ? undefined : max / factor}
          step="any"
          value={editing ?? display}
          className="h-8 px-2 pe-7 tabular-nums [&::-webkit-inner-spin-button]:appearance-none"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setEditing(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              setEditing(null)
              e.currentTarget.value = String(display)
              e.currentTarget.blur()
            }
          }}
          onBlur={(e) => {
            const next = e.currentTarget.valueAsNumber
            setEditing(null)
            if (editing === null || next === display) return
            if (!Number.isFinite(next) || !e.currentTarget.validity.valid) {
              e.currentTarget.reportValidity()
              return
            }
            onCommit(next * factor)
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground"
        >
          {unit}
        </span>
      </span>
    </label>
  )
}

export function BatchSizeControls({
  items,
  placements,
  disabled,
  onApply
}: {
  items: RollArtwork[]
  placements: ReadonlyMap<string, Placement>
  disabled: boolean
  onApply: (size: BatchSize) => void
}) {
  const { t } = useLanguage()
  const [linked, setLinked] = useState(false)
  const unit = useContext(RollUnit)
  const factor = unit === 'cm' ? 10 : 1
  const priorFactor = useRef(factor)
  const [values, setValues] = useState({ width: '', height: '' })
  const sizes = items.map((item) =>
    sizeAt(
      item,
      placements.get(item.id)?.rotation ?? (item.rotation === 'auto' ? 0 : item.rotation)
    )
  )
  const commonValue = (axis: 'width' | 'height') =>
    sizes.every((s) => Math.abs(s[axis] - sizes[0][axis]) < 0.00001)
      ? String(Number((sizes[0][axis] / factor).toFixed(6)))
      : ''
  const width = commonValue('width')
  const height = commonValue('height')
  // Follow undo, redo and quarter turns without discarding an in-progress edit.
  useEffect(() => {
    const ratio = priorFactor.current / factor
    priorFactor.current = factor
    if (ratio !== 1) {
      const convert = (n: string) => (n ? String(Number((Number(n) * ratio).toFixed(6))) : '')
      setValues((v) => ({ width: convert(v.width), height: convert(v.height) }))
    } else setValues(linked ? { width: '', height: '' } : { width, height })
  }, [width, height, linked, factor])
  const ready = linked ? !!(values.width || values.height) : !!(values.width && values.height)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || disabled) return
        onApply({
          width: values.width ? Number(values.width) * factor : undefined,
          height: values.height ? Number(values.height) * factor : undefined
        })
      }}
    >
      <fieldset disabled={disabled} className="min-w-0 border-t px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <strong role="status" className="text-[13px] text-primary">
            {items.length} {t('artworks selected')}
          </strong>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={linked}
              className="size-4 accent-primary"
              onChange={(e) => setLinked(e.currentTarget.checked)}
            />
            {t('Keep proportions')}
          </label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ms-auto h-7 px-2 text-xs"
            disabled={!items.some((i) => i.sizeMode === 'custom')}
            onClick={() => {
              onApply('original')
              setValues({ width: '', height: '' })
            }}
          >
            <RotateCcw />
            {t('Original size')}
          </Button>
        </div>
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
          {(['width', 'height'] as const).map((axis) => {
            const common = sizes.every((s) => Math.abs(s[axis] - sizes[0][axis]) < 0.00001)
            return (
              <label key={axis} className="min-w-0 space-y-1 text-xs">
                <span>
                  {t(axis === 'width' ? 'Width' : 'Height')} ({unit})
                </span>
                <Input
                  type="number"
                  dir="ltr"
                  min={0.01 / factor}
                  step="any"
                  required={!linked}
                  className="h-8 tabular-nums"
                  placeholder={
                    linked && ready
                      ? t('Auto')
                      : common
                        ? String(measure(sizes[0][axis], unit))
                        : t('Mixed sizes')
                  }
                  value={values[axis]}
                  onChange={(e) =>
                    setValues({
                      ...(linked ? { width: '', height: '' } : values),
                      [axis]: e.currentTarget.value
                    })
                  }
                />
              </label>
            )
          })}
          <Button size="sm" type="submit" disabled={!ready}>
            {t('Apply size')}
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {t(
            linked
              ? 'Enter one dimension to keep each design’s proportions.'
              : 'Both dimensions apply to each design. Different proportions will stretch.'
          )}
        </p>
      </fieldset>
    </form>
  )
}

export function SelectionControls({
  item,
  slot,
  onPatch,
  onMove,
  disabled
}: {
  item: RollArtwork
  slot?: Placement
  onPatch: (p: Partial<RollArtwork>) => void
  onMove: (x: number, y: number) => void
  disabled: boolean
}) {
  const { t } = useLanguage()
  const angle = slot?.rotation ?? (item.rotation === 'auto' ? 0 : item.rotation)
  const size = sizeAt(item, angle)
  const ppi = effectivePpi(item)
  const resize = (ratio: number) =>
    onPatch({
      width: item.width * ratio,
      height: item.height * ratio,
      sizeMode: 'custom',
      rotation: angle
    })
  return (
    <fieldset disabled={disabled} className="min-w-0 border-t px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <strong dir="auto" className="max-w-[16rem] truncate text-[13px]" title={labelOf(item)}>
          {labelOf(item)}
        </strong>
        <span dir="ltr" className="font-medium tabular-nums">
          {angle}°
        </span>
        <Button
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          variant={item.rotation === 'auto' ? 'ghost' : 'selected'}
          aria-pressed={item.rotation !== 'auto'}
          disabled={item.pinned}
          title={t('Dragged artwork keeps its angle until unpinned.')}
          onClick={() => onPatch({ rotation: item.rotation === 'auto' ? angle : 'auto' })}
        >
          {item.rotation === 'auto' ? <UnlockKeyhole /> : <LockKeyhole />}
          {t(item.rotation === 'auto' ? 'Lock angle' : 'Angle locked')}
        </Button>
        {ppi !== null && (
          <span
            className={cn(
              'inline-flex items-center gap-1 text-muted-foreground',
              ppi < 150 && 'font-semibold text-destructive'
            )}
          >
            {ppi < 150 && <AlertTriangle className="size-3.5" />}
            {ppi} ppi{' '}
            {ppi < 150
              ? ' · ' + t('Low resolution')
              : item.pixels?.assumedDpi && item.sizeMode !== 'custom'
                ? ' · ' + t('Assumed')
                : ''}
          </span>
        )}
        <Button
          size="sm"
          className="ms-auto h-7 gap-1 px-2 text-xs"
          variant="ghost"
          disabled={item.sizeMode !== 'custom'}
          onClick={() =>
            onPatch({ width: item.nativeWidth, height: item.nativeHeight, sizeMode: 'original' })
          }
        >
          <RotateCcw />
          {t('Original size')}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric
          label={t('Width')}
          min={0.01}
          value={size.width}
          onCommit={(v) => resize(v / size.width)}
        />
        <div className="relative">
          <Link2
            aria-label={t('Keep proportions')}
            className="absolute end-1 top-0 size-3.5 text-primary"
          />
          <Metric
            label={t('Height')}
            min={0.01}
            value={size.height}
            onCommit={(v) => resize(v / size.height)}
          />
        </div>
        <Metric
          label={t('Position X')}
          disabled={!slot}
          value={slot?.x ?? 0}
          onCommit={(x) => slot && onMove(x, slot.y)}
        />
        <Metric
          label={t('Position Y')}
          disabled={!slot}
          value={slot?.y ?? 0}
          onCommit={(y) => slot && onMove(slot.x, y)}
        />
      </div>
    </fieldset>
  )
}
