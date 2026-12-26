import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  ToolOutputPipeline,
  truncateOutput,
  createToolOutputService,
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

test('plugin row provides contextToolOutput', () => {
  const services = new Map()
  const ctx = { provide: (name, value) => services.set(name, value), get: (name) => services.get(name) }
  apply(ctx, {})
  const service = services.get('contextToolOutput')
  assert.ok(service)
  assert.equal(service.version, '0.1.0')
})
