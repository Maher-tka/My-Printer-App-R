import { useState, type FormEvent } from 'react'
import { ArrowUpRight, ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useLanguage } from '@/i18n/useLanguage'
import { createEmptyJob, JOB_STATUS_OPTIONS, statusLabel } from '@/jobs/jobWorkflow'
import {
  groupLabels,
  nextDay,
  taskGroup,
  taskLabels,
  taskPriority,
  type TaskGroup,
  type TaskRow
} from '@/jobs/workshopTasks'
import {
  bookAmounts,
  bookQuote,
  dinars,
  paymentLabel,
  PRICE_KEY,
  readRates
} from '@/jobs/bookPricing'
import { calculateJobQuote } from '@/jobs/jobQuote'
import type { PrinterJob } from '@/jobs/jobTypes'
import type { BookPricing } from '../../../../shared/job-validation'
import {
  bookFolderName,
  type BackInstruction,
  type BookFolder
} from '../../../../shared/book-folder'
import { BookFolderControls } from '@/jobs/BookFolderControls'
import { readStoredJobs } from '@/jobs/jobStorage'

export function Payment({ total, paid }: { total: number; paid: number }) {
  const { t } = useLanguage()
  const label = paymentLabel(total, paid)
  return (
    <span className="grid justify-items-start text-xs tabular-nums">
      {total > 0 && <strong dir="ltr">{dinars(total)}</strong>}
      <span
        className={
          label === 'Paid' ? 'font-semibold text-success-foreground' : 'text-muted-foreground'
        }
      >
        {t(label)} {label === 'Deposit' && <bdi dir="ltr">{dinars(paid)}</bdi>}
      </span>
    </span>
  )
}

function Breakdown({
  pricing,
  quantity,
  total,
  paid
}: {
  pricing?: BookPricing
  quantity: number
  total: number
  paid: number
}) {
  const { t } = useLanguage()
  const amounts = pricing && bookAmounts(pricing, quantity)
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-xl bg-secondary p-3 text-[13px] tabular-nums [&_dd]:text-end">
      {pricing && amounts && (
        <>
          <dt>
            {t('Cover')}{' '}
            <bdi dir="ltr">
              {quantity} × {dinars(pricing.coverRate)}
            </bdi>
          </dt>
          <dd>
            <bdi dir="ltr">{dinars(amounts.cover)}</bdi>
          </dd>
          <dt>
            {t('Pages')}{' '}
            <bdi dir="ltr">
              {quantity} × {pricing.pages} × {dinars(pricing.pageRate)}
            </bdi>
          </dt>
          <dd>
            <bdi dir="ltr">{dinars(amounts.pages)}</bdi>
          </dd>
        </>
      )}
      <dt className="font-bold">{t('Total')}</dt>
      <dd className="font-bold">
        <bdi dir="ltr">{dinars(total)}</bdi>
      </dd>
      <dt>{t('Amount paid')}</dt>
      <dd>
        <bdi dir="ltr">{dinars(paid)}</bdi>
      </dd>
      <dt>{t('Remaining')}</dt>
      <dd className="font-semibold">
        <bdi dir="ltr">{dinars(Math.max(0, total - paid))}</bdi>
      </dd>
    </dl>
  )
}

export function RateSettings({ onBack }: { onBack: () => void }) {
  const { t } = useLanguage()
  const [rates] = useState(readRates)
  const [error, setError] = useState(false)
  return (
    <form
      className="task-fields"
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        try {
          localStorage.setItem(
            PRICE_KEY,
            JSON.stringify({
              hardcover: Number(data.get('hardcover')),
              page: Number(data.get('page'))
            })
          )
          onBack()
        } catch {
          setError(true)
        }
      }}
    >
      <p>{t('These rates apply to new books on this PC. Saved prices stay the same.')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          {t('Hardcover')} (DT)
          <Input
            name="hardcover"
            type="number"
            min={0}
            step={0.001}
            defaultValue={rates.hardcover}
            required
          />
        </label>
        <label>
          {t('Price per page')} (DT)
          <Input
            name="page"
            type="number"
            min={0}
            step={0.001}
            defaultValue={rates.page}
            required
          />
        </label>
      </div>
      {error && <p role="alert">{t('Could not save on this device.')}</p>}
      <footer>
        <Button type="button" variant="outline" onClick={onBack}>
          {t('Cancel')}
        </Button>
        <Button>{t('Save')}</Button>
      </footer>
    </form>
  )
}

export function TaskEditor({
  job,
  row,
  today,
  group,
  onSave,
  onBack,
  onOpenJob,
  initialFolder,
  allowCover
}: {
  job?: PrinterJob
  row: TaskRow | null
  today: string
  group: TaskGroup
  onSave: (job: PrinterJob, group: TaskGroup, openCover: boolean) => void
  initialFolder?: BookFolder
  allowCover?: boolean
  onBack: () => void
  onOpenJob?: (id: string) => void
}) {
  const { t } = useLanguage()
  const [rates] = useState(readRates)
  const [category, setCategory] = useState(group)
  const [name, setName] = useState(job?.customerName ?? '')
  const [phone, setPhone] = useState(job?.phoneNumber ?? '')
  const [chosen, choose] = useState(initialFolder)
  const folder = chosen ?? job?.bookFolder
  const [folderBusy, setFolderBusy] = useState(false)
  const [rename, setRename] = useState(!!initialFolder || !!job?.bookFolder?.renameTo)
  const [binding, setBinding] = useState(
    job?.tool === 'softcover' || row?.tool === 'softcover' ? 'softcover' : 'hardcover'
  )
  const [quantity, setQuantity] = useState(String(row?.quantity ?? 1))
  const [deadline, setDeadline] = useState(row?.deadline ?? '')
  const [customDate, setCustomDate] = useState(
    !!deadline && ![today, nextDay(today)].includes(deadline)
  )
  const [pages, setPages] = useState(String(row?.bookPricing?.pages ?? job?.interiorPages ?? ''))
  const [pageRate, setPageRate] = useState(String(row?.bookPricing?.pageRate ?? rates.page))
  const [coverRate, setCoverRate] = useState(
    String(row?.bookPricing?.coverRate ?? (binding === 'hardcover' ? rates.hardcover : 0))
  )
  const [paid, setPaid] = useState(String(row?.paid ?? 0))
  const [error, setError] = useState('')
  const [useRates, setUseRates] = useState(!!row?.bookPricing || !row?.total)
  const tool =
    category === 'books' ? (binding === 'softcover' ? 'softcover' : 'hardcover') : category
  const pricing =
    category === 'books' && useRates
      ? { pages: Number(pages), coverRate: Number(coverRate), pageRate: Number(pageRate) }
      : undefined
  const copies = Number(quantity)
  const target = bookFolderName(name, copies, phone)
  const quote = pricing
    ? bookQuote(pricing, copies, Number(paid))
    : job &&
        copies !== job.quote.quantity &&
        calculateJobQuote(job.quote).finalPrice === job.quote.finalPrice
      ? calculateJobQuote({ ...job.quote, quantity: copies })
      : job?.quote
  const total = quote?.finalPrice ?? 0
  const back = (
    <Button type="button" variant="outline" onClick={onBack}>
      <ChevronLeft />
      {t('Back to tasks')}
    </Button>
  )

  if (row && !job) {
    return (
      <div className="task-fields">
        {row.pc ? (
          <>
            <p className="text-muted-foreground">
              {t('Read only')} · <bdi>{row.pc.name}</bdi> ·{' '}
              {new Date(row.pc.updatedAt).toLocaleString()}
            </p>
            <h3 className="font-semibold" dir="auto">
              {row.jobTitle}
            </h3>
            <p>
              <bdi>{row.customerName}</bdi> · <bdi dir="ltr">{row.phoneNumber}</bdi>
            </p>
            <p>
              {t(taskLabels[row.tool])} × {row.quantity} · {t(statusLabel(row.status))} ·{' '}
              {row.deadline || t('Flexible')}
            </p>
            {row.backInstruction && row.backInstruction !== 'none' && (
              <p>{t(row.backInstruction === 'resume' ? 'Résumé on back' : 'Back cover artwork')}</p>
            )}
            <p className="whitespace-pre-line" dir="auto">
              {row.notes}
            </p>
            <Breakdown
              pricing={row.bookPricing}
              quantity={row.quantity}
              total={row.total}
              paid={row.paid}
            />
          </>
        ) : (
          <p>{t('This task is no longer available.')}</p>
        )}
        <footer>{back}</footer>
      </div>
    )
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const text = (key: string) => String(data.get(key) ?? '').trim()
    const customerName = text('name')
    const phoneNumber = text('phone')
    const current = job ?? createEmptyJob()
    if (folderBusy) return
    const bookFolder =
      category === 'books' && folder
        ? {
            path: folder.path,
            proof: folder.proof,
            renameTo:
              rename && target && folder.path.split(/[\\/]/).pop() !== target ? target : undefined
          }
        : undefined
    if (
      bookFolder &&
      readStoredJobs().some(
        (other) =>
          other.id !== current.id &&
          other.status !== 'delivered' &&
          other.status !== 'canceled' &&
          other.bookFolder?.path.toLowerCase() === bookFolder.path.toLowerCase()
      )
    ) {
      return setError('This folder already has an active task. Open that task to edit it.')
    }
    const jobTitle =
      text('title') || [t(taskLabels[tool]), customerName].filter(Boolean).join(' · ')
    const depositPaid = category === 'books' ? Number(paid) : current.quote.depositPaid
    if (depositPaid > total && category === 'books') return setError('Payment exceeds the total.')
    if (!Number.isSafeInteger(Math.round(total * 1000))) return setError('Check the amounts.')
    try {
      onSave(
        {
          ...current,
          tool,
          jobTitle,
          customerName,
          phoneNumber,
          deadline: deadline || undefined,
          bookFolder,
          backInstruction: category === 'books' ? (text('back') as BackInstruction) : undefined,
          notes: text('notes'),
          status: text('status') as PrinterJob['status'],
          bookPricing: pricing,
          interiorPages: pricing?.pages ?? current.interiorPages,
          quote: {
            ...(quote ?? current.quote),
            quantity: copies,
            depositPaid,
            remainingAmount: Math.max(0, Math.round((total - depositPaid) * 1000) / 1000)
          }
        },
        category,
        (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'cover'
      )
    } catch {
      setError('Could not save on this device.')
    }
  }

  return (
    <form
      className="task-fields task-edit"
      data-book={category === 'books'}
      onSubmit={save}
      onChange={() => setError('')}
    >
      {!job && !initialFolder && (
        <div className="task-switch flex-wrap" role="group" aria-label={t('Task category')}>
          {(['books', 'cutter', 'card'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
            >
              {t(groupLabels[value])}
            </button>
          ))}
        </div>
      )}
      <div className="grid content-start gap-3 sm:grid-cols-2">
        <label>
          {t('Customer name')}
          <Input
            name="name"
            dir="auto"
            maxLength={500}
            required={!job || !!(folder && rename)}
            pattern=".*\S.*"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {t('Phone number')}
          <Input
            name="phone"
            type="tel"
            dir="ltr"
            maxLength={100}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <label>
          {t('Job title')}
          <Input
            name="title"
            dir="auto"
            maxLength={500}
            placeholder={t('Optional')}
            defaultValue={job?.jobTitle}
          />
        </label>
        <label>
          {t('Status')}
          <select name="status" defaultValue={job?.status ?? 'draft'}>
            {JOB_STATUS_OPTIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </select>
        </label>
        {category === 'books' && (
          <label>
            {t('Book type')}
            <select
              value={binding}
              onChange={(e) => {
                const value = e.target.value
                setBinding(value)
                setCoverRate(
                  value === row?.tool && row.bookPricing
                    ? String(row.bookPricing.coverRate)
                    : value === 'hardcover'
                      ? String(rates.hardcover)
                      : '0'
                )
              }}
            >
              <option value="hardcover">{t('Hardcover')}</option>
              <option value="softcover">{t('Softcover')}</option>
            </select>
          </label>
        )}
        <label>
          {t(category === 'books' ? 'Copies' : 'Quantity')}
          <Input
            type="number"
            required
            min={1}
            max={Number.MAX_SAFE_INTEGER}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </label>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-medium">{t('Priority')}</legend>
        <div className="task-switch flex-wrap">
          {(['Today', 'Tomorrow', 'Flexible', 'Choose date'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              data-due={choice}
              aria-pressed={(customDate ? 'Choose date' : taskPriority(deadline, today)) === choice}
              onClick={() => {
                setCustomDate(choice === 'Choose date')
                if (choice !== 'Choose date')
                  setDeadline(
                    choice === 'Today' ? today : choice === 'Tomorrow' ? nextDay(today) : ''
                  )
              }}
            >
              {t(choice)}
            </button>
          ))}
        </div>
        {customDate && (
          <Input
            type="date"
            required
            aria-label={t('Deadline')}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        )}
      </fieldset>
      <div className="task-notes grid gap-3">
        {category === 'books' && (
          <label>
            {t('Back cover')}
            <select name="back" defaultValue={row?.backInstruction ?? 'none'}>
              <option value="none">{t('No back cover')}</option>
              <option value="back">{t('Back cover artwork')}</option>
              <option value="resume">{t('Résumé on back')}</option>
            </select>
          </label>
        )}
        <label>
          {t('Notes')}
          <Textarea name="notes" rows={2} dir="auto" defaultValue={job?.notes} maxLength={100000} />
        </label>
      </div>
      {category === 'books' && (
        <section className="task-price grid content-start gap-3">
          <h3 className="font-semibold">{t('Book prices')}</h3>
          {row && !row.bookPricing && row.total > 0 && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={useRates}
                onChange={(event) => setUseRates(event.target.checked)}
              />
              {t('Replace total with book rates')}
            </label>
          )}
          {pricing && (
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <label>
                {t('Interior pages')}
                <Input
                  type="number"
                  min={0}
                  max={Number.MAX_SAFE_INTEGER}
                  placeholder="0"
                  value={pages}
                  onChange={(e) => setPages(e.target.value)}
                />
              </label>
              <label>
                {t('Cover')} (DT)
                <Input
                  type="number"
                  min={0}
                  step={0.001}
                  required
                  value={coverRate}
                  onChange={(e) => setCoverRate(e.target.value)}
                />
              </label>
              <label>
                {t('Price per page')} (DT)
                <Input
                  type="number"
                  min={0}
                  step={0.001}
                  required
                  value={pageRate}
                  onChange={(e) => setPageRate(e.target.value)}
                />
              </label>
            </div>
          )}
          <div className="flex items-end gap-3">
            <label className="flex-1">
              {t('Amount paid')} (DT)
              <Input
                type="number"
                min={0}
                step={0.001}
                required
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={!total || Number(paid) === total}
              onClick={() => setPaid(String(total))}
            >
              {t('Paid in full')}
            </Button>
          </div>
          <Breakdown pricing={pricing} quantity={copies} total={total} paid={Number(paid)} />
          <BookFolderControls
            folder={folder}
            onChoose={choose}
            name={target}
            rename={rename}
            onRename={setRename}
            onBusy={setFolderBusy}
          />
        </section>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {t(error)}
        </p>
      )}
      <footer>
        {initialFolder ? (
          <Button type="button" variant="outline" onClick={onBack}>
            {t('Cancel')}
          </Button>
        ) : (
          back
        )}
        {job && onOpenJob && (
          <Button type="button" variant="ghost" onClick={() => onOpenJob(job.id)}>
            {t('Shop Jobs')}
            <ArrowUpRight />
          </Button>
        )}
        <Button type="submit" disabled={folderBusy} className="ms-auto">
          {t('Save task')}
        </Button>
        {allowCover && tool === 'hardcover' && (
          <Button type="submit" value="cover" disabled={folderBusy} variant="outline">
            {t('Save and open Hardcover')}
          </Button>
        )}
      </footer>
    </form>
  )
}
