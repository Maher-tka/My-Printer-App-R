import { useEffect, useRef, useState } from 'react'
import { releasePagePreviewUrl, renderPagePreview } from '../lib/pagePreviewRenderer'
import { getAvailableThumbnail } from '../lib/thumbnailCache'
import type { BookletPage, BookletSource } from '../types'

/** Keep deferred previews only while their card is visible or near the viewport. */
export function usePageThumbnail(page: BookletPage, source?: BookletSource) {
  const ref = useRef<HTMLDivElement>(null)
  const imported = getAvailableThumbnail(page.thumbnailUrl)
  const [preview, setPreview] = useState<string>()
  useEffect(() => {
    setPreview(undefined)
    if (imported || !ref.current || !source || page.sourceType === 'blank') return
    let disposed = false
    let controller: AbortController | undefined
    let url: string | undefined
    const release = (): void => {
      controller?.abort()
      controller = undefined
      if (url) releasePagePreviewUrl(url)
      url = undefined
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (disposed) return
        if (!entries[entries.length - 1]?.isIntersecting) {
          release()
          setPreview(undefined)
          return
        }
        if (controller) return
        controller = new AbortController()
        const { signal } = controller
        void renderPagePreview(page, source, { quality: 'thumbnail', scaleMode: 'fit', signal })
          .then((result) => {
            if (signal.aborted) {
              releasePagePreviewUrl(result)
              return
            }
            url = result
            setPreview(result)
          })
          .catch(() => {
            // The full page remains available for inspection if thumbnail rendering failed.
          })
      },
      { rootMargin: '96px' }
    )
    observer.observe(ref.current)
    return () => {
      disposed = true
      observer.disconnect()
      release()
    }
  }, [imported, page, source])
  return { ref, url: imported ?? preview }
}
