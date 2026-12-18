import { ChevronLeft, ChevronRight, Files } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import type { MontageArtwork } from './artwork'
import { getArtworkSize, type MontageLayout, type Rect } from './layout'

function slotStyle(slot: Rect, width: number, height: number) {
  return {
    left: (slot.x / width) * 100 + '%',
    top: (slot.y / height) * 100 + '%',
    width: (slot.width / width) * 100 + '%',
    height: (slot.height / height) * 100 + '%'
  }
}

export function MontagePreview({
  layout,
  items,
  selectedId,
  showUsedLength,
  sheetIndex,
  onChangeSheet
}: {
  layout: MontageLayout | null
  items: MontageArtwork[]
  selectedId?: string
  showUsedLength: boolean
  sheetIndex: number
  onChangeSheet: (index: number) => void
}): JSX.Element {
  const { t } = useLanguage()
  const sheetCount = layout?.sheets.length ?? 0
  const index = Math.min(sheetIndex, Math.max(0, sheetCount - 1))
  const sheet = layout?.sheets[index]
  const placements = sheet?.placements ?? []
  const height = sheet?.height ?? layout?.height ?? 0
  const byId = new Map(items.map((item) => [item.id, item]))

  return (
    <section
      aria-label={t('Sheet preview')}
      className="ui-glass-surface min-w-0 self-start overflow-hidden rounded-xl border lg:sticky lg:top-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">{t('Sheet preview')}</h2>
          {layout && (
            <p dir="auto" className="mt-1 text-xs tabular-nums text-muted-foreground">
              {layout.width} × {Number(height.toFixed(2))} mm
              {layout.cardSlots && ' · ' + t('10 card positions')}
              {showUsedLength && sheet && sheet.usedLength < height && (
                <span className="block">
                  {t('Length used with margins')} · {Number(sheet.usedLength.toFixed(2))} mm
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={t('Previous sheet')}
            disabled={index === 0}
            onClick={() => onChangeSheet(index - 1)}
          >
            <ChevronLeft className="rtl:rotate-180" aria-hidden="true" />
          </Button>
          <output
            aria-label={t('Current sheet / total sheets')}
            dir="ltr"
            className="min-w-12 text-center text-sm tabular-nums"
          >
            {sheetCount ? index + 1 : 0} / {sheetCount}
          </output>
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={t('Next sheet')}
            disabled={index >= sheetCount - 1}
            onClick={() => onChangeSheet(index + 1)}
          >
            <ChevronRight className="rtl:rotate-180" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {Boolean(layout?.fittedCount) && (
        <p role="status" className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
          {t('Oversized artwork was scaled proportionally to fit the sheet.')}
        </p>
      )}
      <div className="grid min-h-[20rem] place-items-center bg-muted/40 p-4 sm:min-h-[24rem] sm:p-8">
        {layout ? (
          <div
            aria-label={t('Montage sheet')}
            className="relative overflow-hidden bg-white shadow-lg"
            style={{
              width: `min(100%, calc(${layout.width / height} * clamp(200px, 100vh - 360px, 58vh)))`,
              aspectRatio: layout.width + ' / ' + height
            }}
          >
            {layout.cardSlots?.slice(placements.length).map((slot, index) => (
              <div
                key={index}
                aria-hidden="true"
                className="absolute border border-dashed border-slate-300"
                style={slotStyle(slot, layout.width, height)}
              />
            ))}
            {placements.map((placement, index) => {
              const item = byId.get(placement.itemId)!
              const [artworkWidth, artworkHeight] = getArtworkSize(placement)
              return (
                <div
                  key={index}
                  className="absolute"
                  style={slotStyle(placement, layout.width, height)}
                  data-montage-placement={item.id}
                >
                  <img
                    src={item.preview}
                    alt={item.name}
                    draggable={false}
                    className="absolute left-1/2 top-1/2 max-w-none"
                    style={{
                      width: (artworkWidth / placement.width) * 100 + '%',
                      height: (artworkHeight / placement.height) * 100 + '%',
                      transform: 'translate(-50%, -50%) rotate(' + placement.rotation + 'deg)'
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className={
                      'pointer-events-none absolute inset-0 ' +
                      (item.contour
                        ? 'border border-[#d60080]'
                        : item.id === selectedId
                          ? 'border border-dashed border-sky-600'
                          : '')
                    }
                  />
                </div>
              )
            })}
            {!placements.length && !items.length && !layout.cardSlots && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-slate-600">
                <Files className="size-6" aria-hidden="true" />
                <span>{t('Add artwork to preview the sheet.')}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Adjust the settings to preview the sheet.')}
          </p>
        )}
      </div>
    </section>
  )
}
