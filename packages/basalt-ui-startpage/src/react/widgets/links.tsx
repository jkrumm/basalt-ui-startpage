import { Heading } from 'basalt-ui/page'
import { Icon } from '../icons.ts'
import { PageLink } from '../page-link.tsx'

export type LinkItem = {
  readonly label: string
  readonly link: string
  readonly icon?: string | undefined
  readonly group?: string | undefined
}

export type LinksProps = {
  readonly title: string
  /** Where the row's own title leads; with it, the title stands first in the row. */
  readonly link?: string | undefined
  readonly items: readonly LinkItem[]
}

/** One row of marks with their names, in the order of the file, under no card: a way elsewhere, not a thing to read. */
export function LinksWidget({ title, link, items }: LinksProps) {
  return (
    <ul aria-label={title} className="flex flex-wrap gap-x-1">
      {link !== undefined && (
        <li className="flex h-8 items-center px-2 @max-regular/page:h-10">
          <Heading level={3}>
            <PageLink href={link} className="rounded-ctrl focus-ring hover:underline">
              {title}
            </PageLink>
          </Heading>
        </li>
      )}
      {items.map((item) => (
        <li key={`${item.label} ${item.link}`} className="flex h-8 @max-regular/page:h-10">
          <PageLink
            href={item.link}
            className="flex items-center gap-2 rounded-ctrl px-2 text-sm focus-ring hover:bg-accent"
          >
            <Icon name={item.icon} label={item.label} />
            {item.label}
          </PageLink>
        </li>
      ))}
    </ul>
  )
}
