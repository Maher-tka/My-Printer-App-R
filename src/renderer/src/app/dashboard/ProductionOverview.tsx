import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, CalendarDays, ChevronDown, Layers3 } from 'lucide-react'
import { useLanguage } from '@/i18n/useLanguage'
import { Button } from '@/components/ui/button'
import { NextActions } from '@/assistant/NextActions'
import { prioritizeJobs } from '@/assistant/jobPriorities'
import { JOB_STATUS_OPTIONS, localDateKey } from '@/jobs/jobWorkflow'
import type { PrinterJob } from '@/jobs/jobTypes'

const filters = [
  { id: 'active', label: 'Active jobs' },
  { id: 'today', label: 'Due today' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'ready', label: 'Ready to print' }
] as const

export function ActiveProduction({
  jobs,
  onOpenJobs,
  onOpenJob
}: {
  jobs: PrinterJob[]
  onOpenJobs: () => void
  onOpenJob: (id: string) => void
}): JSX.Element {
  const { t, language } = useLanguage()
  const [today, setToday] = useState(() => localDateKey(new Date()))
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('active')
  useEffect(() => {
    const update = (): void => setToday(localDateKey(new Date()))
    const timer = window.setInterval(update, 30_000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  const queues = useMemo(() => {
    const active = prioritizeJobs(jobs, today)
    return {
      active,
      today: active.filter((item) => item.urgency === 'today'),
      overdue: active.filter((item) => item.urgency === 'overdue'),
      ready: active.filter((item) => item.job.status === 'ready-to-print')
    }
  }, [jobs, today])
  const stages = JOB_STATUS_OPTIONS.map(({ label, value }) => ({
    label,
    count: queues.active.filter(({ job }) => job.status === value).length
  })).filter((stage) => stage.count)
  const inPrint = queues.active.find(({ job }) => job.status === 'printing')?.job
  const selected = queues[filter].length ? filter : 'active'

  return (
    <section
      className="dashboard-panel dashboard-production ui-glass-surface"
      aria-labelledby="queue-title"
    >
      <div className="dashboard-heading">
        <h2 id="queue-title">{t('Production queue')}</h2>
        <time dateTime={today} className="flex items-center gap-2 text-xs text-muted-foreground">
          <CalendarDays className="size-4" aria-hidden="true" />
          {new Intl.DateTimeFormat(language, {
            weekday: 'short',
            day: 'numeric',
            month: 'short'
          }).format(new Date(today + 'T12:00:00'))}
        </time>
      </div>
      {queues.active.length > 0 && (
        <div className="dashboard-filters" role="group" aria-label={t('Filter jobs')}>
          {filters.map(({ id, label }) => (
            <button
              type="button"
              key={id}
              aria-pressed={selected === id}
              disabled={!queues[id].length}
              aria-controls="production-jobs"
              onClick={() => setFilter(id)}
            >
              <strong
                className={id === 'overdue' && queues.overdue.length ? 'text-destructive' : ''}
              >
                {queues[id].length}
              </strong>
              {t(label)}
            </button>
          ))}
        </div>
      )}
      <div id="production-jobs">
        {queues.active.length ? (
          <>
            <NextActions priorities={queues[selected]} onOpenJob={onOpenJob} />
            <div className="dashboard-heading mt-2">
              <details className="dashboard-stages">
                <summary>
                  {t('Production status')} <ChevronDown className="size-4" aria-hidden="true" />
                </summary>
                <div className="dashboard-stage-bar" aria-hidden="true">
                  {stages.map(({ label, count }, index) => (
                    <span key={label} style={{ flex: count, opacity: 1 - index * 0.15 }} />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {stages.map(({ label, count }, index) => (
                    <span key={label} className="flex items-center gap-1.5 text-xs">
                      <i
                        aria-hidden="true"
                        className="size-2 rounded-full bg-primary"
                        style={{ opacity: 1 - index * 0.15 }}
                      />
                      {t(label)} <b>{count}</b>
                    </span>
                  ))}
                </div>
                {inPrint && (
                  <Button
                    className="mt-2 w-full justify-start"
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => onOpenJob(inPrint.id)}
                  >
                    {t('Printing')} · <bdi className="truncate">{inPrint.jobTitle}</bdi>
                    <ArrowUpRight aria-hidden="true" />
                  </Button>
                )}
              </details>
              <Button type="button" size="sm" variant="ghost" onClick={onOpenJobs}>
                {t('All jobs')}
                <ArrowUpRight aria-hidden="true" />
              </Button>
            </div>
          </>
        ) : (
          <div className="dashboard-empty">
            <Layers3 aria-hidden="true" />
            <h3>{t('No active jobs')}</h3>
            <p>{t('Track customer orders and see their real production stage here.')}</p>
            <Button type="button" variant="outline" size="sm" onClick={onOpenJobs}>
              {t('Open Shop Jobs')} <ArrowUpRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
