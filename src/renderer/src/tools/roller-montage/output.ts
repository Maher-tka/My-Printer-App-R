import { downloadBlob } from '../booklet-montage/lib/download'
import type { RollDraft } from './roll'

export async function saveRoll(draft: RollDraft, signal: AbortSignal): Promise<boolean> {
  const { layout, items } = draft
  if (layout.unplaced.length || !layout.sheets.length)
    throw new Error('Resolve the layout before exporting.')
  // Only File handles, page numbers and transforms cross the worker boundary.
  const sources = items.map(({ id, file, page, kind, flipX, flipY, contour }) => ({
    id,
    file,
    page,
    kind,
    flipX,
    flipY,
    contour
  }))
  const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })
  let bytes: Uint8Array
  try {
    bytes = await new Promise<Uint8Array>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onmessage = ({ data }) =>
        data.error ? reject(new Error(data.error)) : resolve(data.bytes)
      worker.onerror = () => reject(new Error('Could not prepare the montage.'))
      worker.postMessage({ layout, sources })
    })
  } finally {
    worker.terminate()
  }
  signal.throwIfAborted()
  const suggestedName = 'Roller Montage.pdf'
  if (window.printerApp?.saveFile) {
    const result = await window.printerApp.saveFile({
      suggestedName,
      bytes,
      filters: [{ name: 'PDF document', extensions: ['pdf'] }]
    })
    if (result.canceled) return false
    if (!result.ok) throw new Error(result.error || 'Could not save the PDF.')
  } else {
    downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), suggestedName)
  }
  return true
}
