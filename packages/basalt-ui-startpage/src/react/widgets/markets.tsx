/** One table of markets: name, price, the line since January and the change over a day, a week and the year. */
import { useFormat, type Format } from 'basalt-ui'
import { Num } from 'basalt-ui/ui/num'
import { StaticTable } from 'basalt-ui/ui/table'
import type { ReactElement, ReactNode } from 'react'
import type { QuoteItem } from '../../core/shapes.ts'
import type { Envelope } from '../../core/snapshot.ts'
import { PageLink } from '../page-link.tsx'
import { Sparkline } from './chart.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { quotesOf } from './markets-model.ts'

export type MarketsProps = Omit<WidgetProps<'quote'>, 'envelope'> & {
  /** What each source of the card last gave, in the order of the file. */
  readonly envelopes: readonly (Envelope<'quote'> | undefined)[]
}

const PERCENT = {
  style: 'percent',
  signDisplay: 'exceptZero',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
} as const

const CHANGES = [
  ['day', 'Day'],
  ['week', 'Week'],
  ['year', 'YTD'],
] as const

/** A change carries the colour of the direction it shows: what rounds to nothing has none. */
const toneOf = (percent: number) => {
  const shown = Math.round(percent * 10)
  return shown > 0 ? 'good' : shown < 0 ? 'bad' : 'neutral'
}

const HEAD = ['Market', 'Last', 'Since Jan', ...CHANGES.map(([, label]) => label)]
/** The price and the three changes. */
const FIGURES = [1, 3, 4, 5]

/** The cells of one market, in the order of `HEAD`. */
function cellsOf(f: Format, item: QuoteItem | undefined, loading: boolean): ReactNode[] {
  const missing = (id: string) => <Hold key={id} loading={loading} className="ml-auto w-10" />
  // A price has cents while it is under a thousand.
  const priceOf = (price: number, currency: string | undefined) => {
    const digits = Math.abs(price) < 1000 ? 2 : 0
    return f.number(price, {
      ...(currency !== undefined && { style: 'currency' as const, currency }),
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  }
  return [
    item === undefined ? (
      <Hold key="name" loading={loading} className="w-16" />
    ) : (
      <span key="name" className="flex min-w-0 flex-col leading-5">
        {/* The link of the name reaches over its whole row. */}
        <PageLink
          href={item.link ?? ''}
          className="truncate leading-6 after:absolute after:inset-0"
        >
          {item.label}
        </PageLink>
        {item.detail !== undefined && (
          <span className="truncate text-xs leading-4 text-muted-foreground">{item.detail}</span>
        )}
      </span>
    ),
    item?.price === undefined ? missing('price') : priceOf(item.price, item.currency),
    <span key="line" className="flex h-5 w-14 items-center">
      {item?.series !== undefined && item.series.length > 1 ? (
        <Sparkline
          height={20}
          points={item.series}
          sentence={`${item.label} since January`}
          tooltip={false}
        />
      ) : (
        <Hold loading={loading} className="w-10" />
      )}
    </span>,
    ...CHANGES.map(([id]) => {
      const value = item?.[id]
      return value === undefined ? (
        missing(id)
      ) : (
        <Num key={id} value={value / 100} format={PERCENT} tone={toneOf(value)} />
      )
    }),
  ]
}

export function MarketsCard({ envelopes, ...frame }: MarketsProps): ReactElement {
  const f = useFormat()
  return (
    <Frame {...frame} envelope={quotesOf(envelopes)} emptyText="The sources gave no markets" flush>
      {(items, loading) => (
        <StaticTable
          aria-label={frame.title}
          data-startpage="markets"
          head={HEAD}
          numericColumns={FIGURES}
          rows={items.map((item) => cellsOf(f, item, loading))}
        />
      )}
    </Frame>
  )
}
