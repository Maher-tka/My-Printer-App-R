import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
assert.equal(manifest.build.appId, 'com.mahertka.myprinterapp.r.development')
assert.equal(manifest.build.productName, 'My Printer App-R Development')
assert.deepEqual(manifest.build.publish, [])
assert.equal(manifest.build.win.target, 'dir')
assert.equal(manifest.build.nsis, undefined)
assert.equal(manifest.build.fileAssociations, undefined)
assert.deepEqual(
  manifest.build.extraResources.map(({ to }) => to),
  [
    'licenses/YUNET-LICENSE.txt',
    'licenses/CLIPPER-BSL-1.0.txt',
    'rust/printer-app-r-geometry.exe',
    'rust/printer_app_r_geometry.wasm'
  ]
)
for (const name of ['fast-print-menu.ps1', 'fast-print-machine.ps1', 'fast-print-profiles.ps1']) {
  const script = await readFile(new URL(name, import.meta.url), 'utf8')
  assert.match(script, /MaherTkaAppR/)
  assert.doesNotMatch(script, /MaherTka[.\\]FastPrint|C7CD21F2|629B66DE|D8335FE6|8E20C856/i)
}
for (const name of [
  'release:win',
  'fast-print:install',
  'fast-print:remove',
  'fast-print:settings'
]) {
  assert.equal(
    manifest.scripts[name],
    'node scripts/migration-disabled.mjs',
    `${name} must remain disabled`
  )
}
console.log('App-R package identity and disabled commands passed.')
