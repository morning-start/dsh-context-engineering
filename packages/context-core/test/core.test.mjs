import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyInjections,
  createContextCore,
  contextModeDistribution,
  contextModeLaunch,
  detectCompetingPlugins,
  estimateTokens,
  injectionCategoryOf,
  lastUserText,
  makeInjection,
  mergeInjections,
  normalizeContextModeImplementation,
  selectContextModeImplementation,
  validateInjection,
  WriterRegistry,
} from '../dist/index.js'

test('token estimate is the shared 3-chars-per-token heuristic', () => {
  assert.equal(estimateTokens(''), 0)
  assert.equal(estimateTokens('abc'), 1)
  assert.equal(estimateTokens('上下文工程'), 2)
})

test('context-mode implementation selection prefers native context-moon only when supported and available', () => {
  assert.equal(normalizeContextModeImplementation('context-moon'), 'context-moon')
  assert.equal(normalizeContextModeImplementation(undefined), 'context-mode')
  assert.equal(selectContextModeImplementation(undefined, 'win32', 'x64', true), 'context-moon')
  assert.equal(selectContextModeImplementation(undefined, 'win32', 'x64', false), 'context-mode')
  assert.equal(selectContextModeImplementation(undefined, 'darwin', 'x64', true), 'context-mode')
  assert.equal(selectContextModeImplementation('context-mode', 'win32', 'x64', true), 'context-mode')
  assert.equal(selectContextModeImplementation('context-moon', 'win32', 'x64', false), 'context-moon')
  assert.equal(selectContextModeImplementation('context-moon', 'darwin', 'x64', true), 'context-mode')

  const windows = contextModeDistribution('win32', 'x64', 'context-moon')
  assert.equal(windows.implementation, 'context-moon')
  assert.equal(windows.launch, 'native')
  assert.equal(windows.version, '0.1.0')
  assert.equal(windows.command, 'context-moon.exe')
  assert.deepEqual(contextModeLaunch(windows, 'server'), {
    command: 'context-moon.exe',
    args: ['server', '--agent', 'claude-code'],
  })
  assert.deepEqual(contextModeLaunch(windows, 'hook'), {
    command: 'context-moon.exe',
    args: ['hook', '--agent', 'claude-code'],
  })
  assert.equal(contextModeLaunch(windows, 'hook', { CONTEXT_MOON_BIN: ' /custom/context-moon.exe ' }).command, '/custom/context-moon.exe')

  const linux = contextModeDistribution('linux', 'x64', 'context-moon')
  assert.equal(linux.implementation, 'context-moon')
  assert.equal(linux.command, 'context-moon')
  assert.deepEqual(contextModeLaunch(linux, 'server'), {
    command: 'context-moon',
    args: ['server', '--agent', 'claude-code'],
  })

  for (const [platform, arch] of [['win32', 'arm64'], ['linux', 'arm64'], ['darwin', 'x64'], ['darwin', 'arm64']]) {
    const upstream = contextModeDistribution(platform, arch, 'context-moon')
    assert.equal(upstream.implementation, 'context-mode')
    assert.equal(upstream.launch, 'node')
    assert.equal(upstream.packageName, 'context-mode')
    assert.equal(upstream.packageSpec, 'context-mode@2.2.24')
    assert.equal(upstream.entry, 'cli.mjs')
    assert.equal(upstream.minNodeVersion, '24.15.0')
    assert.deepEqual(contextModeLaunch(upstream, 'hook'), {
      command: 'npx',
      args: ['--yes', 'context-mode@2.2.24', 'hook', '--agent', 'claude-code'],
    })
  }
})

test('merge: priority order, slot dedupe, whole-item budget drop', () => {
  const low = makeInjection({ slot: 'memory:recall', kind: 'dsh-context-memory', text: 'aaaaaa', priority: 1, tokens: 2 })
  const high = makeInjection({ slot: 'compression:hot', kind: 'dsh-context-compression', text: 'bbbbbb', priority: 9, tokens: 3 })
  const dup = makeInjection({ slot: 'memory:recall', kind: 'other', text: 'cccccc', priority: 0, tokens: 1 })
  const merged = mergeInjections([low, high, dup], { budgetTokens: 100 })
  assert.deepEqual(merged.injections.map((i) => i.slot), ['compression:hot', 'memory:recall'])
  assert.equal(merged.dropped.filter((d) => d.reason === 'duplicate-slot').length, 1)

  const tight = mergeInjections([low, high], { budgetTokens: 4 })
  assert.deepEqual(tight.injections.map((i) => i.slot), ['compression:hot'])
  assert.deepEqual(tight.dropped, [{ slot: 'memory:recall', reason: 'budget' }])
  assert.equal(tight.tokensEstimate, 3)
})

test('injections validate and reject bad shapes', () => {
  const inj = makeInjection({ slot: 'memory:core', kind: 'dsh-context-memory', text: 'hello', placement: 'prepend' })
  assert.equal(validateInjection(inj).ok, true)
  assert.equal(validateInjection({ ...inj, placement: 'middle' }).ok, false)
  assert.throws(() => makeInjection({ slot: '', kind: 'x', text: '' }))
})

test('applyInjections respects placement and returns the original when empty', () => {
  const claimed = [{ id: 'u1' }, { id: 'u2' }]
  const messages = [{ id: 'old' }, ...claimed]
  const inj = (slot, placement) => makeInjection({ slot, kind: 'k', text: slot, placement })
  const out = applyInjections(messages, claimed, [inj('a', 'append'), inj('b', 'prepend'), inj('c', 'after-claimed')])
  const texts = out.map((m) => m.content?.[0]?.text ?? m.id)
  assert.deepEqual(texts, ['b', 'old', 'u1', 'u2', 'c', 'a'])
  assert.equal(applyInjections(messages, claimed, []), messages)
})

test('lastUserText skips our own injections and assistant messages', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'first' }], source: { kind: 'user' } },
    { role: 'assistant', content: [{ type: 'text', text: 'answer' }], source: { kind: 'assistant' } },
    { role: 'user', content: [{ type: 'text', text: 'injected' }], source: { kind: 'dsh-context-memory' } },
    { role: 'user', content: [{ type: 'text', text: 'latest question' }], source: { kind: 'user' } },
  ]
  assert.equal(lastUserText(messages), 'latest question')
})

test('WriterRegistry enforces one owner per kind and session', () => {
  const writers = new WriterRegistry()
  const first = writers.acquire('memory', 'dsh-context-memory', { now: 10 })
  assert.equal(first.ok, true)
  const again = writers.acquire('memory', 'dsh-context-memory')
  assert.equal(again.ok, true)
  const conflict = writers.acquire('memory', 'other-plugin')
  assert.equal(conflict.ok, false)
  if (!conflict.ok) assert.equal(conflict.heldBy.owner, 'dsh-context-memory')
  assert.equal(writers.acquire('compression', 'other-plugin').ok, true)
  assert.equal(writers.release('memory', 'other-plugin'), false)
  assert.equal(writers.release('memory', 'dsh-context-memory'), true)
  assert.equal(writers.acquire('memory', 'other-plugin').ok, true)
})

test('a global writer claim conflicts with session claims of another owner', () => {
  const writers = new WriterRegistry()
  const global = writers.acquire('memory', 'plugin-a')
  assert.equal(global.ok, true)
  if (global.ok) assert.equal(global.created, true)
  const sessionConflict = writers.acquire('memory', 'plugin-b', { sessionId: 's1' })
  assert.equal(sessionConflict.ok, false)
  if (!sessionConflict.ok) assert.equal(sessionConflict.heldBy.sessionId, '*')
  // same owner may hold a session slot alongside its global claim
  assert.equal(writers.acquire('memory', 'plugin-a', { sessionId: 's1' }).ok, true)
  assert.equal(writers.release('memory', 'plugin-a'), true)
  assert.equal(writers.acquire('memory', 'plugin-b', { sessionId: 's2' }).ok, true)
  const globalConflict = writers.acquire('memory', 'plugin-a')
  assert.equal(globalConflict.ok, false)
  if (!globalConflict.ok) assert.equal(globalConflict.heldBy.sessionId, 's2')
})

test('writer leases serialize execution and never create or remove owner claims', () => {
  const writers = new WriterRegistry()
  const first = writers.beginLease('memory', 'dsh-context-memory', { sessionId: 's1' })
  assert.equal(first.ok, true)
  const busy = writers.beginLease('memory', 'dsh-context-memory', { sessionId: 's1' })
  assert.equal(busy.ok, false)
  if (!busy.ok) assert.equal(busy.reason, 'busy')
  assert.equal(writers.hasOwner('memory', 'dsh-context-memory'), false)
  const claim = writers.acquire('memory', 'dsh-context-memory', { sessionId: 's1' })
  assert.equal(claim.ok, true)
  if (claim.ok) assert.equal(claim.created, true)
  if (first.ok) {
    assert.equal(first.lease.end(), true)
    assert.equal(first.lease.end(), false)
  }
  // ending the lease leaves the owner claim untouched
  assert.equal(writers.hasOwner('memory', 'dsh-context-memory'), true)
  assert.equal(writers.acquire('memory', 'other', { sessionId: 's1' }).ok, false)
  const blocked = writers.beginLease('memory', 'other', { sessionId: 's1' })
  assert.equal(blocked.ok, false)
  if (!blocked.ok) assert.equal(blocked.reason, 'writer-conflict')
})

test('known competing plugins match scoped names too', () => {
  const hits = detectCompetingPlugins(['@morning-start/dsh-context-forge', 'dsh-headroom', 'unrelated-plugin'])
  assert.deepEqual(hits.map((h) => h.known).sort(), ['dsh-context-forge', 'dsh-headroom'])
})

test('core phases: ordering, isolation, budget, unified applyPreStep', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 50 } })
  const seen = []
  core.registerPhase({
    id: 'memory:recall',
    order: 20,
    run: (context) => {
      seen.push('memory')
      return { injections: [makeInjection({ slot: 'memory:recall', kind: 'dsh-context-memory', text: context.query, placement: 'append' })] }
    },
  })
  core.registerPhase({
    id: 'broken',
    order: 10,
    run: () => { throw new Error('boom') },
  })
  core.registerPhase({
    id: 'compression:hot',
    order: 30,
    run: () => ({ injections: [makeInjection({ slot: 'compression:hot', kind: 'dsh-context-compression', text: 'digest', placement: 'prepend' })] }),
  })

  const messages = [{ role: 'user', content: [{ type: 'text', text: 'how do I run tests' }], source: { kind: 'user' } }]
  const out = await core.applyPreStep({
    sessionId: 's1',
    session: {},
    claimed: messages,
    decisionMessages: messages,
    usage: null,
  })
  assert.deepEqual(seen, ['memory'])
  assert.equal(out.changed, true)
  assert.deepEqual(out.messages.map((m) => m.source.kind), ['dsh-context-compression', 'user', 'dsh-context-memory'])

  const quiet = createContextCore()
  const unchanged = await quiet.applyPreStep({ sessionId: 's1', decisionMessages: [], usage: null })
  assert.equal(unchanged.changed, false)
  assert.equal(unchanged.messages.length, 0)
})

test('phase budget ledger accounts for earlier phases and exposes remaining tokens', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 50 } })
  const seen = []
  core.registerPhase({
    id: 'high',
    order: 10,
    run: () => ({
      injections: [makeInjection({ slot: 'high', kind: 'test', text: 'x', tokens: 30, priority: 10 })],
    }),
  })
  core.registerPhase({
    id: 'low',
    order: 20,
    run: (context) => {
      seen.push(context.budget?.remainingTokens())
      return {}
    },
  })
  const report = await core.runPhases({
    sessionId: 's1',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  assert.deepEqual(seen, [20])
  assert.equal(report.budget.limitTokens, 50)
  assert.equal(report.budget.usedTokens, 30)
  assert.equal(report.budget.remainingTokens, 20)
  assert.equal(report.budget.bySource.high, 30)
})

test('mergeInjections enforces per-category quotas after priority ordering', () => {
  assert.equal(injectionCategoryOf('dsh-context-memory'), 'memory')
  assert.equal(injectionCategoryOf('dsh-context-tool-output'), 'tool-output')
  assert.equal(injectionCategoryOf('custom'), 'custom')
  assert.equal(injectionCategoryOf(''), 'unknown')
  const merged = mergeInjections(
    [
      makeInjection({ slot: 'memory:high', kind: 'dsh-context-memory', text: 'a', tokens: 20, priority: 20 }),
      makeInjection({ slot: 'memory:low', kind: 'dsh-context-memory', text: 'b', tokens: 15, priority: 10 }),
      makeInjection({ slot: 'compression', kind: 'dsh-context-compression', text: 'c', tokens: 60, priority: 5 }),
    ],
    { budgetTokens: 100, quotas: { memory: 30 } },
  )
  assert.deepEqual(merged.injections.map((injection) => injection.slot), ['memory:high', 'compression'])
  assert.ok(merged.dropped.some((entry) => entry.slot === 'memory:low' && entry.reason === 'quota'))
  assert.equal(merged.tokensEstimate, 80)
})

test('phase ledger tracks quota categories and reports them to later phases', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 100, injectionQuotas: { memory: 30 } } })
  assert.equal(core.config.injectionQuotas.memory, 30)
  const seen = []
  core.registerPhase({
    id: 'memory:recall',
    order: 10,
    run: (context) => {
      seen.push(context.budget?.remainingTokens('memory'))
      return {
        injections: [
          makeInjection({ slot: 'memory:a', kind: 'dsh-context-memory', text: 'a', tokens: 20, priority: 20 }),
          makeInjection({ slot: 'memory:b', kind: 'dsh-context-memory', text: 'b', tokens: 15, priority: 10 }),
        ],
      }
    },
  })
  core.registerPhase({
    id: 'test:other',
    order: 20,
    run: (context) => {
      seen.push([context.budget?.remainingTokens('memory'), context.budget?.remainingTokens('other')])
      return {
        injections: [makeInjection({ slot: 'other', kind: 'dsh-context-test', text: 'c', tokens: 60, priority: 5 })],
      }
    },
  })
  const report = await core.runPhases({
    sessionId: 's1',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  assert.deepEqual(seen, [30, [10, 80]])
  assert.deepEqual(report.injections.map((injection) => injection.slot), ['memory:a', 'other'])
  assert.ok(report.dropped.some((entry) => entry.slot === 'memory:b' && entry.reason === 'quota'))
  assert.equal(report.budget.byCategory.memory, 20)
  assert.equal(report.budget.byCategory.test, 60)
  assert.equal(report.budget.quotas.memory, 30)
  assert.equal(report.budget.usedTokens, 80)
  assert.equal(report.budget.remainingTokens, 20)
})

test('lastBudget exposes the latest pre-step budget snapshot per session', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 50, injectionQuotas: { memory: 30 } } })
  core.registerPhase({
    id: 'memory:recall',
    order: 10,
    run: () => ({
      injections: [makeInjection({ slot: 'memory:recall', kind: 'dsh-context-memory', text: 'x', tokens: 10, priority: 20 })],
    }),
  })
  const report = await core.runPhases({
    sessionId: 's1',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  const last = core.lastBudget('s1')
  assert.equal(last?.budget.limitTokens, 50)
  assert.equal(last?.budget.usedTokens, 10)
  assert.equal(last?.budget.remainingTokens, 40)
  assert.equal(last?.budget.byCategory.memory, 10)
  assert.equal(last?.budget.quotas.memory, 30)
  assert.equal(typeof last?.at, 'number')
  assert.equal(report.budget.usedTokens, 10)
  assert.equal(core.lastBudget('other'), null)
  assert.equal(core.lastBudget(''), null)
})

test('the budget snapshot matches the final kept injections after slot dedupe', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 100 } })
  core.registerPhase({
    id: 'memory:recall',
    order: 10,
    run: () => ({
      injections: [makeInjection({ slot: 'shared', kind: 'dsh-context-memory', text: 'a', tokens: 30, priority: 5 })],
    }),
  })
  core.registerPhase({
    id: 'compression:hot',
    order: 20,
    run: () => ({
      injections: [makeInjection({ slot: 'shared', kind: 'dsh-context-compression', text: 'b', tokens: 10, priority: 9 })],
    }),
  })
  const report = await core.runPhases({
    sessionId: 's1',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  assert.deepEqual(report.injections.map((injection) => injection.slot), ['shared'])
  assert.equal(report.tokensEstimate, 10)
  assert.equal(report.budget.usedTokens, 10)
  assert.equal(report.budget.remainingTokens, 90)
  assert.deepEqual(report.budget.bySource, { 'compression:hot': 10 })
  assert.deepEqual(report.budget.byCategory, { compression: 10 })
  assert.ok(report.dropped.some((entry) => entry.slot === 'shared' && entry.reason === 'duplicate-slot'))
})

test('the budget snapshot follows the budget drop of a lower-priority injection', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 80 } })
  core.registerPhase({
    id: 'memory:recall',
    order: 10,
    run: () => ({
      injections: [makeInjection({ slot: 'memory:low', kind: 'dsh-context-memory', text: 'a', tokens: 60, priority: 1 })],
    }),
  })
  core.registerPhase({
    id: 'compression:hot',
    order: 20,
    run: () => ({
      injections: [makeInjection({ slot: 'compression:high', kind: 'dsh-context-compression', text: 'b', tokens: 30, priority: 100 })],
    }),
  })
  const report = await core.runPhases({
    sessionId: 's1',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  assert.deepEqual(report.injections.map((injection) => injection.slot), ['compression:high'])
  assert.equal(report.tokensEstimate, 30)
  assert.equal(report.budget.usedTokens, 30)
  assert.equal(report.budget.remainingTokens, 50)
  assert.deepEqual(report.budget.bySource, { 'compression:hot': 30 })
  assert.deepEqual(report.budget.byCategory, { compression: 30 })
  assert.ok(report.dropped.some((entry) => entry.slot === 'memory:low' && entry.reason === 'budget'))
  assert.equal(core.lastBudget('s1')?.budget.usedTokens, 30)
})

test('core remembers the last real usage for each session', async () => {
  const core = createContextCore()
  await core.applyPreStep({
    sessionId: 's1',
    decisionMessages: [],
    usage: { promptTokens: 120, windowTokens: 1000 },
  })
  const record = core.lastUsage('s1')
  assert.ok(record)
  assert.equal(record.usage.promptTokens, 120)
  assert.equal(record.usage.windowTokens, 1000)
  assert.equal(typeof record.at, 'number')
  assert.equal(core.lastUsage('other'), null)
})

test('final quota snapshot discards earlier reservations and is isolated per session', async () => {
  const core = createContextCore({ config: { injectionBudgetTokens: 100, injectionQuotas: { memory: 30 } } })
  core.registerPhase({ id: 'early', order: 10, run: () => ({ injections: [
    makeInjection({ slot: 'shared', kind: 'dsh-context-memory', text: 'early', tokens: 20, priority: 1 }),
  ] }) })
  core.registerPhase({ id: 'late', order: 20, run: () => ({ injections: [
    makeInjection({ slot: 'shared', kind: 'dsh-context-memory', text: 'winner', tokens: 25, priority: 20 }),
    makeInjection({ slot: 'overflow', kind: 'dsh-context-memory', text: 'drop', tokens: 10, priority: 10 }),
  ] }) })
  const report = await core.runPhases({ sessionId: 'quota-final', session: null, payload: null, claimed: null, decisionMessages: [], query: '', usage: null })
  assert.deepEqual(report.injections.map((item) => item.message.content[0].text), ['winner'])
  assert.equal(report.tokensEstimate, 25)
  assert.equal(report.budget.usedTokens, 25)
  assert.equal(report.budget.remainingTokens, 75)
  assert.deepEqual(report.budget.bySource, { late: 25 })
  assert.deepEqual(report.budget.byCategory, { memory: 25 })
  assert.equal(report.budget.quotas.memory, 30)
  assert.ok(report.dropped.some((item) => item.slot === 'overflow' && item.reason === 'quota'))
  assert.ok(report.dropped.some((item) => item.slot === 'shared' && item.reason === 'duplicate-slot'))
  assert.deepEqual(core.lastBudget('quota-final').budget, report.budget)
  assert.equal(core.lastBudget('unrelated'), null)
})
