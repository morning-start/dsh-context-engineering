import type { ContextCore, InjectionContribution, WriterClaim } from '@morning-start/dsh-context-core'
import type {
  CompressionAlgorithm,
  CompressionPorts,
  CompressionRequest,
} from '@morning-start/dsh-context-compression-sdk'
import { BUILTIN_COMPRESSION_ALGORITHMS, HIERARCHY_TREE_STATE_KEY } from './algorithms.js'
import {
  compressionBookmarkContextId,
  FileCompressionBookmarkStore,
  type CompressionBookmarkRecord,
  type CompressionBookmarkStore,
} from './bookmarks.js'
import { CompressionEngine, type CompressOutcome, type CompressOptions } from './engine.js'
import {
  COMPRESSION_CONTEXT_STAGE,
  COMPRESSION_CONTEXT_STRATEGY_ID,
  createCompressionDigestStrategy,
} from './context-strategy.js'
import { readCompressionPolicy, type CompressionPolicy } from './policy.js'
import { CompressionAlgorithmRegistry, type AlgorithmSummary } from './registry.js'
import {
  createSessionCompressionController,
  type CompressionRunRecord,
  type SessionCompressionController,
  type SessionCompressionInput,
  type SessionCompressionOutcome,
} from './session-compression.js'
import { FileCompressionStateStore, type CompressionStateStore } from './state.js'

export const CONTEXT_COMPRESSION_SERVICE = 'contextCompression'
export const COMPRESSION_OWNER = 'dsh-context-compression'
export const COMPRESSION_VERSION = '0.1.0'
export const COMPRESSION_PHASE_ID = 'compression:auto'
export const COMPRESSION_HIERARCHY_PHASE_ID = 'compression:hierarchy'

export interface CompressionServiceConfig {
  readonly policy: CompressionPolicy
  readonly algorithmId: string | null
  /** Legacy flat settings, kept for backwards compatibility when no per-algorithm entry exists. */
  readonly algorithmSettings: Readonly<Record<string, unknown>>
  /** Per-algorithm settings overrides keyed by algorithm id and field key. */
  readonly algorithmSettingsById: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly keepRecentTurns: number
  readonly tailProtectMessages: number
  readonly minNetSavingTokens: number
  readonly minNetSavingRatio: number
  /** Log each automatic attempt outcome through the plugin logger. */
  readonly debug: boolean
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function settingsByAlgorithm(value: unknown): Record<string, Record<string, unknown>> {
  const raw = asObject(value)
  const out: Record<string, Record<string, unknown>> = {}
  for (const [id, candidate] of Object.entries(raw)) {
    if (id === '' || candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue
    out[id] = { ...(candidate as Record<string, unknown>) }
  }
  return out
}

function intOr(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function ratioOr(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return fallback
  return value
}

export function readCompressionServiceConfig(input: unknown): CompressionServiceConfig {
  const raw = asObject(input)
  const policy = readCompressionPolicy(raw['policy'])
  const algorithmId = typeof raw['algorithmId'] === 'string' && raw['algorithmId'] !== '' ? raw['algorithmId'] : null
  const algorithmSettings = asObject(raw['algorithmSettings'] ?? raw['settings'])
  const algorithmSettingsById = settingsByAlgorithm(raw['algorithmSettingsById'])
  return {
    policy,
    algorithmId,
    algorithmSettings,
    algorithmSettingsById,
    keepRecentTurns: intOr(raw['keepRecentTurns'], 2, 0, 100),
    tailProtectMessages: intOr(raw['tailProtectMessages'], 8, 1, 200),
    minNetSavingTokens: intOr(raw['minNetSavingTokens'], 1000, 0, 1_000_000),
    minNetSavingRatio: ratioOr(raw['minNetSavingRatio'], 0.02),
    debug: raw['debug'] === true,
  }
}

export interface CompressionService {
  readonly version: string
  readonly registry: CompressionAlgorithmRegistry
  readonly engine: CompressionEngine
  readonly policy: CompressionPolicy
  readonly algorithmId: string | null
  registerAlgorithm(algorithm: CompressionAlgorithm): CompressionAlgorithm
  unregisterAlgorithm(id: string): boolean
  listAlgorithms(): readonly AlgorithmSummary[]
  compressNow(request: CompressionRequest, options?: CompressOptions): Promise<CompressOutcome>
  /** Manual session compression: ignores policy/cooldown, still validates and checks net saving. */
  compressSession(input: SessionCompressionInput): Promise<SessionCompressionOutcome>
  /** Automatic session compression: policy + cooldown + writer claim + surface replacement. */
  autoCompressSession(input: SessionCompressionInput): Promise<SessionCompressionOutcome>
  recentRuns(): readonly CompressionRunRecord[]
  /** Restore the original text behind a bookmark persisted by a successful RC compression. */
  restoreBookmark(sessionId: string, seq: number): CompressionBookmarkRecord | null
  /** Restore from the compatibility bookmark store, then fall back to the shared Context Store. */
  restoreOriginal(sessionId: string, seq: number): Promise<CompressionBookmarkRecord | null>
  /** Upper-level HS summaries to re-inject for this session (empty unless HS is selected). */
  hierarchyInjections(sessionId: string): readonly InjectionContribution[]
  /** Claim the compression writer slot for a session (or all sessions with '*'). */
  claimWriter(sessionId?: string): { readonly ok: true; readonly claim: WriterClaim } | { readonly ok: false; readonly heldBy: WriterClaim }
  releaseWriter(sessionId?: string): boolean
  status(): {
    readonly version: string
    readonly algorithmId: string | null
    readonly algorithms: readonly AlgorithmSummary[]
    readonly policy: CompressionPolicy
    readonly config: CompressionServiceConfig
    readonly writers: readonly WriterClaim[]
    readonly runs: readonly CompressionRunRecord[]
  }
  /** Release the phase registration owned by this service instance. */
  dispose(): void
}

export interface CreateCompressionServiceOptions {
  readonly core: ContextCore
  readonly config?: unknown
  readonly registry?: CompressionAlgorithmRegistry
  readonly now?: () => number
  /** Model and clock ports passed through to algorithm runs. */
  readonly ports?: CompressionPorts
  /** Register the `compression:auto` phase on the core (default true). */
  readonly registerPhase?: boolean
  readonly logger?: { info?(message: string): unknown } | undefined
  /** Override the default DSH_HOME bookmark store (tests/custom hosts). */
  readonly bookmarkStore?: CompressionBookmarkStore
  /** Override the default DSH_HOME per-session algorithm state store (tests/custom hosts). */
  readonly stateStore?: CompressionStateStore
}

export function createCompressionService(options: CreateCompressionServiceOptions): CompressionService {
  const config = readCompressionServiceConfig(options.config)
  const registry = options.registry ?? new CompressionAlgorithmRegistry()
  if (registry.list().length === 0) {
    for (const algorithm of BUILTIN_COMPRESSION_ALGORITHMS) registry.register(algorithm)
  }
  const stateStore = options.stateStore ?? new FileCompressionStateStore()
  const ports: CompressionPorts = {
    ...(options.ports ?? {}),
    state: {
      load: (sessionId, key) => stateStore.load(sessionId, key),
      save: (sessionId, key, value) => {
        stateStore.save(sessionId, key, value)
      },
    },
  }
  const engine = new CompressionEngine({
    registry,
    policy: config.policy,
    ports,
    ...(options.now !== undefined ? { now: options.now } : {}),
  })
  const core = options.core
  const bookmarkStore = options.bookmarkStore ?? new FileCompressionBookmarkStore()
  let disposePhase: (() => void) | undefined
  let disposeHierarchyPhase: (() => void) | undefined
  let disposeStrategy: (() => void) | undefined
  let usePipeline = false
  if (options.registerPhase !== false) {
    try {
      const registered = core.context
        .listStrategies(COMPRESSION_CONTEXT_STAGE)
        .some((strategy) => strategy.id === COMPRESSION_CONTEXT_STRATEGY_ID)
      if (!registered) {
        disposeStrategy = core.context.registerStrategy(createCompressionDigestStrategy({ engine, registry, config }))
        usePipeline = true
      }
    } catch {
      usePipeline = false
    }
  }
  const controller: SessionCompressionController = createSessionCompressionController({
    core,
    engine,
    registry,
    config,
    owner: COMPRESSION_OWNER,
    ...(options.now !== undefined ? { now: options.now } : {}),
    bookmarkStore,
    usePipeline,
  })

  const service: CompressionService = {
    version: COMPRESSION_VERSION,
    registry,
    engine,
    policy: config.policy,
    algorithmId: config.algorithmId,
    registerAlgorithm: (algorithm) => registry.register(algorithm),
    unregisterAlgorithm: (id) => registry.unregister(id),
    listAlgorithms: () => registry.summaries(),
    compressNow: (request, compressOptions) => engine.compress(request, compressOptions),
    compressSession: (input) => controller.compressNow(input),
    autoCompressSession: (input) => controller.auto(input),
    recentRuns: () => controller.recentRuns(),
    restoreBookmark: (sessionId, seq) => bookmarkStore.restore(sessionId, seq),
    restoreOriginal: async (sessionId, seq) => {
      const local = bookmarkStore.restore(sessionId, seq)
      if (local !== null) return local
      try {
        const item = await core.context.retrieve(compressionBookmarkContextId(sessionId, seq))
        const meta = item?.metadata
        if (item === undefined || meta === undefined) return null
        const role = meta['role']
        const bookmark = meta['bookmark']
        if (typeof role !== 'string' || role === '' || typeof bookmark !== 'string' || bookmark === '') return null
        const capturedAt = typeof meta['capturedAt'] === 'number' && Number.isFinite(meta['capturedAt'])
          ? meta['capturedAt']
          : 0
        return { seq, role, text: item.content, bookmark, capturedAt }
      } catch {
        return null
      }
    },
    hierarchyInjections: (sessionId) => {
      if (sessionId === '') return []
      if (registry.select(config.algorithmId)?.id !== 'hierarchical-summary') return []
      return hierarchyInjectionsFromTree(stateStore.load(sessionId, HIERARCHY_TREE_STATE_KEY))
    },
    claimWriter: (sessionId) => core.writers.acquire('compression', COMPRESSION_OWNER, sessionId !== undefined ? { sessionId } : {}),
    releaseWriter: (sessionId) => core.writers.release('compression', COMPRESSION_OWNER, sessionId),
    status: () => ({
      version: COMPRESSION_VERSION,
      algorithmId: config.algorithmId,
      algorithms: registry.summaries(),
      policy: config.policy,
      config,
      writers: core.writers.snapshot().filter((claim) => claim.kind === 'compression'),
      runs: controller.recentRuns(),
    }),
    dispose: () => {
      disposePhase?.()
      disposePhase = undefined
      disposeHierarchyPhase?.()
      disposeHierarchyPhase = undefined
      disposeStrategy?.()
      disposeStrategy = undefined
    },
  }

  if (options.registerPhase !== false) {
    disposePhase = core.registerPhase({
      id: COMPRESSION_PHASE_ID,
      order: 10,
      async run(context) {
        const missing = context.usage === null || context.session === null || context.session === undefined
        if (missing) {
          if (config.debug) log(`[dsh-context-compression] skip session=${context.sessionId}: usage/session unavailable`)
          return {}
        }
        const outcome = await service.autoCompressSession({ sessionId: context.sessionId, session: context.session, usage: context.usage })
        if (config.debug) {
          log(
            `[dsh-context-compression] auto session=${context.sessionId} usage=${context.usage.promptTokens}/${context.usage.windowTokens} result=${JSON.stringify(outcome)}`,
          )
        }
        return {}
      },
    })
    disposeHierarchyPhase = core.registerPhase({
      id: COMPRESSION_HIERARCHY_PHASE_ID,
      order: 30,
      run(context) {
        return { injections: service.hierarchyInjections(context.sessionId) }
      },
    })
  }

  return service

  function log(message: string): void {
    try {
      options.logger?.info?.(message)
    } catch {
      /* logging must never break the phase */
    }
    try {
      console.error(message)
    } catch {
      /* ignore */
    }
  }
}

function hierarchyInjectionsFromTree(value: unknown): readonly InjectionContribution[] {
  if (!Array.isArray(value)) return []
  const upper = value
    .filter((candidate): candidate is Record<string, unknown> => candidate !== null && typeof candidate === 'object' && !Array.isArray(candidate))
    .filter((node) => typeof node['level'] === 'number' && node['level'] >= 2 && typeof node['id'] === 'string' && typeof node['text'] === 'string')
    .sort((a, b) => Number(b['level']) - Number(a['level']) || Number(b['createdAt'] ?? 0) - Number(a['createdAt'] ?? 0))
    .slice(0, 2)
  if (upper.length === 0) return []
  const coversOf = (node: Record<string, unknown>): string => {
    const covers = node['covers']
    if (covers === null || typeof covers !== 'object' || Array.isArray(covers)) return '?'
    const start = (covers as Record<string, unknown>)['startSeq']
    const end = (covers as Record<string, unknown>)['endSeq']
    return typeof start === 'number' && typeof end === 'number' ? `${start}-${end}` : '?'
  }
  return [{
    slot: 'compression:hierarchy',
    kind: 'dsh-context-compression',
    form: 'hierarchy',
    priority: 3,
    text: [
      '[context-compression · 分层摘要 · hierarchical-summary v1] 下面是更早阶段的摘要（原文可用 context_restore 按 seq 取回）：',
      ...upper.map((node) => `- [level ${String(node['level'])} · covers ${coversOf(node)}] ${String(node['text'])}`),
    ].join('\n'),
  }]
}

export type { CompressionPorts }
