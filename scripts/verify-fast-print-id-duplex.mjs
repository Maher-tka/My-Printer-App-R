import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// Hidden renderer with mocked printer IPC: no printer or spooler is called.
const root = resolve(import.meta.dirname, '..')
const rustLayout = process.env.ID_VERIFY_RUST_LAYOUT === '1'
const output = resolve(root, 'output/id-auto-duplex', rustLayout ? 'renderer-rust' : 'renderer')
process.chdir(root)
await mkdir(output, { recursive: true })

if (!process.versions.electron) {
  await mkdir(resolve(root, 'tmp'), { recursive: true })
  await writeFile(
    resolve(root, 'tmp/id-auto-duplex.html'),
    '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/tmp/id-auto-duplex.ts"></script></body></html>'
  )
  await writeFile(
    resolve(root, 'tmp/id-auto-duplex.ts'),
    `
import {idReviewDuplex,selectIdDriverPreset} from '/src/shared/fast-print-id-preset';
import {setLanguage} from '/src/renderer/src/i18n/language';
import {setThemePreference} from '/src/renderer/src/appearance/theme';
import {setPerformancePreset} from '/src/renderer/src/performance/performanceSettings';
const params=new URLSearchParams(location.search);
setLanguage(params.get('language')||'en');setThemePreference(params.get('theme')||'light');setPerformancePreset(params.get('performance')||'balanced');
const device={name:'EPSON WF-C879R Series',papers:['A4','A3'],color:true,duplex:true};
const profiles=[{id:'a'.repeat(32),name:'A4 tray — single-sided',printer:device.name,paper:'A4',color:true,landscape:false,duplex:'Simplex',usable:true},{id:'b'.repeat(32),name:'A3 tray — single-sided',printer:device.name,paper:'A3',color:false,landscape:false,duplex:'Simplex',usable:true}];
const canvas=document.createElement('canvas');canvas.width=450;canvas.height=280;const ctx=canvas.getContext('2d');ctx.fillStyle='#eeeeee';ctx.fillRect(0,0,450,280);ctx.fillStyle='#143c7a';ctx.fillRect(5,5,440,270);ctx.fillStyle='white';ctx.font='40px sans-serif';ctx.fillText('SAMPLE ID',80,140);
for(const [x,y,gray] of [[0,0,27],[360,0,71],[0,210,145],[360,210,212]]){
  ctx.fillStyle='rgb('+gray+','+gray+','+gray+')';
  ctx.fillRect(x,y,90,70);
}
const png=canvas.toDataURL('image/png'),crop=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
const back=document.createElement('canvas');back.width=back.height=500;
const backContext=back.getContext('2d');
backContext.fillStyle='#ff9300';backContext.fillRect(0,0,500,500);
const oppositeTurn=params.get('language')==='fr';
backContext.translate(oppositeTurn?130:370,oppositeTurn?440:60);
backContext.rotate(oppositeTurn?-Math.PI/2:Math.PI/2);
backContext.drawImage(canvas,0,0,380,240);
const side=id=>({sourceId:id,turns:0,crop,orientationVerified:true});
let preset={printer:device.name,paper:'A4',color:true,pagesPerSheet:1,mode:'id-card',profileId:profiles[0].id,profileName:profiles[0].name,duplex:idReviewDuplex(device.duplex)};
const state={sheets:[],submissions:[],presets:profiles,draft:null};
window.idDuplexProof=state;
window.fastPrint={
  source:async()=>({name:'ID test',files:[],preset,printers:[device],driverPresets:profiles,canReturnToSettings:true,canDuplex:true,canColor:true,idDraft:{version:1,sources:[{id:'front',name:'front.png',png},{id:'back',name:'back.png',png:back.toDataURL('image/png')}],sides:[side('front'),side('back')],active:0,color:true,duplex:true,idsPerSheet:2}}),
  readRustLayout:async()=>{
    if(!${rustLayout})return null;
    const response=await fetch('/tmp/cargo-target/wasm32-unknown-unknown/release/printer_app_r_geometry.wasm');
    return response.ok?new Uint8Array(await response.arrayBuffer()):null;
  },
  selectIdPreset:async(id,draft)=>{state.draft=draft;const chosen=profiles.find(p=>p.id===id);const result=selectIdDriverPreset({...preset,duplex:draft.duplex},chosen,device);preset=result.preset;return result},
  saveIdDraft:async(draft)=>{state.draft=draft},
  sheet:async(png)=>{state.sheets.push(png)},
  submit:async(options)=>{state.submissions.push({options,preset:{...preset},sheets:state.sheets.length});return{verified:true}},
  finish:async(error)=>{state.error=error},back:async()=>{}
};
void import('/src/renderer/src/fast-print/main.ts');
`
  )
  const { createServer } = await import('vite')
  const { default: react } = await import('@vitejs/plugin-react')
  const { spawn } = await import('node:child_process')
  const server = await createServer({
    configFile: false,
    root,
    plugins: [react()],
    resolve: { alias: { '@': resolve(root, 'src/renderer/src') } },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }
  })
  await server.listen()
  const env = {
    ...process.env,
    ID_DUPLEX_TEST_URL: `http://127.0.0.1:${server.httpServer.address().port}`
  }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(createRequire(import.meta.url)('electron'), [import.meta.filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  })
  child.once('exit', async (code) => {
    await server.close()
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow } = await import('electron')
  app.setPath('userData', resolve(output, '.verification-session'))
  app.disableHardwareAcceleration()
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      show: false,
      width: 1366,
      height: 768,
      webPreferences: { sandbox: false, offscreen: true, backgroundThrottling: false }
    })
    const run = (fn, ...args) =>
      win.webContents.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`)
    const wait = async (fn) => {
      for (let i = 0; i < 400; i++) {
        if (await run(fn)) return
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      throw Error('Timed out waiting for the ID editor')
    }
    const verifySheets = async (printed) => {
      const { idCopiesLayout, idCopyCenters } = await import('/src/shared/fast-print-id.ts')
      const layout = idCopiesLayout('A3', false, [56], 2, { gapMm: 10, marginMm: 10 })
      const urls = printed
        ? window.idDuplexProof.sheets
        : [...document.querySelectorAll('section')[1].querySelectorAll('img')].map((img) => img.src)
      if (urls.length !== 2) throw Error('Expected two ID sheets')
      for (const [side, url] of urls.entries()) {
        const image = new Image()
        image.src = url
        await image.decode()
        const sheet = document.createElement('canvas')
        sheet.width = image.width
        sheet.height = image.height
        const ctx = sheet.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(image, 0, 0)
        for (const center of idCopyCenters(layout, side === 1)) {
          for (const [dx, dy, expected] of [
            [-42, -25, 27],
            [42, -25, 71],
            [-42, 25, 145],
            [42, 25, 212],
            [46, 0, 255],
            [0, 29, 255]
          ]) {
            const x = Math.floor(((center.x + dx) * image.width) / layout.paperWidth)
            const y = Math.floor(((center.y + dy) * image.height) / layout.paperHeight)
            const value = ctx.getImageData(x, y, 1, 1).data[0]
            if (Math.abs(value - expected) > 2)
              throw Error(`Side ${side + 1} has the wrong crop or orientation at ${dx},${dy}`)
          }
        }
      }
    }
    try {
      const cases = [
        [1366, 768, 'en', 'light', 'balanced'],
        [1920, 1080, 'fr', 'dark', 'balanced'],
        [1366, 768, 'ar', 'dark', 'low-end']
      ]
      const results = []
      for (const [width, height, language, theme, performance] of cases) {
        win.setContentSize(width, height)
        await win.loadURL(
          `${process.env.ID_DUPLEX_TEST_URL}/tmp/id-auto-duplex.html?language=${language}&theme=${theme}&performance=${performance}`
        )
        await wait(() => {
          if (window.idDuplexProof?.error) throw Error(window.idDuplexProof.error)
          const print = document.querySelector('[data-tool-header] button[aria-describedby]')
          return Boolean(print && !print.disabled && document.getElementById('id-driver-preset'))
        })
        assert.equal(
          await run(async () => {
            const { getRustLayoutModule } = await import('/src/renderer/src/rust-layout/engine.ts')
            return Boolean(getRustLayoutModule())
          }),
          rustLayout,
          'Fast Print started with the wrong layout engine'
        )
        const result = await run(async () => {
          const change = (select, value) => {
            const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
            setter.call(select, value)
            select.dispatchEvent(new Event('change', { bubbles: true }))
          }
          const pause = () => new Promise((resolve) => setTimeout(resolve, 150))
          const preset = document.getElementById('id-driver-preset')
          const duplex = [...document.querySelectorAll('select')].find((select) =>
            [...select.options].some((option) => option.value === 'auto')
          )
          if (!duplex || duplex.value !== 'auto') throw Error('Automatic duplex is not selected')
          change(preset, 'b'.repeat(32))
          await pause()
          if (duplex.value !== 'auto')
            throw Error('A simplex stock preset disabled automatic duplex')
          change(duplex, 'manual')
          await pause()
          change(preset, 'a'.repeat(32))
          await pause()
          if (duplex.value !== 'manual')
            throw Error('A preset discarded the explicit manual choice')
          change(duplex, 'auto')
          await pause()
          change(preset, 'b'.repeat(32))
          await pause()
          if (duplex.value !== 'auto') throw Error('Automatic duplex was not retained')
          return {
            printer: document.getElementById('id-printer').value,
            preset: preset.value,
            duplex: duplex.value,
            rtl: document.documentElement.dir === 'rtl',
            overflow: document.documentElement.scrollWidth > innerWidth
          }
        })
        assert.equal(result.printer, 'EPSON WF-C879R Series')
        assert.equal(result.duplex, 'auto')
        assert.equal(result.preset, 'b'.repeat(32))
        assert.equal(result.rtl, language === 'ar')
        assert.equal(result.overflow, false)
        // Start with a missed automatic crop and set the four back corners in screen order.
        await run(async () => {
          const editor = document.querySelector('section')
          editor.querySelectorAll('[role="group"] button')[1].click()
          await new Promise(requestAnimationFrame)
          const handles = [...editor.querySelectorAll('button[title][style*="left"]')]
          if (handles.length !== 4) throw Error('Expected four crop handles')
          for (const [i, handle] of handles.entries()) {
            handle.focus()
            const move = async (key, count) => {
              for (let step = 0; step < count; step++) {
                handle.dispatchEvent(
                  new KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true })
                )
                await Promise.resolve()
              }
            }
            await move(i === 0 || i === 3 ? 'ArrowRight' : 'ArrowLeft', 13)
            await move(i < 2 ? 'ArrowDown' : 'ArrowUp', 6)
          }
        })
        if (language === 'fr')
          await run(() => document.querySelector('[data-id-sheet-rotate="1"]').click())
        await run(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        )
        await run(verifySheets, false)
        await writeFile(
          resolve(output, `${width}-${language}-${theme}.png`),
          (await win.webContents.capturePage()).toPNG()
        )
        await run(() =>
          document.querySelector('[data-tool-header] button[aria-describedby]').click()
        )
        await wait(() => window.idDuplexProof.submissions.length === 1)
        const submission = await run(() => window.idDuplexProof.submissions[0])
        assert.equal(submission.options.duplex, true)
        assert.equal(submission.preset.profileId, 'b'.repeat(32))
        assert.equal(submission.preset.paper, 'A3')
        assert.equal(submission.sheets, 2)
        await run(verifySheets, true)
        const savedCrop = await run(() => window.idDuplexProof.draft.sides[1].crop)
        assert.deepEqual(
          savedCrop.map(({ x, y }) => [Math.round(x * 500), Math.round(y * 500)]),
          [
            [130, 60],
            [370, 60],
            [370, 440],
            [130, 440]
          ]
        )
        results.push({
          width,
          height,
          language,
          theme,
          performance,
          ...result,
          submission,
          manualBackCrop: true
        })
      }
      await writeFile(
        resolve(output, 'results.json'),
        JSON.stringify({ simulatedPrinter: true, hardwareJobs: 0, rustLayout, results }, null, 2)
      )
      console.log(
        'ID preset, manual back crop and automatic-duplex checks passed; all submissions were mocked.'
      )
      win.destroy()
      app.quit()
    } catch (error) {
      console.error(error)
      await writeFile(resolve(output, 'failure.png'), (await win.webContents.capturePage()).toPNG())
      win.destroy()
      app.exit(1)
    }
  })
}
