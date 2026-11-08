import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Renderer-only preview. No Electron preload, desktop APIs, printer integration,
// production data paths, or network listening outside this machine.
export default defineConfig({
  root: resolve('src/renderer'),
  envDir: resolve('.'),
  resolve: {
    alias: {
      '@': resolve('src/renderer/src'),
      '@renderer': resolve('src/renderer/src')
    }
  },
  plugins: [
    react(),
    {
      name: 'app-r-preview-notice',
      transformIndexHtml(html) {
        return html.replace(
          '<body>',
          `<body><div role="status" style="background:#9a3412;color:white;text-align:center;font:600 14px system-ui;padding:8px">App-R browser preview — desktop printing, printer settings and native actions are unavailable.</div>`
        )
      }
    }
  ],
  server: { host: '127.0.0.1', port: 5199, strictPort: true, open: false }
})
