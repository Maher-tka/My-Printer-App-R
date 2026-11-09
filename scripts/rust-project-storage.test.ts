import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { writeJsonAtomically } from '../src/main/atomic-json'
import { writeExportFile } from '../src/main/export-files'
import { configureRustFileStorage, stageFileWithRust } from '../src/main/rust-file-storage'

const worker = resolve(
  'tmp',
  'cargo-target',
  'debug',
  process.platform === 'win32' ? 'printer-app-r-geometry.exe' : 'printer-app-r-geometry'
)
const folder = await mkdtemp(join(tmpdir(), 'app-r-rust-storage-'))
const target = join(folder, 'proof.myprinter-booklet.json')
const first = { name: 'Café · الطباعة', pages: [4, 1, 2, 3] }
const second = { name: 'Revised', pages: [1, 4, 3, 2] }
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
const stage = join(folder, `.proof.${randomUUID()}.tmp`)

assert.equal(await stageFileWithRust(worker, stage, json(first)), true)
assert.equal(await readFile(stage, 'utf8'), json(first))
await rm(stage)
configureRustFileStorage(worker)
await writeJsonAtomically(target, first, { backupExisting: true })
await writeJsonAtomically(target, second, { backupExisting: true })
assert.equal(await readFile(target, 'utf8'), json(second))
assert.equal(await readFile(`${target}.bak`, 'utf8'), json(first))
const reject = spawnSync(worker, ['--stage-file', target, '1'], { input: 'x', windowsHide: true })
assert.notEqual(reject.status, 0, 'the stage command may only create a private temporary file')
assert.equal(await readFile(target, 'utf8'), json(second))
const exportPath = join(folder, 'opaque.pdf')
const binary = Uint8Array.of(37, 80, 68, 70, 0, 128, 255)
await writeExportFile(exportPath, binary)
assert.deepEqual(await readFile(exportPath), Buffer.from(binary))
await rm(exportPath)
configureRustFileStorage(resolve('tmp', 'missing-worker'))
await writeJsonAtomically(target, first, { backupExisting: true })
assert.equal(await readFile(target, 'utf8'), json(first))
assert.equal(await readFile(`${target}.bak`, 'utf8'), json(second))
assert.deepEqual((await readdir(folder)).sort(), [
  'proof.myprinter-booklet.json',
  'proof.myprinter-booklet.json.bak'
])
await rm(target)
await rm(`${target}.bak`)
await rmdir(folder)
console.log(
  'Rust stages the exact project bytes, preserves Unicode and atomic backups, and falls back safely.'
)
