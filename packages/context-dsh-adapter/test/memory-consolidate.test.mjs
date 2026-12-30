import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createContextCore } from '@morning-start/dsh-context-core'
import { CONSOLIDATION_ALGORITHM, workspaceScopeKey } from '@morning-start/dsh-context-memory'
import * as memoryRow from '../dist/rows/memory.js'

const apply = memoryRow.apply
const WORKSPACE = join(tmpdir(), 'dsh-memory-consolidation-workspace')
const OTHER_WORKSPACE = join(tmpdir(), 'dsh-memory-consolidation-other')
const SUMMARY = 'Use pnpm consistently for project tests'

function supports(seq, quote) {
  return [{ episode: 'consolidation-session', seq, quote }]
}

function payload(id, cwd, events = []) {
  return {
    agent: {
      id,
      session: {
        id,
        cwd,
        header: { cwd },
        snapshotEvents: () => events,
      },
    },
  }
}

function createHost({ llm, config = {} } = {}) {
  const services = new Map()
  const listeners = new Map()
  const tools = []
  services.set('contextCore', createContextCore())
  services.set('tools', {
    register: (tool) => {
      tools.push(tool)
      return () => undefined
    },
  })
  if (llm !== undefined) services.set('llm', llm)
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
    on: (event, listener) => listeners.set(event, listener),
  }
  apply(ctx, {
    persist: false,
    extractorId: 'user-constraint-extractive',
    model: { mode: 'fixed', provider: 'memory-fixed', model: 'memory-m', maxTokens: 240, temperature: 0 },
    ...config,
  })
  return { services, listeners, tools, service: services.get('contextMemory') }
}

function fakeLlm({ wait } = {}) {
  let calls = 0
  return {
    get calls() {
      return calls
    },
    stream() {
      calls += 1
      return (async function* () {
        if (wait !== undefined) await wait
        yield { type: 'text-delta', text: JSON.stringify({ text: SUMMARY }) }
        yield { type: 'finish', reason: { kind: 'completed' } }
      })()
    },
  }
}

function seedClaims(service, scope = workspaceScopeKey(WORKSPACE)) {
  const first = service.remember({
    text: 'Use pnpm for project tests',
    kind: 'rule',
    scopeKey: scope,
    support: supports(1, 'Use pnpm for project tests'),
  })
  const second = service.remember({
    text: 'Always use pnpm for project tests',
    kind: 'rule',
    scopeKey: scope,
    support: supports(2, 'Always use pnpm for project tests'),
  })
  return { first, second }
}

test('memory_consolidate tool derives a candidate through the memory model and preserves sources', async () => {
  const llm = fakeLlm()
  const host = createHost({ llm })
  const scope = workspaceScopeKey(WORKSPACE)
  const { first, second } = seedClaims(host.service, scope)
  const other = workspaceScopeKey(OTHER_WORKSPACE)
  seedClaims(host.service, other)
  const tool = host.tools.find((entry) => entry.name === 'memory_consolidate')
  assert.ok(tool)
  const result = await tool.execute({ limit: 5 }, payload('manual-session', WORKSPACE))
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.consolidated, 1)
  assert.equal(llm.calls, 1)
  assert.equal(result.created[0].supportCount, 2)
  assert.deepEqual([...result.created[0].fromClaimIds].sort(), [first.id, second.id].sort())
  assert.equal(result.created[0].kind, 'rule')

  const claims = host.service.listClaims()
  const created = claims.find((entry) => entry.id === result.created[0].id)
  assert.equal(created.state, 'candidate')
  assert.equal(created.recordedBy.algorithm, CONSOLIDATION_ALGORITHM)
  assert.equal(created.scopeKey, scope)
  assert.deepEqual(created._store.links.map((link) => link.type), ['derived_from', 'derived_from'])
  assert.equal(claims.filter((entry) => entry.scopeKey === other).length, 2, 'other workspace stays untouched')
  assert.equal(claims.find((entry) => entry.id === first.id).state, 'observed')
  assert.equal(claims.find((entry) => entry.id === second.id).state, 'observed')

  const repeat = await tool.execute({}, payload('manual-session', WORKSPACE))
  assert.equal(repeat.ok, true)
  assert.equal(repeat.consolidated, 0)
  assert.equal(llm.calls, 1)
  assert.equal(host.service.listClaims().length, 5)
})

test('automatic consolidation is opt-in and disabled by default', async () => {
  const llm = fakeLlm()
  const host = createHost({ llm })
  seedClaims(host.service)
  const listener = host.listeners.get('agent/disposed')
  assert.equal(typeof listener, 'function')
  await listener(payload('default-off', WORKSPACE))
  assert.equal(llm.calls, 0)
  assert.equal(host.service.listClaims().length, 2)
})

test('automatic consolidation runs at session end when enabled and reads invalid config safely', async () => {
  const llm = fakeLlm()
  const host = createHost({
    llm,
    config: {
      memoryAuto: { enabled: false },
      autoConsolidate: { enabled: true, limit: 2, threshold: 0.4, maxClaims: 10 },
    },
  })
  seedClaims(host.service)
  const listener = host.listeners.get('agent/disposed')
  await listener(payload('auto-on', WORKSPACE))
  assert.equal(llm.calls, 1)
  const claims = host.service.listClaims()
  assert.equal(claims.length, 3)
  assert.equal(claims.find((entry) => entry.recordedBy?.algorithm === CONSOLIDATION_ALGORITHM).state, 'candidate')
})

test('automatic consolidation is single-flight per workspace scope', async () => {
  let release
  const wait = new Promise((resolve) => { release = resolve })
  const llm = fakeLlm({ wait })
  const host = createHost({
    llm,
    config: {
      memoryAuto: { enabled: false },
      autoConsolidate: { enabled: true, limit: 5, threshold: 0.45, maxClaims: 60 },
    },
  })
  seedClaims(host.service)
  const listener = host.listeners.get('agent/disposed')
  const first = listener(payload('auto-first', WORKSPACE))
  for (let attempt = 0; attempt < 100 && llm.calls === 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.equal(llm.calls, 1)
  const second = listener(payload('auto-second', WORKSPACE))
  release()
  await Promise.all([first, second])
  assert.equal(llm.calls, 1)
  assert.equal(host.service.listClaims().length, 3)
})

test('automatic consolidation model failure is isolated and leaves sources intact', async () => {
  const llm = {
    stream: () => (async function* () {
      throw new Error('provider unavailable')
    })(),
  }
  const host = createHost({
    llm,
    config: {
      memoryAuto: { enabled: false },
      autoConsolidate: { enabled: true },
    },
  })
  seedClaims(host.service)
  const listener = host.listeners.get('agent/disposed')
  await assert.doesNotReject(async () => listener(payload('auto-fail', WORKSPACE)))
  assert.equal(host.service.listClaims().length, 2)
})
