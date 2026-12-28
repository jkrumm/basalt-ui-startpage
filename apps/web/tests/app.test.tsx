import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { App } from '../src/app.tsx'

test('the page draws its heading', () => {
  expect(renderToStaticMarkup(<App />)).toMatch(/<h1[^>]*>Start<\/h1>/)
})
