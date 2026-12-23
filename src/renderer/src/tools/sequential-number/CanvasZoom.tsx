import { Minus, Plus, Maximize } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'

const levels = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8]

export function CanvasZoom({
  zoom,
  onChange
}: {
  zoom: number
  onChange: (value: number) => void
}) {
  const { t } = useLanguage()
  const index = levels.indexOf(zoom)
  return (
    <div className="flex items-center gap-1" role="group" aria-label={t('Zoom')} dir="ltr">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={t('Zoom out')}
        disabled={index === 0}
        onClick={() => onChange(levels[index - 1])}
      >
        <Minus />
      </Button>
      <select
        className="h-8 rounded-[10px] border border-input bg-background px-2 text-xs tabular-nums"
        aria-label={t('Zoom')}
        value={zoom}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {levels.map((z) => (
          <option key={z} value={z}>
            {z * 100}%
          </option>
        ))}
      </select>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={t('Zoom in')}
        disabled={index === levels.length - 1}
        onClick={() => onChange(levels[index + 1])}
      >
        <Plus />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('Fit view')}
        title={t('Fit view')}
        onClick={() => onChange(1)}
      >
        <Maximize />
      </Button>
    </div>
  )
}
