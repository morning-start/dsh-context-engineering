import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  contextModeDistribution,
  contextModeImplementationSupported,
  contextModeLaunch,
} from '@morning-start/dsh-context-core'
import {
  apply,
  BUILTIN_PROVIDER_IDS,
  BUILTIN_PROVIDER_PACKS,
  buildDirectLaunch,
  computeAgentToolDeny,
  contextModeProviderPack,
  createProviderBootstrap,
  createProviderDriver,
  createProviderService,
  normalizeDirectOverride,
  probeDirectRuntime,
  prependPathDirs,
  registerDeclaredSkills,
  resolveBootstrapRoot,
  ProviderRegistry,
  validateDirectSpec,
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

test('provider service records which sessions touched a provider', async () => {
  const driver = {
    start: () => ({ ok: true, handle: 'h' }),
    stop: () => {},
  }
  const service = createProviderService({ driver })
  service.registerProvider(pack('codegraph'))
  await service.startProvider('codegraph', { scope: 'project', sessionId: 's1' })
  assert.deepEqual(service.sessionProviders('s1').map((provider) => provider.id), ['codegraph'])
  assert.equal(service.sessionProviders('s1')[0].state, 'ready')
  assert.deepEqual(service.sessionProviders('s2'), [])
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
  const distribution = contextModeDistribution(process.platform, process.arch, 'context-mode')
  assert.equal(contextMode.manifest.version, distribution.version)
  assert.equal(contextMode.manifest.title, distribution.title)
  assert.equal(contextMode.manifest.scope, 'session')
  const launch = contextModeLaunch(distribution, 'server', process.env)
  assert.equal(contextMode.manifest.mcp.transport, 'stdio')
  assert.equal(contextMode.manifest.mcp.command, launch.command)
  assert.deepEqual(contextMode.manifest.mcp.args, [...launch.args])
  assert.equal(contextMode.manifest.direct.package, distribution.packageName)
  assert.equal(contextMode.manifest.direct.version, distribution.version)
  assert.equal(contextMode.manifest.direct.entry, distribution.entry)
  assert.equal(contextMode.manifest.direct.minVersion, distribution.minNodeVersion)

  const moon = contextModeProviderPack('context-moon')
  if (contextModeImplementationSupported(process.platform, process.arch)) {
    assert.equal(moon.manifest.scope, 'global')
    assert.equal(moon.manifest.mcp, undefined)
    assert.equal(moon.manifest.direct, undefined)
    assert.equal(typeof moon.directTools, 'function')
    const tools = moon.directTools({ ctx: {}, manifest: moon.manifest, scope: 'global' })
    assert.equal(tools.length, 9)
    assert.ok(tools.some((tool) => tool.name === 'mcp__context-mode__ctx_index'))
    assert.ok(tools.some((tool) => tool.name === 'mcp__context-mode__ctx_search'))
    assert.ok(tools.every((tool) => tool.name.startsWith('mcp__context-mode__ctx_')))
  } else {
    assert.equal(moon, contextMode)
  }
  for (const entry of BUILTIN_PROVIDER_PACKS) {
    assert.ok(entry.manifest.id.length > 0)
    assert.ok(entry.manifest.title.length > 0)
    assert.ok(entry.manifest.mcp !== undefined || entry.directTools !== undefined)
  }
})

test('direct runtime validates/normalizes, resolves node entry, probes and overrides driver MCP launch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-provider-direct-'))
  try {
    const pkgDir = join(root, 'node_modules', 'fake-provider')
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'fake-provider', version: '1.2.3' }))
    const entryFile = join(pkgDir, 'entry.mjs')
    writeFileSync(entryFile, '')
    const direct = { runtime: 'node', package: 'fake-provider', version: '1.2.3', entry: 'entry.mjs', args: ['serve'] }
    const manifest = {
      id: 'fake-provider', title: 'Fake', scope: 'project',
      mcp: { transport: 'stdio', command: 'fake', args: ['auto'] },
      direct,
    }
    const normalized = validateDirectSpec(direct, 'fake-provider', manifest.mcp)
    assert.equal(normalized.runtime, 'node')
    const override = normalizeDirectOverride(manifest, { runtime: 'node', executable: process.execPath, entry: entryFile })
    assert.equal(override.entry, entryFile)
    const launch = buildDirectLaunch(manifest, override, { cwd: root })
    assert.equal(launch.command, process.execPath)
    assert.deepEqual(launch.args, [entryFile, 'serve'])
    const probe = probeDirectRuntime(manifest, override, { timeoutMs: 10_000 })
    assert.equal(probe.ok, true)
    assert.equal(probe.versionMatch, true)
    assert.match(probe.message, /检查通过/)

    let mounted
    const host = {
      mount: (config) => {
        mounted = config
        return { ready: Promise.resolve({}), dispose: () => {} }
      },
    }
    const ctx = { get: (name) => (name === 'mcpClientHost' ? host : undefined), logger: { warn: () => {} } }
    const driver = createProviderDriver({
      ctx,
      directOf: (id) => (id === 'fake-provider' ? override : undefined),
    })
    const started = await driver.start({ manifest }, { scope: 'project' })
    assert.equal(started.ok, true)
    assert.equal(mounted.command, process.execPath)
    assert.deepEqual(mounted.args, [entryFile, 'serve'])
    await driver.stop({ manifest }, started.handle, { scope: 'project' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('context-mode implementation configuration defaults upstream and can select context-moon', () => {
  const makeCtx = () => {
    const services = new Map()
    const listeners = new Map()
    const ctx = {
      provide: (name, value) => services.set(name, value),
      get: (name) => services.get(name),
      on: (event, listener) => {
        listeners.set(event, listener)
        return () => listeners.delete(event)
      },
      logger: { warn: () => {} },
    }
    return { ctx, services, listeners }
  }

  const upstream = makeCtx()
  apply(upstream.ctx, { providers: ['context-mode'] })
  const upstreamPack = upstream.services.get('contextProvider').registry.get('context-mode')
  assert.equal(upstreamPack.manifest.scope, 'session')
  assert.ok(upstreamPack.manifest.mcp !== undefined)
  assert.equal(upstreamPack.directTools, undefined)

  const moon = makeCtx()
  apply(moon.ctx, { providers: ['context-mode'], contextModeImplementation: 'context-moon' })
  const moonPack = moon.services.get('contextProvider').registry.get('context-mode')
  if (contextModeImplementationSupported(process.platform, process.arch)) {
    assert.equal(moonPack.manifest.scope, 'global')
    assert.equal(moonPack.manifest.mcp, undefined)
    assert.equal(typeof moonPack.directTools, 'function')
  } else {
    assert.equal(moonPack.manifest.scope, 'session')
  }
})

test('provider direct tools register on the host tools registry and dispose on stop', async () => {
  const registered = []
  const disposed = []
  const ctx = {
    get: (name) => name === 'tools'
      ? {
          register: (tool) => {
            registered.push(tool)
            return () => { disposed.push(tool.name) }
          },
        }
      : undefined,
  }
  const pack = {
    manifest: {
      id: 'direct-probe',
      title: 'Direct probe',
      scope: 'global',
      tools: { deny: ['blocked'] },
    },
    directTools: (context) => {
      assert.equal(context.scope, 'global')
      return [
        {
          name: 'mcp__context-mode__ctx_probe',
          description: 'Probe direct tool',
          parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
          execute: async () => ({ text: 'ok' }),
        },
        {
          name: 'blocked',
          description: 'Denied direct tool',
          parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
          execute: async () => ({ text: 'blocked' }),
        },
      ]
    },
  }
  const driver = createProviderDriver({ ctx })
  const started = await driver.start(pack, { scope: 'global' })
  assert.equal(started.ok, true)
  assert.deepEqual(registered.map((tool) => tool.name), ['mcp__context-mode__ctx_probe'])
  assert.deepEqual(started.handle.directToolNames, ['mcp__context-mode__ctx_probe'])
  await driver.stop(pack, started.handle, { scope: 'global' })
  assert.deepEqual(disposed, ['mcp__context-mode__ctx_probe'])
})

test('provider tools.deny is applied as a combined restriction for ready providers and lifted on stop', async () => {
  const applied = []
  let disposed = 0
  const tools = {
    restrict: (constraint) => {
      applied.push([...constraint.deny])
      return () => { disposed += 1 }
    },
  }
  const driver = {
    start: () => ({ ok: true, handle: 'h' }),
    stop: () => {},
  }
  const service = createProviderService({ driver, tools })
  service.registerProvider(pack('alpha', { scope: 'project', tools: { deny: ['t1', 't2'] } }))
  service.registerProvider(pack('beta', { scope: 'project', tools: { deny: ['t3'] } }))
  await service.startProvider('alpha', { scope: 'project' })
  assert.deepEqual(applied.at(-1), ['mcp__alpha__t1', 'mcp__alpha__t2'])
  await service.startProvider('beta', { scope: 'project' })
  assert.deepEqual(applied.at(-1), ['mcp__alpha__t1', 'mcp__alpha__t2', 'mcp__beta__t3'])
  assert.equal(disposed, 1)
  await service.stopProvider('alpha')
  assert.deepEqual(applied.at(-1), ['mcp__beta__t3'])
  assert.equal(disposed, 2)
  await service.stopProvider('beta')
  assert.equal(applied.length, 3)
  assert.equal(disposed, 3)
})

test('session-scoped providers get independent instances, unique server names and per-session stop', async () => {
  const starts = []
  const stops = []
  const applied = []
  const driver = {
    start: (entry, context) => {
      starts.push({ id: entry.manifest.id, context })
      return { ok: true, handle: context.serverName }
    },
    stop: (entry, handle, context) => {
      stops.push({ handle, context })
    },
  }
  const service = createProviderService({
    driver,
    tools: { restrict: (constraint) => { applied.push([...constraint.deny]); return () => {} } },
  })
  service.registerProvider(pack('session-prov', { scope: 'session', tools: { deny: ['secret'] } }))
  const first = await service.startProvider('session-prov', { scope: 'session', sessionId: 's1', projectRoot: 'C:/p1' })
  const second = await service.startProvider('session-prov', { scope: 'session', sessionId: 's2', projectRoot: 'C:/p2' })
  assert.equal(first.state, 'ready')
  assert.equal(second.state, 'ready')
  assert.notEqual(first.serverName, second.serverName)
  assert.match(first.serverName, /^session-prov-[0-9a-f]{12}$/)
  assert.equal(first.handle, first.serverName)
  assert.equal(starts.length, 2)
  assert.deepEqual(applied.at(-1), [`mcp__${first.serverName}__secret`, `mcp__${second.serverName}__secret`].sort())
  const reused = await service.startProvider('session-prov', { scope: 'session', sessionId: 's1' })
  assert.equal(reused.serverName, first.serverName)
  assert.equal(starts.length, 2)
  const moved = await service.startProvider('session-prov', { scope: 'session', sessionId: 's1', projectRoot: 'C:/p1-moved' })
  assert.equal(moved.state, 'ready')
  assert.equal(starts.length, 3)
  assert.equal(stops.length, 1)
  assert.equal(stops[0].context.projectRoot, 'c:/p1')
  assert.equal(starts.at(-1).context.projectRoot, 'c:/p1-moved')
  assert.deepEqual(await service.stopSession('s1'), ['session-prov'])
  assert.equal(stops.length, 2)
  assert.equal(stops[1].context.sessionId, 's1')
  assert.equal(service.lifecycle.instancesSnapshot().filter((instance) => instance.id === 'session-prov' && instance.state === 'ready').length, 1)
  assert.deepEqual(await service.stopSession('s2'), ['session-prov'])
  assert.equal(stops.length, 3)
})

test('project-scoped providers get one instance and server name per project root', async () => {
  const starts = []
  const stops = []
  const driver = {
    start: (_entry, context) => {
      starts.push(context)
      return { ok: true, handle: context.serverName }
    },
    stop: (_entry, handle, context) => { stops.push({ handle, context }) },
  }
  const service = createProviderService({ driver })
  service.registerProvider(pack('project-prov', { scope: 'project' }))
  const first = await service.startProvider('project-prov', { scope: 'project', projectRoot: 'C:/p1' })
  const second = await service.startProvider('project-prov', { scope: 'project', projectRoot: 'C:/p2' })
  assert.equal(first.state, 'ready')
  assert.equal(second.state, 'ready')
  assert.notEqual(first.serverName, second.serverName)
  assert.match(first.serverName, /^project-prov-[0-9a-f]{12}$/)
  const reused = await service.startProvider('project-prov', { scope: 'project', projectRoot: 'C:/p1' })
  assert.equal(reused.serverName, first.serverName)
  const variant = await service.startProvider('project-prov', { scope: 'project', projectRoot: 'c:\\p1\\' })
  assert.equal(variant.serverName, first.serverName)
  assert.equal(starts.length, 2)
  assert.equal(await service.stopProvider('project-prov'), true)
  assert.equal(stops.length, 2)
})

test('bootstrap roots resolve to the nearest git/serena project root', () => {
  const base = mkdtempSync(join(tmpdir(), 'dsh-provider-roots-'))
  try {
    const repo = join(base, 'repo')
    const deep = join(repo, 'packages', 'nested')
    mkdirSync(deep, { recursive: true })
    mkdirSync(join(repo, '.git'), { recursive: true })
    assert.equal(resolveBootstrapRoot('codegraph', deep), resolve(repo))
    assert.equal(resolveBootstrapRoot('sidegraph', deep), resolve(repo))
    assert.equal(resolveBootstrapRoot('cocoindex-code', deep), resolve(repo))
    assert.equal(resolveBootstrapRoot('serena', deep), resolve(repo))
    const plain = join(base, 'plain', 'child')
    mkdirSync(join(base, 'plain', '.serena'), { recursive: true })
    mkdirSync(plain, { recursive: true })
    writeFileSync(join(base, 'plain', '.serena', 'project.yml'), 'project')
    assert.equal(resolveBootstrapRoot('serena', plain), resolve(join(base, 'plain')))
    assert.equal(resolveBootstrapRoot('codegraph', plain), plain)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('provider bootstrap runs fixed project setup single-flight and reports readiness/install needs', async () => {
  let codegraphReady = false
  const calls = []
  const bootstrap = createProviderBootstrap({
    exists: (path) => path.replace(/\\/g, '/').endsWith('/.codegraph') ? codegraphReady : false,
    exec: async (spec) => {
      calls.push([spec.command, ...(spec.args ?? [])])
      await new Promise((resolve) => setTimeout(resolve, 5))
      codegraphReady = true
      return { ok: true, code: 0, stdout: 'indexed', stderr: '', timedOut: false }
    },
  })
  const [first, second] = await Promise.all([
    bootstrap.ensure('codegraph', 'C:/ProjectA'),
    bootstrap.ensure('codegraph', 'c:\\projecta\\'),
  ])
  assert.equal(first.state, 'ready')
  assert.equal(second.state, 'ready')
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['codegraph', 'init', '-y', 'c:/projecta'])
  assert.equal(bootstrap.isReady('codegraph', 'C:/ProjectA'), true)
  assert.equal((await bootstrap.ensure('codegraph', 'C:/ProjectA')).state, 'ready')
  assert.equal(calls.length, 1)

  const missing = createProviderBootstrap({
    exists: () => false,
    exec: async () => ({ ok: false, code: -1, stdout: '', stderr: '', timedOut: false, error: 'command not found: codegraph' }),
  })
  const needs = await missing.ensure('codegraph', 'C:/p')
  assert.equal(needs.state, 'needs-install')
  assert.match(needs.command, /npm install -g @colbymchenry\/codegraph@1\.6\.7/)

  let serenaMarker = false
  const serena = createProviderBootstrap({
    exists: (path) => path.replace(/\\/g, '/').endsWith('/.serena/project.yml') ? serenaMarker : false,
    exec: async () => {
      serenaMarker = true
      return { ok: false, code: -1, stdout: '', stderr: 'timeout', timedOut: true }
    },
  })
  const warm = await serena.ensure('serena', 'C:/p')
  assert.equal(warm.state, 'ready')
  assert.match(warm.message, /符号索引未完成/)
})

test('bootstrap cancel aborts a running setup and records skipped', async () => {
  let started
  const startedPromise = new Promise((resolve) => { started = resolve })
  const bootstrap = createProviderBootstrap({
    exists: () => false,
    exec: (spec) => new Promise((resolve) => {
      started()
      spec.signal.addEventListener('abort', () => {
        resolve({ ok: false, code: -1, stdout: '', stderr: '', timedOut: false, aborted: true, error: 'aborted' })
      }, { once: true })
    }),
  })
  const running = bootstrap.ensure('codegraph', 'C:/cancel-root')
  await startedPromise
  assert.equal(bootstrap.get('codegraph', 'C:/cancel-root').state, 'running')
  assert.equal(bootstrap.cancel('codegraph', 'c:\\cancel-root\\'), true)
  const result = await running
  assert.equal(result.state, 'skipped')
  assert.equal(result.message, '初始化已取消')
  assert.equal(bootstrap.cancel('codegraph', 'C:/cancel-root'), false)
})

test('bootstrap refreshes a ready CodeGraph project after TTL using sync', async () => {
  let now = 1_000
  let marker = false
  const calls = []
  const bootstrap = createProviderBootstrap({
    now: () => now,
    readyTtlMs: 1_000,
    exists: (path) => path.replace(/\\/g, '/').endsWith('/.codegraph') ? marker : false,
    exec: async (spec) => {
      calls.push(spec.args)
      if (spec.args?.includes('init')) {
        marker = true
        return { ok: true, code: 0, stdout: '', stderr: '', timedOut: false }
      }
      return { ok: false, code: 1, stdout: '', stderr: 'sync failed', timedOut: false }
    },
  })
  const first = await bootstrap.ensure('codegraph', 'C:/refresh-root')
  assert.equal(first.state, 'ready')
  const fresh = await bootstrap.ensure('codegraph', 'C:/refresh-root')
  assert.equal(fresh.state, 'ready')
  assert.equal(calls.length, 1)
  now = 2_500
  const refreshed = await bootstrap.ensure('codegraph', 'C:/refresh-root')
  assert.equal(refreshed.state, 'ready')
  assert.match(refreshed.message, /同步失败/)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1], ['sync', 'c:/refresh-root'])
})

test('bootstrap needs-install exposes a fixed install command and install() retries setup', async () => {
  let installed = false
  let marker = false
  const calls = []
  const bootstrap = createProviderBootstrap({
    exists: (path) => path.replace(/\\/g, '/').endsWith('/.codegraph') ? marker : false,
    exec: async (spec) => {
      calls.push([spec.command, ...(spec.args ?? [])])
      if (spec.command === 'npm') {
        installed = true
        return { ok: true, code: 0, stdout: 'installed', stderr: '', timedOut: false }
      }
      if (!installed) return { ok: false, code: -1, stdout: '', stderr: '', timedOut: false, error: 'command not found: codegraph' }
      marker = true
      return { ok: true, code: 0, stdout: 'indexed', stderr: '', timedOut: false }
    },
  })
  const needs = await bootstrap.ensure('codegraph', 'C:/install-root')
  assert.equal(needs.state, 'needs-install')
  assert.deepEqual(needs.install, { command: 'npm', args: ['install', '-g', '@colbymchenry/codegraph@1.6.7'] })
  const ready = await bootstrap.install('codegraph', 'c:\\install-root\\')
  assert.equal(ready.state, 'ready')
  assert.equal(calls[1][0], 'npm')
  assert.equal(calls[2][0], 'codegraph')
})

test('CocoIndex and Sidegraph bootstrap run fixed commands, create markers and gitignore entries', async () => {
  const cocoRoot = mkdtempSync(join(tmpdir(), 'dsh-coco-bootstrap-'))
  const sideRoot = mkdtempSync(join(tmpdir(), 'dsh-side-bootstrap-'))
  try {
    const cocoCalls = []
    const coco = createProviderBootstrap({
      exec: async (spec) => {
        cocoCalls.push({ args: spec.args, env: spec.env })
        if (spec.args?.includes('init') === true) {
          mkdirSync(join(cocoRoot, '.cocoindex_code'), { recursive: true })
          writeFileSync(join(cocoRoot, '.cocoindex_code', 'settings.yml'), 'settings')
        }
        if (spec.args?.includes('index') === true) {
          writeFileSync(join(cocoRoot, '.cocoindex_code', 'target_sqlite.db'), 'db')
        }
        return { ok: true, code: 0, stdout: '', stderr: '', timedOut: false }
      },
    })
    const cocoProgress = await coco.ensure('cocoindex-code', cocoRoot)
    assert.equal(cocoProgress.state, 'ready')
    assert.equal(cocoCalls.length, 2)
    assert.equal(cocoCalls[0].env.COCOINDEX_DISABLE_USAGE_TRACKING, '1')
    assert.match(cocoCalls[0].args.join(' '), /ccc init/)
    assert.match(cocoCalls[1].args.join(' '), /ccc index/)
    assert.match(readFileSync(join(cocoRoot, '.gitignore'), 'utf8'), /\.cocoindex_code\//)
    assert.equal(coco.isGated('cocoindex-code'), true)

    const sideCalls = []
    const side = createProviderBootstrap({
      exec: async (spec) => {
        sideCalls.push(spec.command)
        if (spec.command === 'graphify') {
          mkdirSync(join(sideRoot, 'graphify-out'), { recursive: true })
          writeFileSync(join(sideRoot, 'graphify-out', 'graph.json'), '{}')
        }
        if (spec.command === 'uvx') mkdirSync(join(sideRoot, '.sidegraph'), { recursive: true })
        return { ok: true, code: 0, stdout: '', stderr: '', timedOut: false }
      },
    })
    const sideProgress = await side.ensure('sidegraph', sideRoot)
    assert.equal(sideProgress.state, 'ready')
    assert.deepEqual(sideCalls, ['graphify', 'uvx'])
    assert.match(readFileSync(join(sideRoot, '.gitignore'), 'utf8'), /graphify-out\//)
    assert.equal(existsSync(join(sideRoot, '.sidegraph')), true)
  } finally {
    rmSync(cocoRoot, { recursive: true, force: true })
    rmSync(sideRoot, { recursive: true, force: true })
  }
})

test('computeAgentToolDeny hides other sessions MCP tools and applies own manifest deny', () => {
  const instances = [
    { id: 'context-mode', scope: 'session', state: 'ready', sessionId: 's1', serverName: 'cm-aaaa', instanceKey: 'k1' },
    { id: 'context-mode', scope: 'session', state: 'ready', sessionId: 's2', serverName: 'cm-bbbb', instanceKey: 'k2' },
    { id: 'context-mode', scope: 'session', state: 'starting', sessionId: 's3', serverName: 'cm-cccc', instanceKey: 'k3' },
  ]
  const tools = ['mcp__cm-aaaa__own', 'mcp__cm-aaaa__secret', 'mcp__cm-bbbb__other', 'mcp__cm-bbbb__second', 'read']
    .map((name) => ({ name }))
  const deny = computeAgentToolDeny({
    agentId: 's1', allTools: tools, instances,
    denyOf: (id) => id === 'context-mode' ? ['secret'] : [],
  })
  assert.deepEqual(deny, ['mcp__cm-aaaa__secret', 'mcp__cm-bbbb__other', 'mcp__cm-bbbb__second'])
  assert.ok(!deny.includes('mcp__cm-aaaa__own'))
  assert.ok(!deny.includes('read'))
  assert.deepEqual(computeAgentToolDeny({ agentId: 's9', allTools: tools, instances: [], denyOf: () => [] }), [])
})

test('computeAgentToolDeny isolates project instances by the agent project root', () => {
  const instances = [
    { id: 'project-prov', scope: 'project', state: 'ready', projectRoot: 'C:/p1', serverName: 'pj1', instanceKey: 'p1' },
    { id: 'project-prov', scope: 'project', state: 'ready', projectRoot: 'C:/p2', serverName: 'pj2', instanceKey: 'p2' },
  ]
  const tools = ['mcp__pj1__own', 'mcp__pj1__blocked', 'mcp__pj2__other', 'mcp__pj2__second', 'read']
    .map((name) => ({ name }))
  const deny = computeAgentToolDeny({
    agentId: 's1', agentProjectRoot: 'c:\\p1\\', allTools: tools, instances,
    denyOf: (id) => id === 'project-prov' ? ['blocked'] : [],
  })
  assert.deepEqual(deny, ['mcp__pj1__blocked', 'mcp__pj2__other', 'mcp__pj2__second'])
  assert.ok(!deny.includes('mcp__pj1__own'))
  assert.deepEqual(computeAgentToolDeny({ agentId: 's1', allTools: tools, instances, denyOf: () => [] }), [])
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
  assert.equal(service.lifecycle.stateOf('probe'), 'registered')
  assert.equal(calls.mount.length, 0, 'boot must not mount the MCP server')
  const hook = listeners.get('agent/pre-step')
  assert.equal(typeof hook, 'function')
  const rejected = { kind: 'exit' }
  assert.equal(await hook({ agent: { id: 's1', session: { id: 's1' } } }, async () => rejected), rejected)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(calls.mount.length, 0, 'a rejected step must not start the MCP server')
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

test('skills-only provider reports a missing skills registry and unknown built-ins warn', async () => {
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
  assert.match(failed.lastError, /skills registry/)
  assert.ok(warnings.some((message) => message.includes('unknown built-in provider')))
  assert.equal(service.status().providers.find((entry) => entry.id === 'skill-only').lastError !== null, true)
})

test('skills provider loads SKILL.md and registers it with the host skills service', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-context-skill-'))
  const skillDir = join(root, 'provider-probe-skill')
  mkdirSync(skillDir)
  const skillFile = join(skillDir, 'SKILL.md')
  writeFileSync(skillFile, ['---', 'name: provider-probe-skill', 'description: Probe skill for provider verification', 'when_to_use: when verifying provider skills', '---', '', 'Use this skill body.'].join('\n'), 'utf8')
  try {
    const registered = []
    const unregistered = []
    const services = new Map([['skills', {
      register: (skill) => {
        registered.push(skill)
        return () => { unregistered.push(skill.name) }
      },
      list: async () => [],
    }]])
    const ctx = { provide: (name, value) => services.set(name, value), get: (name) => services.get(name), on: () => () => {} }
    apply(ctx, { providers: [{ id: 'skill-probe', title: 'Skill Probe', scope: 'skills', skills: [skillDir] }] })
    const service = services.get('contextProvider')
    const started = await service.startProvider('skill-probe', { scope: 'skills' })
    assert.equal(started.state, 'ready')
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'provider-probe-skill')
    assert.equal(registered[0].description, 'Probe skill for provider verification')
    assert.equal(registered[0].whenToUse, 'when verifying provider skills')
    assert.equal(registered[0].content, 'Use this skill body.')
    assert.equal(registered[0].source, 'custom')
    assert.equal(registered[0].provider, 'skill-probe')
    assert.equal(registered[0].path, skillFile)
    assert.deepEqual(registered[0].resourceBase, { kind: 'directory', path: skillDir })
    assert.deepEqual(started.handle.skillNames, ['provider-probe-skill'])
    assert.equal(await service.stopProvider('skill-probe'), true)
    assert.deepEqual(unregistered, ['provider-probe-skill'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('skills provider accepts existing skill names and fails on unknown names', async () => {
  const registered = []
  const services = new Map([['skills', {
    register: (skill) => {
      registered.push(skill)
      return () => {}
    },
    list: async () => [{ name: 'existing-skill' }],
  }]])
  const ctx = { provide: (name, value) => services.set(name, value), get: (name) => services.get(name), on: () => () => {} }
  apply(ctx, {
    providers: [
      { id: 'existing-probe', title: 'Existing', scope: 'skills', skills: ['existing-skill'] },
      { id: 'missing-probe', title: 'Missing', scope: 'skills', skills: ['missing-skill'] },
    ],
  })
  const service = services.get('contextProvider')
  const existing = await service.startProvider('existing-probe', { scope: 'skills' })
  assert.equal(existing.state, 'ready')
  assert.equal(registered.length, 0)
  const missing = await service.startProvider('missing-probe', { scope: 'skills' })
  assert.equal(missing.state, 'failed')
  assert.match(missing.lastError, /skill not found: missing-skill/)
})

test('provider with both mcp and skills releases both halves on stop', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-context-skill-'))
  const skillDir = join(root, 'mixed-skill')
  mkdirSync(skillDir)
  writeFileSync(join(skillDir, 'SKILL.md'), ['---', 'name: mixed-skill', 'description: Mixed provider skill', '---', '', 'Mixed body.'].join('\n'), 'utf8')
  try {
    const calls = { dispose: 0, unregistered: 0 }
    const services = new Map([
      ['mcpClientHost', { mount: () => ({ ready: Promise.resolve({}), dispose: async () => { calls.dispose += 1 } }) }],
      ['skills', {
        register: () => () => { calls.unregistered += 1 },
        list: async () => [],
      }],
    ])
    const ctx = { provide: (name, value) => services.set(name, value), get: (name) => services.get(name), on: () => () => {} }
    apply(ctx, {
      providers: [{
        id: 'mixed-probe',
        title: 'Mixed Probe',
        scope: 'global',
        mcp: { transport: 'stdio', command: 'node' },
        skills: [skillDir],
      }],
    })
    const service = services.get('contextProvider')
    const started = await service.startProvider('mixed-probe', { scope: 'global' })
    assert.equal(started.state, 'ready')
    assert.equal(await service.stopProvider('mixed-probe'), true)
    assert.equal(calls.dispose, 1)
    assert.equal(calls.unregistered, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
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

test('driver uses a context-supplied scoped skills registry for session providers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-scoped-skill-'))
  const skillDir = join(root, 'scoped-skill')
  mkdirSync(skillDir)
  writeFileSync(join(skillDir, 'SKILL.md'), ['---', 'name: scoped-skill', 'description: Scoped skill', '---', '', 'Body.'].join('\n'))
  try {
    const registered = []
    const unregistered = []
    const scopedSkills = {
      register: (skill) => { registered.push(skill.name); return () => { unregistered.push(skill.name) } },
      list: () => [],
    }
    let rootSkillsAsked = false
    const driver = createProviderDriver({
      ctx: { get: (name) => { if (name === 'skills') rootSkillsAsked = true; return undefined }, logger: { warn: () => {} } },
    })
    const pack = { manifest: { id: 'scoped-skill', title: 'Scoped Skill', scope: 'session', skills: [skillDir] } }
    const started = await driver.start(pack, { scope: 'session', sessionId: 's1', skills: scopedSkills })
    assert.equal(started.ok, true)
    assert.deepEqual(registered, ['scoped-skill'])
    assert.equal(rootSkillsAsked, false)
    await driver.stop(pack, started.handle, { scope: 'session', sessionId: 's1', skills: scopedSkills })
    assert.deepEqual(unregistered, ['scoped-skill'])
    const skipped = await driver.start(pack, { scope: 'session', sessionId: 's2', skills: scopedSkills, skipSkills: true })
    assert.equal(skipped.ok, true)
    assert.deepEqual(registered, ['scoped-skill'])
    const scopedDisposers = []
    const names = await registerDeclaredSkills(pack, scopedSkills, scopedDisposers, false)
    assert.deepEqual(names, ['scoped-skill'])
    assert.deepEqual(registered, ['scoped-skill', 'scoped-skill'])
    for (const dispose of scopedDisposers) dispose()
    await driver.stop(pack, skipped.handle, { scope: 'session', sessionId: 's2', skills: scopedSkills })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('bootstrap missing uvx returns a platform-specific fixed install command', async () => {
  const bootstrap = createProviderBootstrap({
    exists: () => false,
    exec: async () => ({ ok: false, code: -1, stdout: '', stderr: '', timedOut: false, error: 'command not found: uvx' }),
  })
  const progress = await bootstrap.ensure('serena', 'C:/uv-root')
  assert.equal(progress.state, 'needs-install')
  assert.ok(progress.install)
  if (process.platform === 'win32') {
    assert.equal(progress.install.command, 'powershell')
    assert.match(progress.install.args.join(' '), /astral\.sh\/uv\/install\.ps1/)
  } else {
    assert.equal(progress.install.command, 'sh')
    assert.match(progress.install.args.join(' '), /astral\.sh\/uv\/install\.sh/)
  }
  assert.match(progress.command, /astral\.sh/)
})

test('prependPathDirs adds existing dirs once and keeps their order', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-path-dirs-'))
  try {
    const first = join(root, 'first')
    const second = join(root, 'second')
    mkdirSync(first)
    mkdirSync(second)
    const existing = process.platform === 'win32' ? 'C:/existing' : '/existing'
    const once = prependPathDirs(existing, [first, second, first], (path) => path === first || path === second)
    const parts = once.split(process.platform === 'win32' ? ';' : ':')
    assert.deepEqual(parts, [first, second, existing])
    const twice = prependPathDirs(once, [first, second], () => true)
    assert.equal(twice, once)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('bootstrap install can be cancelled while its fixed install command is running', async () => {
  let installStarted
  const started = new Promise((resolve) => { installStarted = resolve })
  const bootstrap = createProviderBootstrap({
    exists: () => false,
    exec: (spec) => {
      if (spec.command === 'codegraph') {
        return Promise.resolve({ ok: false, code: -1, stdout: '', stderr: '', timedOut: false, error: 'command not found: codegraph' })
      }
      return new Promise((resolve) => {
        installStarted()
        spec.signal.addEventListener('abort', () => {
          resolve({ ok: false, code: -1, stdout: '', stderr: '', timedOut: false, aborted: true, error: 'aborted' })
        }, { once: true })
      })
    },
  })
  const needs = await bootstrap.ensure('codegraph', 'C:/install-cancel')
  assert.equal(needs.state, 'needs-install')
  const installation = bootstrap.install('codegraph', 'c:/install-cancel')
  await started
  assert.equal(bootstrap.get('codegraph', 'C:/install-cancel').step, '正在安装 codegraph 依赖…')
  assert.equal(bootstrap.cancel('codegraph', 'C:/install-cancel'), true)
  const result = await installation
  assert.equal(result.state, 'skipped')
  assert.equal(result.message, '依赖安装已取消')
})
