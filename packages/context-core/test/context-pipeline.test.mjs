import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextCore } from '../dist/index.js'
import { createContextPipeline, createContextRetrieveTool, createContextSearchTool } from '../dist/index.js'
import { InMemoryContextStore } from '@morning-start/dsh-context-store'

const original = {
  id: 'tool:session-1:call-1',
  source: 'tool',
  kind: 'tool-output',
  content: 'the full original tool output',
  tokens: 8,
  priority: 50,
  scope: 'session-1',
  recoverable: true,
}

function pointerStrategy() {
  return {
    id: 'pointer',
    version: 1,
    stage: 'tool-output',
    title: 'Pointer',
    deterministic: true,
    usesModel: false,
    order: 10,
    plan(input) {
      return {
        ops: [{
          type: 'replace',
          itemId: input.item.id,
          item: {
            ...input.item,
            id: `${input.item.id}:pointer`,
            kind: 'pointer',
            content: `use context_retrieve {\\"id\\":\\"${input.item.id}\\"}`,
            tokens: 3,
            recoverable: false,
            derivedFrom: [input.item.id],
          },
        }],
      }
    },
  }
}

test('pipeline runs a strategy, commits a proposal, stores original and derived items, and traces the run', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({ store, now: () => 1000 })
  pipeline.registerStrategy(pointerStrategy())
  const result = await pipeline.run({ stage: 'tool-output', item: original, budget: { limitTokens: 20 } })
  assert.equal(result.changed, true)
  assert.equal(result.reason, 'committed')
  assert.equal(result.items[0].kind, 'pointer')
  assert.equal(result.trace.decision, 'commit')
  assert.deepEqual(result.trace.strategyIds, ['pointer'])
  assert.ok(result.trace.events.some((event) => event.type === 'commit'))
  assert.equal((await pipeline.retrieve(original.id)).content, original.content)
  assert.equal((await pipeline.retrieve(`${original.id}:pointer`)).kind, 'pointer')
})

test('pipeline rejects invalid proposals and falls back to the original', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({ store })
  pipeline.registerStrategy({
    ...pointerStrategy(),
    id: 'invalid',
    plan: () => ({ ops: [{ type: 'replace', itemId: 'missing', item: original }] }),
  })
  const result = await pipeline.run({ stage: 'tool-output', item: original, budget: { limitTokens: 20 } })
  assert.equal(result.changed, false)
  assert.equal(result.reason, 'invalid-proposal')
  assert.equal(result.trace.decision, 'fallback')
  assert.equal(result.items[0].id, original.id)
  assert.equal((await pipeline.retrieve(original.id)).content, original.content)
})

test('pipeline enforces the item budget and falls back on overflow', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({ store })
  pipeline.registerStrategy({
    ...pointerStrategy(),
    id: 'large',
    plan: (input) => ({
      ops: [{
        type: 'replace',
        itemId: input.item.id,
        item: { ...input.item, id: `${input.item.id}:large`, content: 'x'.repeat(100), tokens: 50 },
      }],
    }),
  })
  const result = await pipeline.run({ stage: 'tool-output', item: original, budget: { limitTokens: 10 } })
  assert.equal(result.changed, false)
  assert.equal(result.reason, 'over-budget')
  assert.equal(result.trace.decision, 'fallback')
  assert.ok(result.trace.events.some((event) => event.type === 'budget-reject'))
  assert.equal((await pipeline.retrieve(original.id)).content, original.content)
})

test('a stage without strategies still stores a recoverable original and reports no-strategy', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({ store })
  const result = await pipeline.run({ stage: 'tool-output', item: original })
  assert.equal(result.changed, false)
  assert.equal(result.reason, 'no-strategy')
  assert.equal(result.trace.decision, 'noop')
  assert.equal((await pipeline.retrieve(original.id)).content, original.content)
})

test('context_retrieve is session-scoped and fails with precise envelopes', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({ store })
  await pipeline.run({ stage: 'tool-output', item: original })
  const tool = createContextRetrieveTool(pipeline)
  const ok = await tool.execute({ id: original.id }, { agent: { id: 'session-1', session: {} } })
  assert.equal(ok.ok, true)
  assert.equal(ok.item.content, original.content)
  assert.deepEqual(await tool.execute({ id: original.id }, { agent: { id: 'session-2', session: {} } }), { ok: false, reason: 'forbidden' })
  assert.deepEqual(await tool.execute({}, { agent: { id: 'session-1', session: {} } }), { ok: false, reason: 'missing-id' })
  assert.deepEqual(await tool.execute({ id: 'missing' }, { agent: { id: 'session-1', session: {} } }), { ok: false, reason: 'not-found' })
  assert.deepEqual(await tool.execute({ id: original.id }, {}), { ok: false, reason: 'no-session' })
})

test('context_search filters shared items and hides other sessions', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({ store })
  await pipeline.put({ ...original, id: 'tool:session-1:one', content: 'needle one', scope: 'session-1' })
  await pipeline.put({ ...original, id: 'tool:session-2:two', content: 'needle two', scope: 'session-2' })
  await pipeline.put({ ...original, id: 'global:one', content: 'needle global', scope: '*' })
  const tool = createContextSearchTool(pipeline)
  const found = await tool.execute({ query: 'NEEDLE' }, { agent: { id: 'session-1', session: {} } })
  assert.equal(found.ok, true)
  assert.deepEqual(found.items.map((item) => item.id), ['global:one', 'tool:session-1:one'])
  assert.equal(found.items[0].contentPreview, 'needle global')

  const filtered = await tool.execute({ source: 'tool', kind: 'tool-output', limit: 1 }, { agent: { id: 'session-1', session: {} } })
  assert.equal(filtered.ok, true)
  assert.equal(filtered.items.length, 1)
  assert.deepEqual(await tool.execute({}, {}), { ok: false, reason: 'no-session' })
})

test('context-core exposes the pipeline and accepts an injected store', async () => {
  const store = new InMemoryContextStore()
  const core = createContextCore({ store, now: () => 7 })
  assert.ok(core.context)
  const result = await core.context.run({ stage: 'tool-output', item: original })
  assert.equal(result.trace.at, 7)
  assert.equal((await core.context.retrieve(original.id)).content, original.content)
})

test('strategy-specific settings override stage settings for that strategy only', async () => {
  const store = new InMemoryContextStore()
  const pipeline = createContextPipeline({
    store,
    strategySettingsById: {
      'label-strategy': { label: 'specific' },
    },
  })
  pipeline.registerStrategy({
    id: 'label-strategy',
    version: 1,
    stage: 'tool-output',
    title: 'Label',
    deterministic: true,
    usesModel: false,
    plan(input) {
      const item = { ...input.item, id: `${input.item.id}:label`, content: String(input.settings?.label ?? 'none'), tokens: 1 }
      return { ops: [{ type: 'replace', itemId: input.item.id, item }] }
    },
  })
  const result = await pipeline.run({
    stage: 'tool-output',
    item: original,
    settings: { label: 'stage' },
    budget: { limitTokens: 100 },
  })
  assert.equal(result.changed, true)
  assert.equal(result.items[0].content, 'specific')
})
