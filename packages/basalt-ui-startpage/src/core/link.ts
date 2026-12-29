/**
 * A link on the page is http or https; anything else is text (docs/concept.md, Security). A pattern and not `URL`: core
 * is typed with no DOM and no runtime names. No flag, because a JSON Schema pattern cannot carry one.
 */
export const WEB_LINK = /^[Hh][Tt][Tt][Pp][Ss]?:\/\/[^\s/?#]+\S*$/

export function isWebLink(value: string): boolean {
  return WEB_LINK.test(value)
}

/** An upstream may cut a text inside a character: what an address cannot carry becomes the replacement mark. */
export function wellFormed(text: string): string {
  return text.replaceAll(/\p{Surrogate}/gu, '\uFFFD')
}
