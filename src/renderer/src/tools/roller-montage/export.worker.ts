import { exportMontagePdf, type MontageSource } from '../montage/exportPdf'
import type { MontageLayout } from '../montage/layout'

self.onmessage = async ({
  data
}: MessageEvent<{ layout: MontageLayout; sources: MontageSource[] }>) => {
  try {
    const bytes = await exportMontagePdf(data.layout, data.sources, 'Roller Montage')
    self.postMessage({ bytes }, { transfer: [bytes.buffer] })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Could not prepare the montage.'
    })
  }
}
