import assert from 'node:assert/strict'
import { buildEditorOverlays } from './pdfEditorExport'

async function main(): Promise<void> {
  let opens = 0
  let closes = 0
  const withDocument = async <T>(
    work: (
      getDimensions: (page: number) => Promise<{ width: number; height: number }>
    ) => Promise<T>
  ): Promise<T> => {
    opens++
    try {
      return await work(async (page) => ({ width: page + 100, height: 200 }))
    } finally {
      closes++
    }
  }
  const elements = [
    { page: 3, id: 'a' },
    { page: 1, id: 'b' },
    { page: 3, id: 'c' }
  ]
  const result = await buildEditorOverlays(elements, withDocument, async (page, group, size) => ({
    page,
    ids: group.map((item) => item.id),
    width: size.width
  }))
  assert.deepEqual(result, [
    { page: 3, ids: ['a', 'c'], width: 103 },
    { page: 1, ids: ['b'], width: 101 }
  ])
  assert.equal(opens, 1)
  assert.equal(closes, 1)
  assert.deepEqual(await buildEditorOverlays([], withDocument, async () => null), [])
  assert.equal(opens, 1)
  const abort = new AbortController()
  await assert.rejects(
    buildEditorOverlays(
      elements,
      withDocument,
      async () => {
        abort.abort()
        return null
      },
      abort.signal
    ),
    { name: 'AbortError' }
  )
  assert.equal(closes, 2)
  await assert.rejects(
    buildEditorOverlays(elements, withDocument, async () => {
      throw new Error('render failure')
    }),
    /render failure/
  )
  assert.equal(closes, 3)
}
void main()
