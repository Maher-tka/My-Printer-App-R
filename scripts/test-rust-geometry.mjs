import { mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const outputDir = join(root, 'tmp', 'rust-geometry-tests')
mkdirSync(outputDir, { recursive: true })
const executable = join(
  outputDir,
  process.platform === 'win32' ? 'geometry-tests.exe' : 'geometry-tests'
)
const compiler = spawnSync(
  'rustc',
  ['--edition=2021', '--test', join(root, 'rust-engine', 'src', 'lib.rs'), '-o', executable],
  { cwd: root, stdio: 'inherit', windowsHide: true }
)
if (compiler.error || compiler.status !== 0) {
  console.error(compiler.error?.message ?? 'Rust geometry test compilation failed.')
  process.exit(compiler.status || 1)
}
const tests = spawnSync(executable, [], { cwd: root, stdio: 'inherit', windowsHide: true })
if (tests.error || tests.status !== 0) {
  console.error(tests.error?.message ?? 'Rust geometry tests failed.')
  process.exit(tests.status || 1)
}
