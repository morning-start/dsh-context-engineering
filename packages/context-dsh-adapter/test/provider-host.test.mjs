import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  contextModeDefaultImplementation,
  contextModeProviderPack,
  createProviderDriver,
  normalizeDirectOverride,
  probeDirectRuntime,
  registerDeclaredSkills,
  validateDirectSpec,
} from '../dist/rows/provider.js'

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
  assert.ok(BUILTIN_PROVIDER_IDS.includes('context-engineering'))
  assert.equal(BUILTIN_PROVIDER_IDS.length, 8)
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
  assert.equal(contextMode.manifest.mcp.startupTimeoutMs, 300_000)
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
    assert.ok(entry.manifest.mcp !== undefined || entry.directTools !== undefined || (entry.manifest.skills?.length ?? 0) > 0)
  }
  const byId = new Map(BUILTIN_PROVIDER_PACKS.map((entry) => [entry.manifest.id, entry]))
  for (const id of ['serena', 'sidegraph', 'cocoindex-code']) {
    assert.equal(byId.get(id).manifest.mcp.startupTimeoutMs, 300_000)
  }
  for (const id of ['context7', 'deepwiki']) {
    assert.equal(byId.get(id).manifest.mcp.startupTimeoutMs, 60_000)
    assert.equal(byId.get(id).manifest.mcp.toolCallTimeoutMs, 120_000)
  }
})

test('built-in provider skills are bundled, parsed, prefixed, and rendered for their server name', async () => {
  assert.equal(BUILTIN_PROVIDER_PACKS.reduce((total, entry) => total + (entry.manifest.skills?.length ?? 0), 0), 21)
  const workflow = BUILTIN_PROVIDER_PACKS.find((entry) => entry.manifest.id === 'context-engineering')
  assert.equal(workflow.manifest.scope, 'skills')
  assert.equal(workflow.manifest.mcp, undefined)
  assert.equal(workflow.manifest.skills.length, 1)

  for (const entry of BUILTIN_PROVIDER_PACKS) {
    for (const skillPath of entry.manifest.skills ?? []) {
      assert.equal(existsSync(join(skillPath, 'SKILL.md')), true, `${entry.manifest.id}: missing ${skillPath}`)
      assert.doesNotMatch(skillPath, /dsh-context-lighten/i)
      const source = readFileSync(join(skillPath, 'SKILL.md'), 'utf8')
      assert.match(source, /^---\r?\n[\s\S]*\r?\n---/)
    }
  }

  const registered = []
  const skills = {
    register(skill) {
      registered.push(skill)
      return () => {}
    },
    list: async () => [],
  }
  const names = []
  for (const entry of BUILTIN_PROVIDER_PACKS) {
    const ownNames = await registerDeclaredSkills(entry, skills, [], false)
    assert.equal(ownNames.length, entry.manifest.skills?.length ?? 0)
    names.push(...ownNames)
  }
  assert.equal(registered.length, 21)
  assert.equal(new Set(names).size, 21)
  assert.equal(registered.filter((skill) => skill.name.startsWith('sidegraph-')).length, 14)
  assert.ok(registered.some((skill) => skill.name === 'context-engineering'))
  assert.ok(registered.some((skill) => skill.name === 'context7-usage'))

  const cocoindex = registered.find((skill) => skill.name === 'cocoindex-code-usage')
  assert.match(cocoindex.content, /^\*\*DSH runtime note\.\*\*/)
  assert.match(cocoindex.content, /mcp__cocoindex-code__load_tools/)
  assert.match(cocoindex.content, /mcp__cocoindex-code__search/)
  assert.doesNotMatch(cocoindex.content, /Context Enhance/)
  for (const skill of registered) {
    assert.doesNotMatch(skill.content, /\{\{(?:server|tool:[A-Za-z0-9_.-]+)\}\}/, skill.name)
  }

  const context7 = BUILTIN_PROVIDER_PACKS.find((entry) => entry.manifest.id === 'context7')
  const named = []
  await registerDeclaredSkills(context7, { register: (skill) => { named.push(skill); return () => {} } }, [], false, 'context7-abc123')
  assert.equal(named[0].name, 'context7-usage')
  assert.match(named[0].content, /mcp__context7-abc123__resolve-library-id/)
  assert.doesNotMatch(named[0].content, /\{\{server\}\}/)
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
      mcp: {
        transport: 'stdio',
        command: 'fake',
        args: ['auto'],
        cwd: 'manifest-cwd',
        env: { DECLARED: '1' },
        toolCallTimeoutMs: 120_000,
        startupTimeoutMs: 300_000,
        closeTimeoutMs: 9_000,
        expandTemplates: true,
        reconnect: { enabled: true, maxAttempts: 3 },
        maxInstructionBytes: 16_384,
      },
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
    const started = await driver.start({ manifest }, { scope: 'project', projectRoot: root })
    assert.equal(started.ok, true)
    assert.equal(mounted.command, process.execPath)
    assert.deepEqual(mounted.args, [entryFile, 'serve'])
    assert.equal(mounted.cwd, root)
    assert.deepEqual(mounted.env, { DECLARED: '1' })
    assert.equal(mounted.toolCallTimeoutMs, 120_000)
    assert.equal(mounted.startupTimeoutMs, 300_000)
    assert.equal(mounted.closeTimeoutMs, 9_000)
    assert.equal(mounted.expandTemplates, true)
    assert.deepEqual(mounted.reconnect, { enabled: true, maxAttempts: 3 })
    assert.equal(mounted.maxInstructionBytes, 16_384)
    await driver.stop({ manifest }, started.handle, { scope: 'project' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('driver applies project cwd and session env without dropping MCP client fields', async () => {
  const mounted = []
  const host = {
    validate: (config) => config,
    mount: (config) => {
      mounted.push(structuredClone(config))
      return { ready: Promise.resolve({}), dispose: async () => {} }
    },
  }
  const ctx = {
    get: (name) => (name === 'mcpClientHost' ? host : undefined),
    logger: { warn: () => {} },
  }
  const driver = createProviderDriver({ ctx })
  const rootA = 'C:\\work\\project-a'
  const rootB = 'C:\\work\\project-b'
  const mcp = {
    transport: 'stdio',
    command: 'fake',
    args: ['serve'],
    cwd: 'manifest-cwd',
    env: { DECLARED: '1' },
    toolLoading: 'eager',
    toolCallTimeoutMs: 120_000,
    startupTimeoutMs: 300_000,
    closeTimeoutMs: 9_000,
    expandTemplates: true,
    failOnStartupError: true,
    maxInstructionBytes: 16_384,
    catalogDescriptionMaxLength: 80,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
  }
  const projectPack = { manifest: { id: 'project-probe', title: 'Project probe', scope: 'project', mcp } }
  const a = await driver.start(projectPack, { scope: 'project', projectRoot: rootA })
  const b = await driver.start(projectPack, { scope: 'project', projectRoot: rootB })
  assert.equal(a.ok, true)
  assert.equal(b.ok, true)
  assert.equal(mounted[0].cwd, rootA)
  assert.equal(mounted[1].cwd, rootB)
  assert.deepEqual(mounted[0].env, { DECLARED: '1' })
  assert.equal(mounted[0].startupTimeoutMs, 300_000)
  assert.equal(mounted[0].toolCallTimeoutMs, 120_000)
  assert.equal(mounted[0].closeTimeoutMs, 9_000)
  assert.equal(mounted[0].expandTemplates, true)
  assert.equal(mounted[0].failOnStartupError, true)
  assert.equal(mounted[0].maxInstructionBytes, 16_384)
  assert.equal(mounted[0].catalogDescriptionMaxLength, 80)
  assert.deepEqual(mounted[0].reconnect, { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 })

  const sessionPack = {
    manifest: {
      id: 'session-probe',
      title: 'Session probe',
      scope: 'session',
      mcp: {
        ...mcp,
        env: { DECLARED: '1', KEEP: 'yes', CLAUDE_PROJECT_DIR: 'declared-project', CLAUDE_CODE_SESSION_ID: 'declared-session' },
      },
    },
  }
  const session = await driver.start(sessionPack, { scope: 'session', sessionId: 'session-42', projectRoot: rootA })
  assert.equal(session.ok, true)
  assert.equal(mounted[2].cwd, rootA)
  assert.deepEqual(mounted[2].env, {
    DECLARED: '1',
    KEEP: 'yes',
    CLAUDE_PROJECT_DIR: rootA,
    CLAUDE_CODE_SESSION_ID: 'session-42',
  })
  assert.equal(mounted[2].startupTimeoutMs, 300_000)

  const globalPack = {
    manifest: {
      id: 'global-probe',
      title: 'Global probe',
      scope: 'global',
      mcp: { ...mcp, cwd: 'global-manifest-cwd', env: { DECLARED: '1' } },
    },
  }
  const global = await driver.start(globalPack, { scope: 'global', sessionId: 'ignored', projectRoot: rootB })
  assert.equal(global.ok, true)
  assert.equal(mounted[3].cwd, 'global-manifest-cwd')
  assert.deepEqual(mounted[3].env, { DECLARED: '1' })

  for (const [pack, handle, scope] of [
    [projectPack, a.handle, 'project'],
    [projectPack, b.handle, 'project'],
    [sessionPack, session.handle, 'session'],
    [globalPack, global.handle, 'global'],
  ]) {
    await driver.stop(pack, handle, { scope })
  }
})

test('context-mode implementation configuration resolves its default and honours explicit selection', () => {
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

  const defaultImplementation = contextModeDefaultImplementation(process.platform, process.arch)
  const byDefault = makeCtx()
  apply(byDefault.ctx, { providers: ['context-mode'] })
  const defaultPack = byDefault.services.get('contextProvider').registry.get('context-mode')
  if (defaultImplementation === 'context-moon') {
    assert.equal(defaultPack.manifest.scope, 'global')
    assert.equal(defaultPack.manifest.mcp, undefined)
    assert.equal(typeof defaultPack.directTools, 'function')
  } else {
    assert.equal(defaultPack.manifest.scope, 'session')
    assert.ok(defaultPack.manifest.mcp !== undefined)
    assert.equal(defaultPack.directTools, undefined)
  }

  const upstream = makeCtx()
  apply(upstream.ctx, { providers: ['context-mode'], contextModeImplementation: 'context-mode' })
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

  const previous = process.env.CONTEXT_MOON_BIN
  process.env.CONTEXT_MOON_BIN = process.execPath
  try {
    const nativeDefault = makeCtx()
    apply(nativeDefault.ctx, { providers: ['context-mode'] })
    const nativePack = nativeDefault.services.get('contextProvider').registry.get('context-mode')
    if (contextModeImplementationSupported(process.platform, process.arch)) {
      assert.equal(nativePack.manifest.scope, 'global')
      assert.equal(typeof nativePack.directTools, 'function')
    } else {
      assert.equal(nativePack.manifest.scope, 'session')
    }
  } finally {
    if (previous === undefined) delete process.env.CONTEXT_MOON_BIN
    else process.env.CONTEXT_MOON_BIN = previous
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
