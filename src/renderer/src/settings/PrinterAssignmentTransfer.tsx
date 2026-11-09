import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@/components/ui/alert-dialog'
import { useLanguage } from '@/i18n/useLanguage'
import {
  getPortableSourcePrinters,
  planPrinterTransfer,
  type PortableSettings
} from '../../../shared/portable-settings'
import type {
  PrinterPreferencesApi,
  PrinterSettingsSnapshot
} from '../../../shared/printer-preferences'

export function PrinterAssignmentTransfer({
  settings,
  api,
  disabled,
  onBusyChange
}: {
  settings: PortableSettings
  api: PrinterPreferencesApi
  disabled: boolean
  onBusyChange: (busy: boolean) => void
}): JSX.Element {
  const { t } = useLanguage()
  const [snapshot, setSnapshot] = useState<PrinterSettingsSnapshot | null>(null)
  const [mappings, setMappings] = useState<Record<string, string | null>>({})
  const [linkPresets, setLinkPresets] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const names = useMemo(() => getPortableSourcePrinters(settings), [settings])
  const { plan, planError } = useMemo(() => {
    try {
      return {
        plan: snapshot ? planPrinterTransfer(settings, snapshot, mappings, linkPresets) : null,
        planError: ''
      }
    } catch {
      return {
        plan: null,
        planError: 'These choices could not be combined with the current printer settings.'
      }
    }
  }, [settings, snapshot, mappings, linkPresets])

  async function refresh(): Promise<void> {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const next = await api.get()
      const installed = new Set(next.devices.map(({ name }) => name))
      setMappings((current) =>
        Object.fromEntries(
          names.map((name) => {
            const value = Object.prototype.hasOwnProperty.call(current, name) ? current[name] : name
            return [name, value && installed.has(value) ? value : null]
          })
        )
      )
      setSnapshot(next)
      if (!next.devices.length) setStatus('No installed printers were found.')
    } catch {
      setError('Could not read the installed printers. Try refreshing the list.')
    } finally {
      setBusy(false)
    }
  }

  async function apply(): Promise<void> {
    if (!snapshot || !plan || !api.applyTransfer || busy || disabled) return
    setBusy(true)
    onBusyChange(true)
    setError('')
    setStatus('')
    try {
      const saved = await api.applyTransfer({
        settingsJson: JSON.stringify(settings),
        mappings,
        linkPresets,
        expected: snapshot.preferences,
        proposed: plan.preferences
      })
      setSnapshot(saved)
      setStatus('Printer transfer applied in App-R.')
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
          : 'Could not apply the printer transfer.'
      )
    } finally {
      setBusy(false)
      onBusyChange(false)
    }
  }

  return (
    <section
      className="space-y-3 border-t pt-3 text-foreground"
      aria-label={t('Transfer printer assignments')}
      aria-busy={busy}
    >
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void refresh()}
        disabled={disabled || busy}
      >
        {t(
          busy && !snapshot
            ? 'Reading installed printers…'
            : snapshot
              ? 'Refresh installed printers'
              : 'Find installed printers'
        )}
      </Button>
      {status && <p role="status">{t(status)}</p>}
      {error && (
        <p role="alert" className="break-words text-destructive">
          {t(error)}
        </p>
      )}
      {planError && (
        <p role="alert" className="break-words text-destructive">
          {t(planError)}
        </p>
      )}
      {snapshot && snapshot.devices.length > 0 && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {names.map((name) => (
              <label key={name} className="grid min-w-0 gap-1 text-sm">
                <bdi className="break-words font-medium">{name}</bdi>
                <select
                  className="min-w-0 rounded-md border bg-background px-2 py-1.5"
                  value={mappings[name] ?? ''}
                  disabled={disabled || busy}
                  onChange={(event) => {
                    const value = event.currentTarget.value
                    setMappings((current) => ({ ...current, [name]: value || null }))
                    setStatus('')
                  }}
                >
                  <option value="">{t('Skip this printer')}</option>
                  {snapshot.devices.map(({ name: target }) => (
                    <option key={target} value={target}>
                      {target}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {settings.presets.length > 0 && (
            <label className="flex items-start gap-2">
              <input
                className="mt-1"
                type="checkbox"
                checked={linkPresets}
                disabled={disabled || busy}
                onChange={(event) => {
                  setLinkPresets(event.currentTarget.checked)
                  setStatus('')
                }}
              />
              <span>{t('Link compatible App-R presets by name')}</span>
            </label>
          )}
          {plan && (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:max-w-sm">
              <dt>{t('Printer assignments')}</dt>
              <dd>{plan.assignments}</dd>
              <dt>{t('Linked driver presets')}</dt>
              <dd>{plan.linkedPresets}</dd>
              <dt>{t('Skipped preset assignments')}</dt>
              <dd>{plan.skippedPresets}</dd>
            </dl>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || busy || !plan || (!plan.assignments && !plan.linkedPresets)}
              >
                {t('Apply printer transfer')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader className="sm:text-start">
                <AlertDialogTitle>{t('Apply printer transfer?')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t(
                    'Save the reviewed assignments in App-R. Linked presets use driver settings already captured on this PC.'
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:space-x-0">
                <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void apply()}>
                  {t('Apply printer transfer')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </section>
  )
}
