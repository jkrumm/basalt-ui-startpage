/** A link on the page is http or https; anything else is text (docs/concept.md, Security). */
export function isWebLink(value: string): boolean {
  // A pattern and not `URL`: core is typed with no DOM and no runtime names.
  return /^https?:\/\/[^\s/?#]+\S*$/i.test(value)
}
