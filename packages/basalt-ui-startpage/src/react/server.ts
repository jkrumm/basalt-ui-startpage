/**
 * Where the page's server is. Empty means the origin the page came from. The browser extension, whose pages come from
 * itself, sets the server's address once before it renders.
 */
let origin = ''

export function setServerOrigin(value: string): void {
  origin = value
}

export const serverUrl = (path: string): string => `${origin}${path}`
