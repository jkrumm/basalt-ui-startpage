import './index.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { carryTyped } from 'basalt-ui-startpage/search-focus'
import { LucideProvider } from 'lucide-react'
import { StrictMode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { App } from './app.tsx'
import { client } from './live.ts'
import { connect } from './server.ts'

const root = document.getElementById('root')
if (root === null) throw new Error('index.html has no #root')

if (connect()) {
  // The painted page is replaced in this one task, so what is typed into its search moves along and no key falls between.
  const restore = carryTyped()
  const app = createRoot(root)
  flushSync(() =>
    app.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
            <App />
          </LucideProvider>
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
  restore()
}

// The extension has its files at hand and needs no worker.
const served = window.location.protocol !== 'chrome-extension:'
if (import.meta.env.PROD && served && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js')
}
