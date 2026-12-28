import { constants } from 'node:fs'
import { copyFile, lstat, realpath, rename } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { isBookFolder, type BookFolder } from '../shared/book-folder.js'

export function bookFolderArgument(argv: string[]): string | undefined {
  const index = argv.indexOf('--')
  if (index < 1 || argv[index - 1] !== '--book-folder' || argv.length !== index + 2) return
  const path = argv[index + 1]
  return isAbsolute(path) ? path : undefined
}

export interface FolderApproval {
  seal: (value: string) => string
  unseal: (proof: string) => string
}

async function identity(path: string): Promise<string> {
  const stat = await lstat(path, { bigint: true })
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    !stat.ino ||
    relative(path, await realpath(path))
  )
    throw new Error('Choose a real folder, not a shortcut or junction.')
  return [stat.dev, stat.ino, stat.birthtimeNs].join(':')
}

/** A saved path alone never authorizes a rename, including after restoring a shop backup. */
export class BookFolders {
  constructor(
    private approval: FolderApproval,
    private protectedPaths: string[]
  ) {}

  async select(input: string): Promise<BookFolder> {
    if (!isAbsolute(input)) throw new Error('Choose a book folder.')
    const path = resolve(input)
    if (
      dirname(path) === path ||
      this.protectedPaths.some((special) => {
        const rel = relative(path, special)
        return !rel || (!isAbsolute(rel) && !rel.startsWith('..'))
      })
    )
      throw new Error('Choose the customer’s own subfolder.')
    return this.link(path, await identity(path))
  }

  private link(path: string, key: string): BookFolder {
    return { path, proof: this.approval.seal(JSON.stringify({ path, key })) }
  }

  private approved(folder: BookFolder): string {
    if (!isBookFolder(folder)) throw new Error('Invalid book folder.')
    const data = JSON.parse(this.approval.unseal(folder.proof))
    if (data.path !== folder.path || typeof data.key !== 'string')
      throw new Error('Choose the folder again.')
    return data.key
  }

  async verify(folder: BookFolder): Promise<string> {
    if (this.approved(folder) !== (await identity(folder.path)))
      throw new Error('The original folder is unavailable.')
    return folder.path
  }

  async rename(folder: BookFolder): Promise<BookFolder> {
    try {
      const key = this.approved(folder)
      if (!folder.renameTo) return folder
      const parent = dirname(folder.path)
      const target = join(parent, folder.renameTo)
      if (dirname(target) !== parent || basename(target) !== folder.renameTo)
        throw new Error('Invalid folder name')
      // A previous rename may have succeeded just before the app closed. Recover by identity.
      const occupied = await lstat(target).catch((error) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (occupied) {
        if (
          occupied.isDirectory() &&
          !occupied.isSymbolicLink() &&
          (await identity(target)) === key
        )
          return this.link(target, key)
        return { ...folder, problem: 'occupied' }
      }
      await this.verify(folder)
      const updated = this.link(target, key)
      // One same-parent directory rename. No recursion, force, merge, copy fallback or cleanup.
      try {
        await rename(folder.path, target)
        return updated
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')
          return { ...folder, problem: 'busy' }
        throw error
      }
    } catch {
      return { ...folder, problem: 'unavailable' }
    }
  }

  async addFiles(folder: BookFolder, files: string[]) {
    let added = 0
    for (const file of files) {
      try {
        const destination = await this.verify(folder)
        if (!(await lstat(file)).isFile()) continue
        await copyFile(file, join(destination, basename(file)), constants.COPYFILE_EXCL)
        added++
      } catch {
        /* An existing file is always kept. Report the skipped count. */
      }
    }
    return { added, skipped: files.length - added }
  }
}
