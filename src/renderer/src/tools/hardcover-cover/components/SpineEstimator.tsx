import { useEffect, useRef, useState } from 'react'
import { Check, Files } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLanguage } from '@/i18n/useLanguage'
import { countInteriorPages } from '../lib/sourcePdf'
import {
  DEFAULT_SPINE_PAPER,
  estimatedStack100Mm,
  estimateSpine,
  sourceBookPages
} from '../lib/spineEstimate'
import { formatMeasurement } from '../lib/units'
import type { CoverSetup, HardcoverPdfSource, SpinePaper } from '../types'
import { CoverPdfDropTarget } from './CoverPdfDropTarget'

export function SpineEstimator({
  setup,
  sourcePdf,
  busy,
  onChange
}: {
  setup: CoverSetup
  sourcePdf?: HardcoverPdfSource
  busy: boolean
  onChange: (patch: Partial<CoverSetup>) => void
}): JSX.Element {
  const { t } = useLanguage()
  const picker = useRef<HTMLInputElement>(null)
  const reader = useRef<AbortController | null>(null)
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)
  const sourcePages = sourceBookPages(sourcePdf)
  const pages = setup.interiorPages ?? sourcePages
  const paper = setup.spinePaper ?? DEFAULT_SPINE_PAPER
  const estimate = estimateSpine(pages ?? 0, paper)
  const matches = estimate?.widthMm === setup.spineWidthMm
  const updatePaper = (patch: Partial<SpinePaper>): void =>
    onChange({ spinePaper: { ...paper, ...patch } })

  useEffect(() => () => reader.current?.abort(), [])

  const readFiles = async (files: File[]): Promise<void> => {
    if (!files.length || reader.current || busy) return
    const controller = new AbortController()
    reader.current = controller
    setReading(true)
    setFailed(false)
    try {
      const interiorPages = await countInteriorPages(files, controller.signal)
      if (!controller.signal.aborted) onChange({ interiorPages })
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      reader.current = null
      if (!controller.signal.aborted) setReading(false)
    }
  }

  return (
    <div className="grid gap-2 text-xs leading-4 text-muted-foreground [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1 [&_label]:font-medium">
      <div className="grid grid-cols-2 items-end gap-2">
        <label>
          {t('Interior pages')}
          <Input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            placeholder="—"
            value={pages || ''}
            disabled={reading}
            aria-invalid={pages !== undefined && (!Number.isSafeInteger(pages) || pages < 1)}
            onChange={(event) => {
              setFailed(false)
              onChange({ interiorPages: Number(event.target.value) })
            }}
          />
        </label>
        <label>
          {t('Printing sides')}
          <select
            value={paper.doubleSided ? 'both' : 'one'}
            className="h-[var(--ui-control-standard)] min-w-0 rounded-[var(--ui-radius-md)] border bg-background px-2 text-[13px] text-foreground"
            onChange={(event) => updatePaper({ doubleSided: event.target.value === 'both' })}
          >
            <option value="both">{t('Double-sided')}</option>
            <option value="one">{t('Single-sided')}</option>
          </select>
        </label>
      </div>
      {sourcePages &&
        (setup.interiorPages === undefined ? (
          <p>{t('PDF total. Subtract any cover pages above.')}</p>
        ) : (
          <button
            type="button"
            className="w-fit text-start font-medium text-primary underline-offset-2 hover:underline"
            disabled={reading}
            onClick={() => {
              setFailed(false)
              onChange({ interiorPages: undefined })
            }}
          >
            {t('Use source PDF total')} ({sourcePages})
          </button>
        ))}
      {!sourcePages && (
        <p>
          {t('Enter the total from Word or multiple files, including blanks and excluding covers.')}
        </p>
      )}
      <input
        ref={picker}
        hidden
        type="file"
        multiple
        accept="application/pdf,.pdf"
        onChange={(event) => {
          void readFiles(Array.from(event.target.files ?? []))
          event.currentTarget.value = ''
        }}
      />
      <CoverPdfDropTarget
        target="interior"
        disabled={reading || busy}
        onFiles={(files) => void readFiles(files)}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full text-foreground"
          onClick={() => picker.current?.click()}
          disabled={reading || busy}
        >
          <Files />
          {t(reading ? 'Counting pages…' : 'Count interior PDFs')}
        </Button>
      </CoverPdfDropTarget>
      {failed && (
        <p role="alert" className="text-destructive">
          {t('Could not read all PDFs. The page count is unchanged.')}
        </p>
      )}
      <details className="py-1">
        <summary className="cursor-pointer rounded-sm font-medium text-foreground">
          {t('Paper and binding')} · <bdi dir="ltr">{paper.grammage} g/m²</bdi>
        </summary>
        <div className="mt-2 grid gap-2">
          <div className="grid grid-cols-2 items-end gap-2">
            <label>
              {t('Grammage')} (g/m²)
              <Input
                type="number"
                min={1}
                value={paper.grammage || ''}
                onChange={(event) => {
                  const grammage = Number(event.target.value)
                  updatePaper({ grammage, stack100Mm: estimatedStack100Mm(grammage) })
                }}
              />
            </label>
            <label>
              {t('100 sheets')} (mm)
              <Input
                type="number"
                min={0.1}
                step="any"
                value={paper.stack100Mm || ''}
                onChange={(event) => updatePaper({ stack100Mm: Number(event.target.value) })}
              />
            </label>
          </div>
          <p>
            {t('Changing grammage resets the estimate. Measure 100 sheets for better accuracy.')}
          </p>
          <label>
            {t('Binding allowance')} (mm)
            <Input
              type="number"
              min={0}
              step={0.1}
              value={paper.bindingMm}
              onChange={(event) => updatePaper({ bindingMm: Number(event.target.value) })}
            />
          </label>
          <p>{t('Allow for boards, endpapers and glue. Check against a bound sample.')}</p>
        </div>
      </details>
      {estimate ? (
        <div className="grid gap-2 rounded-lg border bg-background p-2 tabular-nums">
          <div role="status">
            <div className="flex items-center justify-between gap-2 font-medium text-foreground">
              <span>{t('Estimated spine')}</span>
              <strong className="shrink-0 text-base text-primary" dir="ltr">
                {formatMeasurement(estimate.widthMm, 'mm')}
              </strong>
            </div>
            <p>
              {t('Sheets')} {estimate.sheets} ·{' '}
              <bdi dir="ltr">
                {formatMeasurement(estimate.blockMm, 'mm')} +{' '}
                {formatMeasurement(paper.bindingMm, 'mm')}
              </bdi>
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={matches ? 'secondary' : 'default'}
            disabled={matches || reading || busy}
            onClick={() => onChange({ spineWidthMm: estimate.widthMm })}
          >
            {matches && <Check />}
            {t(matches ? 'Width matches estimate' : 'Use estimate')}
          </Button>
        </div>
      ) : (
        pages !== undefined && (
          <p role="alert" className="text-destructive">
            {t('Check the page count and paper settings.')}
          </p>
        )
      )}
    </div>
  )
}
