import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ContractError,
  defineProviderManifest,
  defineProviderPack,
  providerScopeSupportsTransport,
  validateProviderManifest,
  validateProviderPack,
} from '../dist/index.js'

const stdio = { id: 'codegraph', title: 'CodeGraph', scope: 'project', mcp: { transport: 'stdio', command: 'codegraph', args: ['serve'] } }

test('scope x transport matrix', () => {
  assert.equal(providerScopeSupportsTransport('global', 'streamable-http'), true)
  assert.equal(providerScopeSupportsTransport('project', 'streamable-http'), false)
  assert.equal(providerScopeSupportsTransport('session', 'stdio'), true)
  assert.equal(providerScopeSupportsTransport('skills', 'stdio'), false)
})

test('manifest validation accepts stdio project provider and freezes it', () => {
  const manifest = defineProviderManifest(stdio)
  assert.ok(Object.isFrozen(manifest))
  assert.ok(Object.isFrozen(manifest.mcp))
  assert.equal(validateProviderManifest(stdio).ok, true)
})

test('invalid combinations are rejected with paths', () => {
  const http = validateProviderManifest({ id: 'ctx7', title: 'Context7', scope: 'project', mcp: { transport: 'streamable-http', url: 'https://example.test/mcp' } })
  assert.equal(http.ok, false)
  assert.ok(http.errors.some((e) => e.path === 'mcp.transport'))

  const skillsWithMcp = validateProviderManifest({ ...stdio, scope: 'skills', skills: ['a'] })
  assert.equal(skillsWithMcp.ok, false)

  const stdioNoCommand = validateProviderManifest({ id: 'x', title: 'X', scope: 'global', mcp: { transport: 'stdio' } })
  assert.equal(stdioNoCommand.ok, false)
  assert.equal(stdioNoCommand.errors[0]?.path, 'mcp.command')
})

test('manifest accepts skill prefix and runtime note fields and rejects malformed values', () => {
  const manifest = defineProviderManifest({
    ...stdio,
    skills: ['usage'],
    skillPrefix: 'codegraph-',
    skillNote: 'Use `mcp__{{server}}__load_tools` before loading tools.',
  })
  assert.equal(manifest.skillPrefix, 'codegraph-')
  assert.match(manifest.skillNote, /\{\{server\}\}/)

  const whitespace = validateProviderManifest({ ...stdio, skills: ['usage'], skillPrefix: 'code graph-' })
  assert.equal(whitespace.ok, false)
  assert.ok(whitespace.errors.some((error) => error.path === 'skillPrefix'))

  const note = validateProviderManifest({ ...stdio, skills: ['usage'], skillNote: 1 })
  assert.equal(note.ok, false)
  assert.ok(note.errors.some((error) => error.path === 'skillNote'))
})

test('pack helpers and ContractError', () => {
  assert.equal(validateProviderPack({ manifest: stdio }).ok, true)
  assert.equal(validateProviderPack({}).errors[0]?.path, 'manifest')
  assert.ok(Object.isFrozen(defineProviderPack({ manifest: stdio }).manifest))
  assert.throws(() => defineProviderManifest({ id: 'Bad', title: '', scope: 'nope' }), ContractError)
})

test('provider packs can declare global direct tools', () => {
  const tool = {
    name: 'mcp__direct-probe__echo',
    description: 'Echo a value',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
    execute: async () => ({ text: 'ok' }),
  }
  const pack = defineProviderPack({
    manifest: { id: 'direct-probe', title: 'Direct probe', scope: 'global' },
    directTools: [tool],
  })
  assert.equal(pack.directTools.length, 1)
  assert.ok(Object.isFrozen(pack.directTools))
  assert.equal(validateProviderPack({ manifest: { id: 'direct-probe', title: 'Direct probe', scope: 'global' }, directTools: [tool] }).ok, true)
  const wrongScope = validateProviderPack({ manifest: { id: 'direct-probe', title: 'Direct probe', scope: 'session' }, directTools: [tool] })
  assert.equal(wrongScope.ok, false)
  assert.ok(wrongScope.errors.some((error) => error.path === 'directTools'))
  const duplicate = validateProviderPack({
    manifest: { id: 'direct-probe', title: 'Direct probe', scope: 'global' },
    directTools: [tool, tool],
  })
  assert.equal(duplicate.ok, false)
  assert.ok(duplicate.errors.some((error) => error.message.includes('duplicate direct tool name')))
})

test('MCP launch context and client lifecycle fields are validated and frozen', () => {
  const manifest = defineProviderManifest({
    ...stdio,
    mcp: {
      ...stdio.mcp,
      cwd: 'project-root',
      toolCallTimeoutMs: 120_000,
      startupTimeoutMs: 300_000,
      closeTimeoutMs: 5_000,
      expandTemplates: true,
      failOnStartupError: false,
      maxInstructionBytes: 16_384,
      catalogDescriptionMaxLength: 80,
      reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
    },
  })
  assert.equal(manifest.mcp?.cwd, 'project-root')
  assert.equal(manifest.mcp?.startupTimeoutMs, 300_000)
  assert.equal(manifest.mcp?.reconnect?.maxAttempts, 10)
  assert.ok(Object.isFrozen(manifest.mcp?.reconnect))
  assert.equal(validateProviderManifest(manifest).ok, true)

  const invalid = validateProviderManifest({
    ...stdio,
    mcp: {
      ...stdio.mcp,
      cwd: '',
      toolCallTimeoutMs: 0,
      maxInstructionBytes: 1.5,
      catalogDescriptionMaxLength: 3,
      reconnect: { maxAttempts: 0, initialDelayMs: -1, enabled: 'yes' },
    },
  })
  assert.equal(invalid.ok, false)
  for (const path of [
    'mcp.cwd',
    'mcp.toolCallTimeoutMs',
    'mcp.maxInstructionBytes',
    'mcp.catalogDescriptionMaxLength',
    'mcp.reconnect.maxAttempts',
    'mcp.reconnect.initialDelayMs',
    'mcp.reconnect.enabled',
  ]) {
    assert.ok(invalid.errors.some((error) => error.path === path), `missing validation error for ${path}`)
  }

  const httpWithCwd = validateProviderManifest({
    id: 'ctx7',
    title: 'Context7',
    scope: 'global',
    mcp: { transport: 'streamable-http', url: 'https://example.test/mcp', cwd: 'not-for-http' },
  })
  assert.equal(httpWithCwd.ok, false)
  assert.ok(httpWithCwd.errors.some((error) => error.path === 'mcp.cwd'))
})
