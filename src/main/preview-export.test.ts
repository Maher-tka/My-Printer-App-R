import assert from 'node:assert/strict'
import { lstat, mkdtemp, mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assertPreviewFilePath, ensurePreviewRoot } from './preview-write-safety.js'
import { planPreviewExports } from './preview-export.js'
import { writeExportFile } from './export-files.js'

const base = await mkdtemp(join(tmpdir(), 'app-r-export-plan-'))
const data = join(base, 'data')
const outside = join(base, 'original')
await mkdir(data)
await mkdir(outside)
const root = await ensurePreviewRoot(data)
const protectedFile = join(outside, 'job.pdf')
await writeFile(protectedFile, 'keep original')
const files = [{ fileName: 'job.pdf', bytes: new Uint8Array([1, 2, 3]) }]
const plan = await planPreviewExports(root, root, files)
assert.equal(plan[0].filePath, join(root, 'job.pdf'))
await assertPreviewFilePath(root, plan[0].filePath)
await writeExportFile(plan[0].filePath, plan[0].bytes)
assert.deepEqual(await readFile(plan[0].filePath), Buffer.from([1, 2, 3]))
await assert.rejects(planPreviewExports(root, outside, files), /preview folder/)
await assert.rejects(
  planPreviewExports(root, root, [{ ...files[0], fileName: '../original/job.pdf' }]),
  /Invalid output/
)
await assert.rejects(
  planPreviewExports(root, root, [
    { ...files[0], fileName: 'not-created/job.pdf' },
    { ...files[0], fileName: 'not-created' }
  ]),
  /both a file and a folder/
)
await assert.rejects(lstat(join(root, 'not-created')), { code: 'ENOENT' })
const nested = await planPreviewExports(root, root, [
  { ...files[0], fileName: 'new/sheets/job.pdf' }
])
assert.equal(nested[0].filePath, join(root, 'new', 'sheets', 'job.pdf'))
await writeExportFile(nested[0].filePath, nested[0].bytes)
assert.deepEqual(await readFile(nested[0].filePath), Buffer.from([1, 2, 3]))
assert.equal(await readFile(protectedFile, 'utf8'), 'keep original')
await rm(plan[0].filePath)
await rm(protectedFile)
await rm(nested[0].filePath)
await rmdir(join(root, 'new', 'sheets'))
await rmdir(join(root, 'new'))
await rmdir(root)
await rmdir(data)
await rmdir(outside)
await rmdir(base)
console.log('Preview export destination planning passed.')
