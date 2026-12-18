import { getAvailableThumbnail } from '../lib/thumbnailCache'
import { memo, useEffect, useState } from 'react'
import { renderPagePreview, releasePagePreviewUrl } from '../lib/pagePreviewRenderer'
import { getSolidFillHex } from '../lib/colorUtils'
import type {
  BookletPage,
  BookletReadingDirection,
  BookletScaleMode,
  BookletSource
} from '../types'

interface BookFlipPageProps {
  page: BookletPage
  pageNumber: number
  source?: BookletSource
  active: boolean
  pixelScale: number
  readingDirection: BookletReadingDirection
  scaleMode: BookletScaleMode
  width: number
  height: number
}

export const BookFlipPage = memo(function BookFlipPage({
  page,
  pageNumber,
  source,
  active,
  pixelScale,
  readingDirection,
  scaleMode,
  width,
  height
}: BookFlipPageProps): JSX.Element {
  const [previewUrl, setPreviewUrl] = useState<string>()
  const [failed, setFailed] = useState(false)
  const isBlank = page.sourceType === 'blank'
  const pageLabel = getBookFlipPageLabel(page, pageNumber)

  useEffect(() => {
    setPreviewUrl(undefined)
    setFailed(false)
    if (!active || isBlank || !source) return
    const controller = new AbortController()
    let rendered: string | undefined
    void renderPagePreview(page, source, {
      quality: 'fullPage3d',
      targetWidthPx: width * pixelScale,
      targetHeightPx: height * pixelScale,
      scaleMode,
      signal: controller.signal
    })
      .then((url) => {
        if (controller.signal.aborted) {
          releasePagePreviewUrl(url)
          return
        }
        rendered = url
        setFailed(false)
        setPreviewUrl(url)
      })
      .catch(() => {
        if (!controller.signal.aborted && !getAvailableThumbnail(page.thumbnailUrl)) setFailed(true)
      })
    return () => {
      controller.abort()
      if (rendered) releasePagePreviewUrl(rendered)
    }
  }, [active, isBlank, page, source, width, height, pixelScale, scaleMode])

  const image = previewUrl ?? getAvailableThumbnail(page.thumbnailUrl)
  return (
    <div
      className="book-flip-page relative overflow-hidden bg-white text-slate-950"
      style={{ width, height }}
      data-book-flip-page="true"
      data-page-id={page.id}
      data-page-label={pageLabel}
      data-page-number={pageNumber}
      data-source-type={page.sourceType}
    >
      <div
        className="relative h-full w-full"
        style={{ transform: readingDirection === 'rtl' ? 'scaleX(-1)' : undefined }}
      >
        <div className="relative h-full w-full bg-white">
          {isBlank ? (
            <div
              className="h-full w-full"
              style={{ backgroundColor: getSolidFillHex(page.colorHex) }}
            />
          ) : active && image && !failed ? (
            <img
              src={image}
              alt={pageLabel}
              className="h-full w-full object-fill"
              draggable={false}
              onError={() => setFailed(true)}
            />
          ) : active ? (
            <div className="grid h-full w-full place-items-center bg-slate-50 px-6 text-center text-sm font-medium text-slate-600">
              {failed || !source ? 'Preview image unavailable' : 'Loading page...'}
            </div>
          ) : null}
        </div>

        <div className="pointer-events-none absolute bottom-2 right-2 z-20 rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 shadow-sm backdrop-blur">
          #{pageNumber}
        </div>
      </div>
    </div>
  )
})

function getBookFlipPageLabel(page: BookletPage, pageNumber: number): string {
  if (page.sourceType === 'pdf') {
    return `PDF Page ${page.originalPageNumber ?? pageNumber}`
  }

  if (page.sourceType === 'image') {
    return page.sourceFileName ?? page.displayName
  }

  return page.label || 'Blank Page'
}
