import { describe, expect, test } from 'bun:test'
import {
  curve,
  hoursAhead,
  nightsOf,
  stepOf,
  sunsOf,
  type Hour,
} from '../../src/react/widgets/weather-model.ts'

const FROM = Date.parse('2030-01-01T12:00:00Z')
const at = (hour: number) => new Date(FROM + hour * 3_600_000).toISOString()
const hours: Hour[] = Array.from({ length: 48 }, (_, i) => ({
  time: at(i),
  temperature: 5,
  condition: 'clear',
  daylight: i < 5,
}))

describe('the hours ahead', () => {
  test('are 24, without those a kept forecast has behind it', () => {
    expect(hoursAhead(hours, 0)).toHaveLength(24)
    expect(hoursAhead(hours, FROM + 2.5 * 3_600_000)[0]?.time).toBe(at(2))
  })
})

describe('the night', () => {
  const ahead = hoursAhead(hours, 0)

  test('runs from sunset to sunrise', () => {
    const suns = sunsOf(ahead, [
      { date: '2030-01-01', low: 1, high: 5, condition: 'clear', sunrise: at(-5), sunset: at(4.5) },
      { date: '2030-01-02', low: 1, high: 5, condition: 'clear', sunrise: at(20), sunset: at(28) },
    ])
    expect(nightsOf(ahead, suns)).toEqual([[4.5, 20]])
  })

  test('is what the hours say where no sun time is known', () => {
    expect(nightsOf(ahead, [])).toEqual([[4.5, 23.5]])
  })
})

test('the colour step goes by °C in both units', () => {
  expect([-5, 5, 15, 20, 30].map((t) => stepOf(t, 'metric'))).toEqual([
    'freezing',
    'cold',
    'mild',
    'warm',
    'hot',
  ])
  expect(stepOf(41, 'imperial')).toBe('cold')
})

test('the curve never leaves the range of two neighbours', () => {
  const path = curve([
    [0, 50],
    [10, 20],
    [20, 20],
    [30, 60],
  ])
  const heights = [...path.matchAll(/,(-?[\d.]+)/g)].map((match) => Number(match[1]))
  expect(Math.min(...heights)).toBe(20)
  expect(Math.max(...heights)).toBe(60)
})
