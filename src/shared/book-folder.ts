export interface BookFolder {
  path: string
  proof: string
  renameTo?: string
  problem?: 'busy' | 'occupied' | 'unavailable'
}

export type BackInstruction = 'none' | 'back' | 'resume'

export interface BookFolderApi {
  choose: () => Promise<BookFolder | null>
  open: (folder: BookFolder) => Promise<boolean>
  addFiles: (folder: BookFolder) => Promise<{ added: number; skipped: number } | null>
  rename: (folder: BookFolder) => Promise<BookFolder>
  onBook: (callback: (folder: BookFolder) => void) => () => void
}

export function bookFolderName(customer: string, quantity: number, phone: string): string {
  const clean = (part: string) =>
    part
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[ .]+$/g, '')
  const name = clean(customer).slice(0, 100).trim()
  if (!name || !Number.isSafeInteger(quantity) || quantity < 1) return ''
  return [name, quantity + (quantity === 1 ? ' copy' : ' copies'), clean(phone).slice(0, 48)]
    .filter(Boolean)
    .join(' - ')
}

export function isBookFolder(value: unknown): value is BookFolder {
  if (!value || typeof value !== 'object') return false
  const folder = value as Partial<BookFolder>
  return (
    typeof folder.path === 'string' &&
    !!folder.path &&
    folder.path.length <= 32768 &&
    typeof folder.proof === 'string' &&
    !!folder.proof &&
    folder.proof.length <= 131072 &&
    (folder.problem === undefined ||
      ['busy', 'occupied', 'unavailable'].includes(folder.problem)) &&
    (folder.renameTo === undefined ||
      (typeof folder.renameTo === 'string' &&
        folder.renameTo.length <= 200 &&
        !/[<>:"/\\|?*\u0000-\u001f]|[ .]$/.test(folder.renameTo) &&
        / - [1-9]\d* cop(?:y|ies)(?: - .+)?$/.test(folder.renameTo)))
  )
}
