import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { dirname } from 'node:path'
import { rmdir, unlink } from 'node:fs/promises'
import { downloadRelease, invalidDownload, accessError } from './update-download.js'

const original = globalThis.fetch
const data = 'example installer'
const digest = 'sha256:' + createHash('sha256').update(data).digest('hex')
const saved = {
  file: process.env.PORTABLE_EXECUTABLE_FILE,
  dir: process.env.PORTABLE_EXECUTABLE_DIR
}
try {
  for (const portable of [false, true]) {
    if (portable) {
      process.env.PORTABLE_EXECUTABLE_FILE = process.execPath
      process.env.PORTABLE_EXECUTABLE_DIR = dirname(process.execPath)
    } else delete process.env.PORTABLE_EXECUTABLE_FILE
    const name = 'My.Printer.App-R.' + (portable ? 'Portable' : 'Setup') + '.0.3.11.exe'
    const asset = { name, state: 'uploaded', size: data.length, digest }
    let payload = data
    globalThis.fetch = async (url, init) => {
      assert.equal(new Headers(init?.headers).has('Authorization'), false)
      if (
        String(url) ===
        'https://api.github.com/repos/Maher-tka/My-Printer-App-R/releases/tags/v0.3.11'
      )
        return Response.json({ tag_name: 'v0.3.11', draft: false, assets: [asset] })
      assert.equal(
        String(url),
        'https://github.com/Maher-tka/My-Printer-App-R/releases/download/v0.3.11/' + name
      )
      return new Response(payload)
    }
    const progress: number[] = []
    const run = () => downloadRelease('0.3.11', (n) => progress.push(n))
    const result = await run()
    assert.equal(result.hash, digest.slice(7))
    assert.equal(result.portable, portable ? process.execPath : undefined)
    assert.equal(progress.at(-1), 99)
    await unlink(result.path)
    await rmdir(dirname(result.path))
    for (payload of [data.slice(1), data + '!', data.toUpperCase()])
      await assert.rejects(run, { message: invalidDownload })
    globalThis.fetch = async () => new Response(null, { status: 404 })
    await assert.rejects(run, { message: accessError })
  }
} finally {
  globalThis.fetch = original
  if (saved.file === undefined) delete process.env.PORTABLE_EXECUTABLE_FILE
  else process.env.PORTABLE_EXECUTABLE_FILE = saved.file
  if (saved.dir === undefined) delete process.env.PORTABLE_EXECUTABLE_DIR
  else process.env.PORTABLE_EXECUTABLE_DIR = saved.dir
}
console.log(
  'Public Setup and Portable downloads, missing release, size checks and checksum checks passed.'
)
