export { Icon, ICON_PATH } from './icons.ts'
export { setServerOrigin } from './server.ts'
export { StartPage, type StartPageProps } from './page.tsx'
export { PageLink } from './page-link.tsx'
export { sentence, type Moments } from './sentence.ts'
export { AppsWidget, type AppsProps } from './widgets/apps.tsx'
export { ClockFace, ClockWidget, type ClockProps, type Zone } from './widgets/clock.tsx'
export { FeedWidget, picturePath, type FeedProps } from './widgets/feed.tsx'
export { FiguresWidget, type FiguresProps } from './widgets/figures.tsx'
export type { WidgetProps } from './widgets/frame.tsx'
export { LimitsWidget, tightestFirst, type LimitsProps } from './widgets/limits.tsx'
export { LinksWidget, type LinkItem, type LinksProps } from './widgets/links.tsx'
export { ListWidget, type ListProps } from './widgets/list.tsx'
export { MarketsWidget } from './widgets/markets-slot.tsx'
export type { MarketsProps } from './widgets/markets.tsx'
export { MachinesWidget, type MachinesProps } from './widgets/machines.tsx'
export {
  suggest,
  type SearchEntry,
  type SearchSettings,
  type Suggestion,
} from './widgets/search-model.ts'
export { SearchWidget, type SearchProps } from './widgets/search.tsx'
export { ServicesWidget } from './widgets/services-slot.tsx'
export type { ServicesProps } from './widgets/services.tsx'
export type { ServiceTab } from './widgets/services-model.ts'
export { UptimeWidget, type UptimeProps } from './widgets/uptime.tsx'
export { WeatherWidget } from './widgets/weather-slot.tsx'
export type { WeatherProps } from './widgets/weather.tsx'
