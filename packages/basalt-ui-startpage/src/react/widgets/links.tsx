import { Card, Inset } from 'basalt-ui/ui/card'
import type { ReactElement } from 'react'
import { Icon } from '../icons.ts'
import { PageLink } from '../page-link.tsx'
import { Head } from './head.tsx'

export type LinkItem = {
  readonly label: string
  readonly link: string
  readonly icon?: string | undefined
  readonly group?: string | undefined
}

export type LinksProps = {
  readonly title: string
  readonly link?: string | undefined
  readonly items: readonly LinkItem[]
}

/** Entries without a group come first, under no heading; then the groups in the order they first appear. */
function groupsOf(items: readonly LinkItem[]): [string, LinkItem[]][] {
  const groups = new Map<string, LinkItem[]>()
  for (const item of items) {
    const members = groups.get(item.group ?? '')
    if (members === undefined) groups.set(item.group ?? '', [item])
    else members.push(item)
  }
  return [...groups].toSorted(([a], [b]) => Number(a !== '') - Number(b !== ''))
}

/** Icon and name of each link, by group. */
export function LinksWidget({ title, link, items }: LinksProps): ReactElement {
  return (
    <Card flush>
      <Head title={title} link={link} />
      <Inset>
        <div className="@container flex flex-col gap-2">
          {groupsOf(items).map(([group, members]) => (
            <section key={group} aria-label={group || undefined} className="flex flex-col">
              {group !== '' && <span className="h-4 text-xs text-muted-foreground">{group}</span>}
              <ul className="grid grid-cols-2 gap-x-4 @wide:grid-cols-4">
                {members.map((item) => (
                  <li
                    key={`${item.label} ${item.link}`}
                    className="flex h-7 min-w-0 @max-regular/page:h-10"
                  >
                    <PageLink
                      href={item.link}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-1 text-sm hover:bg-accent"
                    >
                      <Icon name={item.icon} label={item.label} />
                      <span className="truncate">{item.label}</span>
                    </PageLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Inset>
    </Card>
  )
}
