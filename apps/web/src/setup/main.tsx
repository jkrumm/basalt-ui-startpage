import '../index.css'
import { LucideProvider } from 'lucide-react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Setup } from './setup.tsx'

const root = document.getElementById('root')
if (root === null) throw new Error('setup.html has no #root')

createRoot(root).render(
  <StrictMode>
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
      <Setup />
    </LucideProvider>
  </StrictMode>,
)
