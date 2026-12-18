import { useLanguage } from '@/i18n/useLanguage'
import type { ComponentProps, ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PrintButton } from '@/print/PrintButton'
import { cn } from '@/lib/utils'
import { ActionButton } from '@/components/ui/action-button'

export function ToolHeader({
  title,
  projectName,
  onBack,
  backDisabled = false,
  backLabel = 'All tools',
  actions,
  exportPdf,
  output,
  print,
  className
}: {
  title: string
  projectName?: string
  onBack: () => void
  backDisabled?: boolean
  backLabel?: string
  actions?: ReactNode
  exportPdf?: { onExport: () => void; disabled?: boolean; isBusy?: boolean; label?: string }
  output?: ReactNode
  print?: Omit<ComponentProps<typeof PrintButton>, 'compact' | 'label' | 'variant'>
  className?: string
}): JSX.Element {
  const { t } = useLanguage()
  const isAppRPreview = window.printerApp?.isAppRPreview === true

  return (
    <header
      className={cn(
        'ui-glass-surface grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-[var(--ui-radius-lg)] border px-4 py-3',
        className
      )}
      data-tool-header
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} disabled={backDisabled}>
          <ArrowLeft aria-hidden="true" />
          {t(backLabel)}
        </Button>
        <h1 className="min-w-0 break-words border-s border-[var(--ui-border)] ps-3 text-lg font-semibold tracking-tight">
          {t(title)}
        </h1>
        {projectName && (
          <p className="min-w-0 break-words text-[13px] text-muted-foreground">
            <bdi>{projectName}</bdi>
          </p>
        )}
      </div>
      <div
        className="flex min-w-0 max-w-full flex-col items-end justify-self-end gap-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-end"
        role="group"
        aria-label={t('Output actions')}
      >
        {exportPdf && (
          <div className="order-2 sm:order-none">
            <ActionButton
              action="export"
              variant={isAppRPreview && print ? 'default' : 'outline'}
              disabled={exportPdf.disabled}
              isBusy={exportPdf.isBusy}
              busyLabel="Creating PDF…"
              onClick={exportPdf.onExport}
            >
              {exportPdf.label && t(exportPdf.label)}
            </ActionButton>
          </div>
        )}
        {output}
        {print && (
          <PrintButton
            {...print}
            compact
            variant={isAppRPreview ? 'outline' : 'default'}
            label={t('Print')}
          />
        )}
      </div>
      {actions && (
        <div className="col-span-2 flex min-w-0 flex-wrap items-start justify-end gap-2">
          {actions}
        </div>
      )}
    </header>
  )
}
