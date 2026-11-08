import { assertPreviewFilePath } from './preview-write-safety.js'

/**
 * Reuse a project path only when it is already inside App-R preview storage.
 * Opening a legacy project outside that storage forces a separate Save As.
 */
export async function choosePreviewProjectSavePath(
  previewRoot: string,
  currentPath: string | null,
  choosePath: () => Promise<string | null>,
  normalizePath: (path: string) => string
): Promise<string | null> {
  if (currentPath) {
    const normalized = normalizePath(currentPath)
    try {
      await assertPreviewFilePath(previewRoot, normalized)
      return normalized
    } catch {
      // A project opened from outside the preview must be saved as a new copy.
    }
  }
  const selected = await choosePath()
  if (!selected) return null
  const normalized = normalizePath(selected)
  await assertPreviewFilePath(previewRoot, normalized)
  return normalized
}
