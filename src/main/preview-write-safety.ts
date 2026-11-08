import { mkdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** The caller must provide the independently configured App-R userData path. */
export async function ensurePreviewRoot(userDataPath: string): Promise<string> {
  if (!isAbsolute(userDataPath)) throw new Error('App-R data folder must be an absolute path.')
  const dataDirectory = await realpath(userDataPath)
  const root = join(userDataPath, 'preview-files')
  await mkdir(root, { recursive: true })
  const canonicalRoot = await realpath(root)
  if (canonicalRoot === dataDirectory || !isWithin(dataDirectory, canonicalRoot))
    throw new Error('App-R preview folder must be inside its own data folder.')
  return canonicalRoot
}

function isWithin(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

/** Only existing folders beneath the canonical root may contain preview output. */
export async function assertPreviewDirectory(root: string, directory: string): Promise<void> {
  if (!isAbsolute(root) || !isAbsolute(directory))
    throw new Error('Choose an absolute preview path.')
  const [canonicalRoot, canonicalDirectory] = await Promise.all([
    realpath(root),
    realpath(directory)
  ])
  if (!isWithin(canonicalRoot, canonicalDirectory))
    throw new Error('Save preview files inside the App-R preview folder.')
}

export async function assertPreviewFilePath(root: string, filePath: string): Promise<void> {
  if (!isAbsolute(filePath) || !basename(filePath))
    throw new Error('Choose an absolute preview file path.')
  const target = resolve(filePath)
  // Reject Windows device names and alternate data streams even when a path
  // resolves under the preview directory. These are not ordinary project files.
  const name = basename(target)
  if (
    /[<>:"|?*\x00-\x1f]/.test(name) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  )
    throw new Error('Choose a valid preview file name.')
  await assertPreviewDirectory(root, dirname(target))
  try {
    // An existing file may itself be a symlink or junction; resolve it too.
    const canonicalRoot = await realpath(root)
    const canonicalTarget = await realpath(target)
    if (!isWithin(canonicalRoot, canonicalTarget))
      throw new Error('Save preview files inside the App-R preview folder.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
