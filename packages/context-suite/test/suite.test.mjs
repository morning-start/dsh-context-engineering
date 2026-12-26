import test from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyCore } from '@morning-start/dsh-context-core'
import { apply as applyCompression } from '@morning-start/dsh-context-compression'
import { apply as applyMemory } from '@morning-start/dsh-context-memory'
import { apply as applyProvider } from '@morning-start/dsh-context-provider'
import { apply as applyToolOutput } from '@morning-start/dsh-context-tool-output'
import { apply as applySuite, CONTEXT_SUITE_SERVICE, createSuiteStatusHandler, SUITE_API_PATH } from '../dist/index.js'

function createHost() {
  const services = new Map()
  const listeners = new Map()
  return {
    ctx: {
      get: (name) => services.get(name),
      provide: (name, value) => services.set(name, value),
      on: (event, listener) => listeners.set(event, listener),
    },
    services,
    listeners,
  }
}

test('all six rows load and the suite reports a complete, healthy set', () => {
  const host = createHost()
  applyCore(host.ctx, { injectionBudgetTokens: 300 })
  applyCompression(host.ctx, {})
  applyMemory(host.ctx, { persist: false })
  applyProvider(host.ctx, {})
  applyToolOutput(host.ctx, {})
  applySuite(host.ctx)

  for (const service of ['contextCore', 'contextCompression', 'contextMemory', 'contextProvider', 'contextToolOutput', 'contextSuite']) {
    assert.ok(host.services.get(service), `${service} should be provided`)
  }
  const suite = host.services.get(CONTEXT_SUITE_SERVICE)
  const status = suite.status([])
  assert.equal(status.ok, true)
  assert.deepEqual(status.missing, [])
  assert.deepEqual(
    status.services.map((entry) => [entry.id, entry.present, entry.version]),
    [
      ['core', true, '0.1.0'],
      ['compression', true, '0.1.0'],
      ['memory', true, '0.1.0'],
      ['provider', true, '0.1.0'],
      ['tool-output', true, '0.1.0'],
    ],
  )
  assert.deepEqual(status.writers, [])
})

test('suite reports competing plugins and a missing optional row is not fatal', () => {
  const host = createHost()
  applyCore(host.ctx)
  applySuite(host.ctx)
  const suite = host.services.get(CONTEXT_SUITE_SERVICE)
  const status = suite.status(['@morning-start/dsh-context-forge', 'dsh-headroom'])
  assert.equal(status.ok, true)
  assert.deepEqual(status.missing, [])
  assert.deepEqual(status.services.filter((entry) => !entry.present).map((entry) => entry.id), ['compression', 'memory', 'provider', 'tool-output'])
  assert.deepEqual(status.conflicts.map((hit) => hit.known), ['dsh-context-forge', 'dsh-headroom'])
})

test('memory recall flows end to end through the unified pre-step pipeline', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyMemory(host.ctx, { persist: false })
  applySuite(host.ctx)
  const memory = host.services.get('contextMemory')
  memory.remember({ text: '必须用 pnpm 跑测试', kind: 'rule', pinned: true })
  const payload = {
    agent: { id: 's1', session: {} },
    messages: [{ role: 'user', content: [{ type: 'text', text: 'pnpm 测试怎么跑' }], source: { kind: 'user' } }],
  }
  const decision = { kind: 'enter', messages: payload.messages }
  const out = await host.listeners.get('agent/pre-step')(payload, async () => decision)
  assert.equal(out.messages.length, 2)
  assert.equal(out.messages[1].source.kind, 'dsh-context-memory')
  assert.equal(typeof out.messages[1].id, 'string')
  assert.notEqual(out.messages[1].id, '')

  const suite = host.services.get(CONTEXT_SUITE_SERVICE)
  assert.equal(suite.status([]).ok, true)
})

test('status handler returns the row summary, phases and details; non-GET is 405', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyMemory(host.ctx, { persist: false })
  applySuite(host.ctx)
  const handler = createSuiteStatusHandler(host.services.get(CONTEXT_SUITE_SERVICE), host.ctx)

  const call = (method) => {
    const res = { statusCode: 0, headers: {}, body: '' }
    res.setHeader = (name, value) => { res.headers[name] = value }
    res.end = (body) => { res.body = body }
    handler({ method, url: SUITE_API_PATH }, res)
    return res
  }
  const ok = call('GET')
  assert.equal(ok.statusCode, 200)
  const payload = JSON.parse(ok.body)
  assert.equal(payload.ok, true)
  assert.deepEqual(payload.details.phases, [{ id: 'memory:recall', order: 20 }])
  assert.equal(payload.details.memory.version, '0.1.0')
  assert.equal(payload.details.compression, null)

  const rejected = call('POST')
  assert.equal(rejected.statusCode, 405)
  assert.equal(JSON.parse(rejected.body).error.code, 'suite/method-not-allowed')
})

test('status handler reads active plugins from the loader and reports conflicts', () => {
  const host = createHost()
  applyCore(host.ctx)
  applySuite(host.ctx)
  host.services.set('loader', {
    entries: () => [
      { options: { id: 'old-headroom', name: '@acme/dsh-headroom' }, fiber: {} },
      { options: { id: 'old-forge', name: 'dsh-context-forge' }, fiber: {} },
      { options: { id: 'disabled-enhance', name: 'dsh-context-enhance', disabled: true }, fiber: {} },
      { options: { id: 'not-running', name: 'dsh-gokifu-compact' } },
    ],
  })
  const handler = createSuiteStatusHandler(host.services.get(CONTEXT_SUITE_SERVICE), host.ctx)
  const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
  handler({ method: 'GET', url: SUITE_API_PATH }, res)
  const payload = JSON.parse(res.body)
  assert.deepEqual(payload.activePlugins, ['@acme/dsh-headroom', 'dsh-context-forge'])
  assert.deepEqual(payload.conflicts.map((hit) => hit.known), ['dsh-headroom', 'dsh-context-forge'])
})

test('overview and session endpoints expose the unified read model', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyCompression(host.ctx, {})
  applyMemory(host.ctx, { persist: false })
  applyProvider(host.ctx, {})
  applyToolOutput(host.ctx, {})
  applySuite(host.ctx)
  host.services.get('contextMemory').remember({ text: '必须使用 pnpm', kind: 'rule' })
  const handler = createSuiteStatusHandler(host.services.get(CONTEXT_SUITE_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return { res, payload: JSON.parse(res.body) }
  }

  const overview = await call('GET', `${SUITE_API_PATH}/overview`)
  assert.equal(overview.res.statusCode, 200)
  assert.equal(overview.payload.ok, true)
  assert.equal(overview.payload.features.length, 4)
  assert.deepEqual(overview.payload.features.map((feature) => feature.id), ['compression.auto', 'memory.recall', 'memory.extract', 'toolOutput.hook'])
  assert.ok(overview.payload.features.every((feature) => typeof feature.enabled === 'boolean' && typeof feature.available === 'boolean'))
  assert.ok(overview.payload.generatedAt)

  const session = await call('GET', `${SUITE_API_PATH}/session?sessionId=s-1`)
  assert.equal(session.res.statusCode, 200)
  assert.equal(session.payload.sessionId, 's-1')
  assert.equal(session.payload.usage, null)
  assert.equal(session.payload.compression.available, true)
  assert.equal(session.payload.memory.available, true)
  assert.equal(session.payload.memory.scopeKey, '*')
  assert.equal(session.payload.memory.claimCount, 1)
  assert.ok(session.payload.memory.algorithmCount >= 1)
  assert.equal(Array.isArray(session.payload.provider.providers), true)
  assert.equal(session.payload.provider.sessionScoped, false)
  assert.equal(session.payload.toolOutput.sessionScoped, false)

  const missingId = await call('GET', `${SUITE_API_PATH}/session`)
  assert.equal(missingId.res.statusCode, 400)
  assert.equal(missingId.payload.error.code, 'suite/session-id-required')
})

test('session endpoint exposes real usage, memory activity and per-session tool-output stats', async () => {
  const host = createHost()
  applyCore(host.ctx, { injectionBudgetTokens: 300 })
  applyCompression(host.ctx, {})
  applyMemory(host.ctx, { persist: false })
  applyProvider(host.ctx, {
    autoStart: false,
    providers: [{ id: 'probe', title: 'Probe', scope: 'session', mcp: { transport: 'stdio', command: 'node' } }],
  })
  applyToolOutput(host.ctx, {})
  applySuite(host.ctx)
  host.services.set('tokenMeter', { contextPressure: () => ({ pressureTokens: 120, contextWindow: 1000 }) })
  const core = host.services.get('contextCore')
  await core.applyPreStep({ agent: { id: 's1', session: {} }, messages: [] }, { kind: 'enter', messages: [] })

  const memory = host.services.get('contextMemory')
  await memory.extract({
    sessionId: 's1',
    scopeKey: '*',
    messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
  })
  memory.remember({ text: '必须使用 pnpm', kind: 'rule', scopeKey: '*' })
  await memory.recall({ query: 'pnpm', sessionId: 's1', scopeKey: '*' })
  await host.services.get('contextToolOutput').process({
    toolName: 'read',
    text: 'x'.repeat(500),
    meta: { agent: { id: 's1' } },
  })
  host.services.set('mcpClientHost', {
    validate: (input) => input,
    mount: () => ({ ready: Promise.resolve({}), dispose: async () => {} }),
  })
  await host.services.get('contextProvider').startProvider('probe', { scope: 'session', sessionId: 's1' })

  const handler = createSuiteStatusHandler(host.services.get(CONTEXT_SUITE_SERVICE), host.ctx)
  const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
  await handler({ method: 'GET', url: `${SUITE_API_PATH}/session?sessionId=s1` }, res)
  const payload = JSON.parse(res.body)
  assert.equal(res.statusCode, 200)
  assert.equal(payload.usage.promptTokens, 120)
  assert.equal(payload.usage.windowTokens, 1000)
  assert.equal(typeof payload.usageAt, 'number')
  assert.equal(payload.memory.lastExtract.ok, true)
  assert.ok(payload.memory.lastRecall.hits >= 1)
  assert.equal(payload.toolOutput.sessionScoped, true)
  assert.ok(payload.toolOutput.stats.processed >= 1)
  assert.equal(payload.provider.sessionScoped, true)
  assert.deepEqual(payload.provider.providers.map((provider) => provider.id), ['probe'])
})

test('settings write and conflict disable update row config/disabled through the loader', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applySuite(host.ctx)
  const updates = []
  const managerCalls = []
  host.services.set('loader', {
    entries: () => [
      {
        options: {
          id: 'dsh-context-memory',
          name: '@morning-start/dsh-context-memory',
          config: { recall: { limit: 7 }, extractOnTurnEnd: true },
        },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-tool-output', name: '@morning-start/dsh-context-tool-output', config: {} },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-provider', name: '@morning-start/dsh-context-provider', config: {} },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-compression', name: '@morning-start/dsh-context-compression', config: {} },
        fiber: {},
      },
      { options: { id: 'old-headroom', name: '@acme/dsh-headroom' }, fiber: {} },
    ],
  })
  host.services.set('configEditor', {
    editRow: async (entry, change) => {
      updates.push({ entryId: entry.options.id, config: change(entry.options.config ?? {}, {}) })
    },
  })
  host.services.set('contextCompression', {
    status: () => ({
      algorithmId: 'window-digest',
      algorithms: [{ id: 'window-digest', title: 'Window digest' }, { id: 'model-summary', title: 'Model summary' }],
      policy: { enabled: true },
      runs: [],
    }),
  })
  host.services.set('contextMemory', {
    status: () => ({
      algorithms: {
        extractors: [{ id: 'ruled-extractor' }, { id: 'user-constraint-extractive' }],
        recallers: [{ id: 'lexical-recall' }, { id: 'hybrid-recall' }],
      },
      config: {},
      claimCount: 0,
    }),
  })
  host.services.set('pluginManager', {
    listPlugins: async () => [{ entryId: 'headroom-entry', moduleName: '@acme/dsh-headroom', enabled: true }],
    setPluginEnabled: async (id, enabled) => {
      managerCalls.push({ id, enabled })
      return { application: 'applied' }
    },
  })
  const handler = createSuiteStatusHandler(host.services.get(CONTEXT_SUITE_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return res
  }

  const recall = await call('POST', `${SUITE_API_PATH}/settings?setting=memory.recall&value=false`)
  assert.equal(recall.statusCode, 200)
  assert.equal(JSON.parse(recall.body).value, false)
  assert.deepEqual(updates[0], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7, enabled: false }, extractOnTurnEnd: true },
  })

  const hook = await call('POST', `${SUITE_API_PATH}/settings?setting=toolOutput.hook&value=false`)
  assert.equal(hook.statusCode, 200)
  assert.deepEqual(updates[1], { entryId: 'dsh-context-tool-output', config: { hook: { enabled: false } } })

  const recallLimit = await call('POST', `${SUITE_API_PATH}/config?setting=memory.recallLimit&value=12`)
  assert.equal(recallLimit.statusCode, 200)
  assert.equal(JSON.parse(recallLimit.body).value, 12)
  assert.deepEqual(updates[2], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 12 }, extractOnTurnEnd: true },
  })

  const maxChars = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.maxChars&value=12345`)
  assert.equal(maxChars.statusCode, 200)
  assert.deepEqual(updates[3], { entryId: 'dsh-context-tool-output', config: { truncate: { maxChars: 12345 } } })

  const idle = await call('POST', `${SUITE_API_PATH}/config?setting=provider.idleMs&value=45000`)
  assert.equal(idle.statusCode, 200)
  assert.deepEqual(updates[4], { entryId: 'dsh-context-provider', config: { idleMs: 45000 } })

  const badAlgorithm = await call('POST', `${SUITE_API_PATH}/config?setting=compression.algorithmId&value=not-real`)
  assert.equal(badAlgorithm.statusCode, 400)
  assert.equal(JSON.parse(badAlgorithm.body).error.code, 'suite/invalid-value')

  const algorithm = await call('POST', `${SUITE_API_PATH}/config?setting=compression.algorithmId&value=model-summary`)
  assert.equal(algorithm.statusCode, 200)
  assert.deepEqual(updates[5], { entryId: 'dsh-context-compression', config: { algorithmId: 'model-summary' } })

  const scopeKey = await call('POST', `${SUITE_API_PATH}/config?setting=memory.scopeKey&value=project:p1`)
  assert.equal(scopeKey.statusCode, 200)
  assert.deepEqual(updates[6], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, scopeKey: 'project:p1' },
  })

  const badRecaller = await call('POST', `${SUITE_API_PATH}/config?setting=memory.recallerId&value=not-real`)
  assert.equal(badRecaller.statusCode, 400)
  assert.equal(JSON.parse(badRecaller.body).error.code, 'suite/invalid-value')

  const recaller = await call('POST', `${SUITE_API_PATH}/config?setting=memory.recallerId&value=hybrid-recall`)
  assert.equal(recaller.statusCode, 200)
  assert.deepEqual(updates[7], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, recallerId: 'hybrid-recall' },
  })

  const resetRecaller = await call('POST', `${SUITE_API_PATH}/config?setting=memory.recallerId&value=`)
  assert.equal(resetRecaller.statusCode, 200)
  assert.deepEqual(updates[8], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, recallerId: '' },
  })

  const extractor = await call('POST', `${SUITE_API_PATH}/config?setting=memory.extractorId&value=user-constraint-extractive`)
  assert.equal(extractor.statusCode, 200)
  assert.deepEqual(updates[9], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, extractorId: 'user-constraint-extractive' },
  })

  const truncateMode = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.truncateMode&value=tail`)
  assert.equal(truncateMode.statusCode, 200)
  assert.deepEqual(updates[10], { entryId: 'dsh-context-tool-output', config: { truncate: { mode: 'tail' } } })

  const badExtractor = await call('POST', `${SUITE_API_PATH}/config?setting=memory.extractorId&value=not-real`)
  assert.equal(badExtractor.statusCode, 400)
  assert.equal(JSON.parse(badExtractor.body).error.code, 'suite/invalid-value')

  const badTruncateMode = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.truncateMode&value=middle`)
  assert.equal(badTruncateMode.statusCode, 400)
  assert.equal(JSON.parse(badTruncateMode.body).error.code, 'suite/invalid-value')

  const priority = await call('POST', `${SUITE_API_PATH}/config?setting=memory.recallPriority&value=-5`)
  assert.equal(priority.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7, priority: -5 }, extractOnTurnEnd: true },
  })

  const badPriority = await call('POST', `${SUITE_API_PATH}/config?setting=memory.recallPriority&value=10001`)
  assert.equal(badPriority.statusCode, 400)
  assert.equal(JSON.parse(badPriority.body).error.code, 'suite/invalid-value')

  const replaceTrigger = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.contextReplaceTriggerBytes&value=8192`)
  assert.equal(replaceTrigger.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-tool-output',
    config: { contextMode: { replaceTriggerBytes: 8192 } },
  })

  const errorPreview = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.contextErrorPreviewChars&value=0`)
  assert.equal(errorPreview.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-tool-output',
    config: { contextMode: { errorPreviewChars: 0 } },
  })

  const badTrigger = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.contextReplaceTriggerBytes&value=0`)
  assert.equal(badTrigger.statusCode, 400)
  assert.equal(JSON.parse(badTrigger.body).error.code, 'suite/invalid-value')

  const badPreview = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.contextErrorPreviewChars&value=-1`)
  assert.equal(badPreview.statusCode, 400)
  assert.equal(JSON.parse(badPreview.body).error.code, 'suite/invalid-value')

  const unknownConfig = await call('POST', `${SUITE_API_PATH}/config?setting=memory.unknown&value=1`)
  assert.equal(unknownConfig.statusCode, 400)
  assert.equal(JSON.parse(unknownConfig.body).error.code, 'suite/unknown-config')

  const fractional = await call('POST', `${SUITE_API_PATH}/config?setting=toolOutput.maxLines&value=1.5`)
  assert.equal(fractional.statusCode, 400)
  assert.equal(JSON.parse(fractional.body).error.code, 'suite/invalid-value')

  const unknown = await call('POST', `${SUITE_API_PATH}/settings?setting=memory.unknown&value=false`)
  assert.equal(unknown.statusCode, 400)
  assert.equal(JSON.parse(unknown.body).error.code, 'suite/unknown-setting')

  const invalid = await call('POST', `${SUITE_API_PATH}/settings?setting=memory.recall&value=yes`)
  assert.equal(invalid.statusCode, 400)
  assert.equal(JSON.parse(invalid.body).error.code, 'suite/invalid-value')

  const disable = await call('POST', `${SUITE_API_PATH}/conflicts/disable?plugin=${encodeURIComponent('@acme/dsh-headroom')}`)
  assert.equal(disable.statusCode, 200)
  assert.equal(JSON.parse(disable.body).application, 'applied')
  assert.deepEqual(managerCalls, [{ id: 'headroom-entry', enabled: false }])

  const notConflict = await call('POST', `${SUITE_API_PATH}/conflicts/disable?plugin=${encodeURIComponent('@acme/not-competing')}`)
  assert.equal(notConflict.statusCode, 409)
  assert.equal(JSON.parse(notConflict.body).error.code, 'suite/not-a-conflict')
})
