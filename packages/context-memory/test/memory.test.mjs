import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  apply,
  createInMemoryClaimStore,
  createMemoryService,
  lexicalRecaller,
  ruledExtractor,
  tokenize,
} from '../dist/index.js'

test('in-memory store: global scope visible everywhere, filters and state changes work', () => {
  const store = createInMemoryClaimStore({ now: () => 1 })
  const claim = store.put({ id: 'a', text: 'always use pnpm', kind: 'rule', state: 'observed', scopeKey: '*', pinned: true })
  assert.equal(Object.isFrozen(claim), true)
  store.put({ id: 'b', text: 'project specific', kind: 'fact', state: 'invalidated', scopeKey: 'project:p1' })
  assert.deepEqual(store.list({ scopeKey: 'project:p1' }).map((c) => c.id), ['a', 'b'])
  assert.deepEqual(store.list({ scopeKey: 'project:p2' }).map((c) => c.id), ['a'])
  assert.deepEqual(store.list({ states: ['observed'] }).map((c) => c.id), ['a'])
  assert.equal(store.mark('a', 'stale')?.state, 'stale')
  assert.equal(store.delete('b'), true)
})

test('ruled extractor extracts directive user messages only', async () => {
  const result = await ruledExtractor.run({
    sessionId: 's1',
    scopeKey: '*',
    messages: [
      { seq: 0, role: 'user', text: '必须使用 pnpm 跑测试' },
      { seq: 1, role: 'assistant', text: '好的，必须使用 pnpm' },
      { seq: 2, role: 'user', text: '今天天气不错' },
      { seq: 3, role: 'user', text: "don't add a second claim store" },
    ],
  })
  assert.deepEqual(result.claims.map((c) => c.kind), ['rule', 'antipattern'])
  assert.equal(result.claims[0].support[0].seq, 0)
})

test('lexical recaller: tokenize, score, scope, state and limit', async () => {
  assert.ok(tokenize('用 pnpm 跑 tests').includes('pnpm'))
  const core = createContextCore()
  const service = createMemoryService({ core, registerPhase: false })
  service.remember({ text: 'always use pnpm to run tests', kind: 'rule', pinned: true })
  service.remember({ text: 'the project uses TypeScript', kind: 'fact' })
  service.remember({ text: 'use npm for publishing', kind: 'rule', state: 'invalidated' })

  const hits = await service.recall({ query: 'how do I run pnpm tests', limit: 5 })
  assert.equal(hits[0].claim.text, 'always use pnpm to run tests')
  assert.ok(hits.every((h) => h.claim.state !== 'invalidated'))
  assert.equal((await service.recall({ query: 'pnpm' })).length, 1)

  const limited = await service.recall({ query: 'pnpm tests typescript', limit: 1 })
  assert.equal(limited.length, 1)
})

test('extract/ingest writes drafts with recordedBy; mark removes a claim from recall', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core, registerPhase: false, now: () => 100 })
  const outcome = await service.ingest({
    sessionId: 's1',
    messages: [{ seq: 5, role: 'user', text: '记得以后都用 pnpm' }],
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.added.length, 1)
  assert.deepEqual(outcome.added[0].recordedBy, { algorithm: 'ruled-extractor', version: 1 })
  assert.equal((await service.recall({ query: 'pnpm' })).length, 1)
  service.mark(outcome.added[0].id, 'invalidated')
  assert.equal((await service.recall({ query: 'pnpm' })).length, 0)
})

test('memory:recall phase injects through contextCore with slot/budget/priority', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 500 } })
  const service = createMemoryService({ core })
  service.remember({ text: 'always use pnpm to run tests', kind: 'rule', pinned: true })
  const payload = {
    agent: { id: 's1', session: {} },
    messages: [{ role: 'user', content: [{ type: 'text', text: 'how to run pnpm tests' }], source: { kind: 'user' } }],
  }
  const decision = { kind: 'enter', messages: payload.messages }
  const out = await core.applyPreStep(payload, decision)
  assert.equal(out.messages.length, 2)
  const injected = out.messages[1]
  assert.equal(injected.source.kind, 'dsh-context-memory')
  assert.equal(injected.source.form, 'recall')
  assert.match(injected.content[0].text, /always use pnpm/)

  // Disabled recall does not inject.
  const quietCore = createContextCore()
  createMemoryService({ core: quietCore, config: { recall: { enabled: false } } })
  const quiet = await quietCore.applyPreStep(payload, decision)
  assert.equal(quiet, decision)

  assert.equal(service.claimWriter('s1').ok, true)
  assert.equal(core.writers.acquire('memory', 'other', { sessionId: 's1' }).ok, false)
})

test('plugin row provides contextMemory and hooks the core phase', () => {
  const core = createContextCore()
  const services = new Map([['contextCore', core]])
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
  }
  apply(ctx, {})
  const service = services.get('contextMemory')
  assert.ok(service)
  assert.equal(service.listClaims().length, 0)
  assert.ok(core.listPhases().some((phase) => phase.id === 'memory:recall'))
})
