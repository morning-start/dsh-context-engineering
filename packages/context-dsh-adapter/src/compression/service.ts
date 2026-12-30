import type { ContextCore, InjectionContribution, WriterClaim } from '@morning-start/dsh-context-core'
import {
  BUILTIN_COMPRESSION_ALGORITHMS,
  COMPRESSION_CONTEXT_STAGE,
  COMPRESSION_CONTEXT_STRATEGY_ID,
  COMPRESSION_HIERARCHY_PHASE_ID,
  COMPRESSION_OWNER,
  COMPRESSION_PHASE_ID,
  COMPRESSION_VERSION,
  CompressionAlgorithmRegistry,
  CompressionEngine,
  FileCompressionBookmarkStore,
  FileCompressionStateStore,
  HIERARCHY_TREE_STATE_KEY,
  compressionBookmarkContextId,
  createCompressionDigestStrategy,
  readCompressionServiceConfig,
  type AlgorithmSummary,
  type CompressOptions,
  type CompressOutcome,
  type CompressionBookmarkRecord,
  type CompressionBookmarkStore,
  type CompressionAutoState,
  type CompressionPolicy,
  type CompressionServiceConfig,
  type CompressionStateStore,
  type CompressionAlgorithm,
  type CompressionPorts,
  type CompressionRequest,
} from '@morning-start/dsh-context-compression'
import {
  createSessionCompressionController,
  type CompressionRunRecord,
  type SessionCompressionController,
  type SessionCompressionInput,
  type SessionCompressionOutcome,
} from './session-compression.js'
import { latestHostCompactionSeq, type SessionLike } from './session-adapter.js'

export const HOST_COMPACTION_EPOCH_STATE_KEY = 'host-compaction-seq:v1'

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
  /** Persisted counters for the automatic policy gates. */
  autoState(sessionId: string): CompressionAutoState | null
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
    readonly hostCompaction: boolean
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
  /** True only when the host composition exposes a working compaction service. */
  readonly hostCompaction?: boolean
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
    stateStore,
    usePipeline,
    ...(options.hostCompaction === true ? { hostCompaction: true } : {}),
  })
  let observedHostCompaction = options.hostCompaction === true

  const syncHostCompactionEpoch = (sessionId: string, session: unknown): void => {
    if (sessionId === '') return
    try {
      const latest = latestHostCompactionSeq(session as SessionLike)
      if (latest === null) return
      if (stateStore.load(sessionId, HOST_COMPACTION_EPOCH_STATE_KEY) === latest) return
      stateStore.save(sessionId, HIERARCHY_TREE_STATE_KEY, [])
      stateStore.save(sessionId, HOST_COMPACTION_EPOCH_STATE_KEY, latest)
      controller.resetSession(sessionId)
    } catch {
      /* Host epoch observation is additive; never break compression when a host session is unreadable. */
    }
  }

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
    autoCompressSession: (input) => {
      syncHostCompactionEpoch(input.sessionId, input.session)
      return controller.auto({
        ...input,
        hostCompaction: input.hostCompaction !== undefined ? input.hostCompaction : observedHostCompaction,
      })
    },
    autoState: (sessionId) => controller.autoState(sessionId),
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
      hostCompaction: observedHostCompaction,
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
        const payloadHostCompaction = hostCompactionFromPayload(context.payload)
        const hostCompaction = payloadHostCompaction !== null ? payloadHostCompaction : options.hostCompaction === true
        observedHostCompaction = hostCompaction
        if (context.session !== null && context.session !== undefined) {
          syncHostCompactionEpoch(context.sessionId, context.session)
        }
        const missing = context.usage === null || context.session === null || context.session === undefined
        if (missing) {
          if (config.debug) log(`[dsh-context-compression] skip session=${context.sessionId}: usage/session unavailable`)
          return {}
        }
        const outcome = await controller.auto({
          sessionId: context.sessionId,
          session: context.session,
          usage: context.usage,
          hostCompaction,
        })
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
        if (context.session !== null && context.session !== undefined) {
          syncHostCompactionEpoch(context.sessionId, context.session)
        }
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

function hostCompactionFromPayload(payload: unknown): boolean | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
  const agent = (payload as Record<string, unknown>)['agent']
  if (agent === null || typeof agent !== 'object' || Array.isArray(agent)) return null
  const agentCtx = (agent as Record<string, unknown>)['ctx']
  if (agentCtx === null || typeof agentCtx !== 'object' || Array.isArray(agentCtx)) return null
  const get = (agentCtx as Record<string, unknown>)['get']
  if (typeof get !== 'function') return null
  try {
    const service = (get as (name: string) => unknown).call(agentCtx, 'compaction')
    if (service === null || service === undefined || typeof service !== 'object') return false
    return typeof (service as Record<string, unknown>)['compactIfNeeded'] === 'function'
  } catch {
    return null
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
