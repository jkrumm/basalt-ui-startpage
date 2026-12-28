import './index.css'
import { LucideProvider } from 'lucide-react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.tsx'

const root = document.getElementById('root')
if (root === null) throw new Error('index.html has no #root')

createRoot(root).render(
  <StrictMode>
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
      <App />
    </LucideProvider>
  </StrictMode>,
)
