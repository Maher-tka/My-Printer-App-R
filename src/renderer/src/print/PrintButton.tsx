import { useLanguage } from '@/i18n/useLanguage'
import { LoaderCircle, Printer } from 'lucide-react'
import { useId } from 'react'
import { Button, type ButtonProps } from '@/components/ui/button'

export function PrintButton({
  label,
  disabled,
  isBusy,
  onPrint,
  compact = false,
  variant = 'default',
  mode = 'dialog'
}: {
  label: string
  disabled?: boolean
  isBusy?: boolean
  onPrint: () => void
  compact?: boolean
  variant?: ButtonProps['variant']
  mode?: 'dialog' | 'fast-print'
}): JSX.Element {
  const { t } = useLanguage()

  const isAppRPreview = window.printerApp?.isAppRPreview === true
  const isAvailable =
    !isAppRPreview &&
    (mode === 'fast-print'
      ? Boolean(window.fastPrint?.submit)
      : Boolean(window.printerApp?.printPdf))
  const descriptionId = useId()
  const description = isAppRPreview
    ? 'Printing is disabled. Export a PDF to the App-R preview folder.'
    : mode === 'fast-print'
      ? 'Prints with the selected Fast Print settings.'
      : isAvailable
        ? 'Uses saved printer preferences or opens the printer dialog.'
        : 'Printing is available in the desktop app. Export a PDF to print from this browser.'
  return (
    <div
      className={
        compact
          ? 'inline-flex'
          : 'rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] bg-secondary/70 p-3'
      }
      title={t(description)}
    >
      <Button
        type="button"
        variant={variant}
        onClick={onPrint}
        disabled={disabled || isBusy || !isAvailable}
        aria-busy={isBusy}
        aria-describedby={descriptionId}
      >
        {isBusy ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : (
          <Printer data-icon="inline-start" />
        )}
        {isBusy ? t('Preparing print…') : t(label)}
      </Button>
      <p id={descriptionId} className={compact ? 'sr-only' : 'mt-2 text-xs text-muted-foreground'}>
        {t(description)}
      </p>
    </div>
  )
}
