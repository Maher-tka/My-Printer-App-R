import { useEffect, useRef, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { TaskEditor } from '@/app/dashboard/TaskEditor'
import '@/app/dashboard/workshop.css'
import { useLanguage } from '@/i18n/useLanguage'
import { localTasks } from './workshopTasks'
import { localDateKey } from './jobWorkflow'
import { readStoredJobs, upsertStoredJob } from './jobStorage'
import type { PrinterJob } from './jobTypes'
import type { BookFolder } from '../../../shared/book-folder'

const renaming = new Set<string>()

/** Only persisted local jobs can start a rename. A busy folder remains a durable, visible request. */
async function renameForJob(job: PrinterJob): Promise<void> {
  const original = job.bookFolder
  const api = window.printerApp?.bookFolders
  if (!api || !original?.renameTo || renaming.has(job.id)) return
  renaming.add(job.id)
  try {
    const result = await api.rename(original)
    const current = readStoredJobs().find((item) => item.id === job.id)
    if (!current?.bookFolder || current.bookFolder.proof !== original.proof) return
    if (
      result.problem &&
      (current.bookFolder.renameTo !== original.renameTo ||
        current.bookFolder.problem === result.problem)
    )
      return
    const pathInFolder = (path: string) =>
      path.toLowerCase().startsWith(original.path.toLowerCase() + '\\')
        ? result.path + path.slice(original.path.length)
        : path
    upsertStoredJob({
      ...current,
      bookFolder: result,
      localProjectPath: current.localProjectPath && pathInFolder(current.localProjectPath),
      exportPaths: current.exportPaths.map(pathInFolder)
    })
  } catch {
    // Leave the saved request intact. The next attempt also detects a completed rename.
  } finally {
    renaming.delete(job.id)
  }
}

export function BookIntake({
  jobs,
  saveJob
}: {
  jobs: PrinterJob[]
  saveJob: (job: PrinterJob) => void
}) {
  const { t } = useLanguage()
  const [queue, setQueue] = useState<BookFolder[]>([])
  const [saved, setSaved] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const folder = queue[0]
  const job =
    folder &&
    jobs.find(
      (item) =>
        item.status !== 'delivered' &&
        item.status !== 'canceled' &&
        (item.tool === 'hardcover' || item.tool === 'softcover') &&
        item.bookFolder?.path.toLowerCase() === folder.path.toLowerCase()
    )
  const close = () => setQueue((current) => current.slice(1))
  useEffect(
    () =>
      window.printerApp?.bookFolders?.onBook((next) => {
        setQueue((current) => [...current, next])
      }),
    []
  )
  useEffect(() => {
    if (!folder) return
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [folder])
  useEffect(() => {
    const pending = jobs.filter(
      (item) =>
        item.bookFolder?.renameTo &&
        item.status !== 'canceled' &&
        item.status !== 'delivered' &&
        (!item.bookFolder.problem || item.bookFolder.problem === 'busy')
    )
    if (!pending.length) return
    for (const item of pending) if (!item.bookFolder?.problem) void renameForJob(item)
    const timer = window.setInterval(() => {
      for (const item of pending) void renameForJob(item)
    }, 15000)
    return () => window.clearInterval(timer)
  }, [jobs])
  useEffect(() => {
    if (!saved) return
    const timer = window.setTimeout(() => setSaved(''), 5500)
    return () => window.clearTimeout(timer)
  }, [saved])
  if (!folder) {
    if (!saved) return null
    const entry = jobs.find((item) => item.id === saved)
    return (
      <div
        role="status"
        className="fixed bottom-6 start-1/2 z-50 max-w-lg -translate-x-1/2 rounded-xl border bg-card p-4 shadow-lg"
      >
        {t('Task saved')} · <bdi>{entry?.customerName}</bdi>
        {entry?.bookFolder?.renameTo && <p>{t('Folder rename pending')}</p>}
      </div>
    )
  }
  return (
    <dialog
      key={folder.proof}
      ref={dialog}
      aria-labelledby="book-intake-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="task-window dashboard-tasks m-auto rounded-2xl border bg-card text-foreground shadow-xl backdrop:bg-slate-950/50"
      data-compact="true"
    >
      <header className="flex items-center gap-3 border-b p-5">
        <FolderOpen className="size-5" />
        <h2 id="book-intake-title" className="font-semibold">
          {t(job ? 'Task details' : 'New task')} · {t('Books')}
        </h2>
      </header>
      <TaskEditor
        group="books"
        row={job ? (localTasks([job])[0] ?? null) : null}
        job={job}
        initialFolder={folder}
        today={localDateKey(new Date())}
        onSave={(next) => {
          saveJob(next)
          setSaved(next.id)
          close()
        }}
        onBack={close}
      />
    </dialog>
  )
}
