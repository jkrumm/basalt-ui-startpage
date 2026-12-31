import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { basalt } from 'basalt-ui/vite'
import { defineConfig } from 'vite'
import { clientFiles } from './build/client-files.ts'

export default defineConfig({
  // The theme script as a file: the browser extension packs this build, and its CSP runs no inline script.
  plugins: [react(), tailwindcss(), basalt({ themeScript: { file: true } }), clientFiles()],
  // Every browser this page is for preloads modules itself; one that does not loads them when the import runs.
  build: { modulePreload: { polyfill: false } },
})
