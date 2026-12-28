import { PageLink } from 'basalt-ui-startpage/react'
import { Heading } from 'basalt-ui/page'
import type { ReactElement } from 'react'

export function App(): ReactElement {
  return (
    <main className="p-6">
      <Heading level={1}>Start</Heading>
      <PageLink href="https://github.com/jkrumm/basalt-ui-startpage">basalt-ui-startpage</PageLink>
    </main>
  )
}
