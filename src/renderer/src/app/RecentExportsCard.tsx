import { useLanguage } from '@/i18n/useLanguage'
import { ArrowDownToLine, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ExportHistoryEntry } from '../../../shared/release-types'

const statuses = { success: 'Exported', failed: 'Failed', canceled: 'Canceled' }

export function RecentExportsCard(): JSX.Element {
  const { t, language } = useLanguage()
  const [openError, setOpenError] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const open = async (entry: ExportHistoryEntry): Promise<void> => {
    if (!entry.filePath || opening) return
    setOpening(entry.id)
    setOpenError(null)
    try {
      const message = await window.printerApp?.runtime.openPath(entry.filePath)
      if (message || message === undefined) setOpenError(message || 'Could not open this export.')
    } catch {
      setOpenError('Could not open this export.')
    } finally {
      setOpening(null)
    }
  }
  const [exports, setExports] = useState<ExportHistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      try {
        const items = await window.printerApp?.runtime.listExports()
        if (active) setExports((items ?? []).slice(0, 5))
      } catch {
        if (active) setError('Could not load export history. Open all exports to try again.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  if (loading)
    return (
      <p role="status" className="py-6 text-center">
        {t('Loading exports…')}
      </p>
    )
  if (error)
    return (
      <p role="alert" className="dashboard-error">
        {t(error)}
      </p>
    )
  if (!exports.length)
    return (
      <div className="dashboard-empty">
        <ArrowDownToLine aria-hidden="true" />
        <h3>{t('No exports yet')}</h3>
        <p>{t('Your exported files will gather here, ready for their next step.')}</p>
      </div>
    )
  return (
    <>
      {openError && (
        <p role="alert" className="dashboard-error">
          {t(openError)}
        </p>
      )}
      {exports.map((entry) => (
        <div key={entry.id} className="dashboard-file-row">
          <span className="dashboard-project-preview">
            <ArrowDownToLine className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block truncate" title={entry.projectName} dir="auto">
              {entry.projectName}
            </strong>
            <p className="truncate text-xs text-muted-foreground">
              {entry.exportType} ·{' '}
              {new Date(entry.timestamp).toLocaleString(language, {
                dateStyle: 'medium',
                timeStyle: 'short'
              })}
            </p>
          </div>
          <Badge variant={entry.status === 'success' ? 'success' : 'secondary'}>
            {t(statuses[entry.status])}
          </Badge>
          {entry.filePath && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={opening !== null}
              aria-busy={opening === entry.id}
              aria-label={t('Open export') + ' — ' + entry.projectName}
              title={entry.filePath}
              onClick={() => void open(entry)}
            >
              <ExternalLink aria-hidden="true" />
            </Button>
          )}
        </div>
      ))}
    </>
  )
}
