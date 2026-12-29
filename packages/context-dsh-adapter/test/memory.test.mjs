import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContextCore } from '@morning-start/dsh-context-core'
import { createMemoryService } from '@morning-start/dsh-context-memory'
import * as memoryRow from '../dist/rows/memory.js'
import { apply } from '../dist/rows/memory.js'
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
  assert.ok(memoryRow.CLAIM_STATES.includes('observed'))
  assert.equal(typeof memoryRow.createMemorySearchTool, 'function')
  assert.equal(typeof memoryRow.createMemoryMarkTool, 'function')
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
      apply(ctx, { persist: true, storagePath: file })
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
  assert.deepEqual(tools.map((tool) => tool.name), ['memory_search', 'memory_mark', 'memory_extract_now'])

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
  assert.deepEqual(tools.map((tool) => tool.name), ['memory_search', 'memory_mark', 'memory_extract_now'])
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
  apply(ctx, { persist: false, extractorId: 'user-model-evidence-extraction' })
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
