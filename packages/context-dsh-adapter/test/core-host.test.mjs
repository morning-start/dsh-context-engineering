import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  apply,
  createContextRetrieveTool,
  createContextSearchTool,
  createHostModelPort,
  readUsageFromHost,
} from '../dist/rows/core.js'
import { createContextPipeline, makeInjection } from '@morning-start/dsh-context-core'
import { workspaceScopeKey } from '@morning-start/dsh-context-memory'
import { InMemoryContextStore } from '@morning-start/dsh-context-store'
import {
  DEFAULT_MODEL_ROLE_CONFIG,
  MODEL_ROLES,
  modelRoleConfigError,
  normalizeModelRoleConfig,
} from '../dist/model.js'

function servicesContext(services = new Map()) {
  const listeners = new Map()
  const registered = []
  services.set('tools', { register: (tool) => { registered.push(tool); return () => undefined } })
  return {
    ctx: {
      on: (event, listener) => listeners.set(event, listener),
      provide: (service, value) => services.set(service, value),
      get: (service) => services.get(service),
    },
    services,
    listeners,
    registered,
  }
}

test('the core plugin provides contextCore and hooks agent/pre-step', async () => {
  const { ctx, services, listeners } = servicesContext()
  await apply(ctx, { injectionBudgetTokens: 100 })
  const core = services.get('contextCore')
  assert.ok(core)
  core.registerPhase({
    id: 'test',
    order: 1,
    run: () => ({ injections: [makeInjection({ slot: 'test', kind: 'dsh-context-test', text: 'hello' })] }),
  })
  const next = async () => ({ kind: 'enter', messages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'q' }], source: { kind: 'user' } }] })
  const out = await listeners.get('agent/pre-step')({ agent: { id: 's1', session: {} }, messages: [] }, next)
  assert.equal(out.messages.length, 2)
  assert.equal(out.messages[1].source.kind, 'dsh-context-test')
})

test('the core plugin resolves the session workspace scope through the host working-directory service', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-core-workspace-scope-'))
  try {
    const services = new Map([
      ['workingDirectory', { ensure: (agent) => agent?.id === 's1' ? dir : undefined }],
    ])
    const { ctx, listeners } = servicesContext(services)
    await apply(ctx, { injectionBudgetTokens: 100 })
    const core = services.get('contextCore')
    let seenScope
    core.registerPhase({
      id: 'scope-probe',
      order: 1,
      run: (context) => {
        seenScope = context.scopeKey
        return {}
      },
    })
    const next = async () => ({
      kind: 'enter',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'query' }], source: { kind: 'user' } }],
    })
    await listeners.get('agent/pre-step')({
      agent: { id: 's1', session: { cwd: 'C:/stale/session/header' } },
      messages: [],
    }, next)
    assert.equal(seenScope, workspaceScopeKey(realpathSync.native(dir)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the core plugin registers context_retrieve and context_search when a tools registry is available', async () => {
  const { ctx, registered } = servicesContext()
  await apply(ctx, {})
  assert.equal(registered[0].name, 'context_retrieve')
  assert.equal(registered[1].name, 'context_search')
})

test('the core plugin loads configured strategy packages into its pipeline', async () => {
  const { ctx, services } = servicesContext()
  const example = new URL('../../context-strategy-example/dist/index.js', import.meta.url).href
  await apply(ctx, { strategyPackages: [example] })
  const core = services.get('contextCore')
  assert.ok(core)
  assert.ok(core.context.listStrategies('tool-output').some((strategy) => strategy.id === 'tool-output-secret-redaction'))
})

test('host model port follows the default selection and concatenates text deltas', async () => {
  const calls = []
  const services = new Map([
    ['llm', {
      stream: (options) => {
        calls.push(options)
        return (async function* () {
          yield { type: 'text-delta', text: 'hello ' }
          yield { type: 'text-delta', text: 'world' }
          yield { type: 'finish', reason: { kind: 'completed' } }
        })()
      },
    }],
    ['agentDefaultModel', { currentSelection: () => ({ provider: 'mock', model: 'm-1' }) }],
  ])
  const ctx = { get: (name) => services.get(name) }
  const port = createHostModelPort(ctx, { temperature: 0.1 })
  assert.ok(port)
  const text = await port.complete({ system: 'sys', user: 'hi', maxTokens: 50 })
  assert.equal(text, 'hello world')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'mock')
  assert.equal(calls[0].model, 'm-1')
  assert.equal(calls[0].system, 'sys')
  assert.equal(calls[0].maxTokens, 50)
  assert.equal(calls[0].temperature, 0.1)
  assert.deepEqual(calls[0].messages, [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }])
})

test('host model port rejects when no default model is selected or the stream fails', async () => {
  const noSelection = { get: (name) => name === 'llm' ? { stream: async function* () {} } : undefined }
  const port = createHostModelPort(noSelection)
  assert.ok(port)
  await assert.rejects(() => port.complete({ user: 'hi' }), /no default model selection/)

  const failing = {
    get: (name) => name === 'llm'
      ? { stream: () => (async function* () { yield { type: 'finish', reason: { kind: 'error', failure: { message: 'boom' } } } })() }
      : { currentSelection: () => ({ provider: 'mock', model: 'm-1' }) },
  }
  const failingPort = createHostModelPort(failing)
  assert.ok(failingPort)
  await assert.rejects(() => failingPort.complete({ user: 'hi' }), /model call failed: boom/)
})

test('model role config normalizes defaults and strictly rejects invalid fields', () => {
  assert.deepEqual(MODEL_ROLES, ['compression', 'memory'])
  assert.deepEqual(normalizeModelRoleConfig(undefined), DEFAULT_MODEL_ROLE_CONFIG)
  assert.deepEqual(
    normalizeModelRoleConfig({ mode: 'fixed', provider: '  p  ', model: '  m  ', maxTokens: 2048, temperature: 0.7 }),
    { mode: 'fixed', provider: 'p', model: 'm', maxTokens: 2048, temperature: 0.7 },
  )
  assert.deepEqual(
    normalizeModelRoleConfig({ mode: 'bad', provider: 7, model: null, maxTokens: 0, temperature: 3 }),
    DEFAULT_MODEL_ROLE_CONFIG,
  )

  const valid = normalizeModelRoleConfig({ mode: 'follow', provider: '', model: '', maxTokens: 1024, temperature: 0 })
  assert.equal(modelRoleConfigError(valid), undefined)
  assert.match(modelRoleConfigError({ ...valid, unknown: true }), /unknown model config field/)
  assert.match(modelRoleConfigError({ ...valid, mode: 'other' }), /mode must be follow or fixed/)
  assert.match(modelRoleConfigError({ ...valid, provider: 'bad value' }), /provider/)
  assert.match(modelRoleConfigError({ ...valid, maxTokens: 0 }), /maxTokens/)
  assert.match(modelRoleConfigError({ ...valid, temperature: 2.1 }), /temperature/)
  assert.match(modelRoleConfigError({ ...valid, mode: 'fixed' }), /requires provider and model/)
})

test('fixed model role ignores the default selection and applies role budgets', async () => {
  const calls = []
  const services = new Map([
    ['llm', {
      stream: (options) => {
        calls.push(options)
        return (async function* () {
          yield { type: 'text-delta', text: 'fixed ' }
          yield { type: 'text-delta', text: 'model' }
          yield { type: 'finish', reason: { kind: 'completed' } }
        })()
      },
    }],
    ['agentDefaultModel', { currentSelection: () => ({ provider: 'default-p', model: 'default-m' }) }],
  ])
  const ctx = { get: (name) => services.get(name) }
  const port = createHostModelPort(ctx, {
    role: 'memory',
    config: { mode: 'fixed', provider: 'fixed-p', model: 'fixed-m', maxTokens: 2048, temperature: 0.4 },
  })
  assert.ok(port)
  assert.equal(await port.complete({ system: 'sys', user: 'hi' }), 'fixed model')
  assert.equal(calls[0].provider, 'fixed-p')
  assert.equal(calls[0].model, 'fixed-m')
  assert.equal(calls[0].maxTokens, 2048)
  assert.equal(calls[0].temperature, 0.4)

  await port.complete({ user: 'override budget', maxTokens: 321 })
  assert.equal(calls[1].provider, 'fixed-p')
  assert.equal(calls[1].maxTokens, 321)
  assert.equal(calls[1].temperature, 0.4)
})

test('follow role config re-reads the default selection and keeps role temperature and budget', async () => {
  const calls = []
  let selection = { provider: 'agent-p', model: 'agent-m1' }
  const services = new Map([
    ['llm', {
      stream: (options) => {
        calls.push(options)
        return (async function* () {
          yield { type: 'text-delta', text: 'ok' }
          yield { type: 'finish', reason: { kind: 'completed' } }
        })()
      },
    }],
    ['agentDefaultModel', { currentSelection: () => selection }],
  ])
  const ctx = { get: (name) => services.get(name) }
  const port = createHostModelPort(ctx, {
    role: 'compression',
    config: { mode: 'follow', provider: 'ignored', model: 'ignored', maxTokens: 777, temperature: 0.25 },
  })
  assert.ok(port)
  await port.complete({ user: 'one' })
  selection = { provider: 'agent-p', model: 'agent-m2' }
  await port.complete({ user: 'two' })
  assert.deepEqual(calls.map((call) => [call.provider, call.model, call.maxTokens, call.temperature]), [
    ['agent-p', 'agent-m1', 777, 0.25],
    ['agent-p', 'agent-m2', 777, 0.25],
  ])
})

test('fixed model role rejects an incomplete fixed selection', async () => {
  const ctx = { get: (name) => name === 'llm' ? { stream: async function* () {} } : undefined }
  const port = createHostModelPort(ctx, {
    role: 'memory',
    config: { mode: 'fixed', provider: '', model: '', maxTokens: 1024, temperature: 0 },
  })
  assert.ok(port)
  await assert.rejects(() => port.complete({ user: 'hi' }), /fixed memory model requires provider and model/)
})

test('the core plugin records real tokenMeter usage on pre-step', async () => {
  const session = { id: 's1' }
  const services = new Map([
    ['tokenMeter', { contextPressure: () => ({ pressureTokens: 120, contextWindow: 1000 }) }],
  ])
  const { ctx, listeners } = servicesContext(services)
  await apply(ctx, {})
  const core = services.get('contextCore')
  const next = async () => ({ kind: 'enter', messages: [] })
  await listeners.get('agent/pre-step')({ agent: { id: 's1', session }, messages: [] }, next)
  assert.equal(readUsageFromHost(ctx, { agent: { session } })?.promptTokens, 120)
  assert.equal(core.lastUsage('s1')?.usage.windowTokens, 1000)
})

test('context_retrieve is session-scoped and fails with precise envelopes', async () => {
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

test('retrieve handles failed Store reads without exposing content to another session', async () => {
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
  const pipeline = createContextPipeline({ store: { put() {}, get() { throw new Error('offline') } } })
  assert.equal(await pipeline.retrieve(original.id), undefined)
  assert.deepEqual(await createContextRetrieveTool(pipeline).execute({ id: original.id }, { agent: { id: 'session-2' } }), { ok: false, reason: 'not-found' })
})
