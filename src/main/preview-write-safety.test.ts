import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertPreviewDirectory,
  assertPreviewFilePath,
  ensurePreviewRoot
} from './preview-write-safety.js'

const base = await mkdtemp(join(tmpdir(), 'app-r-preview-safety-'))
const appData = join(base, 'data')
const outside = join(base, 'outside')
await mkdir(appData)
await mkdir(outside)
const root = await ensurePreviewRoot(appData)
const child = join(root, 'jobs')
await mkdir(child)
const outsideFile = join(outside, 'original.json')
await writeFile(outsideFile, 'original')
await assertPreviewFilePath(root, join(child, 'new.json'))
await assertPreviewDirectory(root, child)
await assert.rejects(assertPreviewFilePath(root, outsideFile), /preview folder/)
await assert.rejects(assertPreviewFilePath(root, 'relative.json'), /absolute/)
await assert.rejects(assertPreviewDirectory(root, outside), /preview folder/)
await assert.rejects(
  assertPreviewFilePath(root, join(root, 'NUL.myprinter-booklet.json')),
  /valid preview file name/
)
await assert.rejects(
  assertPreviewFilePath(root, join(root, 'project.json:stream')),
  /valid preview file name/
)
await assert.rejects(assertPreviewFilePath(root, join(root, 'project.')), /valid preview file name/)
await assertPreviewFilePath(root, join(root, 'projet-école.json'))
const junction = join(root, 'outside-link')
let junctionCreated = false
try {
  await symlink(outside, junction, process.platform === 'win32' ? 'junction' : 'dir')
  junctionCreated = true
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
  console.warn('Junction escape test skipped: this environment does not permit junction creation.')
}
if (junctionCreated) {
  await assert.rejects(assertPreviewFilePath(root, join(junction, 'new.json')), /preview folder/)
  await assert.rejects(assertPreviewDirectory(root, junction), /preview folder/)
  await rmdir(junction)
}
await rm(outsideFile)
await rmdir(child)
await rmdir(root)
await rmdir(appData)
await rmdir(outside)
await rmdir(base)
console.log('Preview write path isolation passed.')
