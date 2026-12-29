/**
 * The demo at its public address: the client's page over the invented data, with the YAML that describes it beside it.
 * Built by `bun run demo` into `dist-demo`, never part of the client.
 */
import '../index.css'
import { useNow } from 'basalt-ui'
import { CodeBlock } from 'basalt-ui/content'
import { Button } from 'basalt-ui/ui/button'
import { ScrollArea } from 'basalt-ui/ui/scroll-area'
import { Status } from 'basalt-ui/ui/status'
import { FileCode, LucideProvider, X } from 'lucide-react'
import { StrictMode, useEffect, useState, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { View } from '../view.tsx'
import { moveSnapshot } from './move.ts'
import { demoPage } from './page.ts'

const MOVE_MS = 3_000
const TICK_MS = 10_000

function Yaml(): ReactElement {
  const [text, setText] = useState<string>()
  useEffect(() => {
    void fetch('/dashboard.yaml')
      .then((response) => (response.ok ? response.text() : Promise.reject(response)))
      .then(setText, () => setText('# dashboard.yaml could not be read. Reload the page.'))
  }, [])
  return (
    <ScrollArea className="max-h-full">
      <CodeBlock lang="yaml" code={text ?? ''} />
    </ScrollArea>
  )
}

function Demo(): ReactElement {
  const [snapshot, setSnapshot] = useState(() => demoPage(new Date()).snapshot)
  const [open, setOpen] = useState(false)
  const now = useNow(TICK_MS)
  useEffect(() => {
    const timer = setInterval(() => setSnapshot((last) => moveSnapshot(last, Date.now())), MOVE_MS)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="@container">
      <div className="flex min-h-10 items-center justify-between gap-3 px-4 pt-2 @regular:px-6">
        <Status tone="neutral">Demo with invented data</Status>
        <Button size="sm" variant="ghost" aria-pressed={open} onClick={() => setOpen(!open)}>
          {open ? <X /> : <FileCode />}
          dashboard.yaml
        </Button>
      </div>
      {/* Beside the page where it is wide enough, in its place where not. */}
      <div className={open ? 'grid items-start @wide:grid-cols-3' : 'grid'}>
        <div className={open ? 'min-w-0 @wide:col-span-2 @max-wide:hidden' : 'min-w-0'}>
          <View snapshot={snapshot} mark={{ live: true, away: false, seenAt: now }} now={now} />
        </div>
        {open && (
          <aside
            aria-label="dashboard.yaml"
            className="sticky top-0 h-dvh min-w-0 p-3 @regular:pr-6"
          >
            <Yaml />
          </aside>
        )}
      </div>
    </div>
  )
}

const root = document.getElementById('root')
if (root === null) throw new Error('demo.html has no #root')

createRoot(root).render(
  <StrictMode>
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
      <Demo />
    </LucideProvider>
  </StrictMode>,
)
