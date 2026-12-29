import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { basalt } from 'basalt-ui/vite'
import { defineConfig } from 'vite'

// The public demo (docs/concept.md, The demo): the page over the invented data, as static files with no server.
export default defineConfig({
  plugins: [react(), tailwindcss(), basalt({ codeLanguages: ['yaml'] })],
  build: { outDir: 'dist-demo', rolldownOptions: { input: 'demo.html' } },
})
