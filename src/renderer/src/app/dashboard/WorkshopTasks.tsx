import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  Contact,
  FolderSync,
  Monitor,
  Network,
  Plus,
  RefreshCw,
  Scissors,
  Settings2,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLanguage } from '@/i18n/useLanguage'
import { useWorkshop } from '@/jobs/WorkshopProvider'
import { folderIssue } from '@/jobs/BookFolderControls'
import { statusLabel } from '@/jobs/jobWorkflow'
import {
  groupLabels,
  localTasks,
  taskGroup,
  taskLabels,
  taskPriority,
  workshopRows,
  type TaskGroup,
  type TaskRow
} from '@/jobs/workshopTasks'
import type { PrinterJob } from '@/jobs/jobTypes'
import { TaskEditor, Payment, RateSettings } from './TaskEditor'
import { TaskSharing, SharingWarning } from './TaskSharing'
import './workshop.css'

const groups = ['books', 'cutter', 'card'] as const
const icons = { books: BookOpen, cutter: Scissors, card: Contact }
type Filter = TaskGroup | 'all'
type Panel = 'list' | 'sharing' | 'pricing' | 'new' | TaskRow

function Priority({ task, today }: { task: TaskRow; today: string }) {
  const { t, language } = useLanguage()
  const priority = taskPriority(task.deadline, today)
  const date = task.deadline && new Date(task.deadline + 'T12:00:00')
  const formatted =
    date && Number.isFinite(date.getTime())
      ? date.toLocaleDateString(language, { day: 'numeric', month: 'short' })
      : task.deadline
  return (
    <span className="task-priority" data-due={priority} title={task.deadline}>
      {priority === 'Choose date' ? formatted : t(priority)}
    </span>
  )
}

function Scope({ onSetup }: { onSetup: () => void }) {
  const { t } = useLanguage()
  const { all, setAll, folder, peers, sync } = useWorkshop()
  return (
    <div className="task-switch" role="group" aria-label={t('Task source')}>
      <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
        <Monitor />
        {t('This PC')}
      </button>
      <button
        type="button"
        aria-pressed={all}
        onClick={() => {
          if (!folder) return onSetup()
          setAll(true)
          sync('sync')
        }}
      >
        <Network />
        {t('All PCs')}
        {folder && ` (${peers.length + 1})`}
      </button>
    </div>
  )
}

function rowKey(row: TaskRow): string {
  return (row.pc?.id ?? 'local') + '/' + row.id
}

export function WorkshopTasks({
  jobs,
  today,
  onSave,
  onOpenJob,
  onOpenBook
}: {
  jobs: PrinterJob[]
  today: string
  onSave: (job: PrinterJob) => void
  onOpenJob: (id: string) => void
  onOpenBook: (job: PrinterJob) => void
}): JSX.Element {
  const { t, language } = useLanguage()
  const shop = useWorkshop()
  const dialog = useRef<HTMLDialogElement>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [filter, setFilter] = useState<Filter>('books')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const rows = useMemo(
    () => workshopRows(localTasks(jobs), shop.all ? shop.peers : []),
    [jobs, shop.all, shop.peers]
  )
  const byGroup = {
    books: rows.filter((row) => taskGroup(row) === 'books'),
    cutter: rows.filter((row) => row.tool === 'cutter'),
    card: rows.filter((row) => row.tool === 'card'),
    all: rows
  }
  const books = byGroup.books
  const pendingFolders = jobs.filter(
    (job) => job.bookFolder?.renameTo && job.status !== 'delivered' && job.status !== 'canceled'
  )
  const pendingIds = new Set(pendingFolders.map((item) => item.id))
  const instructions = (row: TaskRow) =>
    [
      !row.pc && pendingIds.has(row.id) ? t('Folder rename pending') : '',
      row.backInstruction === 'back'
        ? t('Back cover artwork')
        : row.backInstruction === 'resume'
          ? t('Résumé on back')
          : '',
      row.notes
    ]
      .filter(Boolean)
      .join(' · ')
  const copies = books.reduce((sum, row) => sum + row.quantity, 0)
  const search = query.trim().toLowerCase()
  const visible = !search
    ? byGroup[filter]
    : byGroup[filter].filter((row) =>
        [
          row.customerName,
          row.phoneNumber,
          row.notes,
          row.jobTitle,
          row.pc?.name ?? shop.name,
          t(taskLabels[row.tool])
        ]
          .join(' ')
          .toLowerCase()
          .includes(search)
      )
  const selected = typeof panel === 'object' ? panel : null
  const editing = panel === 'new' || !!selected
  const show = (next: Panel, group: Filter = filter) => {
    setNotice('')
    setQuery('')
    setFilter(group)
    setPanel(next)
  }
  const open = panel !== null
  useEffect(() => {
    if (!open) return
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [open])
  useEffect(() => {
    if (panel) {
      const node = dialog.current!
      node.scrollTop = 0
      node.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    }
  }, [panel])

  const add = (
    <Button size="sm" type="button" onClick={() => show('new', panel ? filter : 'books')}>
      <Plus />
      {t('New task')}
    </Button>
  )
  const scope = <Scope onSetup={() => show('sharing')} />
  const rates = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t('Book prices')}
      title={t('Book prices')}
      onClick={() => show('pricing')}
    >
      <Settings2 />
    </Button>
  )
  const settings = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t('Share tasks')}
      title={t('Share tasks')}
      onClick={() => show('sharing')}
    >
      <FolderSync />
    </Button>
  )
  const close = () => setPanel(null)
  return (
    <section
      className="dashboard-panel dashboard-tasks ui-glass-surface"
      aria-labelledby="task-heading"
    >
      <div className="dashboard-heading">
        <h2 id="task-heading">{t('Workshop tasks')}</h2>
        <div className="flex flex-wrap items-center gap-1">
          {scope}
          {settings}
          {rates}
          {add}
        </div>
      </div>
      <SharingWarning />
      {pendingFolders.length > 0 && (
        <button
          className="mt-2 w-full rounded-lg border border-warning/50 bg-warning/10 p-2 text-start text-xs"
          type="button"
          onClick={() => show(localTasks(pendingFolders)[0] ?? 'list', 'books')}
        >
          <strong>
            {t('Folder rename pending')} ({pendingFolders.length}) ·{' '}
            <bdi>{pendingFolders[0].customerName}</bdi>
          </strong>{' '}
          {t(folderIssue(pendingFolders[0].bookFolder!))}
        </button>
      )}
      <div className="task-overview">
        <div className="task-books">
          <button type="button" className="task-heading" onClick={() => show('list', 'books')}>
            <BookOpen />
            <strong>{t('Books')}</strong>
            <b>{books.length}</b>
            <span className="text-xs text-muted-foreground">
              {t('Copies')} {copies}
            </span>
            <ArrowUpRight className="ms-auto" />
          </button>
          {books.slice(0, 3).map((row) => (
            <button
              key={rowKey(row)}
              type="button"
              className="task-book-row"
              onClick={() => show(row, 'books')}
            >
              <span className="grid min-w-0">
                <strong className="truncate" dir="auto">
                  {row.customerName || row.jobTitle}
                </strong>
                <span className="truncate text-xs text-muted-foreground">
                  <bdi dir="ltr">{row.phoneNumber || '—'}</bdi>
                  {shop.all && (
                    <>
                      {' '}
                      · <bdi>{row.pc?.name || shop.name}</bdi>
                    </>
                  )}
                </span>
              </span>
              <span className="text-xs">
                {t(taskLabels[row.tool])} <bdi dir="ltr">× {row.quantity}</bdi>
              </span>
              <Payment total={row.total} paid={row.paid} />
              <Priority task={row} today={today} />
              {instructions(row) && (
                <span className="col-span-full truncate text-xs text-muted-foreground" dir="auto">
                  {instructions(row)}
                </span>
              )}
            </button>
          ))}
          {!books.length && (
            <p className="px-3 py-2 text-[13px] text-muted-foreground">
              {t('Add a book here or save a hardcover project to track it.')}
            </p>
          )}
        </div>
        {(['cutter', 'card'] as const).map((group) => {
          const Icon = icons[group]
          const first = byGroup[group][0]
          return (
            <button
              key={group}
              type="button"
              className="task-small"
              onClick={() => show('list', group)}
            >
              <span className="task-heading">
                <Icon />
                <strong>{t(groupLabels[group])}</strong>
                <b>{byGroup[group].length}</b>
                <ArrowUpRight className="ms-auto" />
              </span>
              {first && (
                <span className="flex min-w-0 flex-wrap items-center gap-1 px-3 pb-2 text-xs">
                  <span className="min-w-0 flex-1 truncate" dir="auto">
                    {first.customerName || first.jobTitle}
                  </span>
                  <Priority task={first} today={today} />
                </span>
              )}
            </button>
          )
        })}
      </div>
      <button
        className="mt-3 flex w-full items-center justify-between gap-2 rounded-md text-start text-[13px] font-semibold text-primary"
        type="button"
        onClick={() => show('list', 'all')}
      >
        <span>
          {t('View all tasks')} ({rows.length})
        </span>
        <ArrowUpRight className="size-4" />
      </button>

      {open && (
        <dialog
          ref={dialog}
          aria-labelledby="task-window-heading"
          className="task-window m-auto rounded-2xl border bg-card text-foreground shadow-xl backdrop:bg-slate-950/50"
          data-compact={panel !== 'list'}
          onCancel={(event) => {
            event.preventDefault()
            if (editing) show('list')
            else close()
          }}
        >
          <header className="dashboard-heading border-b p-5">
            <h2 id="task-window-heading" tabIndex={-1} data-initial-focus className="outline-none">
              {t(
                panel === 'sharing'
                  ? 'Share tasks'
                  : panel === 'pricing'
                    ? 'Book prices'
                    : panel === 'new'
                      ? 'New task'
                      : selected
                        ? 'Task details'
                        : 'Workshop tasks'
              )}
            </h2>
            {panel === 'list' && (
              <div className="flex flex-wrap items-center gap-1">
                {scope}
                {settings}
                {rates}
                {shop.folder && (
                  <Button
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                    disabled={shop.busy}
                    aria-label={t('Refresh')}
                    title={t('Refresh')}
                    onClick={() => shop.sync('sync')}
                  >
                    <RefreshCw />
                  </Button>
                )}
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('Close')}
              onClick={close}
            >
              <X />
            </Button>
          </header>
          {panel === 'sharing' ? (
            <TaskSharing onBack={() => show('list')} />
          ) : panel === 'pricing' ? (
            <RateSettings onBack={() => show('list')} />
          ) : editing ? (
            <TaskEditor
              key={selected ? rowKey(selected) : 'new'}
              row={selected}
              today={today}
              job={
                selected && !selected.pc ? jobs.find((job) => job.id === selected.id) : undefined
              }
              group={selected ? taskGroup(selected) : filter === 'all' ? 'books' : filter}
              onBack={() => show('list')}
              onOpenJob={onOpenJob}
              allowCover
              onSave={(job, group, openCover) => {
                onSave(job)
                if (openCover) {
                  close()
                  shop.selectBook(job.localProjectPath ? '' : job.id)
                  onOpenBook(job)
                  return
                }
                show('list', group)
                setNotice(
                  job.status === 'delivered' || job.status === 'canceled'
                    ? 'Task closed'
                    : 'Task saved'
                )
              }}
            />
          ) : (
            <div className="grid min-w-0 gap-4 p-5">
              <SharingWarning />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="task-switch flex-wrap" role="group" aria-label={t('Task category')}>
                  {(['all', ...groups] as const).map((key) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={filter === key}
                      onClick={() => show('list', key)}
                    >
                      {t(key === 'all' ? 'All' : groupLabels[key])} <b>{byGroup[key].length}</b>
                    </button>
                  ))}
                </div>
                {add}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted-foreground">
                <Input
                  className="max-w-xs"
                  type="search"
                  aria-label={t('Search jobs')}
                  placeholder={t('Search jobs')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {filter === 'books' && (
                  <span>
                    {t('Copies')} <b>{copies}</b>
                  </span>
                )}
                <span role="status" className="ms-auto text-primary">
                  {t(notice)}
                </span>
              </div>
              <div className="task-list">
                {visible.length > 0 && (
                  <div className="task-list-row task-columns" data-all={shop.all}>
                    <span>{t('Priority')}</span>
                    <span>
                      {t('Customer')} · {t('Phone')}
                    </span>
                    <span>
                      {t('Job type')} · {t('Quantity')}
                    </span>
                    <span>
                      {t('Job title')} · {t('Notes')}
                    </span>
                    <span>{t('Total')}</span>
                    {shop.all && <span>{t('Computer')}</span>}
                  </div>
                )}
                {visible.map((row) => (
                  <button
                    key={rowKey(row)}
                    type="button"
                    className="task-list-row"
                    data-all={shop.all}
                    onClick={() => show(row)}
                  >
                    <span className="grid justify-items-start gap-1">
                      <Priority task={row} today={today} />
                      {row.deadline && (
                        <time className="text-xs text-muted-foreground" dateTime={row.deadline}>
                          {row.deadline}
                        </time>
                      )}
                    </span>
                    <span className="grid gap-1">
                      <strong dir="auto">{row.customerName || row.jobTitle}</strong>
                      <bdi className="text-xs tabular-nums text-muted-foreground" dir="ltr">
                        {row.phoneNumber || '—'}
                      </bdi>
                    </span>
                    <span className="grid gap-1">
                      <strong>
                        {t(taskLabels[row.tool])} <bdi dir="ltr">× {row.quantity}</bdi>
                      </strong>
                      <span className="text-xs text-muted-foreground">
                        {t(statusLabel(row.status))}
                      </span>
                    </span>
                    <span className="grid gap-1">
                      {row.customerName && <span dir="auto">{row.jobTitle}</span>}
                      <span
                        className="whitespace-pre-line text-xs text-muted-foreground"
                        dir="auto"
                      >
                        {instructions(row)}
                      </span>
                    </span>
                    <Payment total={row.total} paid={row.paid} />
                    {shop.all && (
                      <span className="grid gap-1 text-xs">
                        <bdi>{row.pc?.name || shop.name}</bdi>
                        {row.pc && (
                          <time className="text-muted-foreground">
                            {new Date(row.pc.updatedAt).toLocaleString(language, {
                              dateStyle: 'short',
                              timeStyle: 'short'
                            })}
                          </time>
                        )}
                      </span>
                    )}
                  </button>
                ))}
                {!visible.length && (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {t(query.trim() ? 'No matching tasks' : 'No open tasks')}
                  </p>
                )}
              </div>
            </div>
          )}
        </dialog>
      )}
    </section>
  )
}
