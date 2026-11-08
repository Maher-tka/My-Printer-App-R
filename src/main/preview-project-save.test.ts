import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeJsonAtomically } from './atomic-json.js'
import { choosePreviewProjectSavePath } from './preview-project-save.js'
import { ensurePreviewRoot } from './preview-write-safety.js'

const base = await mkdtemp(join(tmpdir(), 'app-r-save-'))
const data = join(base, 'data')
const outside = join(base, 'legacy')
await mkdir(data)
await mkdir(outside)
const root = await ensurePreviewRoot(data)
const original = join(outside, 'job.myprinter-booklet.json')
const copy = join(root, 'job.myprinter-booklet.json')
await writeFile(original, 'legacy project: must not change')
let prompts = 0
const chosen = await choosePreviewProjectSavePath(
  root,
  original,
  async () => {
    prompts += 1
    return copy
  },
  (path) => path
)
assert.equal(chosen, copy)
assert.equal(prompts, 1, 'An external project must prompt for a preview copy')
await writeJsonAtomically(chosen!, { preview: true })
assert.equal(await readFile(original, 'utf8'), 'legacy project: must not change')
assert.equal(JSON.parse(await readFile(copy, 'utf8')).preview, true)
const existing = await choosePreviewProjectSavePath(
  root,
  copy,
  async () => {
    throw new Error('An existing preview project should not prompt')
  },
  (path) => path
)
assert.equal(existing, copy)
assert.equal(
  await choosePreviewProjectSavePath(
    root,
    original,
    async () => null,
    (path) => path
  ),
  null
)
await assert.rejects(
  choosePreviewProjectSavePath(
    root,
    original,
    async () => original,
    (path) => path
  ),
  /preview folder/
)
const junction = join(root, 'legacy-link')
let created = false
try {
  await symlink(outside, junction, process.platform === 'win32' ? 'junction' : 'dir')
  created = true
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
  console.warn('Preview save junction test skipped: junction creation is not permitted.')
}
if (created) {
  await assert.rejects(
    choosePreviewProjectSavePath(
      root,
      null,
      async () => join(junction, 'new.json'),
      (path) => path
    ),
    /preview folder/
  )
  await rmdir(junction)
}
await rm(copy)
await rm(original)
await rmdir(root)
await rmdir(data)
await rmdir(outside)
await rmdir(base)
console.log('Preview project Save As isolation passed.')
