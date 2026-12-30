import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createContextCore } from '@morning-start/dsh-context-core'
import { workspaceScopeKey } from '@morning-start/dsh-context-memory'
import * as memoryRow from '../dist/rows/memory.js'
import { memoryAutoStateFileName } from '../dist/memory/auto.js'

const apply = memoryRow.apply

function createHost(config = {}) {
  const services = new Map()
  const listeners = new Map()
  const tools = []
  services.set('contextCore', createContextCore())
  services.set('tools', { register: (tool) => { tools.push(tool); return () => undefined } })
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
    on: (event, listener) => listeners.set(event, listener),
  }
  apply(ctx, { persist: false, ...config })
  return { services, listeners, tools, service: services.get('contextMemory'), ctx }
}

function userEvent(seq, text) {
  return {
    type: 'user/message',
    seq,
    data: { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
  }
}

function payload(id, events, cwd = 'C:/dsh-memory-auto-workspace') {
  return {
    agent: {
      id,
      session: { id, cwd, snapshotEvents: () => events },
    },
  }
}

async function turn(host, value) {
  return host.listeners.get('agent/turn-stopping')(value)
}

test('memory auto state filenames isolate session and workspace scope', () => {
  assert.notEqual(
    memoryAutoStateFileName('same-session', 'w:c:/workspace/a'),
    memoryAutoStateFileName('same-session', 'w:c:/workspace/b'),
  )
  assert.notEqual(
    memoryAutoStateFileName('session-a', 'w:c:/workspace/a'),
    memoryAutoStateFileName('session-b', 'w:c:/workspace/a'),
  )
})

test('memory auto defaults to ten turns and does not extract on every turn', async () => {
  const host = createHost({ extractorId: 'user-constraint-extractive' })
  const events = [userEvent(1, '必须使用 pnpm 跑测试')]
  const value = payload('default-ten', events)
  try {
    for (let index = 0; index < 9; index += 1) {
      await turn(host, value)
      assert.equal(host.service.listClaims().length, 0, `turn ${index + 1} must stay below the default threshold`)
    }
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 1)
    assert.equal(host.service.listClaims()[0].support[0].seq, 1)
  } finally {
    host.service.dispose()
  }
})

test('memory auto persists the cursor and extracts only events after the last success', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-memory-auto-cursor-'))
  const file = join(dir, 'claims.json')
  const workspace = join(dir, 'workspace')
  mkdirSync(workspace)
  const config = {
    persist: true,
    storagePath: file,
    extractorId: 'user-constraint-extractive',
    memoryAuto: { afterTurns: 1, afterSteps: 0, afterCompressions: 0 },
  }
  try {
    const first = createHost(config)
    const events = [userEvent(1, '必须使用 pnpm 保存游标甲')]
    await turn(first, payload('cursor-session', events, workspace))
    assert.equal(first.service.listClaims().length, 1)
    first.service.dispose()

    const second = createHost(config)
    await turn(second, payload('cursor-session', events, workspace))
    assert.equal(second.service.listClaims().length, 1, 'the persisted cursor prevents re-extracting seq 1')
    events.push(userEvent(2, '必须使用 vitest 保存游标乙'))
    await turn(second, payload('cursor-session', events, workspace))
    const claims = second.service.listClaims()
    assert.equal(claims.length, 2)
    assert.deepEqual(claims.map((claim) => claim.support[0].seq).sort(), [1, 2])
    const scope = workspaceScopeKey(realpathSync.native(workspace))
    const stateFile = join(dirname(file), 'memory-auto', memoryAutoStateFileName('cursor-session', scope))
    const persisted = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.equal(persisted.lastSeq, 2)
    assert.deepEqual(persisted.sinceLast, { turns: 0, steps: 0, compressions: 0 })
    second.service.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('memory auto step threshold is counted on enter and triggers at turn stopping', async () => {
  const host = createHost({
    extractorId: 'user-constraint-extractive',
    memoryAuto: { afterTurns: 0, afterSteps: 2, afterCompressions: 0 },
  })
  const value = payload('step-session', [userEvent(1, '必须使用 pnpm 按步数提取')])
  const preStep = host.listeners.get('agent/pre-step')
  try {
    const enter = async () => ({ kind: 'enter' })
    await preStep(value, enter)
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 0)
    await preStep(value, enter)
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 1)
  } finally {
    host.service.dispose()
  }
})

test('memory auto counts only successful automatic compression runs from the public service', async () => {
  const host = createHost({
    extractorId: 'user-constraint-extractive',
    memoryAuto: { afterTurns: 0, afterSteps: 0, afterCompressions: 2 },
  })
  const successA = { sessionId: 'compression-session', manual: false, result: { ok: true, reason: 'compressed' } }
  const successB = { sessionId: 'compression-session', manual: false, result: { ok: true, reason: 'compressed' } }
  const runs = [
    successA,
    { sessionId: 'compression-session', manual: true, result: { ok: true, reason: 'compressed' } },
    { sessionId: 'compression-session', manual: false, result: { ok: false, reason: 'not-enough-net-saving' } },
    successB,
  ]
  host.services.set('contextCompression', { recentRuns: () => runs })
  const value = payload('compression-session', [userEvent(1, '必须使用 pnpm 按压缩次数提取')])
  try {
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 1)
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 1, 'already observed compression records are not counted twice')
  } finally {
    host.service.dispose()
  }
})

test('memory auto session end bypasses thresholds and manual call respects onAgentCall', async () => {
  const host = createHost({
    extractorId: 'user-constraint-extractive',
    memoryAuto: { afterTurns: 99, onSessionEnd: true, onAgentCall: false },
  })
  const value = payload('end-session', [userEvent(1, '必须使用 pnpm 在会话结束提取')])
  try {
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 0)
    const extract = host.tools.find((tool) => tool.name === 'memory_extract_now')
    const manual = await extract.execute({}, value)
    assert.equal(manual.ok, false)
    assert.match(manual.error, /agent-call-disabled/)
    assert.equal(host.service.listClaims().length, 0)
    await host.listeners.get('agent/disposed')(value)
    assert.equal(host.service.listClaims().length, 1)
  } finally {
    host.service.dispose()
  }
})

test('memory auto failure keeps counters and cursor so the same events retry successfully', async () => {
  const host = createHost({
    extractorId: 'flaky-memory-extractor',
    memoryAuto: { afterTurns: 2, afterSteps: 0, afterCompressions: 0 },
  })
  const calls = []
  let shouldFail = true
  host.service.registerExtractor({
    id: 'flaky-memory-extractor',
    version: 1,
    title: 'Flaky test extractor',
    deterministic: true,
    usesModel: false,
    run: async (request) => {
      calls.push(request.messages.map((message) => message.seq))
      if (shouldFail) throw new Error('temporary extractor failure')
      return {
        claims: [{
          text: 'flaky 提取器最终成功',
          kind: 'rule',
          support: [{ episode: 'ep', seq: request.messages[0].seq, quote: request.messages[0].text }],
        }],
      }
    },
  })
  const value = payload('failure-session', [userEvent(1, '必须重试这次提取')])
  try {
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 0)
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 0)
    assert.equal(calls.length, 1)
    shouldFail = false
    await turn(host, value)
    assert.equal(host.service.listClaims().length, 1)
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1], [1], 'the failed attempt did not advance the cursor past seq 1')
  } finally {
    host.service.dispose()
  }
})

test('memory auto limit batching scans older events without losing or duplicating claims', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-memory-auto-batch-'))
  const file = join(dir, 'claims.json')
  const workspace = join(dir, 'workspace')
  mkdirSync(workspace)
  const host = createHost({
    persist: true,
    storagePath: file,
    extractorId: 'user-constraint-extractive',
    memoryAuto: { afterTurns: 1, afterSteps: 0, afterCompressions: 0 },
    memoryAutoBatchLimit: 5,
    extractorSettingsById: { 'user-constraint-extractive': { maxClaims: 5 } },
  })
  const events = Array.from({ length: 15 }, (_, index) => userEvent(index + 1, `必须使用 pnpm 规则唯一编号${index + 1}`))
  const value = payload('batch-session', events, workspace)
  try {
    await turn(host, value)
    const claims = host.service.listClaims()
    assert.equal(claims.length, 15)
    assert.equal(new Set(claims.map((claim) => claim.text)).size, 15)
    assert.deepEqual(claims.map((claim) => claim.support[0].seq).sort((a, b) => a - b), events.map((event) => event.seq))
    const scope = workspaceScopeKey(realpathSync.native(workspace))
    const stateFile = join(dirname(file), 'memory-auto', memoryAutoStateFileName('batch-session', scope))
    const state = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.equal(state.lastResult.batches, 3)
    assert.equal(state.lastResult.extracted, 15)
    assert.equal(state.lastSeq, 15)
    const extract = host.tools.find((tool) => tool.name === 'memory_extract_now')
    const again = await extract.execute({}, value)
    assert.equal(again.ok, true)
    assert.equal(again.added.length, 0)
    assert.equal(host.service.listClaims().length, 15)
  } finally {
    host.service.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})
