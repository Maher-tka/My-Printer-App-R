import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const PDF_JS_DECODER_ASSET_NAMES = new Set([
  'openjpeg.wasm',
  'openjpeg_nowasm_fallback.js',
  'jbig2.wasm',
  'qcms_bg.wasm'
])

// Tesseract selects these sibling scripts by filename at runtime. They are only
// loaded for scanned front covers; keep them local in development and releases.
const OCR_CORE_ASSET_NAMES = new Set([
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js'
])

export default defineConfig(({ command, mode }) => {
  // The development server opts in to the isolated Electron preview.
  if (command === 'serve') {
    process.env.APP_R_DEV_PREVIEW = '1'
    delete process.env.ELECTRON_RUN_AS_NODE
  }
  const packagedPreview = mode === 'app-r-preview'
  const fullBuild = mode === 'app-r-full'
  const env: Record<string, string> = packagedPreview ? {} : loadEnv(mode, process.cwd(), '')
  const accountKey = env.PRINTER_SUPABASE_PUBLISHABLE_KEY ?? ''
  if (fullBuild && (!env.PRINTER_SUPABASE_URL || !accountKey)) {
    throw new Error('App-R full builds require the existing Supabase URL and publishable key.')
  }
  if (fullBuild && URL.parse(env.PRINTER_SUPABASE_URL)?.protocol !== 'https:') {
    throw new Error('App-R full builds require an HTTPS Supabase URL.')
  }
  if (accountKey && !accountKey.startsWith('sb_publishable_')) {
    let isLegacyAnon = false
    try {
      isLegacyAnon =
        JSON.parse(Buffer.from(accountKey.split('.')[1], 'base64url').toString()).role === 'anon'
    } catch {
      /* Only public keys may be embedded in a desktop build. */
    }
    if (!isLegacyAnon)
      throw new Error(
        'PRINTER_SUPABASE_PUBLISHABLE_KEY must be a publishable/anon key. Refusing to bundle a secret key.'
      )
  }
  return {
    main: {
      define: {
        __APP_R_PACKAGED_PREVIEW__: JSON.stringify(packagedPreview),
        __APP_R_FULL_BUILD__: JSON.stringify(fullBuild),
        __PRINTER_SUPABASE_URL__: JSON.stringify(env.PRINTER_SUPABASE_URL ?? ''),
        __PRINTER_SUPABASE_KEY__: JSON.stringify(env.PRINTER_SUPABASE_PUBLISHABLE_KEY ?? ''),
        __PRINTER_DEV_UNLOCK__: JSON.stringify(
          mode === 'development' && env.VITE_DEV_UNLOCK_ALL === 'true'
        )
      },
      plugins: [externalizeDepsPlugin()]
    },
    preload: {
      plugins: [externalizeDepsPlugin()],
      build: {
        rollupOptions: {
          input: {
            index: resolve('src/preload/index.ts'),
            'fast-print': resolve('src/preload/fast-print.ts')
          },
          output: { format: 'cjs', entryFileNames: '[name].cjs' }
        }
      }
    },
    renderer: {
      // Prebundle the PDF worker dependency so the first roll export does
      // not trigger a Vite reload in the desktop development preview.
      optimizeDeps: { include: ['pdf-lib/cjs/api/svgPath'] },
      resolve: {
        alias: {
          '@': resolve('src/renderer/src'),
          '@renderer': resolve('src/renderer/src')
        }
      },
      plugins: [react()],
      build: {
        rollupOptions: {
          input: {
            index: resolve('src/renderer/index.html'),
            'fast-print': resolve('src/renderer/fast-print.html')
          },
          output: {
            manualChunks: (id) => {
              if (id.replace(/\\/g, '/').endsWith('/hardcover-cover/lib/spineDetection.ts'))
                return 'cover-text-detection'
            },
            assetFileNames: (assetInfo) => {
              const assetName = assetInfo.name?.split('/').pop() ?? ''
              return PDF_JS_DECODER_ASSET_NAMES.has(assetName) ||
                OCR_CORE_ASSET_NAMES.has(assetName)
                ? 'assets/[name][extname]'
                : 'assets/[name]-[hash][extname]'
            }
          }
        }
      }
    }
  }
})
