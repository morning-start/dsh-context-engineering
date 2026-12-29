import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  ToolOutputPipeline,
  truncateOutput,
  createToolOutputService,
  createToolOutputContextStrategy,
} from '../dist/index.js'

test('truncateOutput: head, tail, head-tail by characters', () => {
  const text = 'abcdefghijklmnopqrstuvwxyz'
  assert.equal(truncateOutput(text, { maxChars: 100 }).truncated, false)
  const head = truncateOutput(text, { maxChars: 5, mode: 'head' })
  assert.match(head.text, /^abcde/)
  assert.equal(head.omittedChars, 21)
  const tail = truncateOutput(text, { maxChars: 5, mode: 'tail' })
  assert.match(tail.text, /vwxyz$/)
  const both = truncateOutput(text, { maxChars: 6, mode: 'head-tail' })
  assert.match(both.text, /^abc/)
  assert.match(both.text, /xyz$/)
  assert.match(both.text, /truncated/)
})

test('truncateOutput: lines are applied before characters', () => {
  const text = Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n')
  const result = truncateOutput(text, { maxLines: 4, mode: 'head' })
  assert.match(result.text, /line 0\nline 1\nline 2\nline 3/)
  assert.equal(result.omittedLines, 6)
  const tiny = truncateOutput(text, { maxChars: 10, mode: 'head-tail' })
  assert.ok(tiny.text.length < text.length)
  assert.equal(tiny.truncated, true)
})

test('pipeline runs in order, isolates errors, and reports changes', async () => {
  const pipeline = new ToolOutputPipeline()
  pipeline.register({ id: 'second', order: 20, intercept: (input) => ({ text: `${input.text}!`, changed: true }) })
  pipeline.register({ id: 'broken', order: 10, intercept: () => { throw new Error('boom') } })
  pipeline.register({ id: 'first', order: 0, intercept: (input) => ({ text: `${input.text}?`, changed: true }) })
  const out = await pipeline.apply({ toolName: 'read', text: 'x' })
  assert.equal(out.text, 'x?!')
  assert.equal(out.changed, true)
  assert.deepEqual(out.errors.map((e) => e.interceptorId), ['broken'])
})

test('service registers the truncation interceptor and honors config', async () => {
  const service = createToolOutputService({ config: { truncate: { maxChars: 10, mode: 'head' } } })
  assert.deepEqual(service.status().interceptors, [{ id: 'truncate', order: 100 }])
  const out = await service.process({ toolName: 'read', text: 'a'.repeat(50) })
  assert.equal(out.changed, true)
  assert.match(out.text, /^aaaaaaaaaa/)

  const disabled = createToolOutputService({ config: { truncate: { enabled: false } } })
  assert.deepEqual(disabled.status().interceptors, [])
  const untouched = await disabled.process({ toolName: 'read', text: 'a'.repeat(50) })
  assert.equal(untouched.changed, false)
})

test('tool-output service tracks per-session counters from the agent metadata', async () => {
  const service = createToolOutputService({ config: { truncate: { maxChars: 10, mode: 'head' } } })
  await service.process({ toolName: 'read', text: 'a'.repeat(500), meta: { agent: { id: 's1' } } })
  await service.process({ toolName: 'read', text: 'a'.repeat(500), meta: { agent: { session: { id: 's2' } } } })
  const first = service.sessionStats('s1')
  assert.ok(first)
  assert.equal(first.processed, 1)
  assert.equal(first.changed, 1)
  assert.ok(first.savedChars > 0)
  assert.equal(service.sessionStats('s2')?.processed, 1)
  service.observeResult({ isError: true, meta: { agent: { id: 's1' } } })
  assert.equal(service.sessionStats('s1')?.results, 1)
  assert.equal(service.sessionStats('s1')?.errorResults, 1)
  assert.equal(service.sessionStats('other'), null)
  assert.equal(service.status().stats.processed, 2)
})

test('opt-in contextStore stores large output, emits a pointer, and retrieves the original', async () => {
  const core = createContextCore({ now: () => 123 })
  core.context.registerStrategy(createToolOutputContextStrategy({ minChars: 20, previewChars: 8 }))
  const service = createToolOutputService({
    config: {
      contextStore: { enabled: true, minChars: 20, previewChars: 8, maxInlineTokens: 100 },
      truncate: { enabled: false },
    },
    contextPipeline: core.context,
  })
  const text = `raw output\n${'x'.repeat(100)}`
  const out = await service.process({
    toolName: 'read',
    text,
    meta: { agent: { id: 's1', session: {} }, callId: 'c1' },
  })
  assert.equal(out.changed, true)
  assert.match(out.text, /\[context-store\] read output was saved as tool:s1:c1/)
  assert.match(out.text, /context_retrieve/)
  const match = /"id":("(?:[^"\\]|\\.)*")/.exec(out.text)
  assert.ok(match)
  const id = JSON.parse(match[1])
  const stored = await core.context.retrieve(id)
  assert.equal(stored.content, text)
  assert.equal(stored.scope, 's1')
  assert.deepEqual(stored.provenance, ['read'])
  assert.equal(core.context.traces()[0].decision, 'commit')
})

test('contextStore path is skipped for small output and retrieval tools', async () => {
  const core = createContextCore()
  const service = createToolOutputService({
    config: { contextStore: { enabled: true, minChars: 20 } },
    contextPipeline: core.context,
  })
  const out = await service.process({ toolName: 'read', text: 'tiny' })
  assert.equal(out.changed, false)
  assert.equal(core.context.traces().length, 0)

  const coreRetrieve = createContextCore()
  coreRetrieve.context.registerStrategy(createToolOutputContextStrategy({ minChars: 20, previewChars: 8 }))
  const retrieveService = createToolOutputService({
    config: { contextStore: { enabled: true, minChars: 20 }, truncate: { enabled: false } },
    contextPipeline: coreRetrieve.context,
  })
  const retrieved = await retrieveService.process({ toolName: 'context_retrieve', text: 'x'.repeat(100) })
  assert.equal(retrieved.changed, false)
  assert.equal(coreRetrieve.context.traces().length, 0)
})

test('contextStore opt-out never calls the new pipeline and failures use legacy truncation', async () => {
  let calls = 0
  const contextPipeline = { run: async () => { calls += 1; throw new Error('Store unavailable') } }
  const text = 'x'.repeat(500)
  const disabled = createToolOutputService({ contextPipeline, config: { contextStore: { enabled: false, minChars: 10 }, truncate: { maxChars: 10, mode: 'tail' } } })
  const legacy = await disabled.process({ toolName: 'read', text })
  assert.equal(calls, 0)
  assert.match(legacy.text, /truncated/)
  const enabled = createToolOutputService({ contextPipeline, config: { contextStore: { enabled: true, minChars: 10 }, truncate: { maxChars: 10, mode: 'tail' } } })
  const fallback = await enabled.process({ toolName: 'read', text })
  assert.equal(calls, 1)
  assert.equal(fallback.text, legacy.text)
  assert.equal(fallback.changed, true)
  assert.doesNotMatch(fallback.text, /context-store/)
})
