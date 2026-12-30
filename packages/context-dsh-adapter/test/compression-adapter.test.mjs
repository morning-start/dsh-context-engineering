import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  apply,
  name,
  inject,
  CompressionAlgorithmRegistry,
  COMPRESSION_OWNER,
  FileCompressionBookmarkStore,
  FileCompressionStateStore,
  HOST_COMPACTION_EPOCH_STATE_KEY,
  HIERARCHY_TREE_STATE_KEY,
  InMemoryCompressionBookmarkStore,
  InMemoryCompressionStateStore,
  createCompressNowTool,
  createRestoreTool,
  createCompressionService,
  compressionBookmarkContextId,
  latestHostCompactionSeq,
  planSurfaceReplacement,
  windowDigestAlgorithm,
} from '../dist/rows/compression.js'

test('hierarchical-summary reinjects only upper-level nodes for the selected HS algorithm through a core phase', async () => {
  const core = createContextCore()
  const stateStore = new InMemoryCompressionStateStore()
  const service = createCompressionService({
    core,
    stateStore,
    config: { policy: { enabled: false }, algorithmId: 'hierarchical-summary', minNetSavingTokens: 0, minNetSavingRatio: 0 },
  })
  for (const base of [10, 20, 30]) {
    const outcome = await service.compressNow({
      sessionId: 'inject-session',
      messages: [
        { seq: base, role: 'user', text: `Goal ${base}: finish the migration. Must keep the API stable.` },
        { seq: base + 1, role: 'assistant', text: `Decision ${base}: keep the staged rollout.` },
      ],
      settings: { modelItems: false, summaryChars: 300, budgetTokens: 2000 },
    }, { algorithmId: 'hierarchical-summary' })
    assert.equal(outcome.ok, true)
  }
  const injections = service.hierarchyInjections('inject-session')
  assert.equal(injections.length, 1)
  assert.equal(injections[0].slot, 'compression:hierarchy')
  assert.equal(injections[0].form, 'hierarchy')
  assert.equal(injections[0].kind, 'dsh-context-compression')
  assert.equal(injections[0].priority, 3)
  assert.match(injections[0].text, /\[level 2 · covers 10-31\]/)
  assert.deepEqual(service.hierarchyInjections('unknown-session'), [])

  const report = await core.runPhases({
    sessionId: 'inject-session',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  assert.ok(report.phasesRun >= 2)
  assert.ok(report.injections.some((injection) => injection.slot === 'compression:hierarchy'))

  const other = createCompressionService({
    core: createContextCore(),
    stateStore,
    config: { policy: { enabled: false }, algorithmId: 'goal-failure-constraint' },
  })
  assert.deepEqual(other.hierarchyInjections('inject-session'), [])
  service.dispose()
  other.dispose()
})

test('successful recoverable-cascade compression persists bookmark sources and restoreBookmark returns the original text', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  const core = createContextCore()
  const service = createCompressionService({
    core,
    bookmarkStore: store,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
      algorithmId: 'recoverable-cascade',
      algorithmSettingsById: {
        'recoverable-cascade': {
          keepRecentToolEvents: 1,
          recentDecisions: 1,
          recentUserMessages: 1,
          budgetTokens: 2000,
          maxBookmarks: 10,
        },
      },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session } = fakeRcSession()
  const outcome = await service.autoCompressSession({
    sessionId: 'rc-session',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.algorithm, 'recoverable-cascade')
  const restoredTool = service.restoreBookmark('rc-session', 2)
  assert.equal(restoredTool?.seq, 2)
  assert.equal(restoredTool?.role, 'tool')
  assert.equal(restoredTool?.bookmark, 'p2.s')
  assert.match(restoredTool?.text ?? '', /^search results: old-file\.ts/)
  assert.ok(store.list('rc-session').some((record) => record.seq === 1 && record.role === 'assistant'))
  assert.ok(store.list('rc-session').some((record) => record.seq === 4 && record.role === 'tool'))
  assert.equal(service.restoreBookmark('rc-session', 999), null)

  const shared = await core.context.retrieve(compressionBookmarkContextId('rc-session', 2))
  assert.equal(shared?.source, 'compression')
  assert.equal(shared?.kind, 'bookmark')
  assert.equal(shared?.content, restoredTool?.text)
  assert.equal(shared?.scope, 'rc-session')

  const fallback = createCompressionService({
    core,
    bookmarkStore: new InMemoryCompressionBookmarkStore(),
    registerPhase: false,
  })
  const fromShared = await fallback.restoreOriginal('rc-session', 2)
  assert.equal(fromShared?.seq, 2)
  assert.equal(fromShared?.bookmark, 'p2.s')
  assert.equal(fromShared?.text, restoredTool?.text)
  fallback.dispose()
})

test('failed recoverable-cascade compression does not persist bookmarks', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  const service = createCompressionService({
    core: createContextCore(),
    bookmarkStore: store,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
      algorithmId: 'recoverable-cascade',
      algorithmSettingsById: { 'recoverable-cascade': { keepRecentToolEvents: 1, recentDecisions: 1, budgetTokens: 2000 } },
      minNetSavingTokens: 1_000_000,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session, appends } = fakeRcSession()
  const outcome = await service.autoCompressSession({
    sessionId: 'rc-failed',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.reason, 'not-enough-net-saving')
  assert.equal(appends.length, 0)
  assert.deepEqual(store.list('rc-failed'), [])
  assert.equal(service.restoreBookmark('rc-failed', 2), null)
})

test('successful self-governing-context compression persists bookmark sources for the shared restore path', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  const service = createCompressionService({
    core: createContextCore(),
    bookmarkStore: store,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
      algorithmId: 'self-governing-context',
      algorithmSettingsById: {
        'self-governing-context': {
          keepRecentTurns: 0,
          keepRecentToolObjects: 1,
          maxBookmarks: 10,
          budgetTokens: 2000,
        },
      },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session } = fakeRcSession()
  const outcome = await service.autoCompressSession({
    sessionId: 'sgc-session',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.algorithm, 'self-governing-context')
  const restored = service.restoreBookmark('sgc-session', 2)
  assert.equal(restored?.seq, 2)
  assert.equal(restored?.role, 'tool')
  assert.equal(restored?.bookmark, 'p2.s')
  assert.match(restored?.text ?? '', /^search results: old-file\.ts/)
  assert.ok(store.list('sgc-session').some((record) => record.seq === 1 && record.role === 'assistant'))
})

test('context_restore tool returns persisted source by seq or bookmark and reports precise failures', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  store.save('restore-session', [{
    seq: 7,
    role: 'tool',
    text: 'full original tool output',
    bookmark: 'p7.t',
    capturedAt: 1,
  }])
  const service = createCompressionService({ core: createContextCore(), bookmarkStore: store })
  const tool = createRestoreTool(service)
  const exec = { agent: { id: 'restore-session', session: { id: 'restore-session' } } }
  assert.deepEqual(await tool.execute({ seq: 7 }, exec), {
    ok: true,
    seq: 7,
    role: 'tool',
    bookmark: 'p7.t',
    text: 'full original tool output',
  })
  assert.equal((await tool.execute({ bookmark: 'p7.t' }, exec)).text, 'full original tool output')
  assert.equal((await tool.execute({ seq: 7, bookmark: 'p7.t' }, exec)).ok, true)
  assert.deepEqual(await tool.execute({ seq: 8 }, exec), { ok: false, reason: 'not-found', seq: 8 })
  assert.deepEqual(await tool.execute({ seq: 7 }, {}), { ok: false, reason: 'no-session' })
  assert.deepEqual(await tool.execute({}, exec), { ok: false, reason: 'missing-seq' })
  assert.deepEqual(await tool.execute({ seq: -1 }, exec), { ok: false, reason: 'invalid-seq' })
  assert.deepEqual(await tool.execute({ bookmark: 'nope' }, exec), { ok: false, reason: 'invalid-bookmark' })
  assert.deepEqual(await tool.execute({ seq: 8, bookmark: 'p7.t' }, exec), { ok: false, reason: 'bookmark-seq-mismatch' })
})

test('compression service forwards ports to model-summary', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    ports: { model: { complete: async () => 'SERVICE-MODEL-SUMMARY' } },
  })
  const outcome = await service.compressNow(
    { sessionId: 's', messages: [{ seq: 1, role: 'user', text: 'hello' }] },
    { algorithmId: 'model-summary' },
  )
  assert.equal(outcome.ok, true)
  if (outcome.ok) {
    assert.match(outcome.result.digest, /SERVICE-MODEL-SUMMARY/)
    assert.equal(outcome.result.meta.usedModel, true)
  }
  service.dispose()
})

test('compression row passes its fixed model role config to the model port', async () => {
  const calls = []
  const services = new Map([
    ['contextCore', createContextCore()],
    ['llm', {
      stream: (options) => {
        calls.push(options)
        return (async function* () {
          yield { type: 'text-delta', text: 'ROW-MODEL-SUMMARY' }
          yield { type: 'finish', reason: { kind: 'completed' } }
        })()
      },
    }],
  ])
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
  }
  apply(ctx, {
    algorithmId: 'model-summary',
    model: { mode: 'fixed', provider: 'compression-fixed', model: 'compression-m', maxTokens: 333, temperature: 0.2 },
  })
  const service = services.get('contextCompression')
  const outcome = await service.compressNow(
    { sessionId: 's-model', messages: [{ seq: 1, role: 'user', text: 'hello' }] },
    { algorithmId: 'model-summary' },
  )
  assert.equal(outcome.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'compression-fixed')
  assert.equal(calls[0].model, 'compression-m')
  assert.equal(calls[0].temperature, 0.2)
  service.dispose()
})

test('service registers built-ins, claims the compression writer, and the plugin row provides the service', () => {
  const core = createContextCore()
  const service = createCompressionService({ core })
  assert.deepEqual(service.listAlgorithms().map((a) => a.id), ['window-digest', 'user-constraint-first', 'failure-first-extractive', 'tool-output-compact', 'observation-masking', 'goal-and-recent-decisions', 'goal-failure-constraint', 'model-summary', 'structured-handoff', 'recoverable-cascade', 'self-governing-context', 'self-governing-context-model', 'hierarchical-summary'])
  const claim = service.claimWriter('s1')
  assert.equal(claim.ok, true)
  const conflict = core.writers.acquire('compression', 'another-plugin', { sessionId: 's1' })
  assert.equal(conflict.ok, false)
  assert.equal(service.releaseWriter('s1'), true)

  const services = new Map()
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
  }
  services.set('contextCore', createContextCore())
  apply(ctx, { policy: { triggerRatio: 0.5 } })
  const provided = services.get('contextCompression')
  assert.ok(provided)
  assert.equal(provided.policy.triggerRatio, 0.5)
})

function fakeSession() {
  const nodes = [0, 1, 2, 3, 4, 5]
  const events = new Map(
    nodes.map((seq) => [
      seq,
      seq % 2 === 0
        ? { type: 'user/message', seq, data: { role: 'user', content: [{ type: 'text', text: `message ${seq} `.repeat(40).trim() }], source: { kind: 'user' } } }
        : { type: 'assistant/message', seq, data: { message: { role: 'assistant', content: [{ type: 'text', text: `reply ${seq} `.repeat(40).trim() }] } } },
    ]),
  )
  const appends = []
  return {
    appends,
    session: {
      id: 's',
      surface: { nodes },
      eventAt: (seq) => events.get(seq),
      append: (type, message, options) => {
        appends.push({ type, message, options })
      },
    },
  }
}

function fakeHostCheckpointSession(seq = 1) {
  const events = new Map([
    [seq, {
      type: 'user/message',
      seq,
      data: {
        role: 'user',
        id: `ckpt-${seq}`,
        content: [{ type: 'text', text: '<compacted-summary>host checkpoint</compacted-summary>' }],
        source: { kind: 'compact-checkpoint', compactionId: `c-${seq}` },
      },
    }],
  ])
  return {
    id: 'checkpoint-session',
    surface: { nodes: [seq] },
    eventAt: (at) => events.get(at),
    append: () => {},
  }
}

function fakeRcSession() {
  const nodes = [0, 1, 2, 3, 4, 5, 6]
  const text = (label) => `${label} `.repeat(40).trim()
  const events = new Map([
    [0, { type: 'user/message', seq: 0, data: { role: 'user', content: [{ type: 'text', text: text('goal migrate storage') }], source: { kind: 'user' } } }],
    [1, { type: 'assistant/message', seq: 1, data: { message: { role: 'assistant', content: [{ type: 'text', text: text('older assistant decision') }, { type: 'tool-call', id: 'call-old', name: 'search', arguments: {} }] } } }],
    [2, { type: 'tool/result', seq: 2, data: { message: { role: 'tool', content: [{ type: 'text', text: `search results: old-file.ts matched migration notes ${text('old tool')}` }] } } }],
    [3, { type: 'assistant/message', seq: 3, data: { message: { role: 'assistant', content: [{ type: 'text', text: text('recent assistant decision') }, { type: 'tool-call', id: 'call-recent', name: 'test', arguments: {} }] } } }],
    [4, { type: 'tool/result', seq: 4, data: { message: { role: 'tool', content: [{ type: 'text', text: `Error: tests failed in migration.test.ts\n${text('recent tool')}` }] } } }],
    [5, { type: 'user/message', seq: 5, data: { role: 'user', content: [{ type: 'text', text: text('recent user request') }], source: { kind: 'user' } } }],
    [6, { type: 'assistant/message', seq: 6, data: { message: { role: 'assistant', content: [{ type: 'text', text: text('tail reply') }] } } }],
  ])
  const appends = []
  return {
    appends,
    session: {
      id: 'rc',
      surface: { nodes },
      eventAt: (seq) => events.get(seq),
      append: (type, message, options) => {
        appends.push({ type, message, options })
      },
    },
  }
}

test('per-algorithm compression settings apply at runtime', async () => {
  const baseConfig = {
    policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
    minNetSavingTokens: 0,
    minNetSavingRatio: 0,
    keepRecentTurns: 1,
  }
  const digestFor = async (algorithmSettingsById) => {
    const service = createCompressionService({
      core: createContextCore(),
      now: () => 1000,
      config: { ...baseConfig, ...(algorithmSettingsById ? { algorithmSettingsById } : {}) },
    })
    const { session, appends } = fakeSession()
    const outcome = await service.autoCompressSession({
      sessionId: 's1',
      session,
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.equal(outcome.ok, true)
    return { digest: appends[0].message.content[0].text, config: service.status().config }
  }

  const defaults = await digestFor(undefined)
  assert.match(defaults.digest, /\[seq 2 · user\]/)
  const overridden = await digestFor({ 'goal-failure-constraint': { recentUserMessages: 0 } })
  assert.doesNotMatch(overridden.digest, /\[seq 2 · user\]/)
  assert.match(overridden.digest, /kept 1 item/)
  assert.deepEqual(overridden.config.algorithmSettingsById['goal-failure-constraint'], { recentUserMessages: 0 })
})

test('auto compression digests the planned range and replaces it in place with cooldown', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session, appends } = fakeSession()
  const first = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
  assert.equal(first.ok, true)
  assert.equal(first.reason, 'compressed')
  assert.equal(first.algorithm, 'goal-failure-constraint')
  assert.deepEqual(first.replacedSeqs, [0, 1, 2, 3])
  assert.equal(typeof first.pressureBefore, 'number')
  assert.equal(typeof first.pressureAfter, 'number')
  assert.equal(first.targetMet, first.pressureAfter <= 0.05)
  assert.equal(first.tailTokens, 300)
  assert.equal(appends.length, 1)
  const call = appends[0]
  assert.equal(call.type, 'user/message')
  assert.equal(call.message.source.kind, 'dsh-context-compression')
  assert.equal(call.message.source.form, 'digest')
  assert.match(call.message.id, /^digest-/)
  assert.deepEqual(call.options.surfaceOp, { op: 'replace', startSeq: 0, endSeq: 3 })
  assert.deepEqual(call.options.sourceEventSeqs, [0, 1, 2, 3])
  assert.match(call.message.content[0].text, /goal-failure-constraint/)

  const second = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
  assert.equal(second.ok, false)
  assert.equal(second.reason, 'cooldown')
  assert.equal(appends.length, 1)
  assert.equal(service.recentRuns().length, 2)
})

test('opt-in auto policy gates persist step and growth state without changing default behavior', async () => {
  const stateStore = new InMemoryCompressionStateStore()
  const policy = {
    enabled: true,
    triggerRatio: 0.1,
    targetRatio: 0.05,
    retainRatio: 0.03,
    cooldownMs: 0,
    yieldRatio: 0.8,
    growthFloorTokens: 1000,
    growthFloorRatio: 0,
    ceilingRatio: 0.5,
    minStepsBetween: 2,
  }
  const config = { policy, minNetSavingTokens: 0, minNetSavingRatio: 0 }
  const service = createCompressionService({ core: createContextCore(), stateStore, config, now: () => 1000 })
  const { session } = fakeSession()
  const first = await service.autoCompressSession({
    sessionId: 'gate-session',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(first.ok, true)
  assert.equal(service.autoState('gate-session').autoRuns, 1)
  assert.equal(service.autoState('gate-session').stepsSinceLast, 0)
  const minSteps = await service.autoCompressSession({
    sessionId: 'gate-session',
    session,
    usage: { promptTokens: 4000, windowTokens: 10000 },
  })
  assert.equal(minSteps.reason, 'min-steps-cooldown')
  const growth = await service.autoCompressSession({
    sessionId: 'gate-session',
    session,
    usage: { promptTokens: 4000, windowTokens: 10000 },
  })
  assert.equal(growth.reason, 'growth-floor-not-met')
  assert.equal(service.autoState('gate-session').stepsSinceLast, 2)
  const ceiling = await service.autoCompressSession({
    sessionId: 'gate-session',
    session,
    usage: { promptTokens: 6000, windowTokens: 10000 },
  })
  assert.notEqual(ceiling.reason, 'min-steps-cooldown')
  assert.notEqual(ceiling.reason, 'growth-floor-not-met')

  const saved = service.autoState('gate-session')
  const restarted = createCompressionService({ core: createContextCore(), stateStore, config, now: () => 1000 })
  const persisted = restarted.autoState('gate-session')
  assert.deepEqual(persisted, saved)
  assert.equal(saved.baselinePromptTokens, 6000)
})

test('automatic compression yields to a live host compaction only at the high watermark', async () => {
  const policy = { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 0, yieldRatio: 0.8 }
  const config = { policy, minNetSavingTokens: 0, minNetSavingRatio: 0 }
  const withHost = createCompressionService({
    core: createContextCore(),
    config,
    now: () => 1000,
    hostCompaction: true,
  })
  try {
    const { session, appends } = fakeSession()
    const outcome = await withHost.autoCompressSession({
      sessionId: 'yield-session',
      session,
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.equal(outcome.ok, false)
    assert.equal(outcome.reason, 'yield-to-host-compaction')
    assert.equal(typeof outcome.pressureBefore, 'number')
    assert.equal(appends.length, 0)
    assert.equal(withHost.status().hostCompaction, true)

    const belowYield = fakeSession()
    const compressedBelowYield = await withHost.autoCompressSession({
      sessionId: 'yield-session-low',
      session: belowYield.session,
      usage: { promptTokens: 4000, windowTokens: 10000 },
    })
    assert.equal(compressedBelowYield.ok, true)
    assert.equal(compressedBelowYield.reason, 'compressed')
    assert.equal(belowYield.appends.length, 1)

    const withoutHost = createCompressionService({
      core: createContextCore(),
      config,
      now: () => 1000,
      hostCompaction: false,
    })
    try {
      const other = fakeSession()
      const compressed = await withoutHost.autoCompressSession({
        sessionId: 'compress-session',
        session: other.session,
        usage: { promptTokens: 9000, windowTokens: 10000 },
      })
      assert.equal(compressed.ok, true)
      assert.equal(compressed.reason, 'compressed')
      assert.equal(other.appends.length, 1)
    } finally {
      withoutHost.dispose()
    }
  } finally {
    withHost.dispose()
  }
})

test('the compression phase reads compaction availability from the initiating agent scope', async () => {
  const config = {
    policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 0, yieldRatio: 0.8 },
    minNetSavingTokens: 0,
    minNetSavingRatio: 0,
  }
  const core = createContextCore()
  const service = createCompressionService({ core, config, now: () => 1000 })
  try {
    const withCompaction = {
      get: (name) => (name === 'compaction' ? { compactIfNeeded: () => null } : undefined),
    }
    const first = fakeSession()
    await core.applyPreStep({
      sessionId: 'agent-scope-host',
      session: first.session,
      decisionMessages: [],
      usage: { promptTokens: 9000, windowTokens: 10000 },
      payload: { agent: { id: 'agent-scope-host', ctx: withCompaction } },
    })
    assert.equal(first.appends.length, 0)
    assert.equal(service.recentRuns().at(-1)?.result.reason, 'yield-to-host-compaction')
    assert.equal(service.status().hostCompaction, true)

    const withoutCompaction = { get: () => undefined }
    const second = fakeSession()
    await core.applyPreStep({
      sessionId: 'agent-scope-plain',
      session: second.session,
      decisionMessages: [],
      usage: { promptTokens: 9000, windowTokens: 10000 },
      payload: { agent: { id: 'agent-scope-plain', ctx: withoutCompaction } },
    })
    assert.equal(second.appends.length, 1)
    assert.equal(service.recentRuns().at(-1)?.result.reason, 'compressed')
    assert.equal(service.status().hostCompaction, false)
  } finally {
    service.dispose()
  }
})

test('a new host compaction epoch clears the hierarchy tree and resets cooldown', async () => {
  const stateStore = new InMemoryCompressionStateStore()
  const tree = [{ id: 'old-tree', level: 2, text: 'legacy hierarchy', covers: { startSeq: 0, endSeq: 1 }, children: [] }]
  const service = createCompressionService({
    core: createContextCore(),
    stateStore,
    registerPhase: false,
    config: {
      algorithmId: 'hierarchical-summary',
      policy: { enabled: false },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
    },
  })
  try {
    stateStore.save('epoch-session', HIERARCHY_TREE_STATE_KEY, tree)
    await service.autoCompressSession({
      sessionId: 'epoch-session',
      session: fakeHostCheckpointSession(1),
      usage: { promptTokens: 100, windowTokens: 10000 },
    })
    assert.deepEqual(stateStore.load('epoch-session', HIERARCHY_TREE_STATE_KEY), [])
    assert.equal(stateStore.load('epoch-session', HOST_COMPACTION_EPOCH_STATE_KEY), 1)
    assert.deepEqual(service.hierarchyInjections('epoch-session'), [])

    stateStore.save('epoch-session', HIERARCHY_TREE_STATE_KEY, tree)
    await service.autoCompressSession({
      sessionId: 'epoch-session',
      session: fakeHostCheckpointSession(1),
      usage: { promptTokens: 100, windowTokens: 10000 },
    })
    assert.deepEqual(stateStore.load('epoch-session', HIERARCHY_TREE_STATE_KEY), tree)

    await service.autoCompressSession({
      sessionId: 'epoch-session',
      session: fakeHostCheckpointSession(7),
      usage: { promptTokens: 100, windowTokens: 10000 },
    })
    assert.deepEqual(stateStore.load('epoch-session', HIERARCHY_TREE_STATE_KEY), [])
    assert.equal(stateStore.load('epoch-session', HOST_COMPACTION_EPOCH_STATE_KEY), 7)
  } finally {
    service.dispose()
  }
})

test('the first host compaction checkpoint resets the session cooldown', async () => {
  const config = {
    policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
    minNetSavingTokens: 0,
    minNetSavingRatio: 0,
  }
  const service = createCompressionService({
    core: createContextCore(),
    stateStore: new InMemoryCompressionStateStore(),
    registerPhase: false,
    now: () => 1000,
    config,
  })
  try {
    const session = fakeSession()
    const first = await service.autoCompressSession({
      sessionId: 'cooldown-epoch',
      session: session.session,
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.equal(first.ok, true)
    const cooldown = await service.autoCompressSession({
      sessionId: 'cooldown-epoch',
      session: session.session,
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.equal(cooldown.reason, 'cooldown')

    const afterCheckpoint = await service.autoCompressSession({
      sessionId: 'cooldown-epoch',
      session: fakeHostCheckpointSession(3),
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.notEqual(afterCheckpoint.reason, 'cooldown')
  } finally {
    service.dispose()
  }
})

test('auto compression phase runs through contextCore.applyPreStep', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session, appends } = fakeSession()
  try {
    const decisionMessages = [{ role: 'user', content: [{ type: 'text', text: 'keep the conversation going' }] }]
    const out = await core.applyPreStep({
      sessionId: 's1',
      session,
      decisionMessages,
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.equal(out.changed, false, 'automatic compression is a side effect and does not rewrite this decision')
    assert.equal(out.messages, decisionMessages, 'decision messages are returned unchanged')
    assert.equal(out.report.errors.length, 0)
    assert.equal(core.lastUsage('s1')?.usage.promptTokens, 9000)
    assert.equal(appends.length, 1)
    assert.equal(appends[0].type, 'user/message')
    assert.equal(appends[0].message.source.kind, 'dsh-context-compression')
    assert.equal(appends[0].message.source.form, 'digest')
    assert.deepEqual(appends[0].options.surfaceOp, { op: 'replace', startSeq: 0, endSeq: 3 })
    assert.equal(service.recentRuns()[0].result.reason, 'compressed')
  } finally {
    service.dispose()
  }
})

test('M4a: session compression runs through the core compression strategy and traces the proposal', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 60_000, yieldRatio: 0.8 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  try {
    assert.deepEqual(core.context.listStrategies('compression').map((strategy) => strategy.id), ['compression:digest'])
    const { session, appends } = fakeSession()
    const outcome = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
    assert.equal(outcome.ok, true)
    assert.equal(outcome.reason, 'compressed')
    assert.equal(outcome.algorithm, 'goal-failure-constraint')
    assert.equal(appends.length, 1)
    const traces = core.context.traces({ stage: 'compression' })
    assert.equal(traces.length, 1)
    assert.equal(traces[0].decision, 'commit')
    assert.deepEqual(traces[0].strategyIds, ['compression:digest'])
    assert.ok(traces[0].events.some((event) => event.type === 'commit'))
    const stored = await core.context.search({ idPrefix: 'compression:digest:', kind: 'digest', scope: 's1' })
    assert.equal(stored.length, 1)
    assert.equal(stored[0].source, 'compression')
    assert.match(stored[0].content, /goal-failure-constraint/)
  } finally {
    service.dispose()
  }
})

test('M4a: a failing compression algorithm surfaces its engine reason through the strategy trace', async () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register({
    ...windowDigestAlgorithm,
    id: 'exploding',
    run: () => {
      throw new Error('boom')
    },
  })
  const core = createContextCore()
  const service = createCompressionService({
    core,
    registry,
    config: {
      algorithmId: 'exploding',
      policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 0, yieldRatio: 0.8 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  try {
    const { session, appends } = fakeSession()
    const outcome = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
    assert.equal(outcome.ok, false)
    assert.equal(outcome.reason, 'algorithm-failed')
    assert.equal(appends.length, 0)
    const traces = core.context.traces({ stage: 'compression' })
    assert.equal(traces.length, 1)
    assert.ok(traces[0].events.some((event) => event.type === 'strategy-error' && /compression-failed:algorithm-failed/.test(event.message ?? '')))
  } finally {
    service.dispose()
  }
})

test('M4e: a compression attempt is refused while another lease of the same owner is active', async () => {
  const core = createContextCore()
  const service = createCompressionService({ core })
  try {
    const lease = core.writers.beginLease('compression', COMPRESSION_OWNER, { sessionId: 's1' })
    assert.equal(lease.ok, true)
    const { session } = fakeSession()
    const outcome = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
    assert.equal(outcome.ok, false)
    assert.equal(outcome.reason, 'writer-busy')
    if (lease.ok) lease.lease.end()
  } finally {
    service.dispose()
  }
})

test('manual compression tool reads tokenMeter usage and ignores the disabled policy', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1,
    config: { policy: { enabled: false, retainRatio: 0.03 }, minNetSavingTokens: 0, minNetSavingRatio: 0, keepRecentTurns: 1 },
  })
  const { session, appends } = fakeSession()
  const withMeter = {
    get: (name) => (name === 'tokenMeter' ? { contextPressure: () => ({ pressureTokens: 9000, contextWindow: 10000 }) } : undefined),
  }
  const result = await createCompressNowTool(service, withMeter).execute({}, { agent: { id: 's9', session } })
  assert.equal(result.ok, true)
  assert.equal(result.reason, 'compressed')
  assert.equal(appends.length, 1)

  const withoutMeter = createCompressNowTool(service, { get: () => undefined })
  const noUsage = await withoutMeter.execute({}, { agent: { id: 's9', session } })
  assert.equal(noUsage.ok, false)
  assert.equal(noUsage.reason, 'usage-unavailable')
})

test('surface planning never cuts between a tool call and its result', () => {
  const events = new Map([
    [0, { type: 'user/message', seq: 0, data: { role: 'user', content: [{ type: 'text', text: 'u0' }], source: { kind: 'user' } } }],
    [1, { type: 'assistant/message', seq: 1, data: { message: { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read' }, { type: 'text', text: 'calling' }] } } }],
    [2, { type: 'tool/result', seq: 2, data: { message: { role: 'tool', content: [{ type: 'text', text: 'result' }] } } }],
    [3, { type: 'user/message', seq: 3, data: { role: 'user', content: [{ type: 'text', text: 'u3' }], source: { kind: 'user' } } }],
    [4, { type: 'assistant/message', seq: 4, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'a4' }] } } }],
  ])
  const session = { surface: { nodes: [0, 1, 2, 3, 4] }, eventAt: (seq) => events.get(seq) }
  const plan = planSurfaceReplacement(session, { tailTokens: 3, tokenOfMessage: () => 1 })
  assert.equal(plan.ok, true)
  if (plan.ok) assert.deepEqual(plan.shadowedSeqs, [0])
})

test('surface planning compresses older messages inside one user turn with a token tail', () => {
  const events = new Map()
  const nodes = []
  const add = (type, data) => {
    const seq = nodes.length
    nodes.push(seq)
    events.set(seq, { type, seq, data })
  }
  add('user/message', { role: 'user', content: [{ type: 'text', text: 'one user turn' }], source: { kind: 'user' } })
  for (let index = 0; index < 3; index += 1) {
    add('assistant/message', { message: { role: 'assistant', content: [{ type: 'tool-call', id: `c${index}`, name: 'read' }] } })
    add('tool/result', { message: { role: 'tool', content: [{ type: 'text', text: `tool result ${index}` }] } })
  }
  const session = { surface: { nodes }, eventAt: (seq) => events.get(seq) }
  const plan = planSurfaceReplacement(session, { tailTokens: 3, tokenOfMessage: () => 1 })
  assert.equal(plan.ok, true)
  if (plan.ok) {
    assert.deepEqual(plan.shadowedSeqs, [0, 1, 2])
    assert.deepEqual(plan.middleEntries.map((entry) => entry.seq), [0, 1, 2])
  }
})

test('surface planning treats a native compaction checkpoint as a hard boundary', () => {
  const events = new Map([
    [0, { type: 'user/message', seq: 0, data: { role: 'user', content: [{ type: 'text', text: 'old question' }], source: { kind: 'user' } } }],
    [1, { type: 'user/message', seq: 1, data: { role: 'user', id: 'ckpt', content: [{ type: 'text', text: '<compacted-summary>old history</compacted-summary>' }], source: { kind: 'compact-checkpoint', compactionId: 'c1' } } }],
    [2, { type: 'assistant/message', seq: 2, data: { message: { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read' }] } } }],
    [3, { type: 'tool/result', seq: 3, data: { message: { role: 'tool', content: [{ type: 'text', text: 'result after checkpoint' }] } } }],
    [4, { type: 'user/message', seq: 4, data: { role: 'user', content: [{ type: 'text', text: 'next question' }], source: { kind: 'user' } } }],
    [5, { type: 'assistant/message', seq: 5, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'next answer' }] } } }],
  ])
  const session = { surface: { nodes: [0, 1, 2, 3, 4, 5] }, eventAt: (seq) => events.get(seq) }
  assert.equal(latestHostCompactionSeq(session), 1)
  const plan = planSurfaceReplacement(session, { tailTokens: 0, tokenOfMessage: () => 1 })
  assert.equal(plan.ok, true)
  if (plan.ok) {
    assert.deepEqual(plan.shadowedSeqs, [2, 3, 4])
    assert.ok(!plan.shadowedSeqs.includes(1))
  }
})

test('compress tool waits for a tools service that activates after the row', () => {
  const core = createContextCore()
  const services = new Map([['contextCore', core]])
  const deferred = []
  const tools = []
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
    inject: (_deps, callback) => {
      deferred.push(callback)
    },
  }
  apply(ctx, {})
  services.set('tools', { register: (tool) => { tools.push(tool) } })
  for (const callback of deferred) callback({ get: (name) => services.get(name), provide: (name, value) => services.set(name, value) })
  assert.deepEqual(tools.map((tool) => tool.name), ['context_compress_now', 'context_restore'])
})

test('compression service dispose releases its phase so a replacement row can register', () => {
  const core = createContextCore()
  const first = createCompressionService({ core })
  first.dispose()
  const second = createCompressionService({ core })
  assert.deepEqual(core.listPhases().map((phase) => phase.id), ['compression:auto', 'compression:hierarchy'])
  second.dispose()
  assert.deepEqual(core.listPhases(), [])
})


test('legacy state and bookmarks are readable without shared Store data and keep session scope', async () => {
  const dir = mkdtempSync(join(fileURLToPath(new URL('../../../tmp/', import.meta.url)), 'b1-legacy-compression-'))
  try {
    const stateFile = join(dir, 'state.json')
    const bookmarkFile = join(dir, 'bookmarks.json')
    const tree = [{ id: 'old-tree', level: 2, text: 'legacy hierarchy', covers: { startSeq: 1, endSeq: 7 }, children: [] }]
    writeFileSync(stateFile, JSON.stringify({ version: 1, sessions: { legacy: { [HIERARCHY_TREE_STATE_KEY]: tree } } }))
    writeFileSync(bookmarkFile, JSON.stringify({ version: 1, sessions: { legacy: { 7: { seq: 7, role: 'tool', text: 'legacy full original', bookmark: 'p7.t', capturedAt: 1 } } } }))
    const core = createContextCore()
    const service = createCompressionService({ core, stateStore: new FileCompressionStateStore(stateFile), bookmarkStore: new FileCompressionBookmarkStore(bookmarkFile), registerPhase: false, config: { algorithmId: 'hierarchical-summary', policy: { enabled: false } } })
    try {
      assert.deepEqual(new FileCompressionStateStore(stateFile).load('legacy', HIERARCHY_TREE_STATE_KEY), tree)
      assert.equal(service.hierarchyInjections('legacy').length, 1)
      assert.match(service.hierarchyInjections('legacy')[0].text, /legacy hierarchy/)
      assert.equal((await service.restoreOriginal('legacy', 7)).text, 'legacy full original')
      assert.equal(await core.context.retrieve(compressionBookmarkContextId('legacy', 7)), undefined)
      assert.equal(await service.restoreOriginal('other-session', 7), null)
      assert.equal(await service.restoreOriginal('legacy', 999), null)
      assert.deepEqual(await createRestoreTool(service).execute({ seq: 7 }, { agent: { id: 'other-session', session: {} } }), { ok: false, reason: 'not-found', seq: 7 })
      assert.deepEqual(service.hierarchyInjections('other-session'), [])
    } finally { service.dispose() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('apply and planning exceptions release attempt leases and preserve pre-existing ownership', async () => {
  for (const failure of ['apply', 'plan']) {
    const core = createContextCore()
    const service = createCompressionService({ core, config: { policy: { enabled: true, triggerRatio: 0.1, targetRatio: 0.05, retainRatio: 0.03, cooldownMs: 0, yieldRatio: 0.8 }, minNetSavingTokens: 0, minNetSavingRatio: 0, keepRecentTurns: 1 } })
    try {
      assert.equal(core.writers.acquire('compression', COMPRESSION_OWNER, { sessionId: 'failure' }).ok, true)
      const { session } = fakeSession()
      if (failure === 'apply') session.append = () => { throw new Error('append failed') }
      else Object.defineProperty(session, 'surface', { get() { throw new Error('snapshot failed') } })
      const input = { sessionId: 'failure', session, usage: { promptTokens: 9000, windowTokens: 10000 } }
      {
        const outcome = await service.autoCompressSession(input)
        assert.equal(outcome.ok, false)
        assert.equal(outcome.reason, failure === 'apply' ? 'apply-failed' : 'plan:surface-read-failed')
      }
      assert.equal(core.writers.leasesSnapshot().length, 0)
      assert.equal(core.writers.hasOwner('compression', COMPRESSION_OWNER), true)
      const retry = await service.autoCompressSession({ ...input, session: fakeSession().session })
      assert.equal(retry.ok, true)
      assert.equal(core.writers.leasesSnapshot().length, 0)
      assert.equal(core.writers.hasOwner('compression', COMPRESSION_OWNER), true)
    } finally { service.dispose() }
  }
})

test('compression row keeps its name/inject and ctx.effect/ctx.inject cleanup semantics', () => {
  assert.equal(name, 'dsh-context-compression')
  assert.deepEqual([...inject], ['contextCore'])

  const warnings = []
  apply({ get: () => undefined, logger: { warn: (message) => warnings.push(message) } }, {})
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /contextCore service is unavailable/)

  const core = createContextCore()
  const services = new Map([['contextCore', core]])
  services.set('compaction', { compactIfNeeded: () => null })
  const effects = []
  const deferred = []
  const tools = []
  const ctx = {
    get: (serviceName) => services.get(serviceName),
    provide: (serviceName, value) => services.set(serviceName, value),
    effect: (callback, label) => { effects.push({ callback, label }) },
    inject: (deps, callback) => { deferred.push({ deps: [...deps], callback }) },
  }
  apply(ctx, {})
  const service = services.get('contextCompression')
  assert.ok(service)
  assert.equal(service.policy.enabled, true)
  assert.equal(service.status().hostCompaction, true)
  assert.deepEqual(effects.map((entry) => entry.label), ['context-compression: phase'])
  assert.deepEqual(core.listPhases().map((phase) => phase.id), ['compression:auto', 'compression:hierarchy'])

  // tools service may appear after the row; the deferred inject callback sees it.
  services.set('tools', { register: (tool) => { tools.push(tool) } })
  assert.equal(tools.length, 0)
  assert.deepEqual(deferred.map((entry) => entry.deps), [['tools']])
  deferred[0].callback({ get: (serviceName) => services.get(serviceName), provide: (serviceName, value) => services.set(serviceName, value) })
  assert.deepEqual(tools.map((tool) => tool.name), ['context_compress_now', 'context_restore'])

  // The effect callback returns the disposer; running it releases the row's phases.
  const dispose = effects[0].callback()
  assert.equal(typeof dispose, 'function')
  dispose()
  assert.deepEqual(core.listPhases(), [])
})
