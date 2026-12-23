import { spawnSync } from 'node:child_process'
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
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

const layout = spawnSync(process.execPath, [join(root, 'scripts', 'build-rust-layout.mjs')], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true
})
if (layout.error || layout.status !== 0)
  throw layout.error ?? new Error('Rust layout build failed.')

const release = join(root, 'release')
await mkdir(release, { recursive: true })
if (relative(release, await realpath(release)))
  throw new Error('App-R release folder is redirected.')
const output = await mkdtemp(join(release, fullBuild ? 'app-r-full-' : 'app-r-preview-'))
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const rustLicenses = await stageRustLicenses()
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
        { from: 'out/native/AppRUpdate.exe', to: 'AppRUpdate.exe' },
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
            'printer-preset-transfer.ps1',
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
  config: {
    ...fullConfig,
    electronDist,
    directories: { output },
    extraResources: [
      // electron-builder already merges package.json resources. Duplicating them
      // can race two copies of the same Windows executable.
      ...(fullConfig.extraResources ?? []),
      { from: rustLicenses, to: 'licenses/rust-dependencies' }
    ]
  }
})

const executable = join(output, 'win-unpacked', `${appName}.exe`)
await access(executable)
console.log(`App-R ${fullBuild ? 'full build' : 'standalone preview'}: ${executable}`)

async function stageRustLicenses() {
  const metadata = spawnSync(
    'cargo',
    [
      'metadata',
      '--format-version',
      '1',
      '--locked',
      '--offline',
      '--manifest-path',
      join(root, 'rust-engine', 'Cargo.toml')
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, windowsHide: true }
  )
  if (metadata.error || metadata.status !== 0)
    throw metadata.error ?? new Error('Could not read Rust dependency licenses.')
  const dependencies = JSON.parse(metadata.stdout).packages.filter(({ source }) =>
    source?.startsWith('registry+')
  )
  const notices = await mkdtemp(join(root, 'tmp', 'rust-licenses-'))
  await Promise.all(
    dependencies.map(async (dependency) => {
      const directory = dirname(dependency.manifest_path)
      const files = new Set(
        (await readdir(directory, { withFileTypes: true }))
          .filter(
            (entry) =>
              entry.isFile() &&
              /^(LICENSE|LICENCE|COPYING|NOTICE|UNLICENSE)([._-].*)?$/i.test(entry.name)
          )
          .map((entry) => entry.name)
      )
      if (dependency.license_file) files.add(dependency.license_file)
      if (!files.size) return
      const destination = join(notices, `${dependency.name}-${dependency.version}`)
      await mkdir(destination)
      await Promise.all(
        [...files].map((file) =>
          copyFile(resolve(directory, file), join(destination, basename(file)))
        )
      )
    })
  )
  await writeFile(
    join(notices, 'dependencies.json'),
    JSON.stringify(
      dependencies.map(({ name, version, license, repository }) => ({
        name,
        version,
        license,
        repository
      })),
      null,
      2
    )
  )
  return notices
}
