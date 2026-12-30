import {
  contextModeDistribution,
  contextModeImplementationSupported,
  contextModeLaunch,
  type ContextModeImplementation,
  type ContextModeUpstreamDistribution,
} from '@morning-start/dsh-context-core'
import {
  defineProviderPack,
  type ProviderDirectToolsContext,
  type ProviderPack,
} from '@morning-start/dsh-context-provider'
import { createContextMoonDirectTools } from './context-moon-tools.js'

/**
 * Optional built-in provider catalog, carried over from the former
 * dsh-context-enhance provider manifests. None of these is mounted unless the
 * user lists its id in `providers` (or passes the manifest inline).
 * Entries that are skills-only upstream are omitted until the host has a
 * skills driver.
 */
function pack(input: Parameters<typeof defineProviderPack>[0]['manifest']): ProviderPack {
  return defineProviderPack({ manifest: input })
}

const contextModeUpstream = contextModeDistribution(process.platform, process.arch, 'context-mode') as ContextModeUpstreamDistribution
const contextModeMcp = contextModeLaunch(contextModeUpstream, 'server', process.env)

const contextModeUpstreamPack: ProviderPack = pack({
  id: 'context-mode',
  title: contextModeUpstream.title,
  description: 'Keep large tool output out of the context window; run or index data locally, then search a SQLite FTS5 index.',
  version: contextModeUpstream.version,
  upstreamVersion: contextModeUpstream.version,
  scope: 'session',
  direct: {
    runtime: 'node',
    package: contextModeUpstream.packageName,
    version: contextModeUpstream.version,
    minVersion: contextModeUpstream.minNodeVersion,
    entry: contextModeUpstream.entry,
    args: ['server', '--agent', 'claude-code'],
  },
  tools: { deny: ['ctx_upgrade', 'ctx_doctor'] },
  mcp: {
    transport: 'stdio',
    command: contextModeMcp.command,
    args: [...contextModeMcp.args],
    startupTimeoutMs: 300_000,
    toolLoading: 'eager',
  },
})

const contextMoonPack: ProviderPack | undefined = (() => {
  const distribution = contextModeDistribution(process.platform, process.arch, 'context-moon')
  if (distribution.implementation !== 'context-moon') return undefined
  return defineProviderPack({
    manifest: {
      id: 'context-mode',
      title: distribution.title,
      description: 'Keep large tool output out of the context window; run or index data locally, then search a SQLite FTS5 index.',
      version: distribution.version,
      upstreamVersion: distribution.version,
      scope: 'global',
    },
    directTools: (context: ProviderDirectToolsContext) => createContextMoonDirectTools(context.ctx, distribution),
  })
})()

export const BUILTIN_PROVIDER_PACKS: readonly ProviderPack[] = Object.freeze([
  contextModeUpstreamPack,
  pack({
    id: 'codegraph',
    title: 'CodeGraph',
    description: 'Code graph MCP tools: query an indexed repository for symbols, call paths and blast radius.',
    version: '1.6.7',
    upstreamVersion: '1.6.7',
    scope: 'global',
    bootstrap: 'codegraph',
    direct: {
      runtime: 'node',
      package: '@colbymchenry/codegraph',
      version: '1.6.7',
      entry: 'npm-shim.js',
      args: ['serve', '--mcp'],
    },
    mcp: { transport: 'stdio', command: 'codegraph', args: ['serve', '--mcp'], toolLoading: 'eager' },
  }),
  pack({
    id: 'context7',
    title: 'Context7',
    description: 'Up-to-date library documentation through the Context7 MCP endpoint.',
    scope: 'global',
    mcp: {
      transport: 'streamable-http',
      url: 'https://mcp.context7.com/mcp',
      startupTimeoutMs: 60_000,
      toolCallTimeoutMs: 120_000,
      toolLoading: 'eager',
    },
  }),
  pack({
    id: 'deepwiki',
    title: 'DeepWiki',
    description: 'Question answering over public GitHub repositories through the DeepWiki MCP endpoint.',
    scope: 'global',
    mcp: {
      transport: 'streamable-http',
      url: 'https://mcp.deepwiki.com/mcp',
      startupTimeoutMs: 60_000,
      toolCallTimeoutMs: 120_000,
      toolLoading: 'eager',
    },
  }),
  pack({
    id: 'serena',
    title: 'Serena',
    description: 'Semantic code tools and project-scoped editing helpers provided by Serena.',
    version: '2.1.0',
    upstreamVersion: '2.1.0',
    scope: 'project',
    bootstrap: 'serena',
    direct: {
      runtime: 'python',
      package: 'serena-agent',
      version: '2.1.0',
      module: 'serena.cli',
      call: 'top_level',
      args: ['start-mcp-server', '--context=ide', '--agent-interface', 'tools', '--project-from-cwd', '--enable-web-dashboard', 'false', '--open-web-dashboard', 'false'],
    },
    mcp: {
      transport: 'stdio',
      command: 'uvx',
      args: [
        '--from',
        'serena-agent==2.1.0',
        '--python',
        '3.13',
        'serena',
        'start-mcp-server',
        '--context=ide',
        '--agent-interface',
        'tools',
        '--project-from-cwd',
        '--enable-web-dashboard',
        'false',
        '--open-web-dashboard',
        'false',
      ],
      startupTimeoutMs: 300_000,
      toolLoading: 'eager',
    },
  }),
  pack({
    id: 'sidegraph',
    title: 'Sidegraph',
    description: 'Decision memory and code graph MCP tools for a repository.',
    version: '0.41.0',
    upstreamVersion: '0.41.0',
    scope: 'project',
    bootstrap: 'sidegraph',
    direct: {
      runtime: 'python',
      package: 'sidegraph',
      version: '0.41.0',
      module: 'sidegraph.host.mcp_entry',
      call: 'main',
      args: ['--repo-root'],
    },
    mcp: {
      transport: 'stdio',
      command: 'uvx',
      args: ['--from', 'sidegraph==0.41.0', '--python', '3.13', 'sidegraph-mcp', '--repo-root'],
      env: { SIDEGRAPH_DIR: '.sidegraph', SIDEGRAPH_GRAPH: 'graphify-out/graph.json' },
      startupTimeoutMs: 300_000,
      toolLoading: 'on-demand',
    },
  }),
  pack({
    id: 'cocoindex-code',
    title: 'CocoIndex Code',
    description: 'Code indexing and search through the CocoIndex Code MCP server.',
    version: '0.2.45',
    scope: 'project',
    bootstrap: 'cocoindex-code',
    mcp: {
      transport: 'stdio',
      command: 'uvx',
      args: ['--from', 'cocoindex-code[full]==0.2.45', 'ccc', 'mcp'],
      env: { COCOINDEX_DISABLE_USAGE_TRACKING: '1' },
      startupTimeoutMs: 300_000,
      toolLoading: 'on-demand',
    },
  }),
])

const BY_ID = new Map(BUILTIN_PROVIDER_PACKS.map((entry) => [entry.manifest.id, entry]))

export const BUILTIN_PROVIDER_IDS: readonly string[] = Object.freeze([...BY_ID.keys()])

export function contextModeProviderPack(implementation: ContextModeImplementation = 'context-mode'): ProviderPack {
  return implementation === 'context-moon' && contextMoonPack !== undefined
    ? contextMoonPack
    : contextModeUpstreamPack
}

export function contextModeImplementationOptions(): readonly ContextModeImplementation[] {
  return contextModeImplementationSupported(process.platform, process.arch)
    ? ['context-mode', 'context-moon']
    : ['context-mode']
}

export function findBuiltinProviderPack(
  id: string,
  contextModeImplementation: ContextModeImplementation = 'context-mode',
): ProviderPack | undefined {
  if (id === 'context-mode') return contextModeProviderPack(contextModeImplementation)
  return BY_ID.get(id)
}
