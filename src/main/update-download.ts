import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm, rmdir, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const repository = 'Maher-tka/My-Printer-App-R'
export const accessError =
  'Sign in to GitHub CLI with an account that can access the private App-R repository.'
export const missingCli = 'Install GitHub CLI and sign in to download private App-R updates.'
export const invalidDownload = 'Update verification failed. Download the update again.'

export interface Download {
  path: string
  hash: string
  portable?: string
}

function githubCli(): string {
  const candidates = [
    join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe'),
    join(homedir(), 'scoop', 'apps', 'gh', 'current', 'bin', 'gh.exe'),
    join(homedir(), 'AppData', 'Local', 'Programs', 'GitHub CLI', 'gh.exe'),
    join(homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'gh.exe')
  ]
  const cli = candidates.find((path) => isAbsolute(path) && existsSync(path))
  if (!cli) throw Error(missingCli)
  return cli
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
  const cli = githubCli()
  const options = {
    windowsHide: true,
    cwd: tmpdir(),
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      GH_HOST: 'github.com'
    }
  }
  const tag = 'v' + version
  const { stdout } = await exec(
    cli,
    ['api', '--hostname', 'github.com', `repos/${repository}/releases/tags/${tag}`],
    { ...options, timeout: 30000 }
  ).catch((error) => {
    if (/404|403|401|auth login/i.test(error.stderr || '')) throw Error(accessError)
    throw Error('Could not read the release.')
  })
  const release = JSON.parse(stdout)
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
  const timer = setInterval(() => {
    void stat(path)
      .then(({ size }) => {
        const value = Math.min(99, Math.floor((100 * size) / asset.size))
        if (value > last) {
          last = value
          progress(value)
        }
      })
      .catch(() => {})
  }, 500)
  try {
    await exec(
      cli,
      [
        'release',
        'download',
        tag,
        '--repo',
        'github.com/' + repository,
        '--pattern',
        name,
        '--output',
        path
      ],
      { ...options, timeout: 30 * 60_000 }
    )
    if ((await stat(path)).size !== asset.size) throw Error(invalidDownload)
    await verifyDownload(path, hash)
    return { path, hash, portable }
  } catch (error) {
    await rm(path, { force: true }).catch(() => {})
    await rmdir(folder).catch(() => {})
    throw error
  } finally {
    clearInterval(timer)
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
