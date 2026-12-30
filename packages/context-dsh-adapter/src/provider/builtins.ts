import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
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
import { contextModeDefaultImplementation } from './context-mode-native.js'
import { createContextMoonDirectTools } from './context-moon-tools.js'

/**
 * Optional built-in provider catalog, carried over from the former
 * dsh-context-enhance provider manifests. None of these is mounted unless the
 * user lists its id in `providers` (or passes the manifest inline). Bundled
 * skills live in the published bundle package so the source adapter can also
 * resolve them inside the workspace.
 */
function pack(input: Parameters<typeof defineProviderPack>[0]['manifest']): ProviderPack {
  return defineProviderPack({ manifest: input })
}

const moduleDir = dirname(fileURLToPath(import.meta.url))
const providerRoots = [
  // Installed bundle: dist/modules/dsh-adapter/provider/builtins.js
  resolve(moduleDir, '..', '..', '..', '..', 'providers'),
  // Workspace adapter build: packages/context-dsh-adapter/dist/provider/builtins.js
  resolve(moduleDir, '..', '..', '..', 'context-engineering', 'providers'),
  resolve(process.cwd(), 'packages', 'context-engineering', 'providers'),
]

function providerSkills(providerId: string, names: readonly string[]): readonly string[] {
  const root = providerRoots.find((candidate) => existsSync(join(candidate, providerId, 'skills')))
  if (root === undefined) throw new Error(`provider skill assets are missing for ${providerId}`)
  return names.map((name) => join(root, providerId, 'skills', name))
}

const SIDEGRAPH_SKILLS = [
  'check-plan',
  'compact',
  'explain-why',
  'heal-anchors',
  'health-check',
  'import-adrs',
  'manage-domains',
  'name-domains',
  'ratify-decisions',
  'record-decision',
  'record-fact',
  'setup',
  'stats',
  'triage-drift',
] as const

const sidegraphSkillNote = '**DSH runtime note.** This skill runs through the Context Engineering provider layer. The Sidegraph MCP server is registered as `{{server}}`; every upstream tool `foo` is callable as `mcp__{{server}}__foo` (for example `get_task_context` → `mcp__{{server}}__get_task_context`). Sidegraph tools are loaded on demand: the system prompt only lists the Sidegraph tools that can be loaded. Before calling a Sidegraph tool, first load it with `mcp__{{server}}__load_tools`, passing the tool\'s original name in the `tools` array (for example `["get_task_context"]`). The `load_tools` description lists the exact tool names you can load. The bundle provides MCP tools and skills only: no Claude Code, Codex, or other host hooks are installed, so ignore instructions that depend on SessionStart/Stop hooks or capture nudges, and call the MCP tools explicitly. Wherever this text says `/sidegraph:<name>` or `sidegraph:<name>`, use the DSH skill `sidegraph-<name>` instead. The Sidegraph server is anchored to the repository directory configured for the provider; if a tool reports no store for a different repository, tell the user instead of creating one.'

const cocoindexSkillNote = '**DSH runtime note.** CocoIndex Code 的 MCP 工具按需加载：调用前先用 `mcp__{{server}}__load_tools` 加载原始工具名 `["search"]`，再调用 `mcp__{{server}}__search`。本插件只提供 MCP 工具和技能，不安装 Claude Code、Codex 或其他宿主的 hooks。'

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
  skills: providerSkills('context-mode', ['usage']),
  skillPrefix: 'context-mode-',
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
      skills: providerSkills('context-mode', ['usage']),
      skillPrefix: 'context-mode-',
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
    skills: providerSkills('codegraph', ['explore']),
    skillPrefix: 'codegraph-',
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
    skills: providerSkills('context7', ['usage']),
    skillPrefix: 'context7-',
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
    skills: providerSkills('deepwiki', ['usage']),
    skillPrefix: 'deepwiki-',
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
    skills: providerSkills('serena', ['serena']),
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
    skills: providerSkills('sidegraph', SIDEGRAPH_SKILLS),
    skillPrefix: 'sidegraph-',
    skillNote: sidegraphSkillNote,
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
    skills: providerSkills('cocoindex-code', ['usage']),
    skillPrefix: 'cocoindex-code-',
    skillNote: cocoindexSkillNote,
    mcp: {
      transport: 'stdio',
      command: 'uvx',
      args: ['--from', 'cocoindex-code[full]==0.2.45', 'ccc', 'mcp'],
      env: { COCOINDEX_DISABLE_USAGE_TRACKING: '1' },
      startupTimeoutMs: 300_000,
      toolLoading: 'on-demand',
    },
  }),
  pack({
    id: 'context-engineering',
    title: 'Context Engineering',
    description: 'A skills-only workflow for choosing high-signal context, layering project rules, and keeping working state fresh across a task.',
    scope: 'skills',
    skills: providerSkills('context-engineering', ['context-engineering']),
  }),
])

const BY_ID = new Map(BUILTIN_PROVIDER_PACKS.map((entry) => [entry.manifest.id, entry]))

export const BUILTIN_PROVIDER_IDS: readonly string[] = Object.freeze([...BY_ID.keys()])

export function contextModeProviderPack(
  implementation: ContextModeImplementation = contextModeDefaultImplementation(process.platform, process.arch),
): ProviderPack {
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
  contextModeImplementation: ContextModeImplementation = contextModeDefaultImplementation(process.platform, process.arch),
): ProviderPack | undefined {
  if (id === 'context-mode') return contextModeProviderPack(contextModeImplementation)
  return BY_ID.get(id)
}
