import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const cargo = spawnSync(
  'cargo',
  ['test', '--offline', '--manifest-path', join(root, 'rust-engine', 'Cargo.toml')],
  {
    cwd: root,
    env: { ...process.env, CARGO_TARGET_DIR: join(root, 'tmp', 'cargo-target') },
    stdio: 'inherit',
    windowsHide: true
  }
)
if (cargo.error || cargo.status !== 0) {
  console.error(
    cargo.error?.message ?? 'Rust worker tests failed; check Rust and cached dependencies.'
  )
  process.exit(cargo.status || 1)
}
const comparison = spawnSync(process.execPath, [join(root, 'scripts', 'check-rust-worker.mjs')], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true
})
if (comparison.error || comparison.status !== 0) {
  console.error(comparison.error?.message ?? 'Rust worker comparison failed.')
  process.exit(comparison.status || 1)
}
