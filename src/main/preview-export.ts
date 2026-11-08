import { lstat, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { planOutputFiles, type OutputFileRequest } from './export-files.js'
import { assertPreviewDirectory, assertPreviewFilePath } from './preview-write-safety.js'

/** Validate the whole batch before creating its subfolders. */
export async function planPreviewExports(
  previewRoot: string,
  folderPath: string,
  files: OutputFileRequest[]
) {
  await assertPreviewDirectory(previewRoot, folderPath)
  const planned = planOutputFiles(folderPath, files)
  const existing = new Set([resolve(folderPath)])
  const missing = new Set<string>()
  const filePaths = new Set(planned.map(({ filePath }) => filePath.toLowerCase()))

  async function inspectDirectory(path: string): Promise<void> {
    if (existing.has(path) || missing.has(path)) return
    if (filePaths.has(path.toLowerCase()))
      throw new Error('An export path is both a file and a folder.')
    const entry = await optionalEntry(path)
    if (!entry) {
      await inspectDirectory(dirname(path))
      missing.add(path)
      return
    }
    await assertPreviewDirectory(previewRoot, path)
    if (!entry.isDirectory()) throw new Error('Export subfolders must be ordinary directories.')
    existing.add(path)
  }

  for (const { filePath } of planned) {
    const parent = dirname(filePath)
    await inspectDirectory(parent)
    if (existing.has(parent)) {
      await assertPreviewFilePath(previewRoot, filePath)
      if ((await optionalEntry(filePath))?.isDirectory())
        throw new Error('An export file has the same name as an existing folder.')
    }
  }

  for (const path of missing) {
    await assertPreviewDirectory(previewRoot, dirname(path))
    try {
      await mkdir(path)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
    }
    await assertPreviewDirectory(previewRoot, path)
  }
  return planned
}

async function optionalEntry(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    return undefined
  }
}
