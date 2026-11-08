import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { configureDevelopmentIsolation } from './app-r-isolation.js'

const calls: string[] = []
const env: NodeJS.ProcessEnv = { PRINTER_ACCOUNT_MODE: 'production' }
const root = resolve('isolated-app-r-test')
const app = {
  isPackaged: false,
  getAppPath: () => root,
  setName: (name: string) => calls.push(`name:${name}`),
  setPath: (name: 'userData' | 'sessionData', path: string) => calls.push(`${name}:${path}`)
}
const data = configureDevelopmentIsolation(app, (path) => calls.push(`mkdir:${path}`), env)
const expected = resolve(root, 'tmp', 'app-r-user-data')
assert.equal(data, expected)
assert.deepEqual(calls, [
  `mkdir:${expected}`,
  'name:My Printer App-R Development',
  `userData:${expected}`,
  `sessionData:${expected}`
])
assert.equal(env.PRINTER_ACCOUNT_MODE, 'local-test')
const before = calls.length
assert.throws(() =>
  configureDevelopmentIsolation({ ...app, isPackaged: true }, () => calls.push('unsafe'), env)
)
assert.equal(
  calls.length,
  before,
  'Packaged mode must fail before changing storage or account settings'
)
assert.throws(() =>
  configureDevelopmentIsolation({ ...app, getAppPath: () => '' }, () => calls.push('unsafe'), env)
)
assert.equal(calls.length, before, 'Missing project path must fail before changing storage')
console.log('App-R development data isolation configuration passed.')
