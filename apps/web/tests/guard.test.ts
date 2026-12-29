import { expect, test } from 'bun:test'
import { seedPage, snapshotSchema } from 'basalt-ui-startpage/core'
import { isSnapshot, isSnapshotEvent } from '../src/guard.ts'

test('the guard takes what the schema takes', () => {
  for (const state of ['loading', 'fresh', 'stale', 'error'] as const) {
    const { snapshot } = seedPage(new Date(), state)
    expect(snapshotSchema.safeParse(snapshot).success).toBe(true)
    expect(isSnapshot(snapshot)).toBe(true)
  }
})

test('the guard refuses what the client could not draw', () => {
  const { snapshot } = seedPage(new Date())
  expect(isSnapshot(null)).toBe(false)
  expect(isSnapshot({ ...snapshot, apiVersion: 'startpage/v2' })).toBe(false)
  expect(isSnapshot({ ...snapshot, pages: [{ sections: [{ widgets: null }] }] })).toBe(false)
  expect(isSnapshot({ ...snapshot, sources: { a: { shape: 'other' } } })).toBe(false)
})

test('the guard reads both kinds of event', () => {
  const envelope = seedPage(new Date()).snapshot.sources['jobs']
  expect(isSnapshotEvent({ type: 'page', rev: 'a' })).toBe(true)
  expect(isSnapshotEvent({ type: 'source', source: 'jobs', envelope })).toBe(true)
  expect(isSnapshotEvent({ type: 'source', source: 'jobs' })).toBe(false)
})
