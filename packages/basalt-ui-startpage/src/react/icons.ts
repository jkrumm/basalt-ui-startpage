/**
 * The icon of an entry by name, served by the page's own server from self-hosted sets (lucide, and simple-icons as
 * `si-<slug>`): the browser asks no foreign server. A brand mark is a picture in its brand's colour; the others are
 * drawn as a mask, so they take the colour of the text in both schemes. A name the set does not have is answered with a
 * letter; an entry without a name draws the letter of its label.
 */
import { createElement, type ReactElement } from 'react'
import { serverUrl } from './server.ts'

export const ICON_PATH = '/api/icons/'

export function Icon({ name, label }: { name?: string | undefined; label: string }): ReactElement {
  if (name === undefined) {
    return createElement(
      'span',
      { 'aria-hidden': true, className: 'inline-flex size-4 shrink-0 justify-center text-xs' },
      [...label.trim()][0]?.toUpperCase() ?? '',
    )
  }
  const src = `${serverUrl(ICON_PATH)}${encodeURIComponent(name)}`
  if (name.startsWith('si-')) {
    return createElement('img', {
      // A browser keeps an icon for a week: the address changes with the file, here when it took its colour.
      src: `${src}?v=2`,
      alt: '',
      'data-icon': name,
      className: 'size-4 shrink-0',
    })
  }
  const image = `url("${src}")`
  return createElement('span', {
    'aria-hidden': true,
    'data-icon': name,
    className: 'inline-block size-4 shrink-0',
    // The mask cuts the shape out of the colour of the text.
    style: {
      backgroundColor: 'currentColor',
      maskImage: image,
      maskSize: 'contain',
      maskRepeat: 'no-repeat',
    },
  })
}
