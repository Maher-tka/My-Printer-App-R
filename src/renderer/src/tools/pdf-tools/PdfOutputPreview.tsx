import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/i18n/useLanguage'
import { usePdfPreview } from './usePdfPreview'
import type { PdfByteOutput } from './model'
import { MIB } from '../../../../shared/pdf-memory'

export function PdfOutputPreview({ output }: { output: PdfByteOutput }): JSX.Element {
  const { t } = useLanguage()
  const [page, setPage] = useState(0)
  const [enabled, setEnabled] = useState(output.bytes.length < 32 * MIB)
  const { preview, count, error } = usePdfPreview(enabled ? output.bytes : undefined, page, 36)
  const url = preview?.url
  if (!enabled)
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setEnabled(true)}>
        {t('Preview PDF')}
      </Button>
    )
  return (
    <div className="space-y-2">
      {output.bytes.length >= 32 * MIB && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setEnabled(false)}>
          {t('Close preview')}
        </Button>
      )}
      {url ? (
        <img
          className="mx-auto max-h-72 max-w-full rounded border border-border object-contain"
          src={url}
          alt={t('Output preview')}
        />
      ) : (
        <p className="text-xs text-muted-foreground" role="status">
          {t(error || 'Preparing preview…')}
        </p>
      )}
      {count > 1 && (
        <div className="flex items-center justify-center gap-2" dir="ltr">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Previous output page')}
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          <span className="text-xs tabular-nums">
            {page + 1} / {count}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Next output page')}
            disabled={page + 1 >= count}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  )
}
