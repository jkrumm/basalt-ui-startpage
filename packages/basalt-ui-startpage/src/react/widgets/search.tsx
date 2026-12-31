import { Card } from 'basalt-ui/ui/card'
import { Input } from 'basalt-ui/ui/input'
import {
  useCallback,
  useId,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from 'react'
import { Icon } from '../icons.ts'
import { takeFocus, takeHeld } from './search-focus.ts'
import { suggest, type SearchEntry, type SearchSettings } from './search-model.ts'

export type SearchProps = SearchSettings & {
  /** The apps and links of the page. */
  readonly entries: readonly SearchEntry[]
  /** Leaves the page; a test takes it over. */
  readonly open?: (link: string) => void
}

function leave(link: string): void {
  window.location.assign(link)
}

/**
 * The field takes typing as soon as it is there (`search-focus.ts`); `set` receives what was typed before it was.
 */
function useTyping(input: RefObject<HTMLInputElement | null>, set: (typed: string) => void): void {
  useEffect(() => {
    const field = input.current
    // The stored page is rendered off screen: it takes neither the focus nor the held keys.
    if (field === null || !field.isConnected) return
    takeFocus(field)
    const held = takeHeld()
    if (held !== '') set(held)
    let release: (() => void) | undefined
    let gone = false
    void import('./follow-keys.ts').then(({ followKeys }) => {
      if (!gone) release = followKeys()
    })
    return () => {
      gone = true
      release?.()
    }
  }, [input, set])
}

/**
 * One field for the page and the web. Arrows choose, Enter opens the choice, the first one if none was made. With a fine
 * pointer it has the focus from the start, and a key typed anywhere outside a field is its; Escape on the empty field
 * leaves it, so the keys of the pages work.
 *
 * The list is the widget's own: basalt-ui's Autocomplete alone is about two thirds of the whole first-load budget.
 */
export function SearchWidget({ entries, engine, bangs, open = leave }: SearchProps): ReactElement {
  const id = useId()
  const [text, setText] = useState('')
  const [shown, setShown] = useState(false)
  const [chosen, setChosen] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const resume = useCallback((typed: string) => {
    setText(typed)
    setShown(true)
  }, [])
  useTyping(input, resume)

  const suggestions = suggest(text, entries, { engine, bangs })
  const expanded = shown && suggestions.length > 0
  // The entries under the list change with the page: the choice never points past them.
  const active = Math.min(chosen, suggestions.length - 1)

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    // A key that belongs to an input method being composed.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      // Once closes the list, twice empties the field, then it lets go.
      if (expanded) setShown(false)
      else if (text !== '') setText('')
      else event.currentTarget.blur()
      event.preventDefault()
      return
    }
    if (suggestions.length === 0) return
    if (event.key === 'Enter') {
      event.preventDefault()
      open(suggestions[expanded ? active : 0]!.link)
      return
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    setShown(true)
    if (expanded) setChosen((active + step + suggestions.length) % suggestions.length)
  }

  return (
    <search
      className="relative block w-full max-w-3xl"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setShown(false)
      }}
    >
      {/* oxlint-disable-next-line basalt/control-home -- it stores nothing and a home costs 6 KB of the first load; no basalt-ui gap */}
      <Input
        ref={input}
        className="w-full"
        type="text"
        data-search=""
        role="combobox"
        aria-label="Search"
        aria-expanded={expanded}
        aria-controls={id}
        aria-autocomplete="list"
        {...(expanded && { 'aria-activedescendant': `${id}-${active}` })}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        placeholder="Search"
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setShown(true)
          setChosen(0)
        }}
        onFocus={() => setShown(true)}
        onKeyDown={onKeyDown}
      />
      {expanded && (
        // Over the page, so nothing under it moves.
        <div className="absolute inset-x-0 top-full z-overlay pt-1">
          <Card flush>
            <div
              id={id}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a select or datalist can hold no link
              role="listbox"
              tabIndex={-1}
              aria-label="Results"
              className="flex flex-col p-1"
              // A press on a row must not take the focus, or the list is gone before the click.
              onMouseDown={(event) => event.preventDefault()}
            >
              {suggestions.map((item, index) => (
                // A real link, so a middle click opens it in another tab; the arrows stay with the field.
                <a
                  key={`${item.kind} ${item.label} ${item.link}`}
                  id={`${id}-${index}`}
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an option tag can hold no link
                  role="option"
                  aria-selected={index === active}
                  href={item.link}
                  rel="noreferrer"
                  tabIndex={-1}
                  className="flex h-8 min-w-0 items-center gap-2 rounded-sm px-2 text-sm aria-selected:bg-muted"
                  onMouseMove={() => setChosen(index)}
                >
                  {item.kind === 'entry' && <Icon name={item.icon} label={item.label} />}
                  <span className="truncate">{item.label}</span>
                  {item.group !== undefined && (
                    <span className="text-xs text-muted-foreground">{item.group}</span>
                  )}
                </a>
              ))}
            </div>
          </Card>
        </div>
      )}
    </search>
  )
}
