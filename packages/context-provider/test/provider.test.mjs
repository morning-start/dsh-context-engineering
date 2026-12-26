import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  createProviderService,
  ProviderRegistry,
} from '../dist/index.js'

const pack = (id, overrides = {}) => ({
  manifest: {
    id,
    title: id,
    scope: 'project',
    mcp: { transport: 'stdio', command: 'x' },
    ...overrides,
  },
})

test('registry validates, rejects duplicates, filters by scope', () => {
  const registry = new ProviderRegistry()
  registry.register(pack('codegraph'))
  assert.throws(() => registry.register(pack('codegraph')), /already registered/)
  assert.throws(() => registry.register({ manifest: { id: 'Bad', title: '', scope: 'x' } }))
  registry.register(pack('ctx7', { scope: 'global', mcp: { transport: 'streamable-http', url: 'https://example.test/mcp' } }))
  assert.equal(registry.listByScope('project').length, 1)
  assert.equal(registry.summaries().find((s) => s.id === 'ctx7').hasMcp, true)
})

test('lifecycle: lazy start, single-flight, failure retry, stop', async () => {
  let starts = 0
  let stops = 0
  let shouldFail = true
  const driver = {
    async start() {
      starts += 1
      await new Promise((resolve) => setTimeout(resolve, 5))
      if (shouldFail) return { ok: false, reason: 'not-ready', message: 'missing tool' }
      return { ok: true, handle: { pid: starts } }
    },
    async stop() {
      stops += 1
    },
  }
  const service = createProviderService({ driver, now: () => 1_000 })
  service.registerProvider(pack('codegraph'))
  assert.equal(service.lifecycle.stateOf('codegraph'), 'registered')

  const [first, second] = await Promise.all([
    service.startProvider('codegraph', { scope: 'project' }),
    service.startProvider('codegraph', { scope: 'project' }),
  ])
  assert.equal(starts, 1)
  assert.equal(first.state, 'failed')
  assert.equal(second.state, 'failed')
  assert.equal(first.lastError, 'missing tool')

  shouldFail = false
  const ready = await service.startProvider('codegraph', { scope: 'project' })
  assert.equal(ready.state, 'ready')
  assert.equal(ready.handle.pid, 2)
  const reused = await service.startProvider('codegraph', { scope: 'project' })
  assert.equal(reused.state, 'ready')
  assert.equal(starts, 2)

  assert.equal(await service.stopProvider('codegraph'), true)
  assert.equal(stops, 1)
  assert.equal(service.lifecycle.stateOf('codegraph'), 'stopped')
  assert.equal(await service.stopProvider('codegraph'), false)
})

test('lifecycle: scope mismatch fails without calling the driver; idle sweep stops stale providers', async () => {
  let stopped = []
  const driver = {
    start: () => ({ ok: true, handle: 'h' }),
    stop: (_pack, _handle) => { stopped.push('x') },
  }
  let now = 100
  const service = createProviderService({ driver, now: () => now, config: { idleMs: 50 } })
  service.registerProvider(pack('codegraph'))
  const mismatch = await service.startProvider('codegraph', { scope: 'session' })
  assert.equal(mismatch.state, 'failed')
  assert.match(mismatch.lastError, /scope-mismatch/)

  now = 200
  assert.equal((await service.startProvider('codegraph', { scope: 'project' })).state, 'ready')
  assert.deepEqual(await service.idleSweep(249), [])
  assert.deepEqual(await service.idleSweep(251), ['codegraph'])
  assert.equal(stopped.length, 1)
})

test('plugin row provides contextProvider service', () => {
  const services = new Map()
  const ctx = { provide: (name, value) => services.set(name, value), get: (name) => services.get(name) }
  apply(ctx, { idleMs: 1234 })
  const service = services.get('contextProvider')
  assert.ok(service)
  assert.equal(service.status().idleMs, 1234)
})
