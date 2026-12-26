import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  BUILTIN_PROVIDER_IDS,
  BUILTIN_PROVIDER_PACKS,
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

test('built-in provider catalog is valid and exposes expected ids', () => {
  assert.ok(BUILTIN_PROVIDER_IDS.includes('codegraph'))
  assert.ok(BUILTIN_PROVIDER_IDS.includes('context-mode'))
  assert.equal(BUILTIN_PROVIDER_PACKS.length, BUILTIN_PROVIDER_IDS.length)
  const contextMode = BUILTIN_PROVIDER_PACKS.find((entry) => entry.manifest.id === 'context-mode')
  assert.equal(contextMode.manifest.scope, 'session')
  assert.equal(contextMode.manifest.mcp.transport, 'stdio')
  for (const entry of BUILTIN_PROVIDER_PACKS) {
    assert.ok(entry.manifest.id.length > 0)
    assert.ok(entry.manifest.title.length > 0)
    assert.ok(entry.manifest.mcp !== undefined)
  }
})

test('plugin registers configured providers, mounts MCP on pre-step, and disposes on stop', async () => {
  const calls = { validate: [], mount: [], dispose: 0 }
  const host = {
    validate: (input, path) => {
      calls.validate.push({ input, path })
      return { ...input, validated: true }
    },
    mount: (config) => {
      calls.mount.push(config)
      return {
        ready: Promise.resolve({}),
        dispose: async () => {
          calls.dispose += 1
        },
      }
    },
  }
  const services = new Map([['mcpClientHost', host]])
  const listeners = new Map()
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  }
  apply(ctx, {
    startTimeoutMs: 1000,
    providers: [
      {
        id: 'probe',
        title: 'Probe',
        scope: 'global',
        mcp: { transport: 'stdio', command: 'node', args: ['probe.mjs'], env: { A: '1' }, toolLoading: 'eager' },
      },
    ],
  })
  const service = services.get('contextProvider')
  assert.ok(service)
  const hook = listeners.get('agent/pre-step')
  assert.equal(typeof hook, 'function')
  const decision = { kind: 'enter' }
  assert.equal(await hook({ agent: { id: 's1', session: { id: 's1' } } }, async () => decision), decision)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(service.lifecycle.stateOf('probe'), 'ready')
  assert.equal(calls.validate.length, 1)
  assert.deepEqual(calls.validate[0].input, {
    serverName: 'probe',
    transport: 'stdio',
    command: 'node',
    args: ['probe.mjs'],
    env: { A: '1' },
    toolLoading: 'eager',
  })
  assert.equal(calls.mount[0].validated, true)
  assert.equal(await service.stopProvider('probe'), true)
  assert.equal(calls.dispose, 1)
})

test('skills-only providers fail explicitly and unknown built-ins warn', async () => {
  const services = new Map()
  const listeners = new Map()
  const warnings = []
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
    logger: { warn: (message) => warnings.push(message) },
  }
  apply(ctx, {
    providers: [
      { id: 'skill-only', title: 'Skill only', scope: 'skills', skills: ['one'] },
      'not-a-builtin-provider',
    ],
  })
  const service = services.get('contextProvider')
  const failed = await service.startProvider('skill-only', { scope: 'skills' })
  assert.equal(failed.state, 'failed')
  assert.match(failed.lastError, /skills-only/)
  assert.ok(warnings.some((message) => message.includes('unknown built-in provider')))
  assert.equal(service.status().providers.find((entry) => entry.id === 'skill-only').lastError !== null, true)
})

test('autoStart=false registers without a pre-step hook', () => {
  const services = new Map()
  const listeners = new Map()
  const ctx = {
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  }
  apply(ctx, { autoStart: false, providers: ['codegraph'] })
  const service = services.get('contextProvider')
  assert.equal(service.lifecycle.stateOf('codegraph'), 'registered')
  assert.equal(listeners.has('agent/pre-step'), false)
})
