import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  contextModeDistribution,
  contextModeImplementationSupported,
  contextModeLaunch,
  createContextCore,
} from '@morning-start/dsh-context-core'
import {
  apply,
  CONTEXT_MODE_HOOK_ARGS,
  contextModeHookArgs,
  createContextModeIndexInterceptor,
  createContextModeSessionHooks,
  createReadDenyHook,
  createToolPostExecuteHook,
  extractAdditionalContext,
  rewriteToolPrefix,
  ToolOutputPipeline,
  truncateOutput,
  createToolOutputService,
  createToolOutputContextStrategy,
  TOOL_OUTPUT_CONTEXT_STRATEGY_ID,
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

test('post-execute hook truncates accepted results, keeps non-text blocks and respects exclusions', async () => {
  const service = createToolOutputService({ config: { truncate: { maxChars: 100, mode: 'head' } } })
  const hook = createToolPostExecuteHook({ service, excludeTools: ['skipme'] })
  const big = 'x'.repeat(500)
  const content = [{ type: 'text', text: big }, { type: 'image', data: 'img' }]
  const result = { content, isError: false }
  const decision = { kind: 'accept', content, additionalContexts: [{ text: 'keep' }] }
  const out = await hook({ name: 'pwsh', callId: 'c1' }, result, async () => decision)
  assert.equal(out.kind, 'accept')
  assert.equal(out.content.length, 2)
  assert.match(out.content[0].text, /tool output truncated/)
  assert.ok(out.content[0].text.length < big.length)
  assert.deepEqual(out.content[1], { type: 'image', data: 'img' })
  assert.deepEqual(out.additionalContexts, decision.additionalContexts)
  assert.equal(service.status().stats.processed, 1)
  assert.equal(service.status().stats.changed, 1)
  assert.ok(service.status().stats.savedChars > 0)

  const small = await hook({ name: 'pwsh' }, { content: [{ type: 'text', text: 'ok' }] }, async () => ({ kind: 'accept', content: [{ type: 'text', text: 'ok' }] }))
  assert.equal(small.content[0].text, 'ok')
  const skipped = await hook({ name: 'skipme' }, result, async () => decision)
  assert.equal(skipped, decision)
  const denied = await hook({ name: 'pwsh' }, result, async () => ({ kind: 'deny', reason: 'no' }))
  assert.equal(denied.kind, 'deny')
})

test('pre-execute read hook denies whole large reads with a ctx_execute suggestion and allows bounded reads', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-read-deny-'))
  try {
    writeFileSync(join(root, 'big.txt'), 'x'.repeat(20_000))
    writeFileSync(join(root, 'small.txt'), 'ok')
    const hook = createReadDenyHook({ serverName: 'probe', readDenyBytes: 10_000 })
    const allow = { kind: 'allow' }
    const big = await hook(
      { name: 'read', arguments: { file_path: 'big.txt' }, agent: { session: { cwd: root } } },
      async () => allow,
    )
    assert.equal(big.kind, 'deny')
    assert.match(big.reason, /"big\.txt" is 20000 bytes/)
    assert.match(big.reason, /ranged read \(offset\/limit\)/)
    assert.match(big.reason, /mcp__probe__ctx_execute/)

    const small = { name: 'read', arguments: { file_path: 'small.txt' }, agent: { session: { cwd: root } } }
    assert.equal(await hook(small, async () => allow), allow)
    const ranged = { name: 'read', arguments: { file_path: 'big.txt', offset: 0, limit: 100 }, agent: { session: { cwd: root } } }
    assert.equal(await hook(ranged, async () => allow), allow)
    const other = { name: 'pwsh', arguments: { file_path: 'big.txt' }, agent: { session: { cwd: root } } }
    assert.equal(await hook(other, async () => allow), allow)
    const noAgent = { name: 'read', arguments: { file_path: 'big.txt' } }
    assert.equal(await hook(noAgent, async () => allow), allow)
    const stringArgs = {
      name: 'read', arguments: JSON.stringify({ file_path: join(root, 'big.txt') }),
      agent: { session: { cwd: root } },
    }
    assert.equal((await hook(stringArgs, async () => allow)).kind, 'deny')
    const alreadyDenied = { kind: 'deny', reason: 'downstream' }
    assert.equal(await hook({ name: 'read', arguments: { file_path: 'big.txt' }, agent: {} }, async () => alreadyDenied), alreadyDenied)
    assert.equal(await hook({ name: 'read', arguments: { file_path: 'missing.txt' }, agent: { session: { cwd: root } } }, async () => allow), allow)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('plugin registers a tools/post-execute listener and honors hook.enabled=false', async () => {
  const services = new Map()
  const listeners = new Map()
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  }
  apply(ctx, { truncate: { maxChars: 20, mode: 'head' } })
  const hook = listeners.get('tools/post-execute')
  assert.equal(typeof hook, 'function')
  const out = await hook(
    { name: 'read' },
    { content: [{ type: 'text', text: 'y'.repeat(100) }], isError: false },
    async () => ({ kind: 'accept', content: [{ type: 'text', text: 'y'.repeat(100) }] }),
  )
  assert.match(out.content[0].text, /tool output truncated/)

  const services2 = new Map()
  const ctx2 = {
    provide: (name, value) => services2.set(name, value),
    get: (name) => services2.get(name),
    on: () => {
      throw new Error('must not register when hook.enabled=false')
    },
  }
  apply(ctx2, { hook: { enabled: false } })
  assert.ok(services2.get('contextToolOutput'))
})

test('context-mode interceptor indexes large output and returns a search pointer', async () => {
  const calls = []
  const tools = {
    execute: async (input) => {
      calls.push(input)
      return { results: [{ result: { content: [{ type: 'text', text: 'indexed' }], isError: false } }] }
    },
  }
  const interceptor = createContextModeIndexInterceptor({ tools, serverName: 'probe', replaceTriggerBytes: 1000 })
  const text = 'x'.repeat(4000)
  const out = await interceptor.intercept({ toolName: 'pwsh', text, meta: { agent: { id: 's1' }, callId: 'c1', isError: false } })
  assert.equal(out.changed, true)
  assert.match(out.text, /context-engineering: pwsh output was 4000 bytes/)
  assert.match(out.text, /mcp__probe__ctx_search/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].calls[0].name, 'mcp__probe__ctx_index')
  const args = JSON.parse(calls[0].calls[0].arguments)
  assert.equal(args.content, text)
  assert.equal(args.source, 'context-engineering:pwsh:c1')

  assert.equal(await interceptor.intercept({ toolName: 'mcp__probe__ctx_index', text, meta: { agent: {} } }), undefined)
  assert.equal(await interceptor.intercept({ toolName: 'pwsh', text: 'short', meta: { agent: {} } }), undefined)
  assert.equal(await interceptor.intercept({ toolName: 'pwsh', text, meta: {} }), undefined)
})

test('context-mode failure is isolated and the rest of the pipeline still runs', async () => {
  const tools = {
    execute: async () => ({ results: [{ result: { isError: true, content: [{ type: 'text', text: 'index down' }] } }] }),
  }
  const pipeline = new ToolOutputPipeline()
  pipeline.register(createContextModeIndexInterceptor({ tools, serverName: 'probe', replaceTriggerBytes: 10 }))
  pipeline.register({ id: 'after', order: 100, intercept: (input) => ({ text: `fallback:${input.text.length}`, changed: true }) })
  const out = await pipeline.apply({ toolName: 'pwsh', text: 'y'.repeat(100), meta: { agent: { id: 's1' } } })
  assert.equal(out.changed, true)
  assert.equal(out.errors.length, 1)
  assert.match(out.errors[0].message, /ctx_index failed/)
  assert.equal(out.text, 'fallback:100')
})

test('plugin registers context-mode interceptor when enabled and tools service exists', async () => {
  const services = new Map()
  const calls = []
  services.set('tools', {
    execute: async (input) => {
      calls.push(input)
      return { results: [{ result: { content: [{ type: 'text', text: 'ok' }], isError: false } }] }
    },
  })
  const listeners = new Map()
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  }
  apply(ctx, { contextMode: { enabled: true, serverName: 'probe', replaceTriggerBytes: 100 } })
  const service = services.get('contextToolOutput')
  assert.deepEqual(service.status().interceptors.map((interceptor) => interceptor.id), ['context-mode', 'truncate'])
  assert.equal(typeof listeners.get('tools/pre-execute'), 'function')
  const hook = listeners.get('tools/post-execute')
  const content = [{ type: 'text', text: 'z'.repeat(500) }]
  const out = await hook(
    { name: 'pwsh', callId: 'c9', agent: { id: 's1' } },
    { content, isError: false },
    async () => ({ kind: 'accept', content }),
  )
  assert.match(out.content[0].text, /ctx_search/)
  assert.equal(calls.length, 1)
})

test('Context Mode hook answer parsing and tool prefix rewriting', () => {
  const distribution = contextModeDistribution(process.platform, process.arch)
  assert.deepEqual([...CONTEXT_MODE_HOOK_ARGS], [...contextModeLaunch(distribution, 'hook', process.env).args])
  if (contextModeImplementationSupported(process.platform, process.arch)) {
    const moon = contextModeDistribution(process.platform, process.arch, 'context-moon')
    assert.deepEqual([...contextModeHookArgs('context-moon')], [...contextModeLaunch(moon, 'hook', process.env).args])
  }
  assert.equal(rewriteToolPrefix('use mcp__context-mode__ctx_search now', 'probe'), 'use mcp__probe__ctx_search now')
  assert.equal(rewriteToolPrefix('unchanged', 'probe'), 'unchanged')
  assert.equal(extractAdditionalContext(JSON.stringify({ hookSpecificOutput: { additionalContext: 'resume block' } })), 'resume block')
  assert.equal(extractAdditionalContext(JSON.stringify({ additionalContext: 'plain block' })), 'plain block')
  assert.equal(extractAdditionalContext('raw text'), 'raw text')
})

test('Context Mode session hooks journal prompts, emit startup once and resume after compaction', async () => {
  const runCalls = []
  const toolCalls = []
  const hooks = createContextModeSessionHooks({
    runHook: async (input) => {
      runCalls.push(input)
      if (input.event === 'SessionStart' && input.fields?.source === 'startup') return 'startup notice'
      if (input.event === 'SessionStart' && input.fields?.source === 'compact') return ''
      return ''
    },
    callTool: async (input) => {
      toolCalls.push(input)
      return 'ctx_resume block'
    },
  })
  hooks.onPrompt('s1', 'remember this prompt', 'C:/work')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(runCalls.some((call) => call.event === 'UserPromptSubmit' && call.fields.prompt === 'remember this prompt' && call.cwd === 'C:/work'), true)
  assert.deepEqual(await hooks.messagesFor('s1', { cwd: 'C:/work', agent: { id: 'a1' } }), ['startup notice'])
  assert.deepEqual(await hooks.messagesFor('s1'), [])
  hooks.onCompaction('s1', 'C:/work')
  assert.deepEqual(await hooks.messagesFor('s1', { cwd: 'C:/work', agent: { id: 'a1' } }), ['ctx_resume block'])
  assert.equal(toolCalls[0].toolName, 'ctx_resume')
  assert.equal(toolCalls[0].agent.id, 'a1')
  assert.deepEqual(await hooks.messagesFor('s1'), [])
  const stats = hooks.stats()
  assert.equal(stats.prompts, 1)
  assert.equal(stats.compactions, 1)
  assert.equal(stats.resumed, 1)
  assert.equal(stats.sessionStarted, 1)
  assert.equal(stats.compactionPending, 0)
})

test('plugin registers Context Mode session listeners and pre-step phase when core and context mode are enabled', () => {
  const core = createContextCore()
  const listeners = new Map()
  const services = new Map([['contextCore', core]])
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
    effect: (callback) => {
      callback()
      return () => {}
    },
  }
  apply(ctx, { contextMode: { enabled: true, serverName: 'probe' } })
  assert.equal(typeof listeners.get('agent/inbox/claimed'), 'function')
  assert.equal(typeof listeners.get('session/event'), 'function')
  assert.equal(typeof listeners.get('tools/result'), 'function')
  listeners.get('tools/result')({ agent: { id: 's1' } }, { isError: true })
  const stats = services.get('contextToolOutput').status().stats
  assert.equal(stats.results, 1)
  assert.equal(stats.errorResults, 1)
  assert.ok(core.listPhases().some((phase) => phase.id === 'context-tool-output:context-mode-session'))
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

test('contextStore path is skipped for small output and no strategy is registered by default', async () => {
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

  const core2 = createContextCore()
  const services = new Map([['contextCore', core2]])
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    effect: (callback) => {
      callback()
      return () => {}
    },
  }
  apply(ctx, { hook: { enabled: false } })
  assert.equal(core2.context.listStrategies('tool-output').length, 0)
})

test('plugin registers the tool-output context strategy when contextStore is enabled', () => {
  const core = createContextCore()
  const services = new Map([['contextCore', core]])
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    effect: (callback) => {
      callback()
      return () => {}
    },
  }
  apply(ctx, { contextStore: { enabled: true, minChars: 10 }, hook: { enabled: false } })
  const service = services.get('contextToolOutput')
  assert.ok(service)
  assert.equal(service.config.contextStore.enabled, true)
  assert.equal(core.context.listStrategies('tool-output')[0].id, TOOL_OUTPUT_CONTEXT_STRATEGY_ID)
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

test('Store pointers preserve interleaved non-text blocks and retrieved originals never loop', async () => {
  const core = createContextCore()
  core.context.registerStrategy(createToolOutputContextStrategy({ minChars: 20, previewChars: 8 }))
  const service = createToolOutputService({ contextPipeline: core.context, config: { contextStore: { enabled: true, minChars: 20, previewChars: 8, maxInlineTokens: 100 }, truncate: { enabled: false } } })
  const hook = createToolPostExecuteHook({ service })
  const image = { type: 'image', data: 'image-data', mimeType: 'image/png' }
  const audio = { type: 'audio', data: 'audio-data' }
  const text = 'raw original '.repeat(50)
  const content = [image, { type: 'text', text }, audio]
  const decision = { kind: 'accept', content }
  const out = await hook({ name: 'read', callId: 'mixed', agent: { id: 'mixed-session' } }, { content }, async () => decision)
  assert.equal(out.content[0], image)
  assert.equal(out.content[2], audio)
  assert.match(out.content[1].text, /context_retrieve/)
  const traceCount = core.context.traces().length
  const retrieved = await hook({ name: 'context_retrieve', agent: { id: 'mixed-session' } }, { content }, async () => decision)
  assert.equal(retrieved, decision)
  assert.equal(core.context.traces().length, traceCount)
  assert.equal(retrieved.content[1].text, text)
})
