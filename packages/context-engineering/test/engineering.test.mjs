import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply as applyCore,
  contextModeImplementationSupported,
} from '@morning-start/dsh-context-engineering/core'
import { contextModeDefaultImplementation } from '@morning-start/dsh-context-engineering/dsh'
import { apply as applyCompression } from '@morning-start/dsh-context-engineering/compression'
import { apply as applyMemory } from '@morning-start/dsh-context-engineering/memory'
import { apply as applyProvider } from '@morning-start/dsh-context-engineering/provider'
import { apply as applyToolOutput } from '@morning-start/dsh-context-engineering/tool-output'
import { apply as applyEngineering, buildEngineeringSessionSnapshot, CONTEXT_ENGINEERING_SERVICE, createEngineeringStatusHandler, ENGINEERING_API_PATH } from '@morning-start/dsh-context-engineering'
import { CONTEXT_SDK_VERSION } from '@morning-start/dsh-context-engineering/sdk'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..')

function createHost() {
  const services = new Map()
  const listenerLists = new Map()
  const listeners = {
    get(event) {
      const registered = listenerLists.get(event) ?? []
      if (registered.length === 0) return undefined
      if (event !== 'agent/pre-step') return registered.at(-1)
      return (payload, next) => {
        const dispatch = (index) => {
          if (index >= registered.length) return next()
          return registered[index](payload, () => dispatch(index + 1))
        }
        return dispatch(0)
      }
    },
  }
  return {
    ctx: {
      get: (name) => services.get(name),
      provide: (name, value) => services.set(name, value),
      on: (event, listener) => {
        const registered = listenerLists.get(event) ?? []
        registered.push(listener)
        listenerLists.set(event, registered)
      },
    },
    services,
    listeners,
  }
}

test('all six rows load and the bundle reports a complete, healthy set', () => {
  const host = createHost()
  applyCore(host.ctx, { injectionBudgetTokens: 300 })
  applyCompression(host.ctx, {})
  applyMemory(host.ctx, { persist: false })
  applyProvider(host.ctx, {})
  applyToolOutput(host.ctx, {})
  applyEngineering(host.ctx)

  for (const service of ['contextCore', 'contextCompression', 'contextMemory', 'contextProvider', 'contextToolOutput', 'contextEngineering']) {
    assert.ok(host.services.get(service), `${service} should be provided`)
  }
  const bundle = host.services.get(CONTEXT_ENGINEERING_SERVICE)
  const status = bundle.status([])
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

test('bundle reports competing plugins and a missing optional row is not fatal', () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  const bundle = host.services.get(CONTEXT_ENGINEERING_SERVICE)
  const status = bundle.status(['@morning-start/dsh-context-forge', 'dsh-headroom'])
  assert.equal(status.ok, true)
  assert.deepEqual(status.missing, [])
  assert.deepEqual(status.services.filter((entry) => !entry.present).map((entry) => entry.id), ['compression', 'memory', 'provider', 'tool-output'])
  assert.deepEqual(status.conflicts.map((hit) => hit.known), ['dsh-context-forge', 'dsh-headroom'])
})

test('memory recall flows end to end through the unified pre-step pipeline', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyMemory(host.ctx, { persist: false })
  applyEngineering(host.ctx)
  const memory = host.services.get('contextMemory')
  memory.remember({ text: '必须用 pnpm 跑测试', kind: 'rule' })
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

  const bundle = host.services.get(CONTEXT_ENGINEERING_SERVICE)
  assert.equal(bundle.status([]).ok, true)
})

test('status handler returns the row summary, phases and details; non-GET is 405', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyMemory(host.ctx, { persist: false })
  applyEngineering(host.ctx)
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)

  const call = (method) => {
    const res = { statusCode: 0, headers: {}, body: '' }
    res.setHeader = (name, value) => { res.headers[name] = value }
    res.end = (body) => { res.body = body }
    handler({ method, url: ENGINEERING_API_PATH }, res)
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
  assert.equal(JSON.parse(rejected.body).error.code, 'engineering/method-not-allowed')
})

test('status handler reads active plugins from the loader and reports conflicts', () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  host.services.set('loader', {
    entries: () => [
      { options: { id: 'old-headroom', name: '@acme/dsh-headroom' }, fiber: {} },
      { options: { id: 'old-forge', name: 'dsh-context-forge' }, fiber: {} },
      { options: { id: 'disabled-enhance', name: 'dsh-context-enhance', disabled: true }, fiber: {} },
      { options: { id: 'not-running', name: 'dsh-gokifu-compact' } },
    ],
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
  handler({ method: 'GET', url: ENGINEERING_API_PATH }, res)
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
  applyEngineering(host.ctx)
  host.services.get('contextMemory').remember({ text: '必须使用 pnpm', kind: 'rule' })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return { res, payload: JSON.parse(res.body) }
  }

  const overview = await call('GET', `${ENGINEERING_API_PATH}/overview`)
  assert.equal(overview.res.statusCode, 200)
  assert.equal(overview.payload.ok, true)
  assert.equal(overview.payload.features.length, 5)
  assert.deepEqual(overview.payload.features.map((feature) => feature.id), ['compression.auto', 'memory.recall', 'memory.extract', 'toolOutput.hook', 'toolOutput.contextStore'])
  assert.ok(overview.payload.features.every((feature) => typeof feature.enabled === 'boolean' && typeof feature.available === 'boolean'))
  assert.ok(overview.payload.generatedAt)
  assert.equal(overview.payload.details.budgetConfig.injectionBudgetTokens, 4000)
  assert.deepEqual(overview.payload.details.budgetConfig.injectionQuotas, {})
  assert.deepEqual(overview.payload.details.traces, [])

  const session = await call('GET', `${ENGINEERING_API_PATH}/session?sessionId=s-1`)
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
  assert.equal(session.payload.budget, null)
  assert.equal(session.payload.budgetAt, null)
  assert.equal(session.payload.pipeline.global, true)
  assert.deepEqual(session.payload.pipeline.traces, [])

  const missingId = await call('GET', `${ENGINEERING_API_PATH}/session`)
  assert.equal(missingId.res.statusCode, 400)
  assert.equal(missingId.payload.error.code, 'engineering/session-id-required')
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
  applyEngineering(host.ctx)
  host.services.set('tokenMeter', { contextPressure: () => ({ pressureTokens: 120, contextWindow: 1000 }) })
  await host.listeners.get('agent/pre-step')(
    { agent: { id: 's1', session: {} }, messages: [] },
    async () => ({ kind: 'enter', messages: [] }),
  )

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

  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
  await handler({ method: 'GET', url: `${ENGINEERING_API_PATH}/session?sessionId=s1` }, res)
  const payload = JSON.parse(res.body)
  assert.equal(res.statusCode, 200)
  assert.equal(payload.usage.promptTokens, 120)
  assert.equal(payload.usage.windowTokens, 1000)
  assert.equal(typeof payload.usageAt, 'number')
  assert.equal(payload.budget.limitTokens, 300)
  assert.equal(payload.budget.usedTokens, 0)
  assert.equal(payload.budget.remainingTokens, 300)
  assert.equal(typeof payload.budgetAt, 'number')
  assert.deepEqual(payload.budget.quotas, {})
  assert.equal(payload.pipeline.global, true)
  assert.ok(payload.pipeline.traces.length >= 2)
  assert.ok(payload.pipeline.traces.some((trace) => trace.stage === 'memory-extract'))
  assert.ok(payload.pipeline.traces.some((trace) => trace.stage === 'memory-recall'))
  assert.equal(payload.memory.lastExtract.ok, true)
  assert.ok(payload.memory.lastRecall.hits >= 1)
  assert.equal(payload.toolOutput.sessionScoped, true)
  assert.ok(payload.toolOutput.stats.processed >= 1)
  assert.equal(payload.provider.sessionScoped, true)
  assert.deepEqual(payload.provider.providers.map((provider) => provider.id), ['probe'])
})

test('session read model exposes estimated compression outcome fields', () => {
  const host = createHost()
  applyCore(host.ctx)
  host.services.set('contextCompression', {
    autoState: () => ({
      autoRuns: 2,
      stepsSinceLast: 3,
      tokensGrownSinceLast: 500,
      consecutiveNoBenefit: 0,
    }),
    status: () => ({
      algorithmId: 'goal-failure-constraint',
      policy: { enabled: true },
      config: {},
      runs: [{
        sessionId: 's1',
        at: 10,
        manual: false,
        result: {
          ok: true,
          reason: 'compressed',
          algorithm: 'goal-failure-constraint',
          removedTokens: 400,
          digestTokens: 100,
          pressureBefore: 0.9,
          pressureAfter: 0.45,
          targetMet: false,
          tailTokens: 160,
        },
      }],
    }),
  })
  const snapshot = buildEngineeringSessionSnapshot(host.ctx, 's1')
  assert.deepEqual(snapshot.compression.autoState, {
    autoRuns: 2,
    stepsSinceLast: 3,
    tokensGrownSinceLast: 500,
    consecutiveNoBenefit: 0,
  })
  assert.deepEqual(snapshot.compression.runs[0], {
    at: 10,
    manual: false,
    ok: true,
    reason: 'compressed',
    algorithm: 'goal-failure-constraint',
    removedTokens: 400,
    digestTokens: 100,
    pressureBefore: 0.9,
    pressureAfter: 0.45,
    targetMet: false,
    tailTokens: 160,
  })
})

test('settings write and conflict disable update row config/disabled through the loader', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  host.services.get('contextCore').context.registerStrategy({
    id: 'engineering-test-strategy',
    version: 1,
    stage: 'tool-output',
    title: 'Engineering test strategy',
    deterministic: true,
    usesModel: false,
    settings: { fields: { replacement: { type: 'string', default: '[REDACTED]' } } },
    plan: () => ({ ops: [] }),
  })
  const updates = []
  const managerCalls = []
  host.services.set('loader', {
    entries: () => [
      {
        options: {
          id: 'dsh-context-memory',
          name: '@morning-start/dsh-context-engineering/memory',
          config: { recall: { limit: 7 }, extractOnTurnEnd: true },
        },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-tool-output', name: '@morning-start/dsh-context-engineering/tool-output', config: {} },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-provider', name: '@morning-start/dsh-context-engineering/provider', config: {} },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-compression', name: '@morning-start/dsh-context-engineering/compression', config: {} },
        fiber: {},
      },
      {
        options: { id: 'dsh-context-core', name: '@morning-start/dsh-context-engineering/core', config: {} },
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
      algorithms: [
        {
          id: 'window-digest',
          title: 'Window digest',
          settings: { fields: { keepRecent: { type: 'number', default: 4, min: 0, max: 100 } } },
        },
        { id: 'model-summary', title: 'Model summary' },
      ],
      policy: { enabled: true },
      runs: [],
    }),
  })
  host.services.set('contextMemory', {
    status: () => ({
      algorithms: {
        extractors: [
          { id: 'ruled-extractor' },
          {
            id: 'user-constraint-extractive',
            settings: { fields: { maxClaims: { type: 'number', default: 12, min: 1, max: 200 } } },
          },
        ],
        recallers: [
          { id: 'lexical-recall' },
          {
            id: 'hybrid-recall',
            settings: { fields: { evidenceWeight: { type: 'number', default: 0.3, min: 0, max: 2 } } },
          },
        ],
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
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return res
  }

  const recall = await call('POST', `${ENGINEERING_API_PATH}/settings?setting=memory.recall&value=false`)
  assert.equal(recall.statusCode, 200)
  assert.equal(JSON.parse(recall.body).value, false)
  assert.deepEqual(updates[0], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7, enabled: false }, extractOnTurnEnd: true },
  })

  const hook = await call('POST', `${ENGINEERING_API_PATH}/settings?setting=toolOutput.hook&value=false`)
  assert.equal(hook.statusCode, 200)
  assert.deepEqual(updates[1], { entryId: 'dsh-context-tool-output', config: { hook: { enabled: false } } })

  const recallLimit = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.recallLimit&value=12`)
  assert.equal(recallLimit.statusCode, 200)
  assert.equal(JSON.parse(recallLimit.body).value, 12)
  assert.deepEqual(updates[2], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 12 }, extractOnTurnEnd: true },
  })

  const maxChars = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.maxChars&value=12345`)
  assert.equal(maxChars.statusCode, 200)
  assert.deepEqual(updates[3], { entryId: 'dsh-context-tool-output', config: { truncate: { maxChars: 12345 } } })

  const idle = await call('POST', `${ENGINEERING_API_PATH}/config?setting=provider.idleMs&value=45000`)
  assert.equal(idle.statusCode, 200)
  assert.deepEqual(updates[4], { entryId: 'dsh-context-provider', config: { idleMs: 45000 } })

  const badAlgorithm = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.algorithmId&value=not-real`)
  assert.equal(badAlgorithm.statusCode, 400)
  assert.equal(JSON.parse(badAlgorithm.body).error.code, 'engineering/invalid-value')

  const algorithm = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.algorithmId&value=model-summary`)
  assert.equal(algorithm.statusCode, 200)
  assert.deepEqual(updates[5], {
    entryId: 'dsh-context-compression',
    config: {
      policy: {
        enabled: true,
        triggerRatio: 0.35,
        cooldownMs: 60000,
        targetRatio: 0.3,
        retainRatio: 0.16,
        yieldRatio: 0.8,
        ceilingRatio: 0.5,
        growthFloorTokens: 0,
        growthFloorRatio: 0.05,
        minStepsBetween: 0,
      },
      algorithmId: 'model-summary',
    },
  })

  const scopeKey = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.scopeKey&value=project:p1`)
  assert.equal(scopeKey.statusCode, 200)
  assert.deepEqual(updates[6], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, scopeKey: 'project:p1' },
  })

  const badRecaller = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.recallerId&value=not-real`)
  assert.equal(badRecaller.statusCode, 400)
  assert.equal(JSON.parse(badRecaller.body).error.code, 'engineering/invalid-value')

  const recaller = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.recallerId&value=hybrid-recall`)
  assert.equal(recaller.statusCode, 200)
  assert.deepEqual(updates[7], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, recallerId: 'hybrid-recall' },
  })

  const resetRecaller = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.recallerId&value=`)
  assert.equal(resetRecaller.statusCode, 200)
  assert.deepEqual(updates[8], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, recallerId: '' },
  })

  const extractor = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.extractorId&value=user-constraint-extractive`)
  assert.equal(extractor.statusCode, 200)
  assert.deepEqual(updates[9], {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7 }, extractOnTurnEnd: true, extractorId: 'user-constraint-extractive' },
  })

  const truncateMode = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.truncateMode&value=tail`)
  assert.equal(truncateMode.statusCode, 200)
  assert.deepEqual(updates[10], { entryId: 'dsh-context-tool-output', config: { truncate: { mode: 'tail' } } })

  const badExtractor = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.extractorId&value=not-real`)
  assert.equal(badExtractor.statusCode, 400)
  assert.equal(JSON.parse(badExtractor.body).error.code, 'engineering/invalid-value')

  const badTruncateMode = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.truncateMode&value=middle`)
  assert.equal(badTruncateMode.statusCode, 400)
  assert.equal(JSON.parse(badTruncateMode.body).error.code, 'engineering/invalid-value')

  const priority = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.recallPriority&value=-5`)
  assert.equal(priority.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-memory',
    config: { recall: { limit: 7, priority: -5 }, extractOnTurnEnd: true },
  })

  const badPriority = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.recallPriority&value=10001`)
  assert.equal(badPriority.statusCode, 400)
  assert.equal(JSON.parse(badPriority.body).error.code, 'engineering/invalid-value')

  const replaceTrigger = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.contextReplaceTriggerBytes&value=8192`)
  assert.equal(replaceTrigger.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-tool-output',
    config: { contextMode: { replaceTriggerBytes: 8192 } },
  })

  const errorPreview = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.contextErrorPreviewChars&value=0`)
  assert.equal(errorPreview.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-tool-output',
    config: { contextMode: { errorPreviewChars: 0 } },
  })

  const badTrigger = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.contextReplaceTriggerBytes&value=0`)
  assert.equal(badTrigger.statusCode, 400)
  assert.equal(JSON.parse(badTrigger.body).error.code, 'engineering/invalid-value')

  const badPreview = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.contextErrorPreviewChars&value=-1`)
  assert.equal(badPreview.statusCode, 400)
  assert.equal(JSON.parse(badPreview.body).error.code, 'engineering/invalid-value')

  const unknownConfig = await call('POST', `${ENGINEERING_API_PATH}/config?setting=memory.unknown&value=1`)
  assert.equal(unknownConfig.statusCode, 400)
  assert.equal(JSON.parse(unknownConfig.body).error.code, 'engineering/unknown-config')

  const fractional = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.maxLines&value=1.5`)
  assert.equal(fractional.statusCode, 400)
  assert.equal(JSON.parse(fractional.body).error.code, 'engineering/invalid-value')

  const unknown = await call('POST', `${ENGINEERING_API_PATH}/settings?setting=memory.unknown&value=false`)
  assert.equal(unknown.statusCode, 400)
  assert.equal(JSON.parse(unknown.body).error.code, 'engineering/unknown-setting')

  const invalid = await call('POST', `${ENGINEERING_API_PATH}/settings?setting=memory.recall&value=yes`)
  assert.equal(invalid.statusCode, 400)
  assert.equal(JSON.parse(invalid.body).error.code, 'engineering/invalid-value')

  const disable = await call('POST', `${ENGINEERING_API_PATH}/conflicts/disable?plugin=${encodeURIComponent('@acme/dsh-headroom')}`)
  assert.equal(disable.statusCode, 200)
  assert.equal(JSON.parse(disable.body).application, 'applied')
  assert.deepEqual(managerCalls, [{ id: 'headroom-entry', enabled: false }])

  const notConflict = await call('POST', `${ENGINEERING_API_PATH}/conflicts/disable?plugin=${encodeURIComponent('@acme/not-competing')}`)
  assert.equal(notConflict.statusCode, 409)
  assert.equal(JSON.parse(notConflict.body).error.code, 'engineering/not-a-conflict')

  const algorithmSetting = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=compression&id=window-digest&field=keepRecent&value=3`)
  assert.equal(algorithmSetting.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-compression',
    config: { algorithmSettingsById: { 'window-digest': { keepRecent: 3 } } },
  })

  const recallerSetting = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=recaller&id=hybrid-recall&field=evidenceWeight&value=0.35`)
  assert.equal(recallerSetting.statusCode, 200)
  assert.equal(updates.at(-1).entryId, 'dsh-context-memory')
  assert.equal(updates.at(-1).config.recallerSettingsById['hybrid-recall'].evidenceWeight, 0.35)

  const resetRecallerSetting = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=recaller&id=hybrid-recall&reset=true`)
  assert.equal(resetRecallerSetting.statusCode, 200)
  assert.equal(updates.at(-1).entryId, 'dsh-context-memory')
  assert.deepEqual(updates.at(-1).config.recallerSettingsById, {})

  const invalidAlgorithmSetting = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=compression&id=window-digest&field=keepRecent&value=-1`)
  assert.equal(invalidAlgorithmSetting.statusCode, 400)
  assert.equal(JSON.parse(invalidAlgorithmSetting.body).error.code, 'engineering/invalid-value')

  const unknownAlgorithmField = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=compression&id=window-digest&field=missing&value=1`)
  assert.equal(unknownAlgorithmField.statusCode, 400)
  assert.equal(JSON.parse(unknownAlgorithmField.body).error.code, 'engineering/unknown-algorithm-field')

  const unknownAlgorithm = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=compression&id=not-real&field=keepRecent&value=1`)
  assert.equal(unknownAlgorithm.statusCode, 404)
  assert.equal(JSON.parse(unknownAlgorithm.body).error.code, 'engineering/unknown-algorithm')

  const contextStore = await call('POST', `${ENGINEERING_API_PATH}/settings?setting=toolOutput.contextStore&value=true`)
  assert.equal(contextStore.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-tool-output',
    config: { contextStore: { enabled: true } },
  })

  const contextStoreMinChars = await call('POST', `${ENGINEERING_API_PATH}/config?setting=toolOutput.contextStoreMinChars&value=2048`)
  assert.equal(contextStoreMinChars.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-tool-output',
    config: { contextStore: { minChars: 2048 } },
  })

  const strategySetting = await call('POST', `${ENGINEERING_API_PATH}/algorithm-setting?kind=strategy&id=engineering-test-strategy&field=replacement&value=***`)
  assert.equal(strategySetting.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-core',
    config: { strategySettingsById: { 'engineering-test-strategy': { replacement: '***' } } },
  })

  const strategyPackages = await call('POST', `${ENGINEERING_API_PATH}/config?setting=core.strategyPackages&value=${encodeURIComponent('pkg-a, pkg-b')}`)
  assert.equal(strategyPackages.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    entryId: 'dsh-context-core',
    config: { strategyPackages: ['pkg-a', 'pkg-b'] },
  })

  const cooldown = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.cooldownMs&value=61000`)
  assert.equal(cooldown.statusCode, 200)
  assert.deepEqual(updates.at(-1).config.policy, {
    enabled: true,
    triggerRatio: 0.35,
    cooldownMs: 61000,
    targetRatio: 0.3,
    retainRatio: 0.16,
    yieldRatio: 0.8,
    ceilingRatio: 0.5,
    growthFloorTokens: 0,
    growthFloorRatio: 0.05,
    minStepsBetween: 0,
  })

  const retain = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.retainRatio&value=0.12`)
  assert.equal(retain.statusCode, 200)
  assert.equal(updates.at(-1).config.policy.retainRatio, 0.12)

  const yieldRatio = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.yieldRatio&value=0.85`)
  assert.equal(yieldRatio.statusCode, 200)
  assert.equal(updates.at(-1).config.policy.yieldRatio, 0.85)

  const ceiling = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.ceilingRatio&value=0.55`)
  assert.equal(ceiling.statusCode, 200)
  assert.equal(updates.at(-1).config.policy.ceilingRatio, 0.55)
  const growthTokens = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.growthFloorTokens&value=5000`)
  assert.equal(growthTokens.statusCode, 200)
  assert.equal(updates.at(-1).config.policy.growthFloorTokens, 5000)
  const growthRatio = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.growthFloorRatio&value=0.1`)
  assert.equal(growthRatio.statusCode, 200)
  assert.equal(updates.at(-1).config.policy.growthFloorRatio, 0.1)
  const minSteps = await call('POST', `${ENGINEERING_API_PATH}/config?setting=compression.minStepsBetween&value=3`)
  assert.equal(minSteps.statusCode, 200)
  assert.equal(updates.at(-1).config.policy.minStepsBetween, 3)

  const beforeInvalid = updates.length
  for (const [setting, value] of [
    ['compression.targetRatio', 0.4],
    ['compression.retainRatio', 0.4],
    ['compression.yieldRatio', 0.2],
    ['compression.triggerRatio', 0.2],
    ['compression.growthFloorTokens', -1],
    ['compression.growthFloorRatio', 1.5],
    ['compression.ceilingRatio', 0],
    ['compression.minStepsBetween', 1.5],
  ]) {
    const invalidRelation = await call('POST', `${ENGINEERING_API_PATH}/config?setting=${setting}&value=${value}`)
    assert.equal(invalidRelation.statusCode, 400, setting)
    assert.equal(JSON.parse(invalidRelation.body).error.code, 'engineering/invalid-value')
  }
  assert.equal(updates.length, beforeInvalid, 'invalid policy relations must not call editRow')
})

test('compression policy writes repair legacy invalid relations before persisting', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  const updates = []
  host.services.set('loader', {
    entries: () => [{
      options: {
        id: 'dsh-context-compression',
        name: '@morning-start/dsh-context-engineering/compression',
        config: { policy: { triggerRatio: 0.35, targetRatio: 0.5 } },
      },
      fiber: {},
    }],
  })
  host.services.set('configEditor', {
    editRow: async (entry, change) => {
      updates.push(change(entry.options.config ?? {}, {}))
    },
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method: 'POST', url }, res)
    return res
  }

  const cooldown = await call(`${ENGINEERING_API_PATH}/config?setting=compression.cooldownMs&value=61000`)
  assert.equal(cooldown.statusCode, 200)
  assert.deepEqual(updates.at(-1).policy, {
    enabled: true,
    triggerRatio: 0.35,
    cooldownMs: 61000,
    targetRatio: 0.3,
    retainRatio: 0.16,
    yieldRatio: 0.8,
    ceilingRatio: 0.5,
    growthFloorTokens: 0,
    growthFloorRatio: 0.05,
    minStepsBetween: 0,
  })

  const beforeInvalid = updates.length
  const target = await call(`${ENGINEERING_API_PATH}/config?setting=compression.targetRatio&value=0.4`)
  assert.equal(target.statusCode, 400)
  assert.equal(JSON.parse(target.body).error.code, 'engineering/invalid-value')
  assert.equal(updates.length, beforeInvalid)
})

test('overview exposes algorithm descriptions and a provider catalog for sidebar selection', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyCompression(host.ctx, {})
  applyMemory(host.ctx, { persist: false })
  applyProvider(host.ctx, { autoStart: false, providers: ['codegraph'] })
  applyToolOutput(host.ctx, {})
  applyEngineering(host.ctx)
  host.services.get('contextCore').context.registerStrategy({
    id: 'engineering-test-strategy',
    version: 1,
    stage: 'tool-output',
    title: 'Engineering test strategy',
    deterministic: true,
    usesModel: false,
    plan: () => ({ ops: [] }),
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
  await handler({ method: 'GET', url: `${ENGINEERING_API_PATH}/overview` }, res)
  const payload = JSON.parse(res.body)

  assert.equal(res.statusCode, 200)
  assert.ok(payload.details.compression.algorithms.length > 0)
  assert.ok(payload.details.strategies.some((strategy) => strategy.id === 'engineering-test-strategy' && strategy.stage === 'tool-output'))
  assert.ok(payload.details.compression.algorithms.every((algorithm) => typeof algorithm.description === 'string'))
  assert.ok(payload.details.compression.algorithms.some((algorithm) => algorithm.description.length > 0))
  assert.ok(payload.details.memory.algorithms.recallers.length > 0)
  assert.ok(payload.details.memory.algorithms.recallers.every((algorithm) => typeof algorithm.description === 'string'))
  assert.ok(payload.details.memory.algorithms.extractors.some((algorithm) => algorithm.description.length > 0))
  const allAlgorithms = [
    ...payload.details.compression.algorithms,
    ...payload.details.memory.algorithms.recallers,
    ...payload.details.memory.algorithms.extractors,
  ]
  const stages = ['experimental', 'stable', 'recommended', 'deprecated', 'retired']
  assert.ok(allAlgorithms.every((algorithm) => algorithm.lifecycle && stages.includes(algorithm.lifecycle.stage)))
  assert.ok(allAlgorithms.every((algorithm) => typeof algorithm.lifecycle.since === 'string' && algorithm.lifecycle.since.length > 0))
  assert.equal(allAlgorithms.filter((algorithm) => algorithm.lifecycle.stage === 'recommended').length, 8)
  assert.equal(payload.details.compression.algorithms.find((algorithm) => algorithm.id === 'goal-failure-constraint').lifecycle.stage, 'recommended')
  assert.equal(payload.details.memory.algorithms.recallers.find((algorithm) => algorithm.id === 'hybrid-recall').lifecycle.stage, 'recommended')
  assert.equal(payload.details.memory.algorithms.extractors.find((algorithm) => algorithm.id === 'user-constraint-extractive').lifecycle.stage, 'recommended')
  assert.equal(payload.details.compression.algorithms.find((algorithm) => algorithm.id === 'goal-failure-constraint').lifecycle.default, true)
  assert.equal(payload.details.memory.algorithms.recallers.find((algorithm) => algorithm.id === 'hybrid-recall').lifecycle.default, true)
  assert.equal(payload.details.memory.algorithms.extractors.find((algorithm) => algorithm.id === 'user-constraint-extractive').lifecycle.default, true)
  assert.equal(payload.details.compression.algorithms.find((algorithm) => algorithm.id === 'tool-output-compact').lifecycle.stage, 'recommended')
  assert.equal(payload.details.compression.algorithms.find((algorithm) => algorithm.id === 'tool-output-compact').lifecycle.default, undefined)

  const catalog = payload.details.provider.catalog
  assert.ok(Array.isArray(catalog))
  const codegraph = catalog.find((entry) => entry.id === 'codegraph')
  const context7 = catalog.find((entry) => entry.id === 'context7')
  const contextMode = catalog.find((entry) => entry.id === 'context-mode')
  const defaultImplementation = contextModeDefaultImplementation(process.platform, process.arch)
  assert.equal(contextMode.implementation, defaultImplementation)
  assert.equal(contextMode.scope, defaultImplementation === 'context-moon' ? 'global' : 'session')
  assert.equal(contextMode.hasMcp, defaultImplementation !== 'context-moon')
  if (contextModeImplementationSupported(process.platform, process.arch)) {
    assert.ok(contextMode.implementationOptions.includes('context-moon'))
  }
  assert.equal(codegraph.enabled, true)
  assert.equal(codegraph.canToggle, true)
  assert.equal(typeof codegraph.description, 'string')
  assert.ok(codegraph.description.length > 0)
  assert.equal(context7.enabled, false)
  assert.equal(context7.state, 'disabled')
  assert.equal(context7.canToggle, true)
})

test('provider toggle edits the provider row whitelist and rejects unknown ids', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  const updates = []
  const providerRow = {
    options: {
      id: 'dsh-context-provider',
      name: '@morning-start/dsh-context-engineering/provider',
      config: { providers: ['context7', { manifest: { id: 'codegraph', title: 'CodeGraph', scope: 'global', mcp: { transport: 'stdio', command: 'codegraph' } } }] },
    },
    fiber: {},
  }
  host.services.set('loader', { entries: () => [providerRow] })
  host.services.set('configEditor', {
    editRow: async (entry, change) => {
      const config = change(entry.options.config ?? {}, {})
      updates.push({ entryId: entry.options.id, config })
      entry.options.config = config
      return config
    },
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return { res, payload: JSON.parse(res.body) }
  }

  const off = await call('POST', `${ENGINEERING_API_PATH}/providers/toggle?id=context7&enabled=false`)
  assert.equal(off.res.statusCode, 200)
  assert.equal(off.payload.enabled, false)
  assert.deepEqual(updates.at(-1).config.providers.map((entry) => entry?.manifest?.id ?? entry), ['codegraph'])

  const on = await call('POST', `${ENGINEERING_API_PATH}/providers/toggle?id=serena&enabled=true`)
  assert.equal(on.res.statusCode, 200)
  assert.deepEqual(updates.at(-1).config.providers.map((entry) => entry?.manifest?.id ?? entry), ['codegraph', 'serena'])

  const existing = await call('POST', `${ENGINEERING_API_PATH}/providers/toggle?id=codegraph&enabled=true`)
  assert.equal(existing.res.statusCode, 200)
  assert.deepEqual(updates.at(-1).config.providers.map((entry) => entry?.manifest?.id ?? entry), ['codegraph', 'serena'])

  const unknown = await call('POST', `${ENGINEERING_API_PATH}/providers/toggle?id=not-a-provider&enabled=true`)
  assert.equal(unknown.res.statusCode, 400)
  assert.equal(unknown.payload.error.code, 'engineering/unknown-provider')

  const invalid = await call('POST', `${ENGINEERING_API_PATH}/providers/toggle?id=context7&enabled=yes`)
  assert.equal(invalid.res.statusCode, 400)
  assert.equal(invalid.payload.error.code, 'engineering/invalid-value')
})

test('provider implementation endpoint selects context-moon only where supported', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  const updates = []
  const providerRow = {
    options: {
      id: 'dsh-context-provider',
      name: '@morning-start/dsh-context-engineering/provider',
      config: { providers: ['context-mode'] },
    },
    fiber: {},
  }
  host.services.set('loader', { entries: () => [providerRow] })
  host.services.set('configEditor', {
    editRow: async (entry, change) => {
      const config = change(entry.options.config ?? {}, {})
      updates.push({ entryId: entry.options.id, config })
      entry.options.config = config
      return config
    },
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return { res, payload: JSON.parse(res.body) }
  }

  const selected = await call('POST', `${ENGINEERING_API_PATH}/providers/implementation?providerId=context-mode&value=context-moon`)
  if (contextModeImplementationSupported(process.platform, process.arch)) {
    assert.equal(selected.res.statusCode, 200)
    assert.equal(selected.payload.implementation, 'context-moon')
    assert.equal(updates.at(-1).config.contextModeImplementation, 'context-moon')
    const restored = await call('POST', `${ENGINEERING_API_PATH}/providers/implementation?providerId=context-mode&value=context-mode`)
    assert.equal(restored.res.statusCode, 200)
    assert.equal(restored.payload.implementation, 'context-mode')
    assert.equal(updates.at(-1).config.contextModeImplementation, 'context-mode')
  } else {
    assert.equal(selected.res.statusCode, 400)
    assert.equal(selected.payload.error.code, 'engineering/implementation-unavailable')
  }

  const invalidProvider = await call('POST', `${ENGINEERING_API_PATH}/providers/implementation?providerId=context7&value=context-moon`)
  assert.equal(invalidProvider.res.statusCode, 400)
  const invalidValue = await call('POST', `${ENGINEERING_API_PATH}/providers/implementation?providerId=context-mode&value=other`)
  assert.equal(invalidValue.res.statusCode, 400)
})

test('one package exposes every Host row and the public SDK', async () => {
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
  assert.equal(manifest.dependencies, undefined, 'published package must not depend on private workspace packages')
  assert.equal(existsSync(join(packageDir, 'dist', 'modules', 'engineering', 'index.js')), true)
  for (const row of ['core', 'compression', 'memory', 'provider', 'tool-output']) {
    const plugin = await import(`@morning-start/dsh-context-engineering/${row}`)
    assert.equal(typeof plugin.apply, 'function', `${row} subpath must export apply`)
  }
  assert.equal(CONTEXT_SDK_VERSION, '0.1.0')
})

test('the bundle patch names package subpaths, not workspace packages', () => {
  const patch = readFileSync(join(packageDir, 'cordis.patch.yml'), 'utf8')
  const names = [...patch.matchAll(/^\s*name:\s*'([^']+)'/gm)].map((match) => match[1])
  assert.deepEqual(names, [
    '@morning-start/dsh-context-engineering/core',
    '@morning-start/dsh-context-engineering/compression',
    '@morning-start/dsh-context-engineering/memory',
    '@morning-start/dsh-context-engineering/provider',
    '@morning-start/dsh-context-engineering/tool-output',
    '@morning-start/dsh-context-engineering',
  ])
})

test('published modules have no unresolved workspace package imports', () => {
  const modulesDir = join(packageDir, 'dist', 'modules')
  const stack = [modulesDir]
  const files = []
  while (stack.length > 0) {
    const directory = stack.pop()
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) stack.push(absolute)
      else if (entry.name.endsWith('.js') || entry.name.endsWith('.d.ts')) files.push(absolute)
    }
  }
  assert.ok(files.length > 0, 'the assembled dist must contain module files')
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    assert.doesNotMatch(
      source,
      /(?:\bfrom\s*\(?|\bimport\s*\(?)\s*['"]@morning-start\/dsh-context-/,
      `${file} still imports a workspace package`,
    )
  }
})

test('model role settings are exposed, validated, persisted and isolated through the API', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyEngineering(host.ctx)
  const compressionRow = {
    options: { id: 'dsh-context-compression', name: '@morning-start/dsh-context-engineering/compression', config: {} },
    fiber: {},
  }
  const memoryRow = {
    options: { id: 'dsh-context-memory', name: '@morning-start/dsh-context-engineering/memory', config: {} },
    fiber: {},
  }
  host.services.set('loader', { entries: () => [compressionRow, memoryRow] })
  const updates = []
  host.services.set('configEditor', {
    editRow: async (entry, change) => {
      const next = change(entry.options.config ?? {}, {})
      updates.push({ entryId: entry.options.id, config: next })
      entry.options.config = next
    },
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (method, path) => {
    const res = { statusCode: 0, headers: {}, body: '' }
    res.setHeader = (name, value) => { res.headers[name] = value }
    res.end = (body) => { res.body = body }
    await handler({ method, url: path }, res)
    return {
      res,
      payload: res.body === '' ? null : JSON.parse(res.body),
    }
  }
  const post = async (setting, value) => call(
    'POST',
    `${ENGINEERING_API_PATH}/config?setting=${encodeURIComponent(setting)}&value=${encodeURIComponent(String(value))}`,
  )
  const defaults = { mode: 'follow', provider: '', model: '', maxTokens: 1024, temperature: 0 }

  const initial = await call('GET', `${ENGINEERING_API_PATH}/overview`)
  assert.deepEqual(initial.payload.details.model, { compression: defaults, memory: defaults })

  const missingFixed = await post('model.compression.mode', 'fixed')
  assert.equal(missingFixed.res.statusCode, 400)
  assert.match(missingFixed.payload.error.message, /requires provider and model/)
  assert.equal(updates.length, 0)

  for (const [setting, value] of [
    ['model.compression.maxTokens', 2048],
    ['model.compression.temperature', 0.6],
    ['model.compression.provider', 'mock-provider'],
    ['model.compression.model', 'compression-model'],
    ['model.compression.mode', 'fixed'],
    ['model.memory.maxTokens', 512],
    ['model.memory.temperature', 0.2],
    ['model.memory.provider', 'memory-provider'],
    ['model.memory.model', 'memory-model'],
    ['model.memory.mode', 'fixed'],
  ]) {
    const written = await post(setting, value)
    assert.equal(written.res.statusCode, 200, `${setting} should be accepted`)
  }
  assert.equal(updates.every((entry) => entry.entryId === 'dsh-context-compression'
    || entry.entryId === 'dsh-context-memory'), true)

  const overview = await call('GET', `${ENGINEERING_API_PATH}/overview`)
  assert.deepEqual(overview.payload.details.model, {
    compression: {
      mode: 'fixed',
      provider: 'mock-provider',
      model: 'compression-model',
      maxTokens: 2048,
      temperature: 0.6,
    },
    memory: {
      mode: 'fixed',
      provider: 'memory-provider',
      model: 'memory-model',
      maxTokens: 512,
      temperature: 0.2,
    },
  })
  assert.equal(compressionRow.options.config.model.provider, 'mock-provider')
  assert.equal(memoryRow.options.config.model.provider, 'memory-provider')

  const beforeInvalid = updates.length
  const invalidNumber = await post('model.compression.maxTokens', 0)
  assert.equal(invalidNumber.res.statusCode, 400)
  const invalidName = await post('model.compression.provider', 'bad value')
  assert.equal(invalidName.res.statusCode, 400)
  const invalidMode = await post('model.memory.mode', 'automatic')
  assert.equal(invalidMode.res.statusCode, 400)
  const unknown = await post('model.compression.endpoint', 'https://example.invalid')
  assert.equal(unknown.res.statusCode, 400)
  assert.equal(updates.length, beforeInvalid)
})

test('bundle client exposes model role controls with bilingual labels', () => {
  const source = readFileSync(join(packageDir, 'client.js'), 'utf8')
  assert.match(source, /function ModelRoleSettings\(/)
  assert.match(source, /const prefix = `model\.\$\{role\}`/)
  for (const key of [
    'modelConfigCompression',
    'modelConfigMemory',
    'modelConfigHint',
    'modelMode',
    'modelFollow',
    'modelFixed',
    'modelProvider',
    'modelName',
    'modelMaxTokens',
    'modelTemperature',
  ]) {
    assert.equal((source.match(new RegExp(`^\\s+${key}:`, 'gm')) ?? []).length, 2, `${key} needs zh and en labels`)
  }
  for (const field of ['mode', 'provider', 'model', 'maxTokens', 'temperature']) {
    assert.ok(source.includes(`save('${field}'`), `${field} control should save through the role prefix`)
  }
  assert.ok(source.includes("role: 'compression'"))
  assert.ok(source.includes("role: 'memory'"))
})

test('memory auto settings expose defaults, legacy compatibility and synchronized enablement', async () => {
  const host = createHost()
  applyCore(host.ctx)
  applyMemory(host.ctx, { persist: false })
  applyEngineering(host.ctx)
  const entry = {
    options: {
      id: 'dsh-context-memory',
      name: '@morning-start/dsh-context-engineering/memory',
      config: {},
    },
    fiber: {},
  }
  const updates = []
  host.services.set('loader', { entries: () => [entry] })
  host.services.set('configEditor', {
    editRow: async (row, change) => {
      row.options.config = change(row.options.config ?? {}, {})
      updates.push(structuredClone(row.options.config))
    },
  })
  const handler = createEngineeringStatusHandler(host.services.get(CONTEXT_ENGINEERING_SERVICE), host.ctx)
  const call = async (method, url) => {
    const res = { statusCode: 0, headers: {}, body: '', setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await handler({ method, url }, res)
    return { res, payload: JSON.parse(res.body) }
  }
  const overview = () => call('GET', `${ENGINEERING_API_PATH}/overview`)
  const post = (path) => call('POST', `${ENGINEERING_API_PATH}/${path}`)
  const extractFeature = (payload) => payload.features.find((feature) => feature.id === 'memory.extract')
  const defaults = {
    enabled: true,
    afterTurns: 10,
    afterSteps: 100,
    afterCompressions: 5,
    afterMinutes: 0,
    onSessionEnd: true,
    onAgentCall: true,
    batchLimit: 12,
    batchWindow: 40,
  }

  let current = await overview()
  assert.equal(current.res.statusCode, 200)
  assert.deepEqual(current.payload.details.memoryAuto, defaults)
  assert.equal(extractFeature(current.payload).enabled, true)

  entry.options.config.extractOnTurnEnd = false
  current = await overview()
  assert.equal(current.payload.details.memoryAuto.enabled, false)
  assert.equal(extractFeature(current.payload).enabled, false)

  const enabled = await post('settings?setting=memoryAuto.enabled&value=true')
  assert.equal(enabled.res.statusCode, 200)
  assert.deepEqual(updates.at(-1), {
    extractOnTurnEnd: true,
    memoryAuto: {
      enabled: true,
      afterTurns: 10,
      afterSteps: 100,
      afterCompressions: 5,
      afterMinutes: 0,
      onSessionEnd: true,
      onAgentCall: true,
    },
  })
  current = await overview()
  assert.equal(current.payload.details.memoryAuto.enabled, true)
  assert.equal(extractFeature(current.payload).enabled, true)

  const disabled = await post('settings?setting=memory.extract&value=false')
  assert.equal(disabled.res.statusCode, 200)
  assert.equal(updates.at(-1).extractOnTurnEnd, false)
  assert.equal(updates.at(-1).memoryAuto.enabled, false)
  current = await overview()
  assert.equal(current.payload.details.memoryAuto.enabled, false)
  assert.equal(extractFeature(current.payload).enabled, false)

  const reenabled = await post('settings?setting=memory.extract&value=true')
  assert.equal(reenabled.res.statusCode, 200)
  assert.equal(updates.at(-1).extractOnTurnEnd, true)
  assert.equal(updates.at(-1).memoryAuto.enabled, true)

  const turns = await post('config?setting=memoryAuto.afterTurns&value=7')
  assert.equal(turns.res.statusCode, 200)
  assert.equal(updates.at(-1).memoryAuto.afterTurns, 7)
  assert.equal(updates.at(-1).extractOnTurnEnd, true)
  const sessionEnd = await post('settings?setting=memoryAuto.onSessionEnd&value=false')
  assert.equal(sessionEnd.res.statusCode, 200)
  assert.equal(updates.at(-1).memoryAuto.onSessionEnd, false)
  const agentCall = await post('settings?setting=memoryAuto.onAgentCall&value=false')
  assert.equal(agentCall.res.statusCode, 200)
  assert.equal(updates.at(-1).memoryAuto.onAgentCall, false)
  const batchLimit = await post('config?setting=memoryAuto.batchLimit&value=5')
  assert.equal(batchLimit.res.statusCode, 200)
  assert.equal(updates.at(-1).memoryAutoBatchLimit, 5)
  const batchWindow = await post('config?setting=memoryAuto.batchWindow&value=20')
  assert.equal(batchWindow.res.statusCode, 200)
  assert.equal(updates.at(-1).memoryAutoBatchMessages, 20)

  current = await overview()
  assert.deepEqual(current.payload.details.memoryAuto, {
    ...defaults,
    afterTurns: 7,
    onSessionEnd: false,
    onAgentCall: false,
    batchLimit: 5,
    batchWindow: 20,
  })
  assert.equal(extractFeature(current.payload).enabled, true)

  const beforeInvalid = updates.length
  for (const path of [
    'config?setting=memoryAuto.afterTurns&value=-1',
    'config?setting=memoryAuto.afterMinutes&value=525601',
    'config?setting=memoryAuto.batchLimit&value=0',
    'config?setting=memoryAuto.batchWindow&value=201',
    'settings?setting=memoryAuto.onSessionEnd&value=yes',
  ]) {
    const invalid = await post(path)
    assert.equal(invalid.res.statusCode, 400, path)
    assert.equal(invalid.payload.error.code, 'engineering/invalid-value')
  }
  assert.equal(updates.length, beforeInvalid, 'invalid settings must not call editRow')
})

test('bundle client exposes memory auto settings with bilingual labels', () => {
  const source = readFileSync(join(packageDir, 'client.js'), 'utf8')
  assert.match(source, /h\('div', \{ style: \{ width: '100%', fontWeight: 600 \} \}, t\('memoryAutoTitle'\)\)/)
  for (const key of [
    'memoryAutoTitle',
    'memoryAutoHint',
    'memoryAutoAfterTurns',
    'memoryAutoAfterSteps',
    'memoryAutoAfterCompressions',
    'memoryAutoAfterMinutes',
    'memoryAutoOnSessionEnd',
    'memoryAutoOnAgentCall',
    'memoryAutoBatchLimit',
    'memoryAutoBatchWindow',
  ]) {
    assert.equal((source.match(new RegExp(`^\\s+${key}:`, 'gm')) ?? []).length, 2, `${key} needs zh and en labels`)
  }
  for (const field of ['afterTurns', 'afterSteps', 'afterCompressions', 'afterMinutes', 'batchLimit', 'batchWindow']) {
    assert.ok(source.includes(`saveConfig('memoryAuto.${field}'`), `${field} control should save through its whitelist key`)
  }
  for (const field of ['onSessionEnd', 'onAgentCall']) {
    assert.ok(source.includes(`setSetting('memoryAuto.${field}'`), `${field} control should save through settings`)
  }
  assert.ok(source.includes("setSetting('memory.extract'"))
})
