import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContextCore } from '@morning-start/dsh-context-core'
import { createMemoryService, workspaceScopeKey } from '@morning-start/dsh-context-memory'
import * as memoryRow from '../dist/rows/memory.js'
import { apply } from '../dist/rows/memory.js'
import { resolveWorkspaceScope } from '../dist/memory/scope.js'
import {
  conversationMessagesFromEvents,
  evidenceBySeqOf,
  readDshPreStep,
  withDshDecisionMessages,
} from '../dist/dsh-payload.js'

test('memory row keeps the bundle memory subpath exports for the core API and tools', () => {
  assert.equal(typeof memoryRow.apply, 'function')
  assert.equal(typeof memoryRow.createMemoryService, 'function')
  assert.equal(typeof memoryRow.createInMemoryClaimStore, 'function')
  assert.equal(typeof memoryRow.createMemoryHttpPorts, 'function')
  assert.equal(typeof memoryRow.loadClaimsFromFile, 'function')
  assert.equal(typeof memoryRow.loadMemoryStoreFromFile, 'function')
  assert.ok(memoryRow.CLAIM_STATES.includes('observed'))
  assert.equal(typeof memoryRow.createMemorySearchTool, 'function')
  assert.equal(typeof memoryRow.createMemoryMarkTool, 'function')
  assert.equal(typeof memoryRow.createMemoryPinTool, 'function')
  assert.equal(typeof memoryRow.createMemorySupersedeTool, 'function')
  assert.equal(typeof memoryRow.createMemoryInvalidateTool, 'function')
  assert.equal(typeof memoryRow.createMemoryAdjudicateTool, 'function')
  assert.equal(typeof memoryRow.createMemoryConsolidateTool, 'function')
  assert.equal(typeof memoryRow.createMemoryExtractTool, 'function')
  assert.equal(typeof memoryRow.registerMemoryTools, 'function')
})

test('plugin row provides contextMemory and hooks the core phase', () => {
  const core = createContextCore()
  const services = new Map([['contextCore', core]])
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
  }
  apply(ctx, { persist: false })
  const service = services.get('contextMemory')
  assert.ok(service)
  assert.equal(service.listClaims().length, 0)
  assert.ok(core.listPhases().some((phase) => phase.id === 'memory:recall'))
})

test('memory row passes its fixed model role config to the model port', async () => {
  const calls = []
  const services = new Map([
    ['contextCore', createContextCore()],
    ['llm', {
      stream: (options) => {
        calls.push(options)
        return (async function* () {
          yield { type: 'text-delta', text: '[]' }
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
    persist: false,
    extractorId: 'user-model-evidence-extraction',
    model: { mode: 'fixed', provider: 'memory-fixed', model: 'memory-m', maxTokens: 777, temperature: 0.35 },
  })
  const service = services.get('contextMemory')
  const outcome = await service.extract({
    sessionId: 's-model',
    scopeKey: '*',
    messages: [{ seq: 1, role: 'user', text: '这是一条足够长的用户消息，用来验证记忆端口读取自己的固定模型配置。' }],
  })
  assert.equal(outcome.ok, true, JSON.stringify(outcome))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'memory-fixed')
  assert.equal(calls[0].model, 'memory-m')
  assert.equal(calls[0].temperature, 0.35)
  assert.equal(calls[0].maxTokens, 900)
})

test('claims persist to disk, reload on a new host, and turn-stopping extraction deduplicates', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-context-memory-'))
  const file = join(dir, 'claims.json')
  try {
    const host = () => {
      const services = new Map()
      const listeners = new Map()
      services.set('contextCore', createContextCore())
      const ctx = {
        get: (name) => services.get(name),
        provide: (name, value) => services.set(name, value),
        on: (event, listener) => listeners.set(event, listener),
      }
      apply(ctx, { persist: true, storagePath: file, memoryAuto: { afterTurns: 1, afterSteps: 0, afterCompressions: 0 } })
      return { services, listeners }
    }
    const first = host()
    const service = first.services.get('contextMemory')
    const payload = {
      agent: {
        id: 's1',
        session: {
          snapshotEvents: () => [
            { type: 'user/message', seq: 1, data: { role: 'user', content: [{ type: 'text', text: '必须使用 pnpm 跑测试' }], source: { kind: 'user' } } },
            { type: 'user/message', seq: 2, data: { role: 'user', content: [{ type: 'text', text: '普通聊天' }], source: { kind: 'user' } } },
            { type: 'user/message', seq: 3, data: { role: 'user', content: [{ type: 'text', text: 'runtime context' }], source: { kind: 'runtime-context' } } },
            { type: 'assistant/message', seq: 4, data: { message: { role: 'assistant', content: [{ type: 'text', text: '必须使用 npm 跑测试' }] } } },
          ],
        },
      },
    }
    await first.listeners.get('agent/turn-stopping')(payload)
    assert.equal(service.listClaims().length, 1)
    assert.equal(service.listClaims()[0].text, '必须使用 pnpm 跑测试')
    assert.ok(existsSync(file))

    await first.listeners.get('agent/turn-stopping')(payload)
    assert.equal(service.listClaims().length, 1, 'same text in the same scope is not stored twice')

    const second = host()
    const reloaded = second.services.get('contextMemory')
    assert.equal(reloaded.listClaims().length, 1)
    assert.equal(reloaded.listClaims()[0].kind, 'rule')
    assert.equal(reloaded.listClaims()[0].recordedBy.algorithm, 'user-constraint-extractive')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('memory tools search, mark and extract through the tools registry', async () => {
  const services = new Map()
  const tools = []
  services.set('contextCore', createContextCore())
  services.set('tools', { register: (tool) => { tools.push(tool); return () => undefined } })
  const ctx = { get: (name) => services.get(name), provide: (name, value) => services.set(name, value) }
  apply(ctx, { persist: false })
  const service = services.get('contextMemory')
  assert.deepEqual(tools.map((tool) => tool.name), [
    'memory_search', 'memory_mark', 'memory_pin', 'memory_supersede',
    'memory_invalidate', 'memory_adjudicate', 'memory_consolidate', 'memory_extract_now',
  ])

  const claim = service.remember({ text: 'always use pnpm', kind: 'rule' })
  const search = tools.find((tool) => tool.name === 'memory_search')
  const found = await search.execute({ query: 'pnpm' })
  assert.equal(found.ok, true)
  assert.equal(found.claims[0].id, claim.id)

  const mark = tools.find((tool) => tool.name === 'memory_mark')
  const marked = await mark.execute({ id: claim.id, state: 'invalidated' })
  assert.equal(marked.ok, true)
  assert.equal(marked.claim.state, 'invalidated')
  assert.equal((await service.recall({ query: 'pnpm' })).length, 0)
})

test('workspace scope isolates extraction, recall, search and mark across two real cwds', async () => {
  const base = mkdtempSync(join(tmpdir(), 'dsh-memory-workspace-'))
  const rootA = join(base, 'workspace-a')
  const rootB = join(base, 'workspace-b')
  mkdirSync(rootA)
  mkdirSync(rootB)
  let service
  try {
    const core = createContextCore()
    const services = new Map()
    const listeners = new Map()
    const tools = []
    services.set('contextCore', core)
    services.set('tools', { register: (tool) => { tools.push(tool); return () => undefined } })
    const cwdByAgent = new Map([['sA', rootA], ['sB', rootB]])
    services.set('workingDirectory', { ensure: (agent) => cwdByAgent.get(agent?.id) })
    const ctx = {
      get: (name) => services.get(name),
      provide: (name, value) => services.set(name, value),
      on: (event, listener) => listeners.set(event, listener),
    }
    apply(ctx, {
      persist: false,
      extractOnTurnEnd: true,
      recallerId: 'lexical-recall',
      memoryAuto: { afterTurns: 1, afterSteps: 0, afterCompressions: 0 },
    })
    service = services.get('contextMemory')
    assert.ok(service)

    const turn = (id, sessionCwd, text) => ({
      agent: {
        id,
        session: {
          cwd: sessionCwd,
          snapshotEvents: () => [
            { type: 'user/message', seq: 1, data: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } } },
          ],
        },
      },
    })
    const turnStopping = listeners.get('agent/turn-stopping')
    // The working-directory service must win over a stale/misleading session cwd.
    await turnStopping(turn('sA', rootB, '工作区甲必须使用 pnpm 并保留甲令牌'))
    await turnStopping(turn('sB', rootB, '工作区乙必须使用 pnpm 并保留乙令牌'))

    const scopeA = workspaceScopeKey(realpathSync.native(rootA))
    const scopeB = workspaceScopeKey(realpathSync.native(rootB))
    assert.notEqual(scopeA, scopeB)
    let claims = service.listClaims()
    assert.equal(claims.length, 2)
    const claimA = claims.find((claim) => claim.text.includes('甲令牌'))
    const claimB = claims.find((claim) => claim.text.includes('乙令牌'))
    assert.equal(claimA?.scopeKey, scopeA)
    assert.equal(claimB?.scopeKey, scopeB)

    const search = tools.find((tool) => tool.name === 'memory_search')
    const foundA = await search.execute({ query: 'pnpm', limit: 10 }, { agent: { id: 'sA' } })
    assert.equal(foundA.ok, true)
    assert.deepEqual(foundA.claims.map((claim) => claim.id), [claimA.id])
    const foundB = await search.execute({ query: 'pnpm', limit: 10 }, { agent: { id: 'sB' } })
    assert.deepEqual(foundB.claims.map((claim) => claim.id), [claimB.id])

    const extract = tools.find((tool) => tool.name === 'memory_extract_now')
    const extracted = await extract.execute({}, {
      agent: {
        id: 'sA',
        session: {
          snapshotEvents: () => [
            { type: 'user/message', seq: 2, data: { role: 'user', content: [{ type: 'text', text: '工作区甲必须保留提取工具令牌' }], source: { kind: 'user' } } },
          ],
        },
      },
    })
    assert.equal(extracted.ok, true)
    const toolClaim = service.listClaims().find((claim) => claim.text.includes('提取工具令牌'))
    assert.equal(toolClaim?.scopeKey, scopeA)
    assert.equal(service.listClaims().filter((claim) => claim.text.includes('提取工具令牌')).length, 1)
    assert.equal(service.listClaims().filter((claim) => claim.scopeKey === '*').length, 0, 'automatic writes must not fall back to global scope')

    const preAgent = { id: 'sA', session: { cwd: rootB, snapshotEvents: () => [] } }
    const userMessage = { role: 'user', content: [{ type: 'text', text: 'pnpm' }], source: { kind: 'user' } }
    const payload = { agent: preAgent, messages: [userMessage] }
    const decision = { kind: 'enter', messages: [userMessage] }
    const runtimeScope = await resolveWorkspaceScope(ctx, payload)
    assert.equal(runtimeScope, scopeA)
    const input = readDshPreStep(payload, decision, { scopeKey: runtimeScope })
    assert.equal(input?.scopeKey, scopeA)
    const recalled = await core.applyPreStep(input)
    assert.equal(recalled.changed, true)
    const recalledMessage = withDshDecisionMessages(decision, recalled.messages, recalled.changed).messages[1]
    assert.match(recalledMessage.content[0].text, /工作区甲必须使用 pnpm/)
    assert.doesNotMatch(recalledMessage.content[0].text, /工作区乙/)

    const mark = tools.find((tool) => tool.name === 'memory_mark')
    const crossMark = await mark.execute({ id: claimB.id, state: 'invalidated' }, { agent: { id: 'sA' } })
    assert.deepEqual(crossMark, { ok: false, error: 'not-found' })
    assert.equal(service.listClaims().find((claim) => claim.id === claimB.id)?.state, 'observed')
    const ownMark = await mark.execute({ id: claimA.id, state: 'invalidated' }, { agent: { id: 'sA' } })
    assert.equal(ownMark.ok, true)
    assert.equal(ownMark.claim.state, 'invalidated')
    claims = service.listClaims()
    assert.equal(claims.find((claim) => claim.id === claimB.id)?.state, 'observed')
    assert.equal((await service.recall({ query: 'pnpm', scopeKey: scopeA })).length, 0)
  } finally {
    service?.dispose()
    rmSync(base, { recursive: true, force: true })
  }
})

test('memory tools wait for a tools service that activates after the row', () => {
  const services = new Map()
  services.set('contextCore', createContextCore())
  const deferred = []
  const tools = []
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
    inject: (_deps, callback) => {
      deferred.push(callback)
    },
  }
  apply(ctx, { persist: false })
  services.set('tools', { register: (tool) => { tools.push(tool) } })
  for (const callback of deferred) callback({ get: (name) => services.get(name), provide: (name, value) => services.set(name, value) })
  assert.deepEqual(tools.map((tool) => tool.name), [
    'memory_search', 'memory_mark', 'memory_pin', 'memory_supersede',
    'memory_invalidate', 'memory_adjudicate', 'memory_consolidate', 'memory_extract_now',
  ])
})

test('conversation events include assistant and tool evidence but skip injected user and digest messages', () => {
  const messages = conversationMessagesFromEvents([
    { type: 'user/message', seq: 1, data: { role: 'user', content: [{ type: 'text', text: '真实用户消息' }], source: { kind: 'user' } } },
    { type: 'user/message', seq: 2, data: { role: 'user', content: [{ type: 'text', text: '注入上下文' }], source: { kind: 'runtime-context' } } },
    {
      type: 'assistant/message',
      seq: 3,
      data: {
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: '结论：pnpm 测试通过' },
            { type: 'tool-call', id: 'c1', name: 'shell', arguments: '{"command":"pnpm test"}' },
          ],
        },
      },
    },
    { type: 'tool/result', seq: 4, data: { message: { role: 'tool', content: [{ type: 'text', text: 'Error: failed' }] } } },
    { type: 'tool/call', seq: 5, data: { arguments: '{"command":"ls -la"}' } },
    { type: 'system/message', seq: 6, data: { role: 'system', content: '系统提示' } },
    { type: 'assistant/message', seq: 7, data: { message: { role: 'assistant', source: { form: 'digest' }, content: [{ type: 'text', text: '压缩摘要' }] } } },
  ])
  assert.deepEqual(messages, [
    { seq: 1, role: 'user', text: '真实用户消息' },
    { seq: 3, role: 'assistant', text: '结论：pnpm 测试通过\n{"command":"pnpm test"} pnpm test' },
    { seq: 4, role: 'tool', text: 'Error: failed' },
    { seq: 5, role: 'tool', text: '{"command":"ls -la"} ls -la' },
  ])
})

test('turn-stopping MEE extraction receives assistant and tool messages', async () => {
  const services = new Map()
  const listeners = new Map()
  services.set('contextCore', createContextCore())
  let seenPrompt = ''
  services.set('llm', {
    stream: async function* (request) {
      seenPrompt = request?.messages?.[0]?.content?.[0]?.text ?? ''
      yield {
        type: 'text-delta',
        text: JSON.stringify([
          { kind: 'antipattern', text: '构建失败与 pnpm 未安装有关', seq: 4, quote: 'pnpm 未安装' },
        ]),
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  services.set('agentDefaultModel', { currentSelection: () => ({ provider: 'fake', model: 'fake' }) })
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
    on: (event, listener) => listeners.set(event, listener),
  }
  apply(ctx, {
    persist: false,
    extractorId: 'user-model-evidence-extraction',
    memoryAuto: { afterTurns: 1, afterSteps: 0, afterCompressions: 0 },
  })
  const service = services.get('contextMemory')
  try {
    await listeners.get('agent/turn-stopping')({
      agent: {
        id: 's1',
        session: {
          snapshotEvents: () => [
            { type: 'user/message', seq: 1, data: { role: 'user', content: [{ type: 'text', text: '请帮我整理今天的构建日志并保留失败线索' }], source: { kind: 'user' } } },
            { type: 'assistant/message', seq: 3, data: { message: { role: 'assistant', content: [{ type: 'text', text: '结论：需要保留失败线索，并且记录每次构建的错误原因' }] } } },
            { type: 'tool/result', seq: 4, data: { message: { role: 'tool', content: [{ type: 'text', text: 'Error: 构建失败，原因是 pnpm 未安装' }] } } },
          ],
        },
      },
    })
    assert.match(seenPrompt, /\[seq 3 \| assistant\]/)
    assert.match(seenPrompt, /\[seq 4 \| tool\]/)
    const claims = service.listClaims()
    assert.equal(claims.length, 1)
    assert.equal(claims[0].text, '构建失败与 pnpm 未安装有关')
    assert.equal(claims[0].kind, 'antipattern')
    assert.equal(claims[0].support[0].seq, 4)
    assert.equal(claims[0].support[0].quote, 'pnpm 未安装')
  } finally {
    service.dispose()
  }
})

test('memory:recall TVR phase reads raw evidence from live session snapshot events', async () => {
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
    const payload = {
      agent: {
        id: 's1',
        session: {
          snapshotEvents: () => [
            { type: 'user/message', seq: 2, data: { role: 'user', content: [{ type: 'text', text: '原始证据：src/app.ts 的修复需要保留回归测试。' }], source: { kind: 'user' } } },
            { type: 'user/message', seq: 7, data: { role: 'user', content: [{ type: 'text', text: '修复 src/app.ts 崩溃' }], source: { kind: 'user' } } },
          ],
        },
      },
      messages: [{ role: 'user', content: [{ type: 'text', text: '修复 src/app.ts 崩溃' }], source: { kind: 'user' } }],
    }
    const decision = { kind: 'enter', messages: payload.messages }
    const evidenceBySeq = evidenceBySeqOf(payload)
    assert.equal(evidenceBySeq.get(2), '原始证据：src/app.ts 的修复需要保留回归测试。')
    const input = readDshPreStep(payload, decision)
    assert.ok(input)
    assert.equal(input.sessionId, 's1')
    assert.equal(input.evidenceBySeq?.get(2), '原始证据：src/app.ts 的修复需要保留回归测试。')
    const result = await core.applyPreStep(input)
    const out = withDshDecisionMessages(decision, result.messages, result.changed)
    assert.equal(result.changed, true)
    assert.notEqual(out, decision)
    assert.equal(out.messages.length, 2)
    const injected = out.messages[1]
    assert.match(injected.content[0].text, /原文证据 seq=2/)
    assert.match(injected.content[0].text, /src\/app\.ts 的修复需要保留回归测试/)
    assert.deepEqual(injected.source.evidenceSeqs, [2])
  } finally {
    service.dispose()
  }
})

test('memory tools manage lifecycle and pinned core memory within the current workspace scope', async () => {
  const base = mkdtempSync(join(tmpdir(), 'dsh-memory-lifecycle-tools-'))
  const rootA = join(base, 'workspace-a')
  const rootB = join(base, 'workspace-b')
  mkdirSync(rootA)
  mkdirSync(rootB)
  let service
  try {
    const core = createContextCore({ config: { injectionBudgetTokens: 500 } })
    const services = new Map()
    const tools = []
    services.set('contextCore', core)
    services.set('tools', { register: (tool) => { tools.push(tool); return () => undefined } })
    const cwdByAgent = new Map([['sA', rootA], ['sB', rootB]])
    services.set('workingDirectory', { ensure: (agent) => cwdByAgent.get(agent?.id) })
    const ctx = {
      get: (name) => services.get(name),
      provide: (name, value) => services.set(name, value),
    }
    apply(ctx, { persist: false, extractOnTurnEnd: false, recallerId: 'lexical-recall' })
    service = services.get('contextMemory')
    const byName = new Map(tools.map((tool) => [tool.name, tool]))
    assert.deepEqual([...byName.keys()], [
      'memory_search', 'memory_mark', 'memory_pin', 'memory_supersede',
      'memory_invalidate', 'memory_adjudicate', 'memory_consolidate', 'memory_extract_now',
    ])

    const scopeA = workspaceScopeKey(realpathSync.native(rootA))
    const scopeB = workspaceScopeKey(realpathSync.native(rootB))
    const execA = { agent: { id: 'sA' } }
    const coreClaim = service.remember({ text: 'core pinned rule token', kind: 'rule', scopeKey: scopeA })
    const oldClaim = service.remember({ text: 'legacy deployment token', kind: 'rule', scopeKey: scopeA })
    const replacement = service.remember({ text: 'current deployment token', kind: 'rule', scopeKey: scopeA })
    const hidden = service.remember({ text: 'hidden other project token', kind: 'rule', scopeKey: scopeB })

    const pinned = await byName.get('memory_pin').execute({ id: coreClaim.id }, execA)
    assert.equal(pinned.ok, true)
    assert.equal(pinned.changed, true)
    assert.equal(service.store.get(coreClaim.id)?.pinned, true)
    assert.deepEqual(
      await byName.get('memory_pin').execute({ id: hidden.id }, execA),
      { ok: false, error: 'not-found' },
    )
    assert.equal(service.store.get(hidden.id)?.pinned, undefined)

    const messages = [{ role: 'user', content: [{ type: 'text', text: 'plain unrelated question' }], source: { kind: 'user' } }]
    const injected = await core.applyPreStep({
      sessionId: 'sA',
      scopeKey: scopeA,
      claimed: messages,
      decisionMessages: messages,
    })
    assert.equal(injected.changed, true)
    assert.equal(injected.messages.length, 2)
    assert.equal(injected.messages[0].source.form, 'core')
    assert.match(injected.messages[0].content[0].text, /core pinned rule token/)
    assert.doesNotMatch(injected.messages[0].content[0].text, /hidden other project/)

    const superseded = await byName.get('memory_supersede').execute(
      { id: oldClaim.id, by: replacement.id, reason: 'migrated' },
      execA,
    )
    assert.equal(superseded.ok, true)
    assert.equal(service.store.get(oldClaim.id)?.state, 'invalidated')
    assert.equal(service.store.get(oldClaim.id)?.supersededBy, replacement.id)
    assert.deepEqual(
      await byName.get('memory_supersede').execute({ id: replacement.id, by: hidden.id }, execA),
      { ok: false, error: 'not-found' },
    )

    const allManaged = await byName.get('memory_search').execute({ query: 'legacy deployment token' }, execA)
    assert.equal(allManaged.ok, true)
    assert.equal(allManaged.claims[0]?.id, oldClaim.id)
    assert.equal(allManaged.claims[0]?.state, 'invalidated')
    const activeOnly = await byName.get('memory_search').execute({ query: 'legacy deployment token', includeInactive: false }, execA)
    assert.deepEqual(activeOnly.claims, [])
    const hiddenSearch = await byName.get('memory_search').execute({ query: 'hidden other project' }, execA)
    assert.deepEqual(hiddenSearch.claims, [])

    const invalidated = await byName.get('memory_invalidate').execute(
      { id: replacement.id, reason: 'superseded manually' },
      execA,
    )
    assert.equal(invalidated.ok, true)
    assert.equal(service.store.get(replacement.id)?.state, 'invalidated')

    const winner = service.remember({ text: 'adjudication winner token', kind: 'fact', scopeKey: scopeA })
    const loser = service.remember({ text: 'adjudication loser token', kind: 'fact', scopeKey: scopeA })
    assert.equal(service.updateState(winner.id, 'disputed', scopeA).ok, true)
    const adjudicated = await byName.get('memory_adjudicate').execute(
      { claimIds: [winner.id, loser.id], winnerId: winner.id, reason: 'latest evidence' },
      execA,
    )
    assert.equal(adjudicated.ok, true)
    assert.equal(adjudicated.adjudication.winnerId, winner.id)
    assert.equal(service.store.get(winner.id)?.state, 'observed')
    assert.equal(service.store.get(loser.id)?.state, 'invalidated')
    assert.equal(service.adjudications().length, 1)
  } finally {
    service?.dispose()
    rmSync(base, { recursive: true, force: true })
  }
})

test('memory lifecycle and adjudication records persist and reload from the memory row storage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-memory-lifecycle-persist-'))
  const file = join(dir, 'claims.json')
  let firstService
  let secondService
  try {
    const host = () => {
      const services = new Map()
      const ctx = {
        get: (name) => services.get(name),
        provide: (name, value) => services.set(name, value),
      }
      services.set('contextCore', createContextCore())
      apply(ctx, { persist: true, storagePath: file, extractOnTurnEnd: false })
      return services.get('contextMemory')
    }
    firstService = host()
    const oldClaim = firstService.remember({ text: 'persist old rule', kind: 'rule', scopeKey: 'w:/p' })
    const replacement = firstService.remember({ text: 'persist replacement rule', kind: 'rule', scopeKey: 'w:/p' })
    assert.equal(firstService.supersede(oldClaim.id, replacement.id, 'w:/p').ok, true)
    const winner = firstService.remember({ text: 'persist winner', kind: 'rule', scopeKey: 'w:/p' })
    const loser = firstService.remember({ text: 'persist loser', kind: 'rule', scopeKey: 'w:/p' })
    assert.equal(firstService.updateState(winner.id, 'disputed', 'w:/p').ok, true)
    const adjudicated = firstService.adjudicate({
      claimIds: [winner.id, loser.id],
      winnerId: winner.id,
      reason: 'persist this adjudication',
    }, 'w:/p')
    assert.equal(adjudicated.ok, true)
    assert.equal(firstService.pin(winner.id, true, 'w:/p').ok, true)
    firstService.dispose()

    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.version, 2)
    assert.equal(raw.claims.length, 4)
    assert.equal(raw.adjudications.length, 1)
    assert.equal(raw.adjudications[0].winnerId, winner.id)
    assert.equal(raw.claims.find((claim) => claim.id === winner.id).pinned, true)

    secondService = host()
    assert.equal(secondService.listClaims().length, 4)
    assert.equal(secondService.store.get(oldClaim.id)?.state, 'invalidated')
    assert.equal(secondService.store.get(oldClaim.id)?.supersededBy, replacement.id)
    assert.equal(secondService.adjudications().length, 1)
    assert.equal(secondService.adjudications()[0]?.reason, 'persist this adjudication')
    assert.equal(secondService.store.get(winner.id)?.pinned, true)
  } finally {
    secondService?.dispose()
    firstService?.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})
