import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { seedPage, type Envelope } from '../../src/core/index.ts'

// One DOM for the whole run: another test file may have registered it already.
if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register()
// After the DOM is there: the library looks for one when it loads.
const { act, cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react')
const { persisted } = await import('basalt-ui')
const { WeatherWidget } = await import('../../src/react/index.ts')

const NOW = new Date('2030-01-01T12:00:00Z')
const forecast = seedPage(NOW).snapshot.sources['weather'] as Envelope<'weather'>
const withHere = {
  ...forecast,
  data: forecast.data!.map((item) => ({ ...item, here: true as const })),
} as Envelope<'weather'>

const realFetch = globalThis.fetch
let asked: string[] = []

beforeEach(() => {
  asked = []
  window.localStorage.clear()
  persisted.setStorage(window.localStorage)
})
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

function show(envelope: Envelope<'weather'> = forecast) {
  render(<WeatherWidget title="Weather" now={NOW.getTime()} envelope={envelope} source="weather" />)
}

const place = (name: string) => screen.findByRole('button', { name })
const pressed = async (name: string) => (await place(name)).getAttribute('aria-pressed')

/** The page loaded again: nothing is held but what the browser stored. */
function reload(envelope?: Envelope<'weather'>): void {
  cleanup()
  persisted.setStorage(window.localStorage)
  show(envelope)
}

function geolocation(answer: (found: PositionCallback, refused: PositionErrorCallback) => void) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: answer },
  })
}

describe('the places', () => {
  test('a press changes the place, and a reload finds it again', async () => {
    show()
    expect(await pressed('London')).toBe('true')
    fireEvent.click(await place('Lisbon'))
    expect(await pressed('Lisbon')).toBe('true')

    reload()
    expect(await pressed('Lisbon')).toBe('true')
    expect(await pressed('London')).toBe('false')
  })

  describe('Here is remembered', () => {
    function permission(state: PermissionState): void {
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: async () => ({ state }) },
      })
    }

    let asks = 0
    beforeEach(() => {
      asks = 0
      geolocation((found) => {
        asks += 1
        found({ coords: { latitude: 12.3456, longitude: -0.04 } } as GeolocationPosition)
      })
      globalThis.fetch = (async () =>
        Response.json({
          ...forecast.data![2],
          id: 'here',
          label: 'Here',
        })) as unknown as typeof fetch
    })

    async function chooseHere(): Promise<void> {
      show(withHere)
      fireEvent.click(await place('Here'))
      await waitFor(async () => expect(await pressed('Here')).toBe('true'))
    }

    test('and shown again where the browser gives the location without asking', async () => {
      permission('granted')
      await chooseHere()
      reload(withHere)
      expect(await pressed('Here')).toBe('true')
      await waitFor(() => expect(asks).toBe(2))
      expect(await pressed('Here')).toBe('true')
      // The choice is kept, never the point.
      expect(JSON.stringify({ ...window.localStorage })).not.toContain('12.3')
    })

    test('but without the permission the first favourite stands and nothing asks', async () => {
      for (const state of ['prompt', 'denied'] as const) {
        permission('granted')
        await chooseHere()
        permission(state)
        asks = 0
        reload(withHere)
        await waitFor(async () => expect(await pressed('London')).toBe('true'))
        expect(asks).toBe(0)
        cleanup()
      }
    })

    test('until a favourite is pressed', async () => {
      permission('granted')
      await chooseHere()
      fireEvent.click(await place('Lisbon'))
      asks = 0
      reload(withHere)
      expect(await pressed('Lisbon')).toBe('true')
      expect(asks).toBe(0)
    })
  })

  test('the browser is asked for the location on the press of Here alone', async () => {
    let asks = 0
    geolocation(() => {
      asks += 1
    })
    show(withHere)
    fireEvent.click(await place('Lisbon'))
    expect(asks).toBe(0)
    fireEvent.click(await place('Here'))
    expect(asks).toBe(1)
  })

  test('a refused location says so and finds the last place', async () => {
    geolocation((_, refused) => refused({ code: 1 } as GeolocationPositionError))
    show(withHere)
    fireEvent.click(await place('Lisbon'))
    fireEvent.click(await place('Here'))

    expect(await screen.findByText('Location refused')).toBeDefined()
    expect(await pressed('Lisbon')).toBe('true')
    reload(withHere)
    expect(await pressed('Lisbon')).toBe('true')
  })

  test('here sends a point rounded to a tenth of a degree and shows what comes back', async () => {
    geolocation((found) =>
      found({ coords: { latitude: 12.3456, longitude: -0.04 } } as GeolocationPosition),
    )
    globalThis.fetch = (async (input: string) => {
      asked.push(input)
      return Response.json({ ...forecast.data![2], id: 'here', label: 'Here' })
    }) as unknown as typeof fetch
    show(withHere)
    fireEvent.click(await place('Here'))

    await waitFor(async () => expect(await pressed('Here')).toBe('true'))
    expect(asked).toEqual(['/api/weather/weather?lat=12.3&lon=0'])
  })

  test('without a source that allows it there is no Here', async () => {
    show()
    await place('London')
    expect(screen.queryByRole('button', { name: 'Here' })).toBeNull()
  })
})

test('Here is read again when the source was', async () => {
  const asked: string[] = []
  geolocation((done) => done({ coords: { latitude: 1, longitude: 2 } } as GeolocationPosition))
  globalThis.fetch = (async (url: string) => {
    asked.push(url)
    return Response.json(forecast.data![0])
  }) as unknown as typeof fetch
  const card = (at: string) => (
    <WeatherWidget
      title="Weather"
      now={NOW.getTime()}
      source="weather"
      envelope={{ ...withHere, at } as Envelope<'weather'>}
    />
  )
  const view = render(card('2026-01-01T00:00:00Z'))
  fireEvent.click(await place('Here'))
  await waitFor(async () => expect(await pressed('Here')).toBe('true'))
  view.rerender(card('2026-01-01T00:10:00Z'))
  await waitFor(() => expect(asked).toHaveLength(2))
})

test('the temperature steps down when the head calls the data old by its age', async () => {
  const at = new Date(NOW.getTime() - forecast.staleAfter - 60_000).toISOString()
  show({ ...forecast, at } as Envelope<'weather'>)
  expect(await screen.findByText('Stale')).toBeDefined()
  const now = (await screen.findAllByText(/^-?\d+°$/)).filter((el) =>
    el.className.includes('font-semibold'),
  )
  expect(now.map((el) => el.className.includes('text-md'))).toEqual([true])
})

describe('a late answer', () => {
  test('of Here still counts after a second press on it', async () => {
    let answer: PositionErrorCallback | undefined
    geolocation((_, refused) => {
      answer = refused
    })
    show(withHere)
    fireEvent.click(await place('Here'))
    fireEvent.click(await screen.findByRole('button', { name: 'Asking…' }))
    act(() => answer?.({ code: 1 } as GeolocationPositionError))

    expect(await screen.findByText('Location refused')).toBeDefined()
    expect(await pressed('Here')).toBe('false')
  })

  test('of Here is dropped once another place was pressed', async () => {
    let answer: PositionErrorCallback | undefined
    geolocation((_, refused) => {
      answer = refused
    })
    show(withHere)
    fireEvent.click(await place('Here'))
    fireEvent.click(await place('Lisbon'))
    act(() => answer?.({ code: 1 } as GeolocationPositionError))

    expect(screen.queryByText('Location refused')).toBeNull()
    expect(await pressed('Lisbon')).toBe('true')
  })
})

test('the wind stands with the current reading, and a wet day says how much', async () => {
  show()
  expect(await screen.findByText('Wind 14 km/h SW')).toBeDefined()
  await screen.findAllByText('mm', { exact: false })
  const amounts = [...document.querySelectorAll('[data-startpage=weather-amount]')]
  expect(amounts.map((amount) => amount.textContent)).toContain('4.2 mm')
  expect(amounts.map((amount) => amount.textContent)).not.toContain('0 mm')
  // A narrow card hides every unit but the first one (styles.css).
  const hidden = document.querySelectorAll('[data-startpage=weather-unit]')
  expect(hidden.length).toBe(amounts.length - 1)
  expect(amounts[0]?.querySelector('[data-startpage=weather-unit]')).toBeNull()
})

test('a narrow card names the unit of the chances once, on the first day that has one', async () => {
  const [london] = forecast.data!
  const chances = [0, 100, 100, 100, 100, 100, 100, 100]
  const data = [
    { ...london!, days: london!.days.map((day, i) => ({ ...day, rainChance: chances[i] })) },
  ]
  show({ ...forecast, data } as Envelope<'weather'>)
  await screen.findByRole('group', { name: 'The next days' })
  const shown = [...document.querySelectorAll('[data-startpage=weather-chance]')]
  expect(
    shown.map((chance) => chance.querySelector('[data-startpage=weather-bare]')?.textContent),
  ).toEqual([undefined, '100', '100', '100', '100', '100'])
  expect(shown[0]?.querySelector('[data-startpage=weather-percent]')).toBeNull()
})

test('a kept forecast drops the days that are over', async () => {
  const [london] = forecast.data!
  const tomorrow = london!.days[1]!
  const data = [{ ...london!, days: london!.days.map((day, i) => ({ ...day, high: 20 + i })) }]
  render(
    <WeatherWidget
      title="Weather"
      now={Date.parse(`${tomorrow.date}T09:00:00Z`)}
      envelope={{ ...forecast, data } as Envelope<'weather'>}
    />,
  )
  expect(await screen.findByText(/^High 21°/)).toBeDefined()
})

describe('the reading', () => {
  test('arrow keys read an hour in full where now stands', async () => {
    show()
    const hours = await screen.findByRole('group', { name: 'The next hours' })
    fireEvent.keyDown(hours, { key: 'ArrowRight' })
    expect(await screen.findByText('12:00 PM, 7°, Light rain, 70% rain, 0.6 mm')).toBeDefined()
  })
})
