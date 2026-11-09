import { useEffect, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import {
  compatiblePresetPrinters,
  type DriverPresetSource,
  type DriverPresetTransferApi,
  type DriverPresetTransferOutcome,
  type DriverPresetTransferReview
} from '../../../shared/driver-preset-transfer'

const outcomeLabels: Record<DriverPresetTransferOutcome['reason'], string> = {
  imported: 'Imported',
  driverMismatch: 'The matching printer driver is unavailable.',
  duplicate: 'A preset with this name already exists on this printer.',
  settingsChanged: 'The destination driver could not keep these settings.',
  unavailable: 'The driver settings could not be read or saved.'
}

export function DriverPresetTransfer({
  api,
  disabled,
  onBusyChange,
  onImported
}: {
  api: DriverPresetTransferApi
  disabled: boolean
  onBusyChange: (busy: boolean) => void
  onImported: () => Promise<void>
}): JSX.Element {
  const { t } = useLanguage()
  const [source, setSource] = useState<DriverPresetSource>('app-r')
  const [review, setReview] = useState<DriverPresetTransferReview | null>(null)
  const [targets, setTargets] = useState<Record<string, string>>({})
  const [outcomes, setOutcomes] = useState<DriverPresetTransferOutcome[]>([])
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const errorSummary = useRef<HTMLParagraphElement>(null)
  const groups = review
    ? Array.from(new Map(review.presets.map((preset) => [preset.printer, preset.driver])))
    : []
  const mappings = groups.flatMap(([printer]) => {
    const target = targets[printer]
    return target ? [{ source: printer, target }] : []
  })
  const selected = review?.presets.filter((preset) => targets[preset.printer]).length ?? 0

  useEffect(() => {
    if (review) reviewHeading.current?.focus()
  }, [review])
  useEffect(() => {
    if (error) errorSummary.current?.focus()
  }, [error])

  async function perform(action: () => Promise<void>): Promise<void> {
    if (disabled || busy) return
    setBusy(true)
    onBusyChange(true)
    setError('')
    setStatus('')
    setOutcomes([])
    try {
      await action()
    } catch (failure) {
      const message =
        failure instanceof Error
          ? failure.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
          : ''
      setError(
        !message || message.startsWith('Command failed')
          ? 'The printer preset transfer could not finish.'
          : message
      )
    } finally {
      setBusy(false)
      onBusyChange(false)
    }
  }

  return (
    <section
      className="space-y-3 rounded-[var(--ui-radius-md)] border bg-secondary/20 p-4"
      aria-label={t('Move presets to another PC')}
      aria-busy={busy}
    >
      <div className="space-y-1">
        <h4 className="font-medium">{t('Move presets to another PC')}</h4>
        <p className="text-sm text-muted-foreground">
          {t(
            'Export a preset file here, then import it on the PC with the matching Windows printer driver.'
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 grow gap-1 text-sm sm:grow-0">
          <span>{t('Export presets from')}</span>
          <select
            className="min-h-11 min-w-0 rounded-md border bg-background px-3"
            value={source}
            onChange={(event) => setSource(event.currentTarget.value as DriverPresetSource)}
            disabled={disabled}
          >
            <option value="app-r">My Printer App-R</option>
            <option value="legacy">{t('Original My Printer App')}</option>
          </select>
        </label>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={disabled}
          onClick={() =>
            void perform(async () => {
              const result = await api.exportFile(source)
              if (!result) return
              setStatus(
                result.saved
                  ? `${result.saved} ${t(result.saved === 1 ? 'preset exported' : 'presets exported')}`
                  : t('No presets could be exported.')
              )
              setOutcomes(result.skipped)
            })
          }
        >
          <Download aria-hidden="true" />
          {t('Export presets')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={disabled}
          onClick={() =>
            void perform(async () => {
              setReview(null)
              const next = await api.reviewFile()
              if (!next) return
              setTargets(
                Object.fromEntries(
                  next.presets.map(({ printer, driver }) => {
                    const compatible = compatiblePresetPrinters(driver, next.printers)
                    return [
                      printer,
                      compatible.includes(printer)
                        ? printer
                        : compatible.length === 1
                          ? compatible[0]
                          : ''
                    ]
                  })
                )
              )
              setReview(next)
            })
          }
        >
          <Upload aria-hidden="true" />
          {t('Import presets')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'Driver-only options may need to be set again. Check stock, tray and finishing before printing.'
        )}
      </p>
      {error && (
        <p
          ref={errorSummary}
          tabIndex={-1}
          role="alert"
          className="break-words text-sm text-destructive"
        >
          {t(error)}
        </p>
      )}
      {busy && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('Working on preset transfer…')}
        </p>
      )}
      {status && (
        <p role="status" className="text-sm">
          {status}
        </p>
      )}
      {outcomes.length > 0 && (
        <ul className="max-h-48 space-y-1 overflow-auto text-sm">
          {outcomes.map(({ name, printer, reason }, index) => (
            <li key={index} className="break-words">
              <bdi className="font-medium">{name}</bdi> · <bdi>{printer}</bdi> ·{' '}
              {t(outcomeLabels[reason])}
            </li>
          ))}
        </ul>
      )}
      {review && (
        <div className="space-y-3 border-t pt-3">
          <h5 ref={reviewHeading} tabIndex={-1} className="font-medium">
            {t('Review printer preset import')}
          </h5>
          <p className="text-sm text-muted-foreground">
            {t(
              'Choose the installed printer for each source queue. Existing presets with the same name are kept.'
            )}
          </p>
          {groups.map(([printer, driver]) => {
            const compatible = compatiblePresetPrinters(driver, review.printers)
            const presets = review.presets.filter((preset) => preset.printer === printer)
            return (
              <div key={printer} className="space-y-2 rounded-md border bg-background p-3">
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">
                    <bdi className="break-words">{printer}</bdi> · {t('Destination printer')}
                  </span>
                  <select
                    className="min-h-11 min-w-0 rounded-md border bg-background px-3"
                    disabled={disabled || !compatible.length}
                    value={targets[printer]}
                    onChange={(event) =>
                      setTargets({ ...targets, [printer]: event.currentTarget.value })
                    }
                  >
                    <option value="">{t('Skip this printer')}</option>
                    {compatible.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {!compatible.length && (
                  <p className="break-words text-sm text-destructive">
                    {t('Install the matching printer driver to import these presets.')}{' '}
                    <bdi>{driver}</bdi>
                  </p>
                )}
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">
                    {presets.length}{' '}
                    {t(presets.length === 1 ? 'preset in this file' : 'presets in this file')}
                  </summary>
                  <ul className="mt-2 space-y-1">
                    {presets.map(({ id, name, summary }) => (
                      <li key={id} className="break-words">
                        <bdi className="font-medium">{name}</bdi> · <bdi>{summary.paper}</bdi> ·{' '}
                        {t(summary.color ? 'Color' : 'Black & white')}
                        {summary.tray && (
                          <>
                            {' '}
                            · <bdi>{summary.tray}</bdi>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            )
          })}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              className="min-h-11"
              disabled={disabled || !selected}
              onClick={() =>
                void perform(async () => {
                  const results = await api.importPresets(review.id, mappings)
                  setReview(null)
                  setOutcomes(results)
                  const imported = results.filter(({ reason }) => reason === 'imported').length
                  setStatus(
                    `${imported} ${t(imported === 1 ? 'preset imported' : 'presets imported')}`
                  )
                  if (imported) await onImported()
                })
              }
            >
              {t('Import selected presets')} ({selected})
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              disabled={disabled}
              onClick={() => setReview(null)}
            >
              {t('Cancel')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
