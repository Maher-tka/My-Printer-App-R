import { useLanguage } from '@/i18n/useLanguage'
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Info,
  OctagonAlert,
  WandSparkles
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useRef } from 'react'
import type { CutterPreflightIssue, CutterPreflightReport } from '../lib/preflight'

export function PreflightPanel({
  report,
  canRepair,
  onRepair,
  onLocate,
  onEditCutline
}: {
  report: CutterPreflightReport
  canRepair: boolean
  onRepair: () => boolean
  onLocate: (ids: string[]) => void
  onEditCutline: (ids: string[]) => void
}): JSX.Element {
  const { t } = useLanguage()
  const heading = useRef<HTMLHeadingElement>(null)

  const errors = report.issues.filter((issue) => issue.severity === 'error').length
  const warnings = report.issues.filter((issue) => issue.severity === 'warning').length
  const orderedIssues = (['error', 'warning', 'info'] as const).flatMap((severity) =>
    report.issues.filter((issue) => issue.severity === severity)
  )

  return (
    <section aria-labelledby="cutter-preflight-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="cutter-preflight-title" ref={heading} tabIndex={-1} className="font-semibold">
          {t('Preflight Check')}
        </h3>
        <Badge variant={errors ? 'destructive' : warnings ? 'warning' : 'success'}>
          {t(errors ? 'Export blocked' : warnings ? 'Review warnings' : 'Ready to export')}
        </Badge>
      </div>
      {canRepair && (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-xs leading-5 text-muted-foreground">
            {t('Find nearby free space for affected unlocked copies.')}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (onRepair())
                requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
            }}
          >
            <WandSparkles aria-hidden="true" />
            {t('Fix placements')}
          </Button>
        </div>
      )}
      {orderedIssues.length === 0 ? (
        <div className="flex items-center gap-2 rounded-md border border-success-foreground/15 bg-success p-2 text-sm text-success-foreground">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          {t('No obvious production problems detected.')}
        </div>
      ) : (
        <ul className="space-y-2">
          {orderedIssues.map((issue, index) => {
            const message = issueSummary(issue, t)
            return (
              <li key={`${issue.id}-${index}`} className={getIssueClassName(issue)}>
                {getIssueIcon(issue)}
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="break-words leading-5">
                    <span className="sr-only">
                      {t(
                        issue.severity === 'error'
                          ? 'Blocking issue'
                          : issue.severity === 'warning'
                            ? 'Warning'
                            : 'Note'
                      )}{' '}
                    </span>
                    {message}
                  </p>
                  {issue.placedPieceIds.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`${t('Show on sheet')} · ${message}`}
                        onClick={() => onLocate(issue.placedPieceIds)}
                      >
                        <Crosshair aria-hidden="true" />
                        {t('Show on sheet')}
                      </Button>
                      {canEditCutline(issue.id) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => onEditCutline(issue.placedPieceIds)}
                        >
                          {t('Edit cut line')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const PLACEMENT_LABELS: Record<string, string> = {
  overlap: 'Overlapping copies',
  'out-of-bounds': 'Copies outside the sheet',
  'outside-safe-area': 'Copies outside the safe area',
  'low-resolution-artwork': 'Artwork may print below 120 DPI',
  'missing-cutline': 'Copies missing a vector cut line'
}

function issueSummary(issue: CutterPreflightIssue, t: (text: string) => string): string {
  const label = PLACEMENT_LABELS[issue.id]
  return label ? `${t(label)} (${issue.placedPieceIds.length})` : t(issue.message)
}

function canEditCutline(id: string): boolean {
  return (
    id === 'missing-cutline' ||
    id === 'hidden-cutline' ||
    id === 'cutline-too-far' ||
    id === 'piece-artwork-without-cutline' ||
    id.startsWith('piece-cutline-')
  )
}

function getIssueClassName(issue: CutterPreflightIssue): string {
  if (issue.severity === 'error') {
    return 'flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive'
  }

  if (issue.severity === 'info') {
    return 'flex items-start gap-2 rounded-md border border-primary/15 bg-primary/5 p-2 text-xs text-primary'
  }

  return 'flex items-start gap-2 rounded-md border border-warning-foreground/15 bg-warning p-2 text-xs text-warning-foreground'
}

function getIssueIcon(issue: CutterPreflightIssue): JSX.Element {
  const Icon =
    issue.severity === 'error' ? OctagonAlert : issue.severity === 'info' ? Info : AlertTriangle
  return <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
}
