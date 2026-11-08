import { spawnSync } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, realpath } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { Arch, build, Platform } from 'electron-builder'

const fullBuild = process.argv.includes('--full')
const targets = fullBuild && !process.argv.includes('--dir') ? ['nsis', 'portable'] : ['dir']

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Build App-R on Windows x64 using the installed Electron runtime.')
}

const root = await realpath(resolve(import.meta.dirname, '..'))
const electronDist = join(root, 'node_modules', 'electron', 'dist')
await access(join(electronDist, 'electron.exe'))

const cargo = spawnSync(
  'cargo',
  [
    'build',
    '--release',
    '--locked',
    '--offline',
    '--manifest-path',
    join(root, 'rust-engine', 'Cargo.toml')
  ],
  {
    cwd: root,
    env: { ...process.env, CARGO_TARGET_DIR: join(root, 'tmp', 'cargo-target') },
    stdio: 'inherit',
    windowsHide: true
  }
)
if (cargo.error || cargo.status !== 0) throw cargo.error ?? new Error('Rust release build failed.')

const release = join(root, 'release')
await mkdir(release, { recursive: true })
if (relative(release, await realpath(release)))
  throw new Error('App-R release folder is redirected.')
const output = await mkdtemp(join(release, fullBuild ? 'app-r-full-' : 'app-r-preview-'))
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const appName = fullBuild ? 'My Printer App-R by Maher Tka' : manifest.build.productName
const fullConfig = fullBuild
  ? {
      appId: 'com.mahertka.myprinterapp.r',
      productName: appName,
      files: [...manifest.build.files, 'out/preload/fast-print.cjs'],
      nsis: {
        artifactName: 'My Printer App-R Setup ${version}.${ext}',
        oneClick: false,
        allowToChangeInstallationDirectory: true,
        perMachine: false,
        include: 'scripts/fast-print-installer.nsh'
      },
      portable: { artifactName: 'My Printer App-R Portable ${version}.${ext}' },
      extraResources: [
        ...manifest.build.extraResources,
        {
          from: 'scripts',
          to: 'fast-print',
          filter: [
            'fast-print-menu.ps1',
            'fast-print-machine.ps1',
            'fast-print-job.ps1',
            'fast-print-settings.ps1',
            'fast-print-icons.ps1',
            'fast-print-profiles.ps1',
            'printer-preferences.ps1',
            'FastPrintDriver.cs'
          ]
        },
        ...['fast-print-shell.dll', 'fast-print-selection.dll', 'FastPrint.exe'].map((file) => ({
          from: `out/native/${file}`,
          to: `fast-print/${file}`
        }))
      ]
    }
  : {}

await build({
  projectDir: root,
  targets: Platform.WINDOWS.createTarget(targets, Arch.x64),
  publish: 'never',
  config: { ...fullConfig, electronDist, directories: { output } }
})

const executable = join(output, 'win-unpacked', `${appName}.exe`)
await access(executable)
console.log(`App-R ${fullBuild ? 'full build' : 'standalone preview'}: ${executable}`)
