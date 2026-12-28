import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { PageLink } from '../../src/react/index.ts'

test('draws a web link and keeps anything else as text', () => {
  expect(renderToStaticMarkup(<PageLink href="https://example.com">Docs</PageLink>)).toBe(
    '<a href="https://example.com" rel="noreferrer">Docs</a>',
  )
  expect(renderToStaticMarkup(<PageLink href="javascript:alert(1)">Docs</PageLink>)).toBe(
    '<span>Docs</span>',
  )
})
