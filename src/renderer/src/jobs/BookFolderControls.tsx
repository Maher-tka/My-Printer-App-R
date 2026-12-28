import { useState } from 'react'
import { FilePlus2, FolderOpen, FolderSearch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import type { BookFolder } from '../../../shared/book-folder'

export function folderIssue(folder: BookFolder) {
  switch (folder.problem) {
    case 'occupied':
      return 'This name already exists. Both folders were kept. Change the details or keep the original name.'
    case 'unavailable':
      return 'Original folder unavailable. Choose it again to retry.'
    default:
      return 'Rename pending. Close any open files. The app retries every 15 seconds.'
  }
}

export function BookFolderControls({
  folder,
  onChoose,
  name,
  rename,
  onRename,
  onBusy
}: {
  folder?: BookFolder
  onChoose: (folder: BookFolder) => void
  name: string
  rename: boolean
  onRename: (value: boolean) => void
  onBusy: (value: boolean) => void
}) {
  const { t } = useLanguage()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const api = window.printerApp?.bookFolders
  if (!api) return null
  async function run(kind: 'choose' | 'open' | 'add') {
    if (!api || busy) return
    setBusy(true)
    onBusy(true)
    setMessage('')
    try {
      if (kind === 'choose') {
        const picked = await api.choose()
        if (picked) {
          onChoose(picked)
          onRename(true)
        }
      } else if (folder && kind === 'open') {
        if (!(await api.open(folder))) setMessage(t('Could not open the folder.'))
      } else if (folder) {
        const result = await api.addFiles(folder)
        if (result)
          setMessage(
            t('Files copied') + ' ' + result.added + ' · ' + t('Skipped') + ' ' + result.skipped
          )
      }
    } catch {
      setMessage(t('Could not access this folder. Choose a customer folder again.'))
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }
  return (
    <div className="grid gap-2 rounded-xl border p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run('choose')}
        >
          <FolderSearch />
          {t(folder ? 'Change folder' : 'Choose book folder')}
        </Button>
        {folder && (
          <>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              disabled={busy}
              aria-label={t('Open folder')}
              title={t('Open folder')}
              onClick={() => void run('open')}
            >
              <FolderOpen />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run('add')}
            >
              <FilePlus2 />
              {t('Add files')}
            </Button>
          </>
        )}
      </div>
      {folder && (
        <>
          <bdi className="break-all text-muted-foreground" dir="ltr">
            {folder.path}
          </bdi>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={rename}
              onChange={(event) => onRename(event.target.checked)}
            />
            {t('Rename folder after saving')}
          </label>
          {rename && name && (
            <bdi className="font-semibold" dir="auto">
              {name}
            </bdi>
          )}
          {rename && folder.renameTo && <p role="status">{t(folderIssue(folder))}</p>}
          <p className="text-muted-foreground">
            {t('Add files copies them immediately. Existing files are kept.')}
          </p>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}
