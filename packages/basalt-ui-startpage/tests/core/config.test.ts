import { YAML } from 'bun'
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  checkPage,
  connectionsSchema,
  dashboardSchema,
  durationMs,
  durationSchema,
} from '../../src/core/index.ts'
import { registry } from './fixtures.ts'

const CONCEPT = readFileSync(join(import.meta.dir, '../../../../docs/concept.md'), 'utf8')

/** The example of the concept page that starts with the name of its file. */
function example(name: string): unknown {
  const blocks = Array.from(CONCEPT.matchAll(/```yaml\n([\s\S]*?)```/g), (match) => match[1] ?? '')
  const found = blocks.filter((block) => block.startsWith(`# ${name}\n`))
  expect(found).toHaveLength(1)
  return YAML.parse(found[0] ?? '')
}

test('the two examples of the concept page parse and fit each other', () => {
  const connections = connectionsSchema.parse(example('connections.yaml'))
  const dashboard = dashboardSchema.parse(example('dashboard.yaml'))

  expect(Object.keys(connections.connections)).toEqual(['kuma', 'queue'])
  expect(Object.keys(dashboard.sources)).toEqual(['apps', 'jobs'])
  expect(checkPage(dashboard, connections, registry)).toEqual([])
})

test('both files have a JSON Schema for editors', () => {
  expect(z.toJSONSchema(connectionsSchema)).toHaveProperty('properties.connections')
  const dashboard = JSON.stringify(z.toJSONSchema(dashboardSchema))
  expect(dashboard).toContain('"maximum":12')
})

describe('connections.yaml', () => {
  const origin = (extra: object) =>
    connectionsSchema.safeParse({
      apiVersion: 'startpage/v1',
      connections: { queue: { type: 'http', url: 'https://queue.example.com', ...extra } },
    })

  test('a secret is a reference and is not repeated in the error', () => {
    expect(origin({ auth: { bearer: '${env:TOKEN}' } }).success).toBe(true)
    expect(origin({ auth: { bearer: '${file:/run/secrets/token}' } }).success).toBe(true)

    const literal = origin({ auth: { bearer: 'hunter2' } })
    expect(literal.error?.issues[0]?.path).toEqual(['connections', 'queue', 'auth', 'bearer'])
    expect(JSON.stringify(literal.error)).not.toContain('hunter2')
  })

  test('one kind of auth, and no user or password in the address', () => {
    const both = { bearer: '${env:A}', basic: { user: '', password: '${env:B}' } }
    expect(origin({ auth: both }).success).toBe(false)
    expect(origin({ auth: {} }).success).toBe(false)
    expect(origin({ url: 'https://user:word@queue.example.com' }).success).toBe(false)
    expect(origin({ url: 'https://queue.example.com/a/@b' }).success).toBe(true)
  })
})

test('a duration is a whole number and a unit', () => {
  expect(['30s', '5m', '2h', '1d'].map(durationMs)).toEqual([
    30_000, 300_000, 7_200_000, 86_400_000,
  ])
  for (const value of ['0s', '1.5h', '30', '10ms', '-1m']) {
    expect(durationSchema.safeParse(value).success).toBe(false)
  }
})
