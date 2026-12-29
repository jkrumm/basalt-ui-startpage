import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { basalt } from 'basalt-ui/vite'
import { defineConfig } from 'vite'

// The widgets in every state, for screenshots. The client's own build (vite.config.ts) does not know this page.
export default defineConfig({
  plugins: [react(), tailwindcss(), basalt()],
  build: { outDir: 'dist-gallery', rolldownOptions: { input: 'gallery.html' } },
})
