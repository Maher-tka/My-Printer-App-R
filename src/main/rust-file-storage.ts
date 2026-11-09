import { spawn } from 'node:child_process'
import { rm, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const MAX_STAGE_BYTES = 64 * 1024 * 1024
let rustStorageWorker: string | undefined

export function configureRustFileStorage(workerPath: string): void {
  rustStorageWorker = workerPath
}

export async function stageFileIfAvailable(
  path: string,
  contents: string | Uint8Array
): Promise<boolean> {
  if (!rustStorageWorker) return false
  const staged = await stageFileWithRust(rustStorageWorker, path, contents)
  if (!staged) await rm(path, { force: true })
  return staged
}

export async function stageFileWithRust(
  workerPath: string,
  path: string,
  contents: string | Uint8Array
): Promise<boolean> {
  if (!isAbsolute(workerPath) || !isAbsolute(path)) return false
  const bytes =
    typeof contents === 'string' ? Buffer.byteLength(contents, 'utf8') : contents.byteLength
  if (!bytes || bytes > MAX_STAGE_BYTES) return false

  try {
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(workerPath, ['--stage-file', path, String(bytes)], {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true
      })
      let failed = false
      const stop = () => {
        failed = true
        if (child.exitCode === null) child.kill()
      }
      const timeout = setTimeout(stop, 10_000)
      child.on('error', stop)
      child.stdin.on('error', stop)
      // Wait for the process to release the file before fallback can remove it.
      child.once('close', (code) => {
        clearTimeout(timeout)
        resolve(!failed && code === 0)
      })
      if (typeof contents === 'string') child.stdin.end(contents, 'utf8')
      else child.stdin.end(contents)
    })
    return ok && (await stat(path)).size === bytes
  } catch {
    return false
  }
}
