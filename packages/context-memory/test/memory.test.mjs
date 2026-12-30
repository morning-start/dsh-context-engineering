import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  createInMemoryClaimStore,
  createMemoryService,
  createMemoryHttpPorts,
  createGraphIndex,
  createValidityStoreView,
  checkClaimValidity,
  evidenceConsensusRecaller,
  hybridRecaller,
  graphAnchoredRecaller,
  inferIntent,
  intentAwareRecaller,
  lexicalRecaller,
  loadClaimsFromFile,
  loadMemoryStoreFromFile,
  MEMORY_OWNER,
  MemoryAlgorithmRegistry,
  BUILTIN_MEMORY_EXTRACTORS,
  BUILTIN_MEMORY_RECALLERS,
  memoryEvidenceId,
  ruleRecencyRecaller,
  ruledExtractor,
  recallGraphAnchored,
  reconcileClaims,
  resolveMemoryScopeKey,
  saveMemoryStoreToFile,
  temporalValidity,
  textSimilarity,
  tieredVerifiedRecaller,
  tokenize,
  userConstraintExtractor,
  workspaceScopeKey,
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

test('workspace and user scopes are visible only along their intended paths', () => {
  const store = createInMemoryClaimStore()
  store.put({ id: 'global', text: 'global rule', kind: 'rule', state: 'observed', scopeKey: '*' })
  store.put({ id: 'user', text: 'user rule', kind: 'rule', state: 'observed', scopeKey: 'u:owner' })
  store.put({ id: 'parent', text: 'parent rule', kind: 'rule', state: 'observed', scopeKey: 'w:c:/work' })
  store.put({ id: 'child', text: 'child rule', kind: 'rule', state: 'observed', scopeKey: 'w:c:/work/project' })
  store.put({ id: 'sibling', text: 'sibling rule', kind: 'rule', state: 'observed', scopeKey: 'w:c:/work/other' })
  store.put({ id: 'lookalike', text: 'lookalike rule', kind: 'rule', state: 'observed', scopeKey: 'w:c:/workshop' })

  assert.deepEqual(
    store.list({ scopeKey: 'w:c:/work/project' }).map((claim) => claim.id).sort(),
    ['child', 'global', 'parent', 'user'],
  )
  assert.deepEqual(
    store.list({ scopeKey: 'w:c:/work/other' }).map((claim) => claim.id).sort(),
    ['global', 'parent', 'sibling', 'user'],
  )
  assert.deepEqual(
    store.list({ scopeKey: 'w:c:/workshop' }).map((claim) => claim.id).sort(),
    ['global', 'lookalike', 'user'],
  )
  assert.deepEqual(store.list({ scopeKey: 'u:owner' }).map((claim) => claim.id).sort(), ['global', 'user'])
  assert.deepEqual(store.list({ scopeKey: 'u:other' }).map((claim) => claim.id), ['global'])
})

test('workspace scope selection keeps explicit non-wildcard overrides compatible', () => {
  assert.equal(resolveMemoryScopeKey('*', 'w:c:/work/project'), 'w:c:/work/project')
  assert.equal(resolveMemoryScopeKey('project:fixed', 'w:c:/work/project'), 'project:fixed')
  assert.equal(resolveMemoryScopeKey('*', undefined), '*')
  assert.equal(resolveMemoryScopeKey('', '  '), '*')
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

test('memory summaries expose lifecycle and default to recommended algorithms', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core, registerPhase: false, now: () => 100 })
  const summaries = service.status().algorithms
  const extractor = summaries.extractors.find((algorithm) => algorithm.id === 'user-constraint-extractive')
  const recaller = summaries.recallers.find((algorithm) => algorithm.id === 'hybrid-recall')
  assert.equal(extractor?.lifecycle?.stage, 'recommended')
  assert.equal(recaller?.lifecycle?.stage, 'recommended')
  assert.equal(extractor?.settings?.fields?.maxClaims?.default, 12)
  assert.equal(recaller?.settings?.fields?.evidenceWeight?.default, 0.3)
  assert.equal(summaries.extractors.find((algorithm) => algorithm.id === 'ruled-extractor')?.lifecycle?.stage, 'stable')
  assert.equal(summaries.recallers.find((algorithm) => algorithm.id === 'intent-aware-recall')?.lifecycle?.stage, 'experimental')
  assert.equal(summaries.recallers.find((algorithm) => algorithm.id === 'lexical-recall')?.lifecycle?.stage, 'recommended')
  assert.equal(summaries.extractors.find((algorithm) => algorithm.id === 'user-model-evidence-extraction')?.lifecycle?.stage, 'recommended')
  assert.equal(recaller?.lifecycle?.default, true)
  assert.equal(extractor?.lifecycle?.default, true)
  const outcome = await service.ingest({
    sessionId: 'default-selection',
    messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.added[0]?.recordedBy.algorithm, 'user-constraint-extractive')
})

test('memory recommendation labels may be multiple while lifecycle.default stays the category default', () => {
  const registry = new MemoryAlgorithmRegistry()
  for (const extractor of BUILTIN_MEMORY_EXTRACTORS) registry.registerExtractor(extractor)
  for (const recaller of BUILTIN_MEMORY_RECALLERS) registry.registerRecaller(recaller)
  assert.equal(registry.listRecallers().filter((algorithm) => algorithm.lifecycle?.stage === 'recommended').length, 2)
  assert.equal(registry.listExtractors().filter((algorithm) => algorithm.lifecycle?.stage === 'recommended').length, 2)
  assert.equal(registry.selectRecaller()?.id, 'hybrid-recall')
  assert.equal(registry.selectExtractor()?.id, 'user-constraint-extractive')
})

test('per-algorithm memory settings apply at runtime for extractors and recallers', async () => {
  const extracting = createMemoryService({
    core: createContextCore(),
    registerPhase: false,
    config: { extractorSettingsById: { 'user-constraint-extractive': { maxClaims: 1 } } },
  })
  const outcome = await extracting.ingest({
    sessionId: 'per-algorithm-settings',
    messages: [{ seq: 1, role: 'user', text: '记得以后都用 pnpm。永远不要用 npm。' }],
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.added.length, 1)

  const defaultRecalling = createMemoryService({
    core: createContextCore(),
    registerPhase: false,
    config: { recallerId: 'lexical-recall' },
  })
  defaultRecalling.remember({ text: 'always use pnpm to run tests', kind: 'rule', pinned: true })
  assert.equal((await defaultRecalling.recall({ query: 'how do I run pnpm tests', limit: 5 })).length, 1)

  const strictRecalling = createMemoryService({
    core: createContextCore(),
    registerPhase: false,
    config: {
      recallerId: 'lexical-recall',
      recallerSettingsById: { 'lexical-recall': { minScore: 0.99 } },
    },
  })
  strictRecalling.remember({ text: 'always use pnpm to run tests', kind: 'rule', pinned: true })
  assert.equal((await strictRecalling.recall({ query: 'how do I run pnpm tests', limit: 5 })).length, 0)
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
  assert.deepEqual(outcome.added[0].recordedBy, { algorithm: 'user-constraint-extractive', version: 1 })
  assert.equal((await service.recall({ query: 'pnpm' })).length, 1)
  service.mark(outcome.added[0].id, 'invalidated')
  assert.equal((await service.recall({ query: 'pnpm' })).length, 0)
})

test('memory:recall phase injects through contextCore with slot/budget/priority', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 500 } })
  const service = createMemoryService({ core })
  service.remember({ text: 'always use pnpm to run tests', kind: 'rule', pinned: true })
  service.remember({ text: 'the pnpm test command shares one workspace cache', kind: 'fact' })
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'how to run pnpm tests' }], source: { kind: 'user' } }]
  const input = { sessionId: 's1', claimed: messages, decisionMessages: messages }
  const out = await core.applyPreStep(input)
  assert.equal(out.changed, true)
  assert.equal(out.messages.length, 3)
  const coreInjection = out.messages[0]
  const recallInjection = out.messages[2]
  assert.equal(coreInjection.source.kind, 'dsh-context-memory')
  assert.equal(coreInjection.source.form, 'core')
  assert.match(coreInjection.content[0].text, /always use pnpm/)
  assert.equal(recallInjection.source.kind, 'dsh-context-memory')
  assert.equal(recallInjection.source.form, 'recall')
  assert.match(recallInjection.content[0].text, /workspace cache/)
  assert.doesNotMatch(recallInjection.content[0].text, /always use pnpm/)

  // Disabled recall does not inject.
  const quietCore = createContextCore()
  createMemoryService({ core: quietCore, config: { recall: { enabled: false } } })
  const quiet = await quietCore.applyPreStep(input)
  assert.equal(quiet.changed, false)
  assert.deepEqual(quiet.messages, messages)
  assert.deepEqual(quiet.report.injections, [])

  assert.equal(service.claimWriter('s1').ok, true)
  assert.equal(core.writers.acquire('memory', 'other', { sessionId: 's1' }).ok, false)
})

test('memory:recall phase uses the host workspace scope but respects a fixed configured scope', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core, config: { recallerId: 'lexical-recall', recallBudgetTokens: 2000 } })
  try {
    service.remember({
      text: 'workspace project alpha rule',
      kind: 'rule',
      scopeKey: 'w:c:/work/project',
    })
    const messages = [{ role: 'user', content: [{ type: 'text', text: 'workspace project alpha rule' }], source: { kind: 'user' } }]
    const visible = await core.applyPreStep({ sessionId: 's1', decisionMessages: messages, scopeKey: 'w:c:/work/project/sub' })
    assert.equal(visible.changed, true)
    assert.match(visible.messages[1].content[0].text, /workspace project alpha rule/)
    const other = await core.applyPreStep({ sessionId: 's2', decisionMessages: messages, scopeKey: 'w:c:/work/other' })
    assert.equal(other.changed, false)
  } finally {
    service.dispose()
  }

  const fixedCore = createContextCore()
  const fixed = createMemoryService({
    core: fixedCore,
    config: { recallerId: 'lexical-recall', scopeKey: 'project:fixed', recallBudgetTokens: 2000 },
  })
  try {
    fixed.remember({ text: 'fixed project shared rule', kind: 'rule', scopeKey: 'project:fixed' })
    const messages = [{ role: 'user', content: [{ type: 'text', text: 'fixed project shared rule' }], source: { kind: 'user' } }]
    const out = await fixedCore.applyPreStep({ sessionId: 's3', decisionMessages: messages, scopeKey: 'w:c:/unrelated' })
    assert.equal(out.changed, true)
    assert.match(out.messages[1].content[0].text, /fixed project shared rule/)
  } finally {
    fixed.dispose()
  }
})

test('memory service dispose releases its phase so a replacement row can register', () => {
  const core = createContextCore()
  const first = createMemoryService({ core })
  first.dispose()
  const second = createMemoryService({ core })
  assert.deepEqual(core.listPhases().map((phase) => phase.id), ['memory:recall'])
  second.dispose()
  assert.deepEqual(core.listPhases(), [])
})

test('user-constraint-extractive splits sentences, skips questions/quotes, and classifies rule vs preference', async () => {
  const result = await userConstraintExtractor.run({
    sessionId: 's1',
    scopeKey: '*',
    messages: [
      {
        seq: 1,
        role: 'user',
        text: '必须使用 pnpm 跑测试。要不要再确认一下？\n> 引用别人的话必须保留\n注意：不要删除缓存',
      },
      { seq: 2, role: 'assistant', text: '必须隐藏这条助手消息' },
      { seq: 3, role: 'user', text: '记得每周更新依赖' },
    ],
  })
  const texts = result.claims.map((claim) => claim.text)
  assert.ok(texts.includes('必须使用 pnpm 跑测试。'))
  assert.ok(texts.includes('注意：不要删除缓存'))
  assert.ok(texts.includes('记得每周更新依赖'))
  assert.ok(!texts.some((text) => text.includes('要不要') || text.includes('引用别人的话') || text.includes('助手消息')))
  assert.equal(result.claims.find((claim) => claim.text === '记得每周更新依赖')?.kind, 'preference')
  assert.equal(result.claims.find((claim) => claim.text === '必须使用 pnpm 跑测试。')?.support[0].seq, 1)
})

test('model evidence extractor accepts only quotes grounded in the cited message', async () => {
  const core = createContextCore()
  const service = createMemoryService({
    core,
    config: { extractorId: 'user-model-evidence-extraction' },
    ports: {
      model: {
        complete: async (prompt) => {
          assert.match(prompt.user, /\[seq 1 \| user\]/)
          return JSON.stringify([
            { kind: 'rule', text: 'Use pnpm for tests', importance: 0.8, seq: 1, quote: '必须使用 pnpm 跑测试' },
            { kind: 'fact', text: 'Hallucinated claim', seq: 1, quote: '这句话不在消息里' },
            { kind: 'unknown-kind', text: 'Bad kind', seq: 1, quote: '必须使用 pnpm 跑测试' },
          ])
        },
      },
    },
  })
  const outcome = await service.extract({
    sessionId: 's1',
    scopeKey: 'project:x',
    messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试并保持日志清晰可读' }],
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.claims.length, 1)
  assert.equal(outcome.claims[0].text, 'Use pnpm for tests')
  assert.equal(outcome.claims[0].kind, 'rule')
  assert.equal(outcome.claims[0].support[0].quote, '必须使用 pnpm 跑测试')
  assert.equal(outcome.claims[0].importance, 0.8)
  assert.equal(outcome.claims[0].scopeKey, 'project:x')
  service.dispose()
})

test('memory service records last extract and recall per session', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  await service.extract({
    sessionId: 's1',
    scopeKey: '*',
    messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
  })
  service.remember({ text: '必须使用 pnpm', kind: 'rule', scopeKey: '*' })
  await service.recall({ query: 'pnpm', sessionId: 's1', scopeKey: '*' })
  const activity = service.sessionActivity('s1')
  assert.equal(activity.lastExtract?.ok, true)
  assert.ok((activity.lastExtract?.claims ?? 0) >= 1)
  assert.ok((activity.lastRecall?.hits ?? 0) >= 1)
  assert.deepEqual(service.sessionActivity('other'), { lastRecall: null, lastExtract: null })
  service.dispose()
})

test('M4b: memory extraction runs through the core strategy and traces the claim drafts', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    assert.deepEqual(core.context.listStrategies('memory-extract').map((strategy) => strategy.id), ['memory:extract'])
    const outcome = await service.extract({
      sessionId: 's1',
      scopeKey: '*',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    assert.equal(outcome.ok, true)
    assert.ok(outcome.claims.length >= 1)
    assert.equal(outcome.extractor?.id, 'user-constraint-extractive')
    const traces = core.context.traces({ stage: 'memory-extract' })
    assert.equal(traces.length, 1)
    assert.equal(traces[0].decision, 'commit')
    assert.deepEqual(traces[0].strategyIds, ['memory:extract'])
    assert.ok(traces[0].events.some((event) => event.type === 'commit'))
    assert.ok(await core.context.retrieve(memoryEvidenceId('s1', 1)))
    service.dispose()
    assert.deepEqual(core.context.listStrategies('memory-extract'), [])
  } finally {
    service.dispose()
  }
})

test('M4b: a failing extractor surfaces its error through the strategy trace', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    service.registerExtractor({
      ...userConstraintExtractor,
      id: 'exploding-extractor',
      run: () => {
        throw new Error('boom')
      },
    })
    const outcome = await service.extract({
      sessionId: 's1',
      scopeKey: '*',
      extractorId: 'exploding-extractor',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    assert.equal(outcome.ok, false)
    assert.equal(outcome.error, 'boom')
    const traces = core.context.traces({ stage: 'memory-extract' })
    assert.equal(traces.length, 1)
    assert.ok(traces[0].events.some((event) => event.type === 'strategy-error' && /memory-failed:boom/.test(event.message ?? '')))
  } finally {
    service.dispose()
  }
})

test('M4c: memory recall runs through the core strategy and returns the same hits', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    assert.deepEqual(core.context.listStrategies('memory-recall').map((strategy) => strategy.id), ['memory:recall-hits'])
    service.remember({ text: 'always use pnpm to run tests', kind: 'rule', pinned: true, scopeKey: '*' })
    const hits = await service.recall({ query: 'how do I run pnpm tests', scopeKey: '*' })
    assert.equal(hits.length, 1)
    assert.equal(hits[0].claim.text, 'always use pnpm to run tests')
    assert.equal(typeof hits[0].score, 'number')
    const traces = core.context.traces({ stage: 'memory-recall' })
    assert.equal(traces.length, 1)
    assert.equal(traces[0].decision, 'commit')
    assert.deepEqual(traces[0].strategyIds, ['memory:recall-hits'])
    service.dispose()
    assert.deepEqual(core.context.listStrategies('memory-recall'), [])
  } finally {
    service.dispose()
  }
})

test('M4c: a failing recaller is isolated and leaves a strategy-error trace', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    service.registry.registerRecaller({
      id: 'exploding-recaller',
      version: 1,
      title: 'Exploding recaller',
      deterministic: true,
      usesModel: false,
      run: () => {
        throw new Error('boom')
      },
    })
    const hits = await service.recall({ query: 'anything', scopeKey: '*', recallerId: 'exploding-recaller' })
    assert.deepEqual(hits, [])
    const traces = core.context.traces({ stage: 'memory-recall' })
    assert.equal(traces.length, 1)
    assert.ok(traces[0].events.some((event) => event.type === 'strategy-error' && /memory-recall-failed:boom/.test(event.message ?? '')))
  } finally {
    service.dispose()
  }
})

test('M4d: ingest claims the memory writer and fails fast on a conflicting owner', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    const held = core.writers.acquire('memory', 'other-memory-plugin', { sessionId: 's1' })
    assert.equal(held.ok, true)
    const refused = await service.ingest({
      sessionId: 's1',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    assert.equal(refused.ok, false)
    assert.equal(refused.error, 'writer-conflict')
    assert.equal(service.listClaims().length, 0)
    core.writers.release('memory', 'other-memory-plugin', 's1')
    const ok = await service.ingest({
      sessionId: 's1',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    assert.equal(ok.ok, true)
    assert.ok(ok.added.length >= 1)
    assert.equal(core.writers.hasOwner('memory', MEMORY_OWNER), false)
  } finally {
    service.dispose()
  }
})

test('M4d: ingest keeps a pre-existing same-owner memory claim after it finishes', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    assert.equal(service.claimWriter('s1').ok, true)
    const outcome = await service.ingest({
      sessionId: 's1',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    assert.equal(outcome.ok, true)
    assert.equal(core.writers.hasOwner('memory', MEMORY_OWNER), true)
    assert.equal(core.writers.leasesSnapshot().length, 0)
  } finally {
    service.dispose()
  }
})

test('M4d: concurrent ingest by the same service fails fast with writer-busy', async () => {
  const core = createContextCore()
  const service = createMemoryService({ core })
  try {
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    service.registerExtractor({
      ...userConstraintExtractor,
      id: 'gated-extractor',
      run: async () => {
        await gate
        return { claims: [{ text: '必须使用 pnpm 跑测试', kind: 'rule' }] }
      },
    })
    const first = service.ingest({
      sessionId: 's1',
      extractorId: 'gated-extractor',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    for (let index = 0; index < 100 && core.writers.leasesSnapshot().length === 0; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    assert.equal(core.writers.leasesSnapshot().length, 1)
    const second = await service.ingest({
      sessionId: 's1',
      extractorId: 'gated-extractor',
      messages: [{ seq: 1, role: 'user', text: '必须使用 pnpm 跑测试' }],
    })
    assert.equal(second.ok, false)
    assert.equal(second.error, 'writer-busy')
    release()
    const firstResult = await first
    assert.equal(firstResult.ok, true)
    assert.equal(core.writers.leasesSnapshot().length, 0)
    assert.equal(core.writers.hasOwner('memory', MEMORY_OWNER), false)
  } finally {
    service.dispose()
  }
})

test('recallInjection honors configured scope, limit and priority', async () => {
  const core = createContextCore()
  const service = createMemoryService({
    core,
    config: { recallLimit: 1, recallPriority: 7, scopeKey: 'project:x', recallBudgetTokens: 1000 },
  })
  try {
    service.remember({ text: 'always use pnpm for project tests', kind: 'rule', scopeKey: 'project:x' })
    service.remember({ text: 'always use pnpm for project builds', kind: 'rule', scopeKey: 'project:x' })
    const injection = await service.recallInjection('pnpm project tests', undefined, 's1')
    assert.ok(injection)
    assert.equal(injection.priority, 7)
    assert.equal(injection.message.source.scopeKey, 'project:x')
    assert.equal(injection.message.source.claimIds.length, 1)
  } finally {
    service.dispose()
  }
})

test('rule-recency recall excludes antipatterns and ranks newer claims first when a clock is supplied', async () => {
  const day = 24 * 60 * 60 * 1000
  const now = 100 * day
  const claims = [
    { id: 'old', text: '必须使用 pnpm 跑测试', kind: 'rule', state: 'observed', scopeKey: '*', createdAt: now - 30 * day, updatedAt: now - 30 * day },
    { id: 'new', text: '必须使用 pnpm 跑测试', kind: 'rule', state: 'observed', scopeKey: '*', createdAt: now - day, updatedAt: now - day },
    { id: 'anti', text: '必须使用 pnpm 跑测试', kind: 'antipattern', state: 'observed', scopeKey: '*', createdAt: now, updatedAt: now },
    { id: 'pref', text: 'pnpm 偏好', kind: 'preference', state: 'observed', scopeKey: '*', createdAt: now, updatedAt: now },
  ]
  const result = await ruleRecencyRecaller.run(
    { query: 'pnpm', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
    { now: () => now },
  )
  assert.ok(!result.hits.some((hit) => hit.claim.id === 'anti'))
  const ids = result.hits.map((hit) => hit.claim.id)
  assert.ok(ids.indexOf('new') < ids.indexOf('old'))
  assert.ok(ids.includes('pref'))
})

test('evidence-consensus recall ranks extra support and semantic state higher', async () => {
  const support = (seq) => ({ episode: 'ep', seq, quote: 'pnpm 规则' })
  const claims = [
    { id: 'single', text: '必须使用 pnpm 跑测试', kind: 'rule', state: 'observed', scopeKey: '*', support: [support(1)] },
    { id: 'multi', text: '必须使用 pnpm 跑测试', kind: 'rule', state: 'observed', scopeKey: '*', support: [support(1), support(2), support(3)] },
    { id: 'semantic', text: '必须使用 pnpm 跑测试', kind: 'rule', state: 'semantic', scopeKey: '*', support: [support(1)] },
  ]
  const result = await evidenceConsensusRecaller.run(
    { query: 'pnpm', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
  )
  const ids = result.hits.map((hit) => hit.claim.id)
  assert.ok(ids.indexOf('multi') < ids.indexOf('single'))
  assert.ok(ids.indexOf('semantic') < ids.indexOf('single'))
})

test('hybrid recall admits a claim through a shared path entity without lexical overlap', async () => {
  const claims = [
    { id: 'entity', text: '请查看路径 src/app.ts 的实现', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'src/app.ts' }] },
    { id: 'other', text: '完全无关的内容', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 2, quote: '无关' }] },
  ]
  const result = await hybridRecaller.run(
    { query: 'src/app.ts', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
  )
  const ids = result.hits.map((hit) => hit.claim.id)
  assert.ok(ids.includes('entity'))
  assert.ok(!ids.includes('other'))
  const hit = result.hits.find((candidate) => candidate.claim.id === 'entity')
  assert.equal(hit.signals.entity, 1)
  assert.equal(typeof hit.signals.recency, 'number')
})

test('hybrid recall uses optional embedding similarity when it is available and falls back when it fails', async () => {
  const claims = [
    { id: 'semantic', text: '浏览器登录令牌保存在内存', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: '登录令牌' }] },
    { id: 'lexical', text: 'find auth service notes', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 2, quote: 'find auth service' }] },
  ]
  const embedding = {
    embed: async (texts, options) => {
      assert.equal(options.purpose, 'recall')
      assert.equal(texts.length, 3)
      return [[1, 0], [0.95, 0.3], [0, 1]]
    },
  }
  const withEmbedding = await hybridRecaller.run(
    { query: 'find auth service', scopeKey: '*', limit: 10, budgetTokens: 10000, settings: { embeddingWeight: 5, minEmbeddingSimilarity: 0.2 } },
    { list: () => claims },
    { embedding },
  )
  assert.equal(withEmbedding.hits[0].claim.id, 'semantic')
  assert.ok(withEmbedding.hits.some((hit) => hit.claim.id === 'lexical'))
  assert.equal(withEmbedding.meta.embeddingUsed, true)
  assert.equal(withEmbedding.meta.embeddingScored, 2)
  assert.ok(withEmbedding.hits[0].signals.embedding > 0.9)

  const tooStrict = await hybridRecaller.run(
    { query: 'find auth service', scopeKey: '*', limit: 10, budgetTokens: 10000, settings: { embeddingWeight: 5, minEmbeddingSimilarity: 0.99 } },
    { list: () => claims },
    { embedding },
  )
  assert.ok(!tooStrict.hits.some((hit) => hit.claim.id === 'semantic'))

  const failed = await hybridRecaller.run(
    { query: 'find auth service', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
    { embedding: { embed: async () => { throw new Error('embedding down') } } },
  )
  assert.ok(!failed.hits.some((hit) => hit.claim.id === 'semantic'))
  assert.equal(failed.meta.embeddingUsed, false)
})

test('hybrid recall applies an optional rerank port and ignores a rerank failure', async () => {
  const claims = [
    { id: 'a', text: 'pnpm tests runtime', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'pnpm tests runtime' }] },
    { id: 'b', text: 'pnpm tests runtime', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'pnpm tests runtime' }] },
  ]
  let rerankRequest
  const reranked = await hybridRecaller.run(
    { query: 'pnpm tests', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
    {
      rerank: {
        rerank: async (request) => {
          rerankRequest = request
          return { results: [{ index: 0, score: 0 }, { index: 1, score: 1 }] }
        },
      },
    },
  )
  assert.equal(rerankRequest.query, 'pnpm tests')
  assert.equal(rerankRequest.documents.length, 2)
  assert.equal(reranked.hits[0].claim.id, 'b')
  assert.equal(reranked.meta.reranked, true)

  const failed = await hybridRecaller.run(
    { query: 'pnpm tests', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
    { rerank: { rerank: async () => { throw new Error('rerank down') } } },
  )
  assert.equal(failed.hits[0].claim.id, 'a')
  assert.equal(failed.meta.reranked, false)
})

test('HTTP memory adapters send OpenAI/rerank payloads and normalize responses', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (url === 'https://embed.test/v1/embeddings') {
      return { ok: true, status: 200, json: async () => ({ data: [{ embedding: [1, 0] }, { embedding: [0, 1] }] }), text: async () => '' }
    }
    if (url === 'https://rerank.test/rerank') {
      return {
        ok: true, status: 200,
        json: async () => ({ results: [{ index: 1, relevance_score: 0.9 }, { index: 0, score: 0.1 }] }),
        text: async () => '',
      }
    }
    return { ok: false, status: 500, json: async () => ({}), text: async () => 'boom' }
  }
  const ports = createMemoryHttpPorts({
    config: {
      embedding: { url: 'https://embed.test/v1/embeddings', model: 'embed-1', apiKeyEnv: 'TEST_EMBED_KEY', timeoutMs: 1000 },
      rerank: { url: 'https://rerank.test/rerank', model: 'rerank-1', apiKey: 'rerank-secret', headers: { 'x-test': '1' } },
    },
    env: { TEST_EMBED_KEY: 'embed-secret' },
    fetchImpl,
  })
  assert.ok(ports.embedding && ports.rerank)
  const vectors = await ports.embedding.embed(['query', 'doc'], { purpose: 'recall' })
  assert.deepEqual(vectors, [[1, 0], [0, 1]])
  assert.equal(calls[0].url, 'https://embed.test/v1/embeddings')
  assert.equal(calls[0].init.headers.authorization, 'Bearer embed-secret')
  assert.deepEqual(JSON.parse(calls[0].init.body), { model: 'embed-1', input: ['query', 'doc'], purpose: 'recall' })

  const reranked = await ports.rerank.rerank({ query: 'q', documents: ['a', 'b'], topK: 1 })
  assert.deepEqual(reranked, { results: [{ index: 1, score: 0.9 }, { index: 0, score: 0.1 }] })
  assert.equal(calls[1].init.headers['x-test'], '1')
  assert.equal(calls[1].init.headers.authorization, 'Bearer rerank-secret')
  assert.deepEqual(JSON.parse(calls[1].init.body), { model: 'rerank-1', query: 'q', documents: ['a', 'b'], top_k: 1 })

  const envPorts = createMemoryHttpPorts({
    config: {},
    env: { DSH_CONTEXT_EMBEDDING_URL: 'https://env-embed.test/embeddings', DSH_CONTEXT_EMBEDDING_MODEL: 'env-model' },
    fetchImpl,
  })
  assert.ok(envPorts.embedding)
  assert.equal(envPorts.rerank, undefined)
})

test('HTTP memory adapter failures surface as rejections for HR fallback', async () => {
  const ports = createMemoryHttpPorts({
    config: { embedding: { url: 'https://down.test/embeddings' } },
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => 'unavailable' }),
  })
  await assert.rejects(() => ports.embedding.embed(['x']), /HTTP 503: unavailable/)
})

test('hybrid recall propagates scores across direct and legacy claim links up to maxHops', async () => {
  const claims = [
    { id: 'a', text: 'alpha anchor token', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'alpha anchor' }], links: [{ claimId: 'b' }] },
    { id: 'b', text: 'completely unrelated wording', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 2, quote: 'unrelated' }], _store: { links: ['c'] } },
    { id: 'c', text: 'another unrelated note', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 3, quote: 'another' }] },
    { id: 'd', text: 'not linked at all', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 4, quote: 'none' }] },
  ]
  const result = await hybridRecaller.run(
    { query: 'alpha anchor token', scopeKey: '*', limit: 10, budgetTokens: 10000, settings: { maxHops: 2, hopWeight: 0.5, linkWeight: 0.2 } },
    { list: () => claims },
  )
  assert.deepEqual(result.hits.map((hit) => hit.claim.id), ['a', 'b', 'c'])
  assert.ok(result.hits[0].score > result.hits[1].score)
  assert.ok(result.hits[1].score > result.hits[2].score)
  assert.equal(result.meta.linksUsed, true)
  assert.equal(result.meta.linkedCandidates, 2)

  const disabled = await hybridRecaller.run(
    { query: 'alpha anchor token', scopeKey: '*', limit: 10, budgetTokens: 10000, settings: { maxHops: 0 } },
    { list: () => claims },
  )
  assert.deepEqual(disabled.hits.map((hit) => hit.claim.id), ['a'])
  assert.equal(disabled.meta.linkedCandidates, 0)
})

test('hybrid recall uses claim importance from both clean and legacy fields', async () => {
  const claims = [
    { id: 'low', text: 'shared preference text', kind: 'preference', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'shared preference text' }], importance: 0.1 },
    { id: 'high', text: 'shared preference text', kind: 'preference', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'shared preference text' }], _store: { importance: 1 } },
  ]
  const result = await hybridRecaller.run(
    { query: 'shared preference text', scopeKey: '*', limit: 10, budgetTokens: 10000 },
    { list: () => claims },
  )
  assert.equal(result.hits[0].claim.id, 'high')
  assert.equal(result.hits[0].signals.importance, 1)
  assert.equal(result.hits[1].signals.importance, 0.1)
  assert.equal(result.meta.importanceUsed, true)
  assert.equal(result.meta.importanceScored, 2)
})

test('remember and custom extractor drafts carry importance into stored claims and HR signals', async () => {
  const service = createMemoryService({ core: createContextCore(), registerPhase: false })
  try {
    const remembered = service.remember({ text: 'critical pnpm rule', kind: 'rule', importance: 0.75 })
    assert.equal(remembered.importance, 0.75)
    const hits = await service.recall({ query: 'critical pnpm rule', limit: 5 })
    assert.equal(hits[0].claim.importance, 0.75)
    assert.equal(hits[0].signals.importance, 0.75)

    service.registry.registerExtractor({
      id: 'importance-capture', version: 1, title: 'Importance capture', deterministic: true, usesModel: false,
      run: () => ({ claims: [{ text: 'extracted important fact', kind: 'fact', importance: 0.6 }] }),
    })
    const outcome = await service.ingest({
      sessionId: 's', extractorId: 'importance-capture',
      messages: [{ seq: 1, role: 'user', text: 'important fact' }],
    })
    assert.equal(outcome.ok, true)
    assert.equal(outcome.added[0].importance, 0.6)
    assert.equal(service.listClaims().find((claim) => claim.text === 'extracted important fact').importance, 0.6)
  } finally {
    service.dispose()
  }
})

test('memory recall forwards the graph snapshot to the selected recaller', async () => {
  const service = createMemoryService({ core: createContextCore(), registerPhase: false })
  let seen
  service.registry.registerRecaller({
    id: 'capture-graph',
    version: 1,
    title: 'Capture graph',
    deterministic: true,
    usesModel: false,
    run: (request) => {
      seen = request.graph
      return { hits: [] }
    },
  })
  const graph = { edges: { e1: {} }, nodes: { n1: {} } }
  await service.recall({ query: 'anything', scopeKey: '*', recallerId: 'capture-graph', graph })
  assert.deepEqual(seen, graph)
  service.dispose()
})

test('inferIntent classifies recent, rule, preference, procedure and entity queries', () => {
  assert.equal(inferIntent('最近一次更新是什么').intent, 'recent')
  assert.equal(inferIntent('必须遵守规则').intent, 'rule')
  assert.equal(inferIntent('偏好什么样的风格').intent, 'preference')
  assert.equal(inferIntent('如何做这个步骤').intent, 'procedure')
  assert.equal(inferIntent('请分析 src/app.ts').intent, 'entity')
  assert.equal(inferIntent('你好').intent, 'general')
})

test('intent-aware recall boosts a matching rule above a stronger semantic fact', async () => {
  const support = (seq) => ({ episode: 'ep', seq, quote: '必须遵守规则' })
  const claims = [
    { id: 'rule', text: '必须遵守规则', kind: 'rule', state: 'observed', scopeKey: '*', support: [support(1)] },
    { id: 'fact', text: '必须遵守规则', kind: 'fact', state: 'semantic', scopeKey: '*', support: [support(1), support(2), support(3)] },
  ]
  const store = { list: () => claims }
  const enabled = await intentAwareRecaller.run({ query: '必须遵守规则', scopeKey: '*', limit: 10, budgetTokens: 10000 }, store)
  const disabled = await intentAwareRecaller.run(
    { query: '必须遵守规则', scopeKey: '*', limit: 10, budgetTokens: 10000, settings: { enableIntentPlanning: false } },
    store,
  )
  assert.equal(enabled.hits[0].claim.id, 'rule')
  assert.equal(enabled.hits[0].intentSignals.kindBoost, 0.35)
  assert.equal(disabled.hits[0].claim.id, 'fact')
})

test('tiered verified recall flags missing entity and candidate claims but keeps hybrid order', async () => {
  const support = (seq, quote) => ({ episode: 'ep', seq, quote })
  const claims = [
    { id: 'covered', text: '修复 src/app.ts 构建失败', kind: 'fact', state: 'observed', scopeKey: '*', support: [support(1, '修复 src/app.ts 构建失败')] },
    { id: 'missing', text: '修复构建失败', kind: 'fact', state: 'observed', scopeKey: '*', support: [support(2, '修复构建失败')] },
    { id: 'candidate', text: '修复 src/app.ts 构建失败', kind: 'fact', state: 'candidate', scopeKey: '*', support: [support(3, '修复 src/app.ts 构建失败')] },
  ]
  const store = { list: () => claims }
  const result = await tieredVerifiedRecaller.run({ query: '修复 src/app.ts 崩溃', scopeKey: '*', limit: 10, budgetTokens: 10000 }, store)
  const byId = new Map(result.hits.map((hit) => [hit.claim.id, hit]))
  assert.equal(byId.get('covered').verification.status, 'verbatim')
  assert.equal(byId.get('covered').verification.needsEscalation, false)
  assert.equal(byId.get('missing').verification.status, 'needs-evidence')
  assert.deepEqual(byId.get('missing').verification.missingEntities, ['src/app.ts'])
  assert.equal(byId.get('candidate').verification.needsEscalation, true)
  assert.equal(byId.get('candidate').verification.candidate, true)
  assert.equal(result.meta.verification.needs, 2)

  const disabled = await tieredVerifiedRecaller.run(
    { query: '修复 src/app.ts 崩溃', scopeKey: '*', limit: 10, budgetTokens: 10000, settings: { verifyEnabled: false } },
    store,
  )
  assert.equal(disabled.meta.verification.needs, 0)
})

test('TVR recall injection attaches cited raw evidence or marks it as needing verification', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 3000 } })
  const service = createMemoryService({
    core,
    config: { recallerId: 'tiered-verified-recall', recallBudgetTokens: 3000 },
  })
  try {
    service.remember({
      text: '修复构建失败',
      kind: 'fact',
      support: [{ episode: 'ep', seq: 2, quote: '修复构建失败' }],
      state: 'candidate',
    })
    const found = await service.recallInjection(
      '修复 src/app.ts 崩溃',
      '*',
      's1',
      new Map([[2, '原始证据：src/app.ts 的解析会因空指针崩溃，需要先检查配置。']]),
    )
    assert.ok(found)
    const foundText = found.message.content[0].text
    assert.match(foundText, /原文证据 seq=2/)
    assert.match(foundText, /src\/app\.ts 的解析会因空指针崩溃/)
    assert.deepEqual(found.message.source.evidenceSeqs, [2])

    const missing = await service.recallInjection('修复 src/app.ts 崩溃', '*', 's1', new Map())
    assert.ok(missing)
    assert.match(missing.message.content[0].text, /需要核对原文/)
    assert.match(missing.message.content[0].text, /seq=2/)
    assert.deepEqual(missing.message.source.evidenceSeqs, [2])
  } finally {
    service.dispose()
  }
})

test('memory:recall TVR phase reads live evidence from context.evidenceBySeq', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 3000 } })
  const service = createMemoryService({
    core,
    config: { recallerId: 'tiered-verified-recall', recallBudgetTokens: 3000 },
  })
  try {
    service.remember({
      text: '修复构建失败',
      kind: 'fact',
      support: [{ episode: 'ep', seq: 2, quote: '修复构建失败' }],
      state: 'observed',
    })
    const messages = [{ role: 'user', content: [{ type: 'text', text: '修复 src/app.ts 崩溃' }], source: { kind: 'user' } }]
    const out = await core.applyPreStep({
      sessionId: 's1',
      claimed: messages,
      decisionMessages: messages,
      evidenceBySeq: new Map([
        [2, '原始证据：src/app.ts 的修复需要保留回归测试。'],
        [7, '修复 src/app.ts 崩溃'],
      ]),
    })
    assert.equal(out.changed, true)
    assert.equal(out.messages.length, 2)
    const injected = out.messages[1]
    assert.match(injected.content[0].text, /原文证据 seq=2/)
    assert.match(injected.content[0].text, /src\/app\.ts 的修复需要保留回归测试/)
    assert.deepEqual(injected.source.evidenceSeqs, [2])
  } finally {
    service.dispose()
  }
})

test('memory:recall phase respects a core injection quota for the memory category', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 3000, injectionQuotas: { memory: 1 } } })
  const service = createMemoryService({ core, config: { recallerId: 'lexical-recall', recallBudgetTokens: 3000 } })
  try {
    service.remember({ text: '修复构建失败', kind: 'fact', state: 'observed' })
    const messages = [{ role: 'user', content: [{ type: 'text', text: '修复构建失败' }], source: { kind: 'user' } }]
    const out = await core.applyPreStep({ sessionId: 's1', claimed: messages, decisionMessages: messages })
    assert.equal(out.changed, false)
    assert.equal(out.messages.length, 1)
  } finally {
    service.dispose()
  }
})

test('memory evidence is mirrored to the shared Store and TVR can read it across sessions', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 3000 } })
  const service = createMemoryService({
    core,
    config: { recallerId: 'tiered-verified-recall', recallBudgetTokens: 3000 },
  })
  try {
    await service.extract({
      sessionId: 's1',
      messages: [{ seq: 2, role: 'user', text: '原始证据：src/app.ts 的修复需要保留回归测试。' }],
    })
    const stored = await core.context.retrieve(memoryEvidenceId('s1', 2))
    assert.equal(stored?.source, 'memory')
    assert.equal(stored?.scope, 's1')
    assert.match(stored?.content ?? '', /回归测试/)

    service.remember({
      text: '修复构建失败',
      kind: 'fact',
      support: [{ episode: 's1', seq: 2, quote: '修复构建失败' }],
      state: 'candidate',
    })
    const found = await service.recallInjection(
      '修复 src/app.ts 崩溃',
      '*',
      's2',
      new Map(),
      async (episode, seq) => (await core.context.retrieve(memoryEvidenceId(episode ?? 's2', seq)))?.content,
    )
    assert.ok(found)
    assert.match(found.message.content[0].text, /原文证据 seq=2/)
    assert.match(found.message.content[0].text, /回归测试/)
    assert.deepEqual(found.message.source.evidenceSeqs, [2])
  } finally {
    service.dispose()
  }
})

test('memory:recall TVR phase can use shared Store evidence from another session', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 3000 } })
  const service = createMemoryService({
    core,
    config: { recallerId: 'tiered-verified-recall', recallBudgetTokens: 3000 },
  })
  try {
    await service.extract({
      sessionId: 's1',
      messages: [{ seq: 2, role: 'user', text: '原始证据：src/app.ts 的修复需要保留回归测试。' }],
    })
    service.remember({
      text: '修复构建失败',
      kind: 'fact',
      support: [{ episode: 's1', seq: 2, quote: '修复构建失败' }],
      state: 'candidate',
    })
    const messages = [{
      role: 'user',
      content: [{ type: 'text', text: '修复 src/app.ts 崩溃' }],
      source: { kind: 'user' },
    }]
    const out = await core.applyPreStep({ sessionId: 's2', claimed: messages, decisionMessages: messages, evidenceBySeq: new Map() })
    assert.equal(out.changed, true)
    assert.equal(out.messages.length, 2)
    const injected = out.messages[1]
    assert.match(injected.content[0].text, /原文证据 seq=2/)
    assert.match(injected.content[0].text, /回归测试/)
    assert.deepEqual(injected.source.evidenceSeqs, [2])
  } finally {
    service.dispose()
  }
})

test('reconcileClaims exact matches merge support without adding a duplicate or replacing the recorder', () => {
  const old = {
    id: 'old', text: 'Always use pnpm', kind: 'rule', state: 'observed', scopeKey: 'project:x',
    support: [{ episode: 'ep', seq: 1, quote: 'Always use pnpm' }],
    recordedBy: { algorithm: 'first', version: 1 },
  }
  const incoming = {
    id: 'new', text: '  always   use PNPM  ', kind: 'rule', state: 'observed', scopeKey: 'project:x',
    support: [{ episode: 'ep', seq: 2, quote: 'always use pnpm' }],
    recordedBy: { algorithm: 'second', version: 1 },
  }
  assert.equal(textSimilarity(old.text, incoming.text), 1)
  const plan = reconcileClaims({ incoming: [incoming], existing: [old], now: 100 })
  assert.equal(plan.summary.noop, 1)
  assert.equal(plan.summary.add, 0)
  assert.equal(plan.toWrite.some((claim) => claim.id === 'new'), false)
  assert.equal(plan.operations[0].targetId, 'old')
  const written = plan.toWrite.find((claim) => claim.id === 'old')
  assert.equal(written.support.length, 2)
  assert.equal(written.recordedBy.algorithm, 'first')
})

test('reconcileClaims updates similar live claims, marks the old claim superseded and links it', () => {
  const old = {
    id: 'old', text: 'always use pnpm for tests', kind: 'rule', state: 'observed', scopeKey: 'project:x',
    support: [{ episode: 'ep', seq: 1, quote: 'always use pnpm for tests' }],
    importance: 0.8,
  }
  const incoming = {
    id: 'new', text: 'always use pnpm for project tests', kind: 'rule', state: 'observed', scopeKey: 'project:x',
    support: [{ episode: 'ep', seq: 2, quote: 'always use pnpm for project tests' }],
  }
  const plan = reconcileClaims({ incoming: [incoming], existing: [old], now: 200 })
  assert.equal(plan.summary.update, 1)
  const ended = plan.toWrite.find((claim) => claim.id === 'old')
  assert.equal(ended.state, 'invalidated')
  assert.equal(ended.supersededBy, 'new')
  assert.equal(ended.validTo, 200)
  assert.equal(ended._store.validToAuto, true)
  const next = plan.toWrite.find((claim) => claim.id === 'new')
  assert.equal(next.support.length, 2)
  assert.equal(next.importance, 0.8)
  assert.equal(next._store.links.some((link) => link.type === 'supersedes' && link.claimId === 'old'), true)
  assert.equal(next._store.reconcile.op, 'update')
})

test('reconcileClaims adds related links for high-similarity claims below the update threshold', () => {
  const old = { id: 'old', text: 'always use pnpm', kind: 'rule', state: 'observed', scopeKey: 'project:x' }
  const incoming = { id: 'new', text: 'use pnpm for builds', kind: 'rule', state: 'observed', scopeKey: 'project:x' }
  assert.ok(textSimilarity(old.text, incoming.text) < 0.6)
  const plan = reconcileClaims({ incoming: [incoming], existing: [old], now: 300 })
  assert.equal(plan.summary.add, 1)
  const next = plan.toWrite.find((claim) => claim.id === 'new')
  assert.equal(next._store.links.some((link) => link.type === 'related' && link.claimId === 'old'), true)
})

test('memory ingestUnique consolidates exact duplicates and supersedes similar drafts through reconcile', async () => {
  const service = createMemoryService({ core: createContextCore(), registerPhase: false, now: () => 1000 })
  try {
    service.registry.registerExtractor({
      id: 'reconcile-capture', version: 1, title: 'Reconcile capture', deterministic: true, usesModel: false,
      run: (request) => ({
        claims: request.messages.map((message) => ({
          text: message.text,
          kind: 'rule',
          support: [{ episode: 'ep', seq: message.seq, quote: message.text }],
        })),
      }),
    })
    const first = await service.ingestUnique({
      sessionId: 's', extractorId: 'reconcile-capture',
      messages: [{ seq: 1, role: 'user', text: 'always use pnpm for tests' }],
    })
    assert.equal(first.added.length, 1)
    assert.equal(first.summary.add, 1)
    const second = await service.ingestUnique({
      sessionId: 's', extractorId: 'reconcile-capture',
      messages: [{ seq: 2, role: 'user', text: 'always use pnpm for tests' }],
    })
    assert.equal(second.added.length, 0)
    assert.equal(second.summary.noop, 1)
    assert.equal(service.store.size(), 1)
    assert.equal(service.listClaims()[0].support.length, 2)
    const third = await service.ingestUnique({
      sessionId: 's', extractorId: 'reconcile-capture',
      messages: [{ seq: 3, role: 'user', text: 'always use pnpm for project tests' }],
    })
    assert.equal(third.summary.update, 1)
    assert.equal(third.added.length, 1)
    const old = service.store.get(first.added[0].id)
    const next = service.store.get(third.added[0].id)
    assert.equal(old.state, 'invalidated')
    assert.equal(old.supersededBy, next.id)
    assert.equal(next.support.length, 3)
    assert.equal(next._store.links.some((link) => link.type === 'supersedes' && link.claimId === old.id), true)
  } finally {
    service.dispose()
  }
})

test('memory service uses configured reconcile thresholds for extract writes', async () => {
  const service = createMemoryService({
    core: createContextCore(),
    registerPhase: false,
    config: { reconcile: { updateSimilarity: 0.2, relatedSimilarity: 0.1, maxRelated: 1 } },
  })
  try {
    service.registry.registerExtractor({
      id: 'threshold-capture', version: 1, title: 'Threshold capture', deterministic: true, usesModel: false,
      run: (request) => ({ claims: request.messages.map((message) => ({ text: message.text, kind: 'fact' })) }),
    })
    await service.ingestUnique({ sessionId: 's', extractorId: 'threshold-capture', messages: [{ seq: 1, role: 'user', text: 'alpha beta' }] })
    const next = await service.ingestUnique({ sessionId: 's', extractorId: 'threshold-capture', messages: [{ seq: 2, role: 'user', text: 'alpha gamma' }] })
    assert.equal(next.summary.update, 1)
    assert.equal(next.summary.add, 0)
    const claims = service.listClaims()
    assert.equal(claims.length, 2)
    assert.ok(claims.some((claim) => claim.state === 'invalidated'))
  } finally {
    service.dispose()
  }
})

test('graph-anchored recall boosts supported claims and falls back to lexical recall without a graph', async () => {
  const edge = { episode: 'ep', seq: 1, quote: 'deploy process', edgeId: 'e1' }
  const plain = { episode: 'ep', seq: 2, quote: 'deploy process' }
  const claims = [
    { id: 'anchored', text: 'deploy process', kind: 'rule', state: 'observed', scopeKey: '*', support: [edge] },
    { id: 'unanchored', text: 'deploy process', kind: 'rule', state: 'observed', scopeKey: '*', support: [plain] },
    { id: 'no-lexical', text: '完全无关的内容', kind: 'fact', state: 'observed', scopeKey: '*', support: [{ ...edge, quote: '完全无关' }] },
  ]
  const store = { list: () => claims }
  const graph = { edges: { e1: {} }, nodes: {} }
  const anchored = await graphAnchoredRecaller.run({ query: 'deploy', scopeKey: '*', limit: 10, budgetTokens: 10000, graph }, store)
  assert.equal(anchored.hits[0].claim.id, 'anchored')
  assert.ok(anchored.hits[0].score > anchored.hits.find((hit) => hit.claim.id === 'unanchored').score)
  assert.ok(anchored.hits.some((hit) => hit.claim.id === 'no-lexical'))
  assert.equal(anchored.hits[0].signals.anchored, 1)
  assert.equal(anchored.meta.graphAnchored, 2)

  const fallback = await graphAnchoredRecaller.run({ query: 'deploy', scopeKey: '*', limit: 10, budgetTokens: 10000 }, store)
  assert.ok(!fallback.hits.some((hit) => hit.claim.id === 'no-lexical'))
  assert.equal(fallback.meta.graphAnchored, 0)

  const direct = recallGraphAnchored({ claims, query: 'deploy', scopeKey: '*', budgetTokens: 10000, graphIndex: createGraphIndex(graph) })
  assert.equal(direct.hits[0].claim.id, 'anchored')
})

test('ingest extractor and claim Store exceptions release leases without deleting pre-held claims', async () => {
  for (const preHeld of [false, true]) {
    for (const failure of ['extractor', 'store']) {
      const core = createContextCore()
      const store = createInMemoryClaimStore()
      const service = createMemoryService({ core, store, registerPhase: false })
      try {
        const existing = service.remember({ text: 'keep the existing independent claim', kind: 'fact' })
        if (preHeld) assert.equal(service.claimWriter('failure-session').ok, true)
        service.registerExtractor({ ...userConstraintExtractor, id: 'boundary-extractor', run: () => {
          if (failure === 'extractor') throw new Error('extractor failed')
          return { claims: [{ text: 'a new distinct draft', kind: 'fact' }] }
        } })
        const put = store.put.bind(store)
        if (failure === 'store') store.put = () => { throw new Error('claim Store failed') }
        const input = { sessionId: 'failure-session', extractorId: 'boundary-extractor', messages: [{ seq: 1, role: 'user', text: 'a new distinct draft' }] }
        if (failure === 'store') await assert.rejects(() => service.ingest(input), /claim Store failed/)
        else {
          const outcome = await service.ingest(input)
          assert.equal(outcome.ok, false)
          assert.equal(outcome.error, 'extractor failed')
          assert.deepEqual(outcome.added, [])
        }
        assert.deepEqual(service.listClaims().map((claim) => claim.id), [existing.id])
        assert.equal(core.writers.leasesSnapshot().length, 0)
        assert.equal(core.writers.hasOwner('memory', MEMORY_OWNER), preHeld)
        store.put = put
        const retry = await service.ingest({ ...input, extractorId: 'ruled-extractor', messages: [{ seq: 2, role: 'user', text: '必须使用 pnpm 跑测试' }] })
        assert.equal(retry.ok, true)
        assert.equal(retry.added.length, 1)
        assert.equal(core.writers.leasesSnapshot().length, 0)
        assert.equal(core.writers.hasOwner('memory', MEMORY_OWNER), preHeld)
      } finally { service.dispose() }
    }
  }
})

test('legacy bare claims retain scope and recorder while old algorithm selections remain executable', async () => {
  const dir = mkdtempSync(join(fileURLToPath(new URL('../../../tmp/', import.meta.url)), 'b1-legacy-claims-'))
  try {
    const file = join(dir, 'claims.json')
    const legacy = { id: 'legacy', text: 'always use pnpm tests', kind: 'rule', state: 'observed', scopeKey: 'project:legacy', recordedBy: { algorithm: 'ruled-extractor', version: 1 }, support: [{ episode: 'old-session', seq: 7 }] }
    writeFileSync(file, JSON.stringify([legacy]))
    const loaded = loadClaimsFromFile(file)
    assert.equal(loaded.length, 1)
    assert.deepEqual(loaded[0].recordedBy, legacy.recordedBy)
    const service = createMemoryService({ core: createContextCore(), registerPhase: false, store: createInMemoryClaimStore({ initialClaims: loaded }), config: { extractorId: 'ruled-extractor', recallerId: 'lexical-recall' } })
    try {
      assert.equal((await service.recall({ query: 'pnpm', scopeKey: 'project:legacy' }))[0].claim.id, 'legacy')
      assert.deepEqual(await service.recall({ query: 'pnpm', scopeKey: 'project:other' }), [])
      const outcome = await service.ingest({ sessionId: 'old-config', scopeKey: 'project:legacy', messages: [{ seq: 8, role: 'user', text: '永远不要使用 npm 发布' }] })
      assert.equal(outcome.ok, true)
      assert.equal(outcome.added[0].recordedBy.algorithm, 'ruled-extractor')
    } finally { service.dispose() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('cross-session TVR missing Store evidence stays explicitly unverified and project scope stays isolated', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 3000 } })
  const service = createMemoryService({ core, config: { recallerId: 'tiered-verified-recall', recallBudgetTokens: 3000, defaultScopeKey: 'project:p1' } })
  try {
    service.remember({ text: '修复构建失败', kind: 'fact', scopeKey: 'project:p1', support: [{ episode: 'absent-session', seq: 2, quote: '修复构建失败' }], state: 'candidate' })
    const found = await service.recallInjection('修复 src/app.ts 崩溃', 'project:p1', 's2', new Map(), async (episode, seq) => (await core.context.retrieve(memoryEvidenceId(episode, seq)))?.content)
    assert.ok(found)
    assert.match(found.message.content[0].text, /需要核对原文/)
    assert.doesNotMatch(found.message.content[0].text, /原文证据 seq=2/)
    assert.equal(await service.recallInjection('修复 src/app.ts 崩溃', 'project:p2', 's2', new Map()), null)
  } finally { service.dispose() }
})

test('failed multi-draft ingest leaves no partial claims from that operation', async () => {
  const core = createContextCore()
  const store = createInMemoryClaimStore()
  const service = createMemoryService({ core, store, registerPhase: false })
  try {
    const prior = service.remember({ text: 'prior successful independent operation', kind: 'fact' })
    service.registerExtractor({ ...userConstraintExtractor, id: 'two-drafts', run: () => ({ claims: [
      { text: 'first distinct operation draft', kind: 'rule' },
      { text: 'second unrelated pending preference', kind: 'preference' },
    ] }) })
    const put = store.put.bind(store)
    let writes = 0
    store.put = (claim) => { if (++writes === 2) throw new Error('second write failed'); return put(claim) }
    await assert.rejects(() => service.ingest({ sessionId: 'partial-failure', extractorId: 'two-drafts', messages: [{ seq: 1, role: 'user', text: 'two independent drafts' }] }), /second write failed/)
    assert.equal(core.writers.leasesSnapshot().length, 0)
    assert.equal(core.writers.hasOwner('memory', MEMORY_OWNER), false)
    assert.deepEqual(service.listClaims().map((claim) => claim.id), [prior.id], 'a failed ingest must preserve earlier operations but not its own partial writes')
  } finally { service.dispose() }
})

test('failed ingest rolls back an updated existing claim as well as its new draft', async () => {
  const core = createContextCore()
  const store = createInMemoryClaimStore()
  const service = createMemoryService({ core, store, registerPhase: false })
  try {
    const existing = service.remember({ text: 'existing durable preference', kind: 'fact' })
    service.registerExtractor({ ...userConstraintExtractor, id: 'update-and-fail', run: () => ({ claims: [
      { text: existing.text, kind: 'fact', support: [{ seq: 9, quote: 'new support' }] },
      { text: 'second independent draft', kind: 'preference' },
    ] }) })
    const put = store.put.bind(store)
    let writes = 0
    store.put = (claim) => { if (++writes === 2) throw new Error('post-update write failed'); return put(claim) }
    await assert.rejects(() => service.ingest({ sessionId: 'update-failure', extractorId: 'update-and-fail', messages: [{ seq: 1, role: 'user', text: 'update then fail' }] }), /post-update write failed/)
    const remaining = service.listClaims()
    assert.equal(remaining.length, 1)
    assert.equal(remaining[0].id, existing.id)
    assert.equal(remaining[0].text, existing.text)
    assert.equal(remaining[0].kind, existing.kind)
    assert.deepEqual(remaining[0].support, existing.support)
    assert.equal(core.writers.leasesSnapshot().length, 0)
  } finally { service.dispose() }
})

test('claim validity checks temporal bounds, file preconditions and injected validators before recall', async () => {
  const dir = mkdtempSync(join(fileURLToPath(new URL('../../../tmp/', import.meta.url)), 'b2-validity-'))
  const now = 1000
  try {
    writeFileSync(join(dir, 'present.txt'), 'present')
    assert.equal(temporalValidity({ validFrom: now + 1 }, now).ok, false)
    assert.equal(temporalValidity({ validTo: now - 1 }, now).ok, false)
    assert.equal(temporalValidity({ validFrom: now, validTo: now }, now).ok, true)
    assert.equal(temporalValidity({}, now).ok, true)

    const absolutePresent = join(dir, 'present.txt')
    const absoluteMissing = join(dir, 'missing.txt')
    const precondition = (value, extra = {}) => ({
      id: 'p', text: 'file rule', kind: 'rule', state: 'observed', scopeKey: 'w:/p',
      preconditions: [{ check: 'file-exists', value }],
      ...extra,
    })
    assert.equal(checkClaimValidity(precondition(absolutePresent), { now, baseDir: dir }), true)
    assert.equal(checkClaimValidity(precondition(absoluteMissing), { now, baseDir: dir }), false)
    assert.equal(checkClaimValidity(precondition(absolutePresent, { validity: { type: 'file', value: absolutePresent, expect: 'missing' } }), { now, baseDir: dir }), false)
    assert.equal(checkClaimValidity(precondition(absoluteMissing, { validity: { type: 'file', value: absoluteMissing, expect: 'missing' } }), { now, baseDir: dir }), true)
    assert.equal(checkClaimValidity(precondition('unchecked.txt'), { now, baseDir: null }), true, 'missing workspace root is unverifiable')
    assert.equal(checkClaimValidity({ ...precondition('x'), preconditions: [{ check: 'step-range', value: '1-2' }] }, { now }), true)
    assert.equal(checkClaimValidity({ ...precondition(absolutePresent), validity: { type: 'commit', value: 'abc' } }, { now, validators: { commit: () => false } }), false)
    assert.equal(checkClaimValidity({ ...precondition(absolutePresent), validity: { type: 'commit', value: 'abc' } }, { now, validators: { commit: () => { throw new Error('git unavailable') } } }), true)
    assert.equal(checkClaimValidity({ ...precondition(absoluteMissing), validity: { type: 'file', value: absoluteMissing, expect: 'exists' } }, { now, baseDir: dir }), false)

    const scope = workspaceScopeKey(dir)
    const store = createInMemoryClaimStore()
    const view = createValidityStoreView(store, { now, baseDir: dir })
    store.put({ id: 'future', text: 'future', kind: 'rule', state: 'observed', scopeKey: scope, validFrom: now + 1 })
    store.put({ id: 'expired', text: 'expired', kind: 'rule', state: 'observed', scopeKey: scope, validTo: now - 1 })
    assert.deepEqual(view.list({ scopeKey: scope }), [])

    const service = createMemoryService({
      core: createContextCore(),
      now: () => now,
      config: { recallerId: 'lexical-recall' },
    })
    try {
      service.remember({ text: 'alphaonlytoken', kind: 'fact', scopeKey: scope, validFrom: now + 1 })
      service.remember({ text: 'betaonlytoken', kind: 'fact', scopeKey: scope, validTo: now - 1 })
      service.remember({ text: 'gammaonlytoken', kind: 'fact', scopeKey: scope, preconditions: [{ check: 'file-exists', value: absolutePresent }] })
      service.remember({ text: 'deltaonlytoken', kind: 'fact', scopeKey: scope, preconditions: [{ check: 'file-exists', value: absoluteMissing }] })
      assert.deepEqual(await service.recall({ query: 'alphaonlytoken', scopeKey: scope }), [])
      assert.deepEqual(await service.recall({ query: 'betaonlytoken', scopeKey: scope }), [])
      assert.equal((await service.recall({ query: 'gammaonlytoken', scopeKey: scope }))[0]?.claim.text, 'gammaonlytoken')
      assert.deepEqual(await service.recall({ query: 'deltaonlytoken', scopeKey: scope }), [])
    } finally {
      service.dispose()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('lifecycle service enforces scope, transitions and adjudication records', () => {
  const service = createMemoryService({ core: createContextCore(), registerPhase: false, now: () => 1000 })
  try {
    const old = service.remember({ text: 'old deployment rule', kind: 'rule', scopeKey: 'w:/p' })
    const replacement = service.remember({ text: 'new deployment rule', kind: 'rule', scopeKey: 'w:/p' })
    const hidden = service.remember({ text: 'other project rule', kind: 'rule', scopeKey: 'w:/other' })

    const hiddenResult = service.invalidate(hidden.id, 'w:/p')
    assert.equal(hiddenResult.ok, false)
    assert.equal(hiddenResult.error.code, 'not-found')
    assert.equal(service.store.get(hidden.id)?.state, 'observed')

    const superseded = service.supersede(old.id, replacement.id, 'w:/p', { reason: 'corrected' })
    assert.equal(superseded.ok, true)
    assert.equal(superseded.changed, true)
    assert.equal(service.store.get(old.id)?.state, 'invalidated')
    assert.equal(service.store.get(old.id)?.supersededBy, replacement.id)
    assert.equal(service.store.get(old.id)?.validTo, 1000)
    assert.equal(service.store.get(old.id)?._store?.lifecycle?.action, 'supersede')
    const repeat = service.supersede(old.id, replacement.id, 'w:/p')
    assert.equal(repeat.ok, true)
    assert.equal(repeat.changed, false)
    const conflict = service.supersede(old.id, hidden.id, 'w:/p')
    assert.equal(conflict.ok, false)
    assert.equal(conflict.error.code, 'not-found')

    const semantic = service.updateState(replacement.id, 'semantic', 'w:/p')
    assert.equal(semantic.ok, true)
    const invalid = service.updateState(replacement.id, 'observed', 'w:/p')
    assert.equal(invalid.ok, false)
    assert.equal(invalid.error.code, 'claim/invalid-transition')

    const winner = service.remember({ text: 'winner rule', kind: 'rule', scopeKey: 'w:/p' })
    const loser = service.remember({ text: 'loser rule', kind: 'rule', scopeKey: 'w:/p' })
    assert.equal(service.updateState(winner.id, 'disputed', 'w:/p').ok, true)
    const adjudicated = service.adjudicate({
      claimIds: [winner.id, loser.id],
      winnerId: winner.id,
      reason: 'latest evidence',
    }, 'w:/p')
    assert.equal(adjudicated.ok, true)
    assert.equal(adjudicated.adjudication.winnerId, winner.id)
    assert.equal(adjudicated.adjudication.loserIds[0], loser.id)
    assert.equal(service.store.get(winner.id)?.state, 'observed')
    assert.equal(service.store.get(loser.id)?.state, 'invalidated')
    assert.equal(service.store.get(loser.id)?.validTo, 1000)
    assert.equal(service.adjudications().length, 1)
    assert.equal(service.adjudications()[0]?.reason, 'latest evidence')
  } finally {
    service.dispose()
  }
})

test('pinned core memory is injected without query recall and respects validity, limit and budget', async () => {
  const now = 1000
  const core = createContextCore({ config: { injectionBudgetTokens: 500 } })
  const service = createMemoryService({
    core,
    now: () => now,
    config: {
      defaultScopeKey: 'w:/p',
      recall: { enabled: false, pinnedEnabled: true, pinnedBudgetTokens: 200, pinnedLimit: 1 },
    },
  })
  try {
    service.remember({ text: 'always use core rule', kind: 'rule', scopeKey: 'w:/p', pinned: true })
    service.remember({ text: 'second pinned rule', kind: 'rule', scopeKey: 'w:/p', pinned: true })
    service.remember({ text: 'expired pinned rule', kind: 'rule', scopeKey: 'w:/p', pinned: true, validTo: now - 1 })
    const pinned = service.pinnedInjection('w:/p')
    assert.ok(pinned)
    assert.equal(pinned.slot, 'memory:core')
    assert.equal(pinned.message.content[0].text.includes('always use core rule'), true)
    assert.equal(pinned.message.content[0].text.includes('second pinned rule'), false)
    assert.equal(pinned.message.content[0].text.includes('expired pinned rule'), false)
    assert.equal(pinned.message.source.claimIds?.length, 1)

    const messages = [{ role: 'user', content: [{ type: 'text', text: 'unrelated question' }], source: { kind: 'user' } }]
    const out = await core.applyPreStep({
      sessionId: 's1',
      scopeKey: 'w:/p',
      claimed: messages,
      decisionMessages: messages,
    })
    assert.equal(out.changed, true)
    assert.equal(out.messages.length, 2)
    assert.equal(out.messages[0].source.form, 'core')
    assert.match(out.messages[0].content[0].text, /always use core rule/)
    assert.equal(out.messages[0].source.claimIds.length, 1)
  } finally {
    service.dispose()
  }

  const tightCore = createContextCore()
  const tight = createMemoryService({
    core: tightCore,
    now: () => now,
    config: { defaultScopeKey: 'w:/p', recall: { pinnedEnabled: true, pinnedBudgetTokens: 42, pinnedLimit: 5 } },
  })
  try {
    tight.remember({ text: `long pinned ${'x'.repeat(200)}`, kind: 'rule', scopeKey: 'w:/p', pinned: true })
    assert.equal(tight.pinnedInjection('w:/p'), null)
  } finally {
    tight.dispose()
  }
})

test('memory store persists claims and adjudications together', () => {
  const dir = mkdtempSync(join(fileURLToPath(new URL('../../../tmp/', import.meta.url)), 'b2-persist-'))
  try {
    const file = join(dir, 'claims.json')
    let snapshots = 0
    const store = createInMemoryClaimStore({
      onSnapshotChange: (claims, adjudications) => {
        snapshots += 1
        assert.equal(saveMemoryStoreToFile(file, claims, adjudications), true)
      },
    })
    store.put({ id: 'a', text: 'authoritative rule', kind: 'rule', state: 'observed', scopeKey: 'w:/p' })
    const adjudication = {
      id: 'adj-1', action: 'adjudicate', at: 2000, createdAt: 2000, scopeKey: 'w:/p',
      claimIds: ['a'], winnerId: 'a', winnerState: 'observed', loserIds: [], loserState: 'invalidated',
    }
    store.commit([store.get('a')], [adjudication])
    const loaded = loadMemoryStoreFromFile(file)
    assert.equal(loaded.claims[0].id, 'a')
    assert.equal(loaded.adjudications[0].id, 'adj-1')
    assert.equal(snapshots, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
