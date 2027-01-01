/**
 * The types of dashboard.ts, the typed way to write dashboard.yaml (docs/concept.md, A page in TypeScript). They are
 * derived from the schemas the server checks the file against; nothing about a setting is written here a second time.
 * Only types are imported: `startpage build` bundles this file into the page it evaluates.
 */
import type { z } from 'zod'
import type { COLUMNS } from './config.ts'
import type { Shape } from './shapes.ts'
import type { PRESET_SHAPES, sourceSpecs } from './sources.ts'
import type { widgetTypes } from './widget.ts'

export type Duration = `${number}${'s' | 'm' | 'h' | 'd'}`
export type WebLink = `http://${string}` | `https://${string}`

type UpTo<N extends number, Seen extends 0[] = [0]> = Seen['length'] extends N
  ? N
  : Seen['length'] | UpTo<N, [...Seen, 0]>
/** The columns a section may span. */
export type Span = UpTo<typeof COLUMNS>

/** A `const` type parameter reads lists as readonly ones. */
type Frozen<T> = T extends readonly (infer Item)[]
  ? readonly Frozen<Item>[]
  : T extends object
    ? { [K in keyof T]: Frozen<T[K]> }
    : T

type Specs = typeof sourceSpecs
type SourceType = keyof Specs
type Presets = typeof PRESET_SHAPES

type UseOf<T extends SourceType> = Specs[T]['connection'] extends 'required'
  ? { use: string }
  : Specs[T]['connection'] extends 'optional'
    ? { use?: string }
    : { use?: never }

/** A type that fills one shape needs none named; a preset of clickhouse settles it. */
type ShapedSettings<T extends SourceType> = T extends 'clickhouse'
  ? Omit<z.input<Specs[T]['settings']>, 'preset' | 'query'> &
      (
        | {
            [P in keyof Presets]: { preset: P; query?: never; shape?: Presets[P] }
          }[keyof Presets]
        | { preset?: never; query: string; shape: Shape }
      )
  : z.input<Specs[T]['settings']> &
      (Specs[T]['shapes'] extends readonly [Shape]
        ? { shape?: Specs[T]['shapes'][number] }
        : { shape: Specs[T]['shapes'][number] })

/** One entry of `sources`. */
export type SourceInput = {
  [T in SourceType]: {
    type: T
    every?: Duration
    timeout?: Duration
    staleAfter?: Duration
  } & UseOf<T> &
    ShapedSettings<T>
}[SourceType]

type KeysOf<Union> = Union extends unknown ? keyof Union : never

/** No value is one: a key with this type is refused, and the error names it. */
interface NoSettingOfThisSourceType {
  readonly noSettingOfThisSourceType: never
}

/** A generic keeps a key its type does not know, so each such key is typed here. */
type KnownKeys<Entry> = Entry extends { type: infer T }
  ? Record<
      Exclude<keyof Entry, KeysOf<Extract<SourceInput, { type: T }>>>,
      NoSettingOfThisSourceType
    >
  : unknown

type ShapeOfEntry<Entry> = Entry extends { shape: infer Named }
  ? Named
  : Entry extends { type: 'clickhouse'; preset: infer P extends keyof Presets }
    ? Presets[P]
    : Entry extends { type: infer T extends SourceType }
      ? Specs[T]['shapes'][0]
      : never

/** The names of the sources that fill one of these shapes; any name while the sources themselves are wrong. */
type SourceWith<Sources, Drawn> = string extends keyof Sources
  ? string
  : {
        [Name in keyof Sources]: ShapeOfEntry<Sources[Name]> extends Drawn ? Name : never
      }[keyof Sources] extends infer Name
    ? Name & string
    : never

/**
 * Types nobody writes. Beside the names they keep `source` from telling widgets apart, which only `type` does: a wrong
 * name is then an error at its own line.
 */
type OrNone = ` one of the sources it draws${string}`
type NoSource = ` this widget takes no source${string}`

type Widget = (typeof widgetTypes)[number]
type LinksOptions = z.input<Extract<Widget, { type: 'links' }>['options']>
type LinkItem = Omit<LinksOptions['items'][number], 'link'> & { link: WebLink }

type OptionsOf<W extends Widget> = W['type'] extends 'links'
  ? Omit<z.input<W['options']>, 'items'> & { items: LinkItem[] }
  : // An object with no keys is read as one that refuses every key.
    string extends keyof z.input<W['options']>
    ? unknown
    : z.input<W['options']>

type WidgetOf<W extends Widget, Sources> = W extends unknown
  ? {
      type: W['type']
      id: string
      title?: string
      link?: WebLink
    } & ([W['shapes'][number]] extends [never]
      ? { source?: NoSource }
      : { source: SourceWith<Sources, W['shapes'][number]> | OrNone }) &
      (W['type'] extends 'markets'
        ? { with?: (SourceWith<Sources, 'quote'> | OrNone)[] }
        : W['type'] extends 'figures'
          ? Omit<OptionsOf<W>, 'with'> & { with?: (SourceWith<Sources, 'stat'> | OrNone)[] }
          : W['type'] extends 'services'
            ? { tabs: { label: string; source: SourceWith<Sources, 'status'> | OrNone }[] }
            : OptionsOf<W>)
  : never

/** One entry of `widgets`, on a page with these sources. */
export type WidgetInput<Sources> = WidgetOf<Widget, Sources>

export interface SectionInput<Sources> {
  id: string
  title?: string
  span: Span
  widgets: WidgetInput<Sources>[]
}

export interface PageInput<Sources> {
  id: string
  title?: string
  sections: SectionInput<Sources>[]
}

export interface DashboardInput<Sources> {
  sources: Sources
  pages: PageInput<Sources>[]
}

/** The page of dashboard.ts, as its default export. A widget takes only a source that is there and that it can draw. */
export function defineDashboard<
  const Sources extends Record<string, Frozen<SourceInput>>,
>(dashboard: {
  sources: Sources & { [Name in keyof Sources]: KnownKeys<Sources[Name]> }
  pages: PageInput<NoInfer<Sources>>[]
}): DashboardInput<Sources> {
  return dashboard
}
