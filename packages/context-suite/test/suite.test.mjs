import test from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyCore } from '@morning-start/dsh-context-core'
import { apply as applyCompression } from '@morning-start/dsh-context-compression'
import { apply as applyMemory } from '@morning-start/dsh-context-memory'
import { apply as applyProvider } from '@morning-start/dsh-context-provider'
import { apply as applyToolOutput } from '@morning-start/dsh-context-tool-output'
import { apply as applySuite, CONTEXT_SUITE_SERVICE } from '../dist/index.js'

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
  applyMemory(host.ctx, {})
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
  applyMemory(host.ctx, {})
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

  const suite = host.services.get(CONTEXT_SUITE_SERVICE)
  assert.equal(suite.status([]).ok, true)
})
