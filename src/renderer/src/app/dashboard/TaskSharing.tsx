import { useState } from 'react'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import { useWorkshop } from '@/jobs/WorkshopProvider'

export function SharingWarning() {
  const { problem, skipped, peers, all } = useWorkshop()
  const { t } = useLanguage()
  const stale = all && peers.some((pc) => Date.now() - Date.parse(pc.updatedAt) > 180_000)
  if (!problem && !skipped && !stale) return null
  return (
    <p className="my-2 rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs" role="status">
      {problem === 'disconnect'
        ? t('Disconnected. The old copy may remain in the shared folder.')
        : problem === 'publish'
          ? t('This PC could not share its latest changes. Retrying automatically.')
          : problem === 'offline'
            ? t('Shared folder unavailable. Totals may be incomplete or out of date.')
            : skipped
              ? t('Some task files could not be read. Totals may be incomplete.')
              : t('Some PCs have not updated recently. Check their last update under Share tasks.')}
    </p>
  )
}

export function TaskSharing({ onBack }: { onBack: () => void }) {
  const { t, language } = useLanguage()
  const { folder, name, peers, busy, sync } = useWorkshop()
  const [confirm, setConfirm] = useState(false)
  return (
    <div className="task-fields">
      <SharingWarning />
      <p>
        {t(
          'Choose the same private Windows folder on each PC. Anyone with access can read customer names, phones, notes, deadlines and payments. Artwork stays on this PC.'
        )}
      </p>
      <p>
        {t(
          'All PCs shows the last list from each computer. Edit tasks on the PC that created them. Updates run every 30 seconds.'
        )}
      </p>
      {!window.printerApp?.syncWorkshop ? (
        <p>{t('Open the desktop app to connect a shared folder.')}</p>
      ) : folder ? (
        <>
          <bdi dir="ltr" className="rounded-lg bg-secondary p-3">
            {folder}
          </bdi>
          <div className="divide-y">
            <p className="flex justify-between gap-2 py-2">
              <bdi>{name}</bdi>
              <b>{t('This PC')}</b>
            </p>
            {peers.map((pc) => (
              <div className="flex flex-wrap justify-between gap-2 py-2" key={pc.id}>
                <bdi>
                  {pc.name} · {pc.tasks.length}
                </bdi>
                <time dateTime={pc.updatedAt}>
                  {new Date(pc.updatedAt).toLocaleString(language)}
                </time>
              </div>
            ))}
          </div>
          {confirm && <p>{t('Remove this PC’s shared list and keep its local jobs?')}</p>}
          <footer>
            <Button
              type="button"
              variant={confirm ? 'destructive' : 'outline'}
              disabled={busy}
              onClick={() => {
                if (confirm) sync('disconnect')
                setConfirm(!confirm)
              }}
            >
              {t('Disconnect')}
            </Button>
            {confirm ? (
              <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
                {t('Cancel')}
              </Button>
            ) : (
              <Button type="button" variant="outline" disabled={busy} onClick={() => sync('sync')}>
                <RefreshCw />
                {t('Refresh')}
              </Button>
            )}
          </footer>
        </>
      ) : (
        <Button type="button" disabled={busy} onClick={() => sync('connect')}>
          <FolderOpen />
          {t('Choose shared folder')}
        </Button>
      )}
      <Button type="button" variant="secondary" onClick={onBack}>
        {t('Back to tasks')}
      </Button>
    </div>
  )
}
