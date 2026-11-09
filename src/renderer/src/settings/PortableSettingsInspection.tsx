import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Download, FileSearch, FolderOpen } from 'lucide-react'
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
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import { inspectPortableSettingsFile, type SettingsInspection } from './inspectPortableSettingsFile'
import { PRINTING_OPTIONS } from '../../../shared/printer-preferences'
import { getLanguage, LANGUAGES, setLanguage } from '@/i18n/language'
import { getThemePreference, setThemePreference } from '@/appearance/theme'
import {
  getPerformancePreset,
  PERFORMANCE_PRESETS,
  setPerformancePreset
} from '@/performance/performanceSettings'
import {
  PREVIOUS_PREFERENCES_KEY,
  restorePortablePreferences,
  undoPortablePreferences
} from './restorePortablePreferences'
import { exportPortablePreferences } from './exportPortablePreferences'
import { PrinterAssignmentTransfer } from './PrinterAssignmentTransfer'
import { getPortableSourcePrinters } from '../../../shared/portable-settings'

export function PortableSettingsInspection(): JSX.Element {
  const { t } = useLanguage()
  const inputRef = useRef<HTMLInputElement>(null)
  const requestRef = useRef(0)
  const [inspection, setInspection] = useState<SettingsInspection | null>(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [savedPath, setSavedPath] = useState('')
  const [hasBackup, setHasBackup] = useState(false)
  const [includePerformance, setIncludePerformance] = useState(false)
  const [includePrinterAssignments, setIncludePrinterAssignments] = useState(false)
  const [printerTransferBusy, setPrinterTransferBusy] = useState(false)
  const printerApi = window.printerApp?.isAppRPreview ? undefined : window.printerApp?.printers
  const canTransferPrinters = Boolean(printerApi?.applyTransfer)

  useEffect(() => {
    try {
      setHasBackup(window.localStorage.getItem(PREVIOUS_PREFERENCES_KEY) !== null)
    } catch {
      /* Storage may be disabled. */
    }
  }, [])

  useEffect(
    () => () => {
      requestRef.current += 1
    },
    []
  )

  async function onFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0]
    // Allow selecting the same file again after it changes.
    event.currentTarget.value = ''
    if (!file) return
    const request = ++requestRef.current
    setBusy(true)
    setInspection(null)
    setIncludePerformance(false)
    setError('')
    setMessage('')
    setSavedPath('')
    setFileName(file.name)
    try {
      const result = await inspectPortableSettingsFile(file)
      if (request === requestRef.current) setInspection(result)
    } catch (failure) {
      if (request === requestRef.current)
        setError(
          failure instanceof Error ? t(failure.message) : t('Could not read the settings file.')
        )
    } finally {
      if (request === requestRef.current) setBusy(false)
    }
  }

  function restorePreferences(): void {
    if (!inspection) return
    setError('')
    setMessage('')
    setSavedPath('')
    let result: ReturnType<typeof restorePortablePreferences>
    try {
      result = restorePortablePreferences(window.localStorage, inspection.settings, {
        includePerformance
      })
    } catch {
      setError(t('Local storage is unavailable. Preferences were not changed.'))
      return
    }
    if (!result.ok) {
      try {
        setHasBackup(window.localStorage.getItem(PREVIOUS_PREFERENCES_KEY) !== null)
      } catch {
        // Storage is unavailable, so its backup state cannot be checked.
      }
      setError(t(result.error))
      return
    }
    setHasBackup(true)
    const { language, theme, performancePreset } = inspection.settings.preferences
    setLanguage(language)
    setThemePreference(theme)
    if (includePerformance && performancePreset) setPerformancePreset(performancePreset)
    setMessage('Preferences restored. Printer settings were not changed.')
  }

  function undoPreferences(): void {
    setError('')
    setMessage('')
    setSavedPath('')
    let result: ReturnType<typeof undoPortablePreferences>
    try {
      result = undoPortablePreferences(window.localStorage)
    } catch {
      setError(t('Local storage is unavailable. Preferences were not changed.'))
      return
    }
    if (!result.ok) {
      setError(t(result.error))
      return
    }
    setLanguage(result.language)
    setThemePreference(result.theme)
    if (result.performancePreset) setPerformancePreset(result.performancePreset)
    setHasBackup(false)
    setMessage('Previous app preferences restored. Printer settings were not changed.')
  }

  async function exportPreferences(): Promise<void> {
    setError('')
    setMessage('')
    setSavedPath('')
    if (!window.printerApp?.saveFile) {
      setError(t('Desktop file saving is unavailable.'))
      return
    }
    setExportBusy(true)
    try {
      const snapshot =
        includePrinterAssignments && canTransferPrinters ? await printerApi?.get() : undefined
      const json = exportPortablePreferences(
        {
          language: getLanguage(),
          theme: getThemePreference(),
          performancePreset: getPerformancePreset()
        },
        snapshot
      )
      const result = await window.printerApp.saveFile({
        suggestedName: 'app-r-preferences.json',
        bytes: new TextEncoder().encode(json),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (result.canceled) {
        setMessage('Export canceled.')
      } else if (result.ok) {
        setMessage(
          snapshot
            ? 'App preferences and printer assignments saved.'
            : 'App preferences saved. Printer settings were not included.'
        )
        setSavedPath(result.filePath ?? '')
      } else {
        setError(result.error || t('Could not export app preferences.'))
      }
    } catch {
      setError(t('Could not export app preferences.'))
    } finally {
      setExportBusy(false)
    }
  }

  const preferences = inspection?.settings.preferences

  return (
    <div className="border-b p-4" aria-busy={busy || exportBusy || printerTransferBusy}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <FileSearch className="size-5" aria-hidden="true" />
        </div>
        <h3 className="min-w-0 flex-1 basis-44 font-semibold">{t('Transfer app preferences')}</h3>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-label={t('Choose settings file')}
          onChange={(event) => void onFileChange(event)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || exportBusy || printerTransferBusy}
          onClick={() => inputRef.current?.click()}
        >
          <FolderOpen aria-hidden="true" />
          {t('Review settings file')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || exportBusy || printerTransferBusy}
          onClick={() => void exportPreferences()}
        >
          <Download aria-hidden="true" />
          {t('Export app preferences')}
        </Button>
        {hasBackup ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || exportBusy || printerTransferBusy}
            onClick={undoPreferences}
          >
            {t('Undo last preference import')}
          </Button>
        ) : null}
      </div>
      {canTransferPrinters && (
        <label className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={includePrinterAssignments}
            disabled={busy || exportBusy || printerTransferBusy}
            onChange={(event) => setIncludePrinterAssignments(event.currentTarget.checked)}
          />
          {t('Include printer assignments in the export')}
        </label>
      )}
      {message ? (
        <p className="mt-3 text-sm" role="status">
          {t(message)}
        </p>
      ) : null}
      {busy ? (
        <p className="mt-3 text-sm" role="status">
          {t('Reading settings file…')}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 break-words text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {savedPath ? (
        <p className="mt-3 break-all text-sm" role="status">
          {t('Saved file location')}: <span className="select-all">{savedPath}</span>
        </p>
      ) : null}
      {inspection && preferences ? (
        <div className="mt-4 space-y-3 text-sm">
          <p className="break-all font-medium" role="status">
            {t('Settings file ready to review')} <bdi>{fileName}</bdi>
          </p>
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{t('Language')}</dt>
              <dd>{LANGUAGES.find(({ code }) => code === preferences.language)?.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('Appearance')}</dt>
              <dd>{t({ light: 'Light', dark: 'Dark', system: 'System' }[preferences.theme])}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('Performance mode')}</dt>
              <dd>
                {t(
                  preferences.performancePreset
                    ? PERFORMANCE_PRESETS[preferences.performancePreset].label
                    : 'Not included'
                )}
              </dd>
            </div>
          </dl>
          {inspection.printerNames.length > 0 || inspection.unresolvedAssignmentCount > 0 ? (
            <details className="border-y py-2">
              <summary className="cursor-pointer rounded font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                {t('Printer details in this file')}
              </summary>
              <div className="mt-2 space-y-2 text-muted-foreground">
                {preferences.printing.defaultPrinter && (
                  <p className="break-words">
                    {t('Default printer')} · <bdi>{preferences.printing.defaultPrinter}</bdi>
                  </p>
                )}
                {inspection.printerNames.length > 0 && (
                  <ul
                    className="max-h-40 list-inside list-disc overflow-y-auto break-words"
                    aria-label={t('Saved printers')}
                  >
                    {inspection.printerNames.map((name) => (
                      <li key={name}>
                        <bdi>{name}</bdi>
                      </li>
                    ))}
                  </ul>
                )}
                {canTransferPrinters &&
                printerApi &&
                getPortableSourcePrinters(inspection.settings).length > 0 ? (
                  <PrinterAssignmentTransfer
                    settings={inspection.settings}
                    api={printerApi}
                    disabled={busy || exportBusy}
                    onBusyChange={setPrinterTransferBusy}
                  />
                ) : (
                  <p>{t('Printer compatibility has not been checked on this PC.')}</p>
                )}
                {inspection.settings.presets.length > 0 && (
                  <p>{t('Capture driver settings again to recreate these presets.')}</p>
                )}
                {inspection.unresolvedAssignmentCount > 0 && (
                  <div>
                    <p className="font-medium text-foreground">
                      {t('Preset assignments needing review')}
                    </p>
                    <ul className="mt-1 max-h-40 list-inside list-disc overflow-y-auto break-words">
                      {inspection.unresolvedAssignments.map((assignment, index) => (
                        <li key={`${assignment.presetId}-${index}`}>
                          <bdi>{assignment.printer ?? t('Default ID preset')}</bdi>
                          {' · '}
                          {t(
                            PRINTING_OPTIONS.find((option) => option.id === assignment.option)
                              ?.label ?? assignment.option
                          )}
                          {' · '}
                          {t(
                            assignment.reason === 'missing'
                              ? 'Preset description missing'
                              : 'Preset belongs to a different printer'
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </details>
          ) : null}
          {preferences.performancePreset ? (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includePerformance}
                onChange={(event) => setIncludePerformance(event.currentTarget.checked)}
              />
              {t('Also restore performance mode from this file')}
            </label>
          ) : null}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="sm" disabled={exportBusy || printerTransferBusy}>
                {t('Restore app preferences')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader className="sm:text-start">
                <AlertDialogTitle>{t('Restore app preferences?')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t(
                    includePerformance
                      ? 'This will restore language, appearance and performance mode. Printer settings stay as they are.'
                      : 'This will restore language and appearance. Performance mode and printer settings stay as they are.'
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:space-x-0">
                <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={restorePreferences}>
                  {t('Restore app preferences')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ) : null}
    </div>
  )
}
