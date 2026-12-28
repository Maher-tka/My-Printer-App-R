import { AlertTriangle, FolderOpen } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import type { PrinterJob } from '@/jobs/jobTypes'

export function BookTaskReminder({
  jobs,
  task,
  canChoose,
  onChoose,
  backReady,
  onAddBack,
  busy
}: {
  jobs: PrinterJob[]
  task?: PrinterJob
  canChoose: boolean
  onChoose: (job?: PrinterJob) => void
  backReady: boolean
  onAddBack: (file: File) => void
  busy: boolean
}) {
  const { t } = useLanguage()
  const [error, setError] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const options = jobs.filter(
    (item) =>
      item.tool === 'hardcover' &&
      !item.localProjectPath &&
      item.status !== 'delivered' &&
      item.status !== 'canceled'
  )
  const choose = canChoose && options.length > 0
  if (!task && !choose) return null
  const instruction = task?.backInstruction
  const needsBack = instruction === 'back' || instruction === 'resume'
  const missing = needsBack && !backReady
  return (
    <div
      className={`flex shrink-0 flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[13px] ${missing ? 'border-warning/60 bg-warning/10' : 'bg-card/60'}`}
    >
      {choose ? (
        <select
          className="h-8 max-w-64 rounded-lg border bg-background px-2"
          aria-label={t('Book task')}
          value={task?.id ?? ''}
          onChange={(event) => {
            setError(false)
            onChoose(options.find((item) => item.id === event.target.value))
          }}
        >
          <option value="">{t('Link a book task')}</option>
          {options.map((item) => (
            <option key={item.id} value={item.id}>
              {item.customerName || item.jobTitle} · {item.phoneNumber} × {item.quote.quantity}
            </option>
          ))}
        </select>
      ) : (
        <bdi>{task?.customerName || task?.jobTitle}</bdi>
      )}
      {task?.bookFolder && (
        <Button
          size="icon-sm"
          variant="outline"
          type="button"
          title={t('Open folder')}
          aria-label={t('Open folder')}
          onClick={async () => {
            try {
              setError(!(await window.printerApp?.bookFolders?.open(task.bookFolder!)))
            } catch {
              setError(true)
            }
          }}
        >
          <FolderOpen />
        </Button>
      )}
      {error && <span role="alert">{t('Could not open the folder.')}</span>}
      {needsBack && (
        <strong className="inline-flex items-center gap-2" role="status">
          {missing && <AlertTriangle className="size-4" />}
          {t(instruction === 'resume' ? 'Résumé on back' : 'Back cover artwork')} ·{' '}
          {t(missing ? 'Back cover missing' : 'Check the back preview')}
        </strong>
      )}
      {task?.notes && (
        <span
          className="max-h-16 min-w-40 flex-1 overflow-y-auto whitespace-pre-line break-words"
          dir="auto"
        >
          {task.notes}
        </span>
      )}
      {missing && (
        <>
          <input
            hidden
            ref={picker}
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) onAddBack(file)
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ms-auto"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            {t('Add back cover')}
          </Button>
        </>
      )}
    </div>
  )
}
