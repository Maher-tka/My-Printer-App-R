import { useLanguage } from '@/i18n/useLanguage'
import { ArrowUpRight } from 'lucide-react'
import { statusLabel } from '@/jobs/jobWorkflow'
import type { JobPriority } from './jobPriorities'

export function NextActions({
  priorities,
  onOpenJob
}: {
  priorities: JobPriority[]
  onOpenJob: (jobId: string) => void
}): JSX.Element {
  const { t, language } = useLanguage()
  const format = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' })
  return (
    <>
      {priorities.slice(0, 4).map(({ job, urgency, nextStep }) => {
        const date = new Date(job.deadline + 'T12:00:00')
        const due =
          job.deadline && !Number.isNaN(date.getTime()) ? format.format(date) : job.deadline
        return (
          <button
            type="button"
            key={job.id}
            className="dashboard-job"
            onClick={() => onOpenJob(job.id)}
          >
            <span className="flex min-w-0 items-center gap-2">
              <strong dir="auto" className="truncate">
                {job.jobTitle}
              </strong>
              <span className="ms-auto shrink-0 text-xs" data-urgency={urgency}>
                {urgency === 'overdue'
                  ? t('Overdue') + ' · ' + due
                  : urgency === 'today'
                    ? t('Due today')
                    : due || t('No deadline')}
              </span>
              <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {job.customerName && (
                <>
                  <bdi>{job.customerName}</bdi> ·{' '}
                </>
              )}
              {t(statusLabel(job.status))}
            </span>
            <span className="mt-1 block text-xs text-primary">{t(nextStep)}</span>
          </button>
        )
      })}
      {priorities.length > 4 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('Showing')} 4 / {priorities.length}
        </p>
      )}
    </>
  )
}
