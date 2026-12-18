import { useCallback, useEffect, useRef, useState } from 'react'
import { loadPdfDocument, type PDFDocumentProxy } from '../booklet-montage/lib/pdfWorker'
import { renderPdfBlob } from './conversions'

interface PreviewSession {
  load: AbortController
  document: Promise<PDFDocumentProxy>
  idleTimer?: number
}

/** Page changes share one worker. The visible JPEG can outlive the idle worker. */
export function usePdfPreview(bytes: Uint8Array | undefined, page: number, dpi: number) {
  const session = useRef<PreviewSession>()
  const [preview, setPreview] = useState<{ url: string; width: number; height: number } | null>(
    null
  )
  const [count, setCount] = useState(1)
  const [error, setError] = useState('')

  const release = useCallback(() => {
    const active = session.current
    if (!active) return
    session.current = undefined
    window.clearTimeout(active.idleTimer)
    active.load.abort()
    void active.document.then((pdf) => pdf.destroy()).catch(() => {})
  }, [])

  useEffect(() => release, [bytes, release])
  useEffect(() => {
    setPreview(null)
    setError('')
    if (!bytes) return
    if (!session.current) {
      const load = new AbortController()
      session.current = { load, document: loadPdfDocument(bytes, load.signal) }
    }
    const active = session.current
    window.clearTimeout(active.idleTimer)
    const controller = new AbortController()
    const { signal } = controller
    let url = ''
    void active.document
      .then(async (pdf) => {
        signal.throwIfAborted()
        setCount(pdf.numPages)
        const { blob, width, height } = await renderPdfBlob(
          pdf,
          page,
          dpi,
          signal,
          dpi <= 36 ? 720 : 2048
        )
        signal.throwIfAborted()
        url = URL.createObjectURL(blob)
        setPreview({ url, width, height })
        active.idleTimer = window.setTimeout(release, 15_000)
      })
      .catch((error) => {
        if (!signal.aborted) {
          release()
          setError(String(error.message ?? error))
        }
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [bytes, page, dpi, release])

  return { preview, error, setError, count, release }
}
