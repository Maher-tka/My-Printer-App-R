import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { WorkshopFolder } from '../src/main/workshop-folder.js'
import { BookFolders, bookFolderArgument } from '../src/main/book-folders.js'
import { bookFolderName } from '../src/shared/book-folder.js'
import { localTasks, nextDay, taskPriority, workshopRows } from '@/jobs/workshopTasks'
import { createEmptyJob } from '@/jobs/jobWorkflow'
import { bookAmounts, bookQuote, paymentLabel } from '@/jobs/bookPricing'
import { createProjectPrinterJob } from '@/jobs/projectJob'
import { sanitizeShopBackupRendererData } from '../src/shared/shop-backup-validation.js'
import { normalizeStoredJobs } from '@/jobs/jobStorage'
import { parseTasks } from '../src/shared/workshop-tasks.js'

const rate = { pages: 120, pageRate: 0.3, coverRate: 12 }
assert.deepEqual(bookAmounts(rate, 2), { cover: 24, pages: 72, total: 96 })
assert.equal(bookQuote(rate, 2, 25).remainingAmount, 71)
assert.equal(bookQuote({ ...rate, pages: 7, pageRate: 0.255 }, 3, 0.005).remainingAmount, 41.35)
assert.equal(paymentLabel(96, 0), 'Unpaid')
assert.equal(paymentLabel(96, 96), 'Paid')
assert.equal(paymentLabel(96, 25), 'Deposit')
assert.equal(nextDay('2026-12-31'), '2027-01-01')
assert.equal(taskPriority('2027-01-01', '2026-12-31'), 'Tomorrow')
assert.equal(taskPriority('2027-01-01', '2027-01-01'), 'Today')
assert.equal(taskPriority('2027-01-01', '2027-01-02'), 'Overdue')
assert.equal(taskPriority(undefined, '2026-12-31'), 'Flexible')
const base = {
  ...createEmptyJob(),
  jobTitle: 'Sample',
  customerName: 'Demo',
  phoneNumber: '00123',
  notes: 'Collect at noon',
  deadline: '2026-12-31',
  localProjectPath: 'private-path',
  exportPaths: ['private-export'],
  thumbnailPreview: 'private-thumbnail',
  customerId: 'private-id'
}
const jobs = (['hardcover', 'softcover', 'cutter', 'card'] as const).map((tool) => ({
  ...base,
  id: tool,
  tool,
  ...(tool.endsWith('cover') ? { bookPricing: rate, quote: bookQuote(rate, 2, 25) } : {})
}))
assert.deepEqual(normalizeStoredJobs(jobs), jobs)
assert.deepEqual(sanitizeShopBackupRendererData({ jobs }).jobs, jobs)
assert.deepEqual(
  localTasks([base, { ...jobs[0], status: 'delivered' }, { ...jobs[1], status: 'canceled' }]),
  []
)
const saved = createProjectPrinterJob({
  existing: jobs[2],
  id: jobs[2].id,
  tool: 'cutter',
  title: 'File',
  filePath: 'new-path',
  createdAt: base.createdAt
})
assert.equal(saved.notes, base.notes)
assert.equal(saved.deadline, base.deadline)
assert.equal(saved.customerName, base.customerName)
assert.equal(saved.localProjectPath, 'new-path')
const tasks = localTasks(jobs)
assert.equal(tasks[0].paid, 25)
assert.equal(tasks[0].total, 96)
assert.throws(() => parseTasks([tasks[0], tasks[0]]))
assert.throws(() => parseTasks([{ ...tasks[0], quantity: -1 }]))
assert.throws(() => parseTasks([{ ...tasks[0], bookPricing: { pages: 'bad' } }]))
assert.deepEqual(
  workshopRows(
    [{ ...tasks[1], deadline: undefined }, tasks[2], { ...tasks[3], deadline: '2026-12-30' }],
    []
  ).map((t) => t.tool),
  ['card', 'cutter', 'softcover']
)

const temp = resolve('tmp')
await mkdir(temp, { recursive: true })
const root = await mkdtemp(join(temp, 'app-r-workshop-'))
try {
  const source = join(root, 'Mémoire client')
  const files = ['front.pdf', 'chapitre.docx', 'ملخص.pdf', 'resume.pdf', 'back.pdf', 'last.docx']
  await mkdir(source)
  for (const name of files) await writeFile(join(source, name), 'original-' + name)
  const bookFolders = new BookFolders({ seal: (value) => value, unseal: (value) => value }, [root])
  assert.equal(bookFolderArgument(['app.exe', '--book-folder', '--', source]), source)
  assert.equal(bookFolderArgument(['app.exe', '--book-folder', '--', '..']), undefined)
  assert.equal(bookFolderArgument(['app.exe', '--book-folder', '--', source, root]), undefined)
  await assert.rejects(bookFolders.select(root))
  await assert.rejects(bookFolders.select(join(source, 'front.pdf')))
  const link = await bookFolders.select(source)
  const renameTo = bookFolderName('Samia: /Test', 3, '22 111 222')
  assert.equal(renameTo, 'Samia Test - 3 copies - 22 111 222')
  assert.equal(
    (await bookFolders.rename({ ...link, renameTo: '../Outside - 2 copies' })).problem,
    'unavailable'
  )
  assert.equal((await bookFolders.rename({ ...link, path: root, renameTo })).problem, 'unavailable')
  const target = join(root, renameTo)
  await mkdir(target)
  assert.equal((await bookFolders.rename({ ...link, renameTo })).problem, 'occupied')
  assert.equal((await readdir(source)).length, 6)
  await rmdir(target)
  await writeFile(join(root, 'front.pdf'), 'do not replace')
  await writeFile(join(root, 'extra.pdf'), 'copied')
  assert.deepEqual(
    await bookFolders.addFiles(link, [join(root, 'front.pdf'), join(root, 'extra.pdf')]),
    { added: 1, skipped: 1 }
  )
  const moved = await bookFolders.rename({ ...link, renameTo })
  assert.equal(moved.path, target)
  for (const name of files)
    assert.equal(await readFile(join(target, name), 'utf8'), 'original-' + name)
  assert.equal(await readFile(join(root, 'extra.pdf'), 'utf8'), 'copied')
  assert.equal(await readFile(join(target, 'extra.pdf'), 'utf8'), 'copied')
  await mkdir(source)
  assert.equal(
    (await bookFolders.rename({ ...link, renameTo })).path,
    target,
    'recover after a completed rename'
  )
  assert.equal(
    (await bookFolders.rename({ ...link, renameTo: bookFolderName('Other', 2, '') })).problem,
    'unavailable',
    'do not rename a replacement folder'
  )
  const reminder = localTasks([{ ...jobs[0], bookFolder: moved, backInstruction: 'resume' }])
  assert.equal(reminder[0].backInstruction, 'resume')
  assert.equal('bookFolder' in reminder[0], false)
  assert.equal('bookFolder' in parseTasks([{ ...reminder[0], bookFolder: moved }])[0], false)
  console.log(
    'Book folder permissions, collision handling, document preservation, recovery and reminders passed.'
  )
  const share = join(root, 'shop')
  await mkdir(share)
  const pcs = Array.from(
    { length: 4 },
    (_, i) => new WorkshopFolder(join(root, 'pc' + i + '.json'), 'PC-' + i)
  )
  const lists = pcs.map((_, i) =>
    Array.from({ length: 10 }, (_, j) => ({
      ...tasks[0],
      id: i + '-' + j,
      secret: 'private-test',
      bookPricing: { ...rate, secret: 'private-details' }
    }))
  )
  assert.equal((await pcs[0].sync(lists[0])).folder, undefined)
  assert.deepEqual(await readdir(share), [])
  await Promise.all(
    pcs.map(async (pc, i) => {
      await pc.connect(share)
      await pc.sync(lists[i])
    })
  )
  const snapshots = await readdir(share)
  assert.equal(snapshots.length, 4)
  for (const name of snapshots)
    assert.doesNotMatch(await readFile(join(share, name), 'utf8'), /private-/)
  const again = new WorkshopFolder(join(root, 'pc0.json'), 'PC-0')
  const state = await again.sync(lists[0])
  assert.equal(state.peers.length, 3)
  const all = workshopRows(lists[0], state.peers)
  assert.equal(all.length, 40)
  assert.equal(
    all.reduce((sum, row) => sum + row.quantity, 0),
    80
  )
  assert.equal(all.filter((row) => !row.pc).length, 10)
  assert.equal(new Set(all.map((row) => row.id)).size, 40)
  await pcs[1].sync(tasks)
  assert.equal(workshopRows(lists[0], (await again.sync(lists[0])).peers).length, 34)
  await pcs[1].sync([])
  assert.equal(workshopRows(lists[0], (await again.sync(lists[0])).peers).length, 30)
  await writeFile(join(share, 'app-r-tasks-00000000-0000-0000-0000-000000000000.json'), 'bad')
  assert.equal((await again.sync(lists[0])).skipped, 1)
  await again.disconnect()
  assert.equal((await again.sync(lists[0])).folder, undefined)
  assert.equal((await pcs[2].sync(lists[2])).peers.length, 2)
  const offline = join(root, 'temporary')
  await mkdir(offline)
  await again.connect(offline)
  await rmdir(offline)
  assert.equal((await again.sync(lists[0])).problem, 'offline')
  await mkdir(offline)
  assert.equal((await again.sync(lists[1])).problem, undefined)
  assert.equal((await readdir(offline)).length, 1)
} finally {
  assert.equal(dirname(resolve(root)), temp)
  await rm(root, { recursive: true, force: true })
}
console.log('Workshop orders, pricing, priority, backup and four-PC shared folder passed.')
