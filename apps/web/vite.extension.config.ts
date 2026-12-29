import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { basalt } from 'basalt-ui/vite'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { clientFiles } from './build/client-files.ts'

/** The client as the browser extension packs it: the same two inputs as the server's build, and the setup page. */
export default defineConfig({
  plugins: [react(), tailwindcss(), basalt({ themeScript: { file: true } }), clientFiles()],
  build: {
    outDir: 'dist-extension',
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        setup: resolve(import.meta.dirname, 'setup.html'),
      },
    },
  },
})
