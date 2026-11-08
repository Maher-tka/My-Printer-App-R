import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  blanksNeededForBooklet,
  generateBookletSheets
} from '../src/renderer/src/tools/booklet-montage/lib/bookletImposition.js'
import {
  DEFAULT_CREEP_SETTINGS,
  getSlotCreepTranslationMm
} from '../src/renderer/src/tools/booklet-montage/lib/creepCompensation.js'
import type {
  BookletReadingDirection,
  CreepSettings
} from '../src/renderer/src/tools/booklet-montage/types.js'

interface FixtureSheet {
  front: Array<number | null>
  back: Array<number | null>
  leftShiftMm: number
  rightShiftMm: number
}
interface FixtureCase {
  name: string
  pageCount: number
  direction: BookletReadingDirection
  creep: Partial<CreepSettings>
  sheets: FixtureSheet[]
}
const fixturePath = fileURLToPath(new URL('./fixtures/booklet-baseline.json', import.meta.url))
const fixture = JSON.parse(await readFile(fixturePath, 'utf8')) as {
  schema: string
  version: number
  cases: FixtureCase[]
}
assert.equal(fixture.schema, 'app-r-booklet-baseline')
assert.equal(fixture.version, 1)
assert(fixture.cases.length > 0)
for (const test of fixture.cases) {
  const pages: Array<number | null> = Array.from({ length: test.pageCount }, (_, i) => i + 1)
  pages.push(...Array<null>(blanksNeededForBooklet(pages.length)).fill(null))
  const sheets = generateBookletSheets(pages, test.direction)
  const creep: CreepSettings = { ...DEFAULT_CREEP_SETTINGS, ...test.creep }
  assert.equal(sheets.length, test.sheets.length, `${test.name}: sheet count`)
  sheets.forEach((sheet, index) => {
    const expected = test.sheets[index]
    assert.deepEqual(
      [sheet.front.left.page, sheet.front.right.page],
      expected.front,
      `${test.name}: sheet ${index + 1} front`
    )
    assert.deepEqual(
      [sheet.back.left.page, sheet.back.right.page],
      expected.back,
      `${test.name}: sheet ${index + 1} back`
    )
    for (const side of [sheet.front, sheet.back]) {
      assert(
        Math.abs(getSlotCreepTranslationMm(side, 'left', creep) - expected.leftShiftMm) < 1e-9,
        `${test.name}: left shift`
      )
      assert(
        Math.abs(getSlotCreepTranslationMm(side, 'right', creep) - expected.rightShiftMm) < 1e-9,
        `${test.name}: right shift`
      )
    }
  })
}
assert.deepEqual(generateBookletSheets([]), [])
assert.throws(() => generateBookletSheets([1, 2, 3]), /divisible by 4/)
console.log(
  `Booklet baseline passed: ${fixture.cases.length} fixture cases, LTR/RTL, blanks, and creep.`
)
