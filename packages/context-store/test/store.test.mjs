import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileContextStore, InMemoryContextStore } from '../dist/index.js'

const original = {
  id: 'tool:session-1:call-1',
  source: 'tool',
  kind: 'tool-output',
  content: 'full original output',
  tokens: 5,
  priority: 50,
  scope: 'session-1',
  recoverable: true,
  provenance: ['tool:read'],
}

test('in-memory store round-trips originals and derived items', () => {
  const store = new InMemoryContextStore()
  store.put(original)
  store.put({ ...original, id: 'tool:session-1:call-1:pointer', kind: 'pointer', content: 'pointer', derivedFrom: [original.id] })
  assert.deepEqual(store.get(original.id), original)
  assert.equal(store.get('tool:session-1:call-1:pointer').derivedFrom[0], original.id)
  assert.equal(store.size(), 2)
  assert.equal(store.get('missing'), undefined)
})

test('file store round-trips across instances and isolates ids with path segments', () => {
  const root = mkdtempSync(join(tmpdir(), 'context-store-'))
  try {
    const store = new FileContextStore({ root })
    const hostile = { ...original, id: '../../escape' }
    store.put(hostile)
    store.put(original)
    const reopened = new FileContextStore({ root })
    assert.deepEqual(reopened.get(hostile.id), hostile)
    assert.deepEqual(reopened.get(original.id), original)
    assert.deepEqual(reopened.list().map((item) => item.id), [hostile.id, original.id].sort((a, b) => a.localeCompare(b)))
    assert.deepEqual(reopened.list({ idPrefix: 'tool:session-1' }).map((item) => item.id), [original.id])
    assert.equal(readdirSync(root).filter((name) => name.endsWith('.json')).length, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('invalid items are rejected and missing ids return undefined', () => {
  const store = new InMemoryContextStore()
  assert.throws(() => store.put({ ...original, id: '' }), /item\.id/)
  assert.equal(store.get(''), undefined)
})

test('store listing filters by metadata and limit', () => {
  for (const store of [new InMemoryContextStore()]) {
    store.put(original)
    store.put({ ...original, id: 'tool:session-1:call-2', kind: 'pointer', scope: 'session-2', source: 'other' })
    store.put({ ...original, id: 'global:1', scope: '*', content: 'global' })
    assert.deepEqual(store.list().map((item) => item.id), ['global:1', 'tool:session-1:call-1', 'tool:session-1:call-2'])
    assert.deepEqual(store.list({ kind: 'tool-output' }).map((item) => item.id), ['global:1', 'tool:session-1:call-1'])
    assert.deepEqual(store.list({ scope: '*' }).map((item) => item.id), ['global:1'])
    assert.deepEqual(store.list({ idPrefix: 'tool:session-1' }).map((item) => item.id), ['tool:session-1:call-1', 'tool:session-1:call-2'])
    assert.deepEqual(store.list({ limit: 1 }).map((item) => item.id), ['global:1'])
  }
})
