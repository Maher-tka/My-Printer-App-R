import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm, rmdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'

const repository = 'Maher-tka/My-Printer-App-R'
export const accessError = 'GitHub could not provide this release. Try again later.'
export const invalidDownload = 'Update verification failed. Download the update again.'

export interface Download {
  path: string
  hash: string
  portable?: string
}

export async function verifyDownload(file: string, hash: string): Promise<void> {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(file)) digest.update(chunk)
  if (digest.digest('hex') !== hash) throw Error(invalidDownload)
}

export async function downloadRelease(
  version: string,
  progress: (percentage: number) => void
): Promise<Download> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error(invalidDownload)
  const portable = process.env.PORTABLE_EXECUTABLE_FILE
  if (
    portable &&
    (!isAbsolute(portable) ||
      !portable.toLowerCase().endsWith('.exe') ||
      dirname(portable) !== resolve(process.env.PORTABLE_EXECUTABLE_DIR || '') ||
      !existsSync(portable))
  )
    throw Error(invalidDownload)
  const name = `My.Printer.App-R.${portable ? 'Portable' : 'Setup'}.${version}.exe`
  const tag = 'v' + version
  const metadata = await fetch(
    'https://api.github.com/repos/' + repository + '/releases/tags/' + tag,
    {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'My-Printer-App-R' },
      signal: AbortSignal.timeout(30000)
    }
  )
  if (!metadata.ok) throw Error(accessError)
  const release = (await metadata.json()) as {
    tag_name: string
    draft: boolean
    assets?: { name: string; size: number; state: string; digest: string }[]
  }
  const asset = release.assets?.find((entry: { name: string }) => entry.name === name)
  if (
    release.tag_name !== tag ||
    release.draft !== false ||
    asset?.state !== 'uploaded' ||
    !Number.isSafeInteger(asset.size) ||
    asset.size < 1 ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
  )
    throw Error(invalidDownload)
  const hash = asset.digest.slice(7)
  const folder = await mkdtemp(join(tmpdir(), 'AppR-update-'))
  const path = join(folder, name)
  let last = 0
  try {
    const signal = AbortSignal.timeout(30 * 60_000)
    const response = await fetch(
      'https://github.com/' + repository + '/releases/download/' + tag + '/' + name,
      { signal }
    )
    if (!response.ok || !response.body) throw Error(accessError)
    const reader = response.body.getReader()
    const expected = asset.size
    async function* chunks() {
      let received = 0
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          received += value.byteLength
          if (received > expected) throw Error(invalidDownload)
          const percent = Math.min(99, Math.floor((received * 100) / expected))
          if (percent > last) {
            last = percent
            progress(percent)
          }
          yield value
        }
      } finally {
        await reader.cancel().catch(() => {})
      }
    }
    await pipeline(chunks(), createWriteStream(path, { flags: 'wx' }), { signal })
    if ((await stat(path)).size !== asset.size) throw Error(invalidDownload)
    await verifyDownload(path, hash)
    return { path, hash, portable }
  } catch (error) {
    await rm(path, { force: true }).catch(() => {})
    await rmdir(folder).catch(() => {})
    throw error
  }
}

// Run outside the installation folder so Setup can replace the app files.
export async function launchInstaller(download: Download, userData: string): Promise<void> {
  const helper = join(userData, 'AppRUpdate.exe')
  await copyFile(join(process.resourcesPath, 'AppRUpdate.exe'), helper)
  const args = [String(process.pid), download.path, download.hash]
  if (download.portable) args.push(download.portable)
  return new Promise((accept, reject) => {
    const child = spawn(helper, args, {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
      cwd: tmpdir()
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      accept()
    })
  })
}
