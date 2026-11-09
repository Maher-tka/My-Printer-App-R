import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const result = spawnSync(
  'cargo',
  [
    'build',
    '--release',
    '--locked',
    '--offline',
    '--lib',
    '--target',
    'wasm32-unknown-unknown',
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
if (result.error || result.status !== 0) {
  throw (
    result.error ??
    new Error('Rust layout build failed. Install the wasm32-unknown-unknown Rust target.')
  )
}
