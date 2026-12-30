import { randomUUID } from 'node:crypto'
import { estimateTokens, makeInjection, type ContextCore, type Injection, type WriterClaim } from '@morning-start/dsh-context-core'
import type { ContextItem, ContextRunResult } from '@morning-start/dsh-context-sdk'
import {
  ACTIVE_CLAIM_STATES,
  adjudicateClaims as adjudicateClaimSet,
  invalidateClaim as invalidateClaimState,
  isClaimVisible,
  runMemoryExtractor,
  runMemoryRecaller,
  supersedeClaim as supersedeClaimState,
  transitionClaimState,
  type AlgorithmSettings,
  type Claim,
  type ClaimAdjudication,
  type ClaimAdjudicationResult,
  type ClaimFilter,
  type ClaimKind,
  type ClaimLifecycleFailure,
  type ClaimPrecondition,
  type ClaimRecordedBy,
  type ClaimStateChangeResult,
  type ClaimState,
  type ClaimSupport,
  type ClaimValidity,
  type ClaimValidityValidators,
  type ConversationMessage,
  type ExtractedClaimDraft,
  type MemoryExtractor,
  type MemoryPorts,
  type MemoryRecaller,
  type RecallHit,
  type RecallGraph,
} from '@morning-start/dsh-context-memory-sdk'
import { BUILTIN_MEMORY_EXTRACTORS, BUILTIN_MEMORY_RECALLERS, renderClaimLine } from './algorithms.js'
import {
  MEMORY_EXTRACT_STAGE,
  MEMORY_EXTRACT_STRATEGY_ID,
  MEMORY_RECALL_STAGE,
  MEMORY_RECALL_STRATEGY_ID,
  claimDraftsOf,
  createMemoryExtractStrategy,
  createMemoryRecallStrategy,
  recallHitsOf,
} from './context-strategy.js'
import {
  reconcileClaims,
  type ReconcileIncomingClaim,
  type ReconcileOperation,
  type ReconcileSummary,
} from './reconcile.js'
import { MemoryAlgorithmRegistry } from './registry.js'
import { InMemoryClaimStore } from './store.js'
import {
  baseDirFromScope,
  checkClaimValidity,
  createValidityStoreView,
} from './validity.js'
import {
  consolidationSourceSignature,
  isConsolidationOutput,
  normalizeAutoConsolidatePolicy,
  planConsolidations,
  type AutoConsolidatePolicy,
  type ConsolidationSkip,
} from './consolidate.js'

export const CONTEXT_MEMORY_SERVICE = 'contextMemory'
export const MEMORY_OWNER = 'dsh-context-memory'
export const MEMORY_VERSION = '0.1.0'

/**
 * Choose the effective scope for a host operation. A non-wildcard configured
 * scope is an explicit compatibility override; otherwise a workspace scope
 * resolved from the current session wins over the legacy `*` fallback.
 */
export function resolveMemoryScopeKey(configuredScopeKey: string | undefined, runtimeScopeKey?: string): string {
  const configured = typeof configuredScopeKey === 'string' ? configuredScopeKey.trim() : ''
  if (configured !== '' && configured !== '*') return configured
  const runtime = typeof runtimeScopeKey === 'string' ? runtimeScopeKey.trim() : ''
  if (runtime !== '') return runtime
  return configured !== '' ? configured : '*'
}

/** Stable shared-Store id for a conversation message that a claim can cite. */
export function memoryEvidenceId(sessionId: string, seq: number): string {
  return `memory:evidence:${sessionId}:${seq}`
}

async function persistEvidence(
  core: ContextCore,
  sessionId: string,
  messages: readonly ConversationMessage[],
): Promise<void> {
  if (sessionId === '') return
  for (const message of messages) {
    if (typeof message.seq !== 'number' || !Number.isInteger(message.seq)) continue
    try {
      await core.context.put({
        id: memoryEvidenceId(sessionId, message.seq),
        source: 'memory',
        kind: 'message',
        content: message.text,
        tokens: estimateTokens(message.text),
        priority: 0,
        scope: sessionId,
        recoverable: true,
        metadata: { sessionId, seq: message.seq, role: message.role },
      })
    } catch {
      // Evidence mirroring is additive; extraction still works if the Store
      // is unavailable.
    }
  }
}

export interface MemoryServiceConfig {
  readonly recallEnabled: boolean
  readonly recallLimit: number
  readonly recallBudgetTokens: number
  readonly recallPriority: number
  readonly pinnedEnabled: boolean
  readonly pinnedBudgetTokens: number
  readonly pinnedLimit: number
  readonly defaultScopeKey: string
  readonly extractorId: string | null
  readonly recallerId: string | null
  /** Per-extractor settings overrides keyed by extractor id and field key. */
  readonly extractorSettingsById: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  /** Per-recaller settings overrides keyed by recaller id and field key. */
  readonly recallerSettingsById: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  /** Extract and store new claims when a turn ends (default true). */
  readonly extractOnTurnEnd: boolean
  /** Automatic offline consolidation policy; manual consolidation uses its tuning values. */
  readonly autoConsolidate: AutoConsolidatePolicy
  readonly reconcile: {
    readonly updateSimilarity: number
    readonly relatedSimilarity: number
    readonly maxRelated: number
  }
  readonly embedding: {
    readonly url: string
    readonly model: string
    readonly apiKeyEnv: string
    readonly timeoutMs: number
  }
  readonly rerank: {
    readonly url: string
    readonly model: string
    readonly apiKeyEnv: string
    readonly timeoutMs: number
  }
}

function intOr(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function ratioOr(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return fallback
  return value
}

function positiveRatioOr(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1) return fallback
  return value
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

function clipEvidence(text: string, maxChars: number): string {
  const normalized = String(text ?? '').replace(/\s+/g, ' ').trim()
  const chars = [...normalized]
  return chars.length <= maxChars ? normalized : chars.slice(0, maxChars).join('')
}

export function readMemoryServiceConfig(input: unknown): MemoryServiceConfig {
  const raw = asObject(input)
  const recall = 'recall' in raw ? asObject(raw['recall']) : raw
  const reconcile = asObject(raw['reconcile'])
  const embedding = asObject(raw['embedding'])
  const rerank = asObject(raw['rerank'])
  const defaultScopeKey = typeof raw['scopeKey'] === 'string' && raw['scopeKey'].trim() !== '' ? raw['scopeKey'] : '*'
  const extractorId = typeof raw['extractorId'] === 'string' && raw['extractorId'] !== '' ? raw['extractorId'] : null
  const recallerId = typeof raw['recallerId'] === 'string' && raw['recallerId'] !== '' ? raw['recallerId'] : null
  const pinnedEnabled = typeof recall['pinnedEnabled'] === 'boolean'
    ? (recall['pinnedEnabled'] as boolean)
    : typeof raw['pinnedEnabled'] === 'boolean'
      ? (raw['pinnedEnabled'] as boolean)
      : true
  return {
    recallEnabled: typeof recall['enabled'] === 'boolean' ? (recall['enabled'] as boolean) : typeof recall['recallEnabled'] === 'boolean' ? (recall['recallEnabled'] as boolean) : true,
    recallLimit: intOr(recall['limit'] ?? recall['recallLimit'], 5, 1, 50),
    recallBudgetTokens: intOr(recall['budgetTokens'] ?? recall['recallBudgetTokens'], 800, 1, 100_000),
    recallPriority: intOr(recall['priority'] ?? recall['recallPriority'], 20, -10_000, 10_000),
    pinnedEnabled,
    pinnedBudgetTokens: intOr(recall['pinnedBudgetTokens'] ?? raw['pinnedBudgetTokens'], 200, 1, 100_000),
    pinnedLimit: intOr(recall['pinnedLimit'] ?? raw['pinnedLimit'], 5, 1, 50),
    defaultScopeKey,
    extractorId,
    recallerId,
    extractorSettingsById: settingsByAlgorithm(raw['extractorSettingsById']),
    recallerSettingsById: settingsByAlgorithm(raw['recallerSettingsById']),
    extractOnTurnEnd: typeof raw['extractOnTurnEnd'] === 'boolean' ? (raw['extractOnTurnEnd'] as boolean) : true,
    autoConsolidate: normalizeAutoConsolidatePolicy(raw['autoConsolidate']),
    reconcile: {
      updateSimilarity: ratioOr(reconcile['updateSimilarity'], 0.6),
      relatedSimilarity: ratioOr(reconcile['relatedSimilarity'], 0.25),
      maxRelated: intOr(reconcile['maxRelated'], 3, 0, 20),
    },
    embedding: {
      url: typeof embedding['url'] === 'string' ? embedding['url'].trim() : '',
      model: typeof embedding['model'] === 'string' ? embedding['model'].trim() : '',
      apiKeyEnv: typeof embedding['apiKeyEnv'] === 'string' ? embedding['apiKeyEnv'].trim() : '',
      timeoutMs: intOr(embedding['timeoutMs'], 20_000, 1000, 600_000),
    },
    rerank: {
      url: typeof rerank['url'] === 'string' ? rerank['url'].trim() : '',
      model: typeof rerank['model'] === 'string' ? rerank['model'].trim() : '',
      apiKeyEnv: typeof rerank['apiKeyEnv'] === 'string' ? rerank['apiKeyEnv'].trim() : '',
      timeoutMs: intOr(rerank['timeoutMs'], 20_000, 1000, 600_000),
    },
  }
}

export interface RememberInput {
  readonly text: string
  readonly kind?: ClaimKind
  readonly scopeKey?: string
  readonly pinned?: boolean
  readonly support?: readonly ClaimSupport[]
  readonly recordedBy?: ClaimRecordedBy
  readonly tags?: readonly string[]
  readonly state?: ClaimState
  readonly importance?: number | null
  readonly validFrom?: number
  readonly validTo?: number
  readonly preconditions?: readonly ClaimPrecondition[]
  readonly validity?: ClaimValidity
}

export interface ExtractInput {
  readonly sessionId: string
  readonly messages: readonly ConversationMessage[]
  readonly scopeKey?: string
  readonly extractorId?: string | null
  readonly settings?: AlgorithmSettings
}

export interface ExtractOutcome {
  readonly ok: boolean
  readonly claims: readonly ExtractedClaimDraft[]
  readonly extractor?: { readonly id: string; readonly version: number }
  readonly error?: string
}

export interface MemoryLastRecall {
  readonly at: number
  readonly query: string
  readonly hits: number
  readonly claimIds: readonly string[]
}

export interface MemoryLastExtract {
  readonly at: number
  readonly ok: boolean
  readonly claims: number
  readonly extractor?: { readonly id: string; readonly version: number }
  readonly error?: string
}

export interface MemorySessionActivity {
  readonly lastRecall: MemoryLastRecall | null
  readonly lastExtract: MemoryLastExtract | null
}

export interface IngestOutcome {
  readonly ok: boolean
  readonly added: readonly Claim[]
  readonly error?: string
  /** Raw draft count returned by the extractor, before reconciliation. */
  readonly extracted?: number
  /** Oldest first-support seq in this extraction batch, when the extractor cited one. */
  readonly oldestSupportSeq?: number
  readonly operations?: readonly ReconcileOperation[]
  readonly summary?: ReconcileSummary
}

export interface ConsolidateInput {
  readonly scopeKey?: string
  readonly sessionId?: string
  /** Maximum clusters sent to the memory-role model in this run. */
  readonly limit?: number
  readonly threshold?: number
  readonly maxClaims?: number
  /** Override the clock snapshot for deterministic tests. */
  readonly at?: number
}

export interface ConsolidationCreated {
  readonly id: string
  readonly kind: ClaimKind
  readonly text: string
  readonly fromClaimIds: readonly string[]
  readonly supportCount: number
}

export interface ConsolidateOutcome {
  readonly ok: boolean
  readonly consolidated: number
  readonly created: readonly ConsolidationCreated[]
  readonly skipped: readonly ConsolidationSkip[]
  readonly error?: string
}

export interface RecallInput {
  readonly query: string
  readonly sessionId?: string
  readonly scopeKey?: string
  readonly limit?: number
  readonly budgetTokens?: number
  readonly recallerId?: string | null
  readonly settings?: AlgorithmSettings
  readonly graph?: RecallGraph
  /** Override the service clock for one recall snapshot. */
  readonly now?: number
  /** Override the workspace root used by file preconditions. */
  readonly baseDir?: string | null
}

export interface ClaimLifecycleOptions {
  readonly reason?: string | null
  readonly at?: number
}

export interface ClaimPinResult {
  readonly ok: true
  readonly changed: boolean
  readonly claim: Claim
}

export interface MemoryAdjudicateInput {
  readonly claimIds: readonly string[]
  readonly winnerId: string
  readonly loserIds?: readonly string[] | null
  readonly winnerState?: string | null
  readonly loserState?: string
  readonly reason?: string | null
  readonly adjudicationId?: string
  readonly at?: number
}

export interface MemoryService {
  readonly version: string
  readonly store: InMemoryClaimStore
  readonly registry: MemoryAlgorithmRegistry
  readonly config: MemoryServiceConfig
  registerExtractor(extractor: MemoryExtractor): MemoryExtractor
  registerRecaller(recaller: MemoryRecaller): MemoryRecaller
  remember(input: RememberInput): Claim
  extract(input: ExtractInput): Promise<ExtractOutcome>
  /** Extract and write the drafts as claims; each stored claim records which extractor produced it. */
  ingest(input: ExtractInput): Promise<IngestOutcome>
  /** Like ingest, but skips drafts whose text already exists in the same scope. */
  ingestUnique(input: ExtractInput): Promise<IngestOutcome>
  /** Merge similar same-kind claims into derived candidate claims through the injected model. */
  consolidate(input?: ConsolidateInput): Promise<ConsolidateOutcome>
  recall(input: RecallInput): Promise<readonly RecallHit[]>
  /** Ready-to-inject recall message, or null when nothing matched / recall is disabled. */
  recallInjection(
    query: string,
    scopeKey?: string,
    sessionId?: string,
    evidenceBySeq?: ReadonlyMap<number, string>,
    evidenceResolver?: (episode: string | undefined, seq: number) => Promise<string | undefined> | string | undefined,
    budgetTokens?: number,
    excludeClaimIds?: ReadonlySet<string>,
  ): Promise<Injection | null>
  /** Ready-to-inject pinned claims (always-on core memory), or null when none fit. */
  pinnedInjection(scopeKey?: string, budgetTokens?: number, now?: number): Injection | null
  /** Last recall/extract observed for a session; null fields mean no recorded activity. */
  sessionActivity(sessionId: string): MemorySessionActivity
  listClaims(filter?: ClaimFilter): readonly Claim[]
  adjudications(): readonly ClaimAdjudication[]
  /** Change state; when scopeKey is supplied, an invisible claim is reported as not found. */
  mark(id: string, state: ClaimState, scopeKey?: string): Claim | undefined
  updateState(
    id: string,
    state: ClaimState,
    scopeKey?: string,
    options?: ClaimLifecycleOptions,
  ): ClaimStateChangeResult | ClaimLifecycleFailure
  supersede(
    id: string,
    by: string,
    scopeKey?: string,
    options?: ClaimLifecycleOptions,
  ): ClaimStateChangeResult | ClaimLifecycleFailure
  invalidate(
    id: string,
    scopeKey?: string,
    options?: ClaimLifecycleOptions,
  ): ClaimStateChangeResult | ClaimLifecycleFailure
  adjudicate(
    input: MemoryAdjudicateInput,
    scopeKey?: string,
  ): ClaimAdjudicationResult | ClaimLifecycleFailure
  pin(id: string, pinned: boolean, scopeKey?: string, at?: number): ClaimPinResult | ClaimLifecycleFailure
  claimWriter(sessionId?: string): { readonly ok: true; readonly claim: WriterClaim } | { readonly ok: false; readonly heldBy: WriterClaim }
  releaseWriter(sessionId?: string): boolean
  status(): {
    readonly version: string
    readonly claimCount: number
    readonly algorithms: ReturnType<MemoryAlgorithmRegistry['summaries']>
    readonly config: MemoryServiceConfig
    readonly writers: readonly WriterClaim[]
  }
  /** Release the phase registration owned by this service instance. */
  dispose(): void
}

export interface CreateMemoryServiceOptions {
  readonly core: ContextCore
  readonly config?: unknown
  readonly store?: InMemoryClaimStore
  readonly registry?: MemoryAlgorithmRegistry
  readonly now?: () => number
  /** Model and clock ports passed through to extractor/recaller runs. */
  readonly ports?: MemoryPorts
  /** Optional mechanical validators for `claim.validity.type` values beyond file checks. */
  readonly validityValidators?: ClaimValidityValidators
  /** Register the `memory:recall` phase on the core (default true). */
  readonly registerPhase?: boolean
}

function consolidationFromClaimIds(claim: Claim): readonly string[] {
  const metadata = claim._store?.['consolidation']
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) return []
  const raw = (metadata as Record<string, unknown>)['fromClaimIds']
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && id !== '') : []
}

export function createMemoryService(options: CreateMemoryServiceOptions): MemoryService {
  const config = readMemoryServiceConfig(options.config)
  const store = options.store ?? new InMemoryClaimStore(options.now !== undefined ? { now: options.now } : {})
  const registry = options.registry ?? new MemoryAlgorithmRegistry()
  if (registry.listExtractors().length === 0) for (const extractor of BUILTIN_MEMORY_EXTRACTORS) registry.registerExtractor(extractor)
  if (registry.listRecallers().length === 0) for (const recaller of BUILTIN_MEMORY_RECALLERS) registry.registerRecaller(recaller)
  const core = options.core
  const now = options.now ?? (() => Date.now())
  let disposePhase: (() => void) | undefined
  const algorithmPorts: MemoryPorts | undefined =
    options.ports !== undefined || options.now !== undefined
      ? { ...(options.ports ?? {}), now: options.ports?.now ?? now }
      : undefined
  let disposeStrategy: (() => void) | undefined
  let useExtractPipeline = false
  if (options.registerPhase !== false) {
    try {
      const registered = core.context
        .listStrategies(MEMORY_EXTRACT_STAGE)
        .some((strategy) => strategy.id === MEMORY_EXTRACT_STRATEGY_ID)
      if (!registered) {
        disposeStrategy = core.context.registerStrategy(createMemoryExtractStrategy({
          registry,
          config,
          ...(algorithmPorts !== undefined ? { ports: algorithmPorts } : {}),
        }))
        useExtractPipeline = true
      }
    } catch {
      useExtractPipeline = false
    }
  }
  let disposeRecallStrategy: (() => void) | undefined
  let useRecallPipeline = false
  if (options.registerPhase !== false) {
    try {
      const registered = core.context
        .listStrategies(MEMORY_RECALL_STAGE)
        .some((strategy) => strategy.id === MEMORY_RECALL_STRATEGY_ID)
      if (!registered) {
        disposeRecallStrategy = core.context.registerStrategy(createMemoryRecallStrategy({
          registry,
          config,
          store,
          ...(options.validityValidators !== undefined ? { validityValidators: options.validityValidators } : {}),
          ...(algorithmPorts !== undefined ? { ports: algorithmPorts } : {}),
        }))
        useRecallPipeline = true
      }
    } catch {
      useRecallPipeline = false
    }
  }
  const lastRecalls = new Map<string, MemoryLastRecall>()
  const lastExtracts = new Map<string, MemoryLastExtract>()
  const rememberSession = <T>(map: Map<string, T>, sessionId: string, record: T): void => {
    if (sessionId === '') return
    map.set(sessionId, record)
    if (map.size > 100) {
      const oldest = map.keys().next().value
      if (oldest !== undefined) map.delete(oldest)
    }
  }
  const writeExtractedClaims = (
    outcome: ExtractOutcome,
    scope: string,
  ): { added: Claim[]; operations: readonly ReconcileOperation[]; summary: ReconcileSummary } => {
    const timestamp = now()
    const extractor = outcome.extractor
    const incoming: ReconcileIncomingClaim[] = outcome.claims.map((draft) => ({
      id: store.nextId(),
      text: draft.text,
      kind: draft.kind ?? 'rule',
      state: 'observed',
      scopeKey: draft.scopeKey ?? scope,
      ...(draft.pinned !== undefined ? { pinned: draft.pinned } : {}),
      ...(draft.importance !== undefined ? { importance: draft.importance } : {}),
      ...(draft.support !== undefined ? { support: draft.support } : {}),
      ...(draft.tags !== undefined ? { tags: draft.tags } : {}),
      ...(draft.validFrom !== undefined ? { validFrom: draft.validFrom } : {}),
      ...(draft.validTo !== undefined ? { validTo: draft.validTo } : {}),
      ...(draft.preconditions !== undefined ? { preconditions: draft.preconditions } : {}),
      ...(draft.validity !== undefined ? { validity: draft.validity } : {}),
      ...(extractor !== undefined ? { recordedBy: { algorithm: extractor.id, ...(extractor.version !== undefined ? { version: extractor.version } : {}) } } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
    }))
    const plan = reconcileClaims({ incoming, existing: store.list(), now: timestamp, settings: config.reconcile })
    const before = new Map<string, Claim | undefined>()
    try {
      for (const claim of plan.toWrite) {
        if (!before.has(claim.id)) before.set(claim.id, store.get(claim.id))
        store.put(claim)
      }
    } catch (error) {
      // An ingest is one logical write. Undo only ids touched by this attempt;
      // earlier claims keep their content and state (restoring also refreshes
      // the implementation's storage timestamp).
      let rollbackError: unknown
      for (const [id, previous] of [...before].reverse()) {
        try {
          if (previous === undefined) store.delete(id)
          else store.put(previous)
        } catch (cause) {
          rollbackError ??= cause
        }
      }
      if (rollbackError !== undefined) {
        throw new AggregateError([error, rollbackError], 'claim write failed and rollback failed')
      }
      throw error
    }
    const added: Claim[] = []
    for (const operation of plan.operations) {
      if (operation.op !== 'add' && operation.op !== 'update') continue
      const claim = plan.toWrite.find((candidate) => candidate.id === operation.claimId)
      if (claim !== undefined && claim.state !== 'invalidated') added.push(claim)
    }
    return { added, operations: plan.operations, summary: plan.summary }
  }

  const extractWithPipeline = async (
    input: ExtractInput,
    extractorId: string,
    scopeKey: string,
  ): Promise<{ ok: true; claims: readonly ExtractedClaimDraft[] } | { ok: false; error: string }> => {
    const messages = input.messages
    const firstSeq = messages[0]?.seq ?? 0
    const lastSeq = messages[messages.length - 1]?.seq ?? 0
    const transcript: ContextItem = {
      id: `memory:transcript:${input.sessionId}:${firstSeq}-${lastSeq}`,
      source: 'memory',
      kind: 'transcript',
      content: messages.map((message) => `[seq ${message.seq} · ${message.role}]\n${message.text}`).join('\n'),
      tokens: messages.reduce((total, message) => total + estimateTokens(message.text), 0),
      priority: 0,
      scope: scopeKey,
      recoverable: false,
      metadata: { sessionId: input.sessionId, scopeKey, messages, extractorId },
    }
    let run: ContextRunResult
    try {
      run = await core.context.run({
        stage: MEMORY_EXTRACT_STAGE,
        item: transcript,
        ...(input.settings !== undefined ? { settings: input.settings } : {}),
      })
    } catch {
      return { ok: false, error: 'pipeline-error' }
    }
    if (run.changed) return { ok: true, claims: claimDraftsOf(run.items) }
    if (run.reason === 'noop') return { ok: true, claims: [] }
    const detail = run.trace.events
      .slice()
      .reverse()
      .find((event) => event.type === 'strategy-error' && typeof event.message === 'string' && event.message.startsWith('memory-failed:'))
    if (detail?.message !== undefined) return { ok: false, error: detail.message.slice('memory-failed:'.length) }
    return { ok: false, error: run.reason }
  }

  const recallWithPipeline = async (
    input: RecallInput,
    recallerId: string,
    scopeKey: string,
    at: number,
    baseDir: string | null,
  ): Promise<readonly RecallHit[]> => {
    const queryItem: ContextItem = {
      id: `memory:query:${input.sessionId ?? 'global'}`,
      source: 'memory',
      kind: 'query',
      content: input.query,
      tokens: estimateTokens(input.query),
      priority: 0,
      scope: scopeKey,
      recoverable: false,
      metadata: {
        query: input.query,
        scopeKey,
        recallerId,
        limit: input.limit ?? config.recallLimit,
        budgetTokens: input.budgetTokens ?? config.recallBudgetTokens,
        now: at,
        baseDir,
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        ...(input.graph !== undefined ? { graph: input.graph } : {}),
      },
    }
    let run: ContextRunResult
    try {
      run = await core.context.run({
        stage: MEMORY_RECALL_STAGE,
        item: queryItem,
        ...(input.settings !== undefined ? { settings: input.settings } : {}),
      })
    } catch {
      return []
    }
    return run.changed ? recallHitsOf(run.items) : []
  }

  /**
   * Claim the memory writer for the session across extraction + reconcile
   * writes. A second owner holding the slot fails the ingest fast instead of
   * letting two memory writers update the same claims.
   */
  const ingestWithWriter = async (input: ExtractInput): Promise<IngestOutcome> => {
    const sessionId = typeof input.sessionId === 'string' && input.sessionId !== '' ? input.sessionId : undefined
    const claim = core.writers.acquire('memory', MEMORY_OWNER, {
      ...(sessionId !== undefined ? { sessionId } : {}),
      now: now(),
    })
    if (!claim.ok) return { ok: false, added: [], error: 'writer-conflict' }
    const lease = core.writers.beginLease('memory', MEMORY_OWNER, sessionId !== undefined ? { sessionId } : {})
    if (!lease.ok) {
      // A concurrent ingest by this same service holds the lease; only drop a
      // claim this call created, never one that existed before it.
      if (claim.created) core.writers.release('memory', MEMORY_OWNER, sessionId)
      return { ok: false, added: [], error: lease.reason === 'busy' ? 'writer-busy' : 'writer-conflict' }
    }
    try {
      const outcome = await service.extract(input)
      if (!outcome.ok || outcome.extractor === undefined) {
        return { ok: false, added: [], ...(outcome.error !== undefined ? { error: outcome.error } : {}) }
      }
      const scope = input.scopeKey ?? config.defaultScopeKey
      const written = writeExtractedClaims(outcome, scope)
      const supportSeqs = outcome.claims
        .map((draft) => draft.support?.[0]?.seq)
        .filter((seq): seq is number => typeof seq === 'number' && Number.isInteger(seq))
      const oldestSupportSeq = supportSeqs.length > 0 ? Math.min(...supportSeqs) : undefined
      return {
        ok: true,
        added: written.added,
        extracted: outcome.claims.length,
        ...(oldestSupportSeq !== undefined ? { oldestSupportSeq } : {}),
        operations: written.operations,
        summary: written.summary,
      }
    } finally {
      lease.lease.end()
      if (claim.created) core.writers.release('memory', MEMORY_OWNER, sessionId)
    }
  }

  const visibleClaim = (id: string, scopeKey?: string): Claim | undefined => {
    if (typeof id !== 'string' || id.trim() === '') return undefined
    const claim = store.get(id)
    if (claim === undefined) return undefined
    if (scopeKey !== undefined && !isClaimVisible(claim, scopeKey)) return undefined
    return claim
  }

  const commitStateChange = (
    result: ClaimStateChangeResult | ClaimLifecycleFailure,
  ): ClaimStateChangeResult | ClaimLifecycleFailure => {
    if (!result.ok || !result.changed) return result
    const stored = store.commit([result.claim])[0]
    return stored === undefined ? result : { ...result, claim: stored }
  }

  const pinnedInjectionFor = (
    scopeKey?: string,
    budgetTokens?: number,
    at?: number,
  ): Injection | null => {
    if (!config.pinnedEnabled) return null
    const scope = scopeKey ?? config.defaultScopeKey
    const timestamp = at !== undefined && Number.isFinite(at) ? at : now()
    const configuredBudget = budgetTokens !== undefined && Number.isFinite(budgetTokens) && budgetTokens >= 0
      ? Math.min(config.pinnedBudgetTokens, Math.floor(budgetTokens))
      : config.pinnedBudgetTokens
    if (configuredBudget <= 0) return null
    const baseDir = baseDirFromScope(scope)
    const validStore = createValidityStoreView(store, {
      now: timestamp,
      baseDir,
      ...(options.validityValidators !== undefined ? { validators: options.validityValidators } : {}),
    })
    const claims = validStore
      .list({ scopeKey: scope, states: ACTIVE_CLAIM_STATES, pinned: true })
      .slice()
      .sort((left, right) => {
        const leftAt = Number(left._store?.['pinnedAt'] ?? 0) || 0
        const rightAt = Number(right._store?.['pinnedAt'] ?? 0) || 0
        if (leftAt !== rightAt) return rightAt - leftAt
        return left.id.localeCompare(right.id)
      })
    const lines = [
      `[context-memory · 核心记忆（pinned） · scope=${scope}]`,
      '下面是固定为核心记忆的长期约束/偏好（始终有效；与当前用户消息冲突时以当前消息为准）：',
    ]
    const claimIds: string[] = []
    let used = estimateTokens(lines.join('\n'))
    for (const claim of claims) {
      if (claimIds.length >= config.pinnedLimit) break
      const recorded = claim.recordedBy?.algorithm
      const algorithm = typeof recorded === 'string' && recorded.trim() !== '' ? ` · 记录算法：${recorded}` : ''
      const line = `${renderClaimLine(claim)}${algorithm}`
      const cost = estimateTokens(line)
      if (used + cost > configuredBudget) break
      used += cost
      lines.push(line)
      claimIds.push(claim.id)
    }
    if (claimIds.length === 0) return null
    return makeInjection({
      slot: 'memory:core',
      kind: 'dsh-context-memory',
      form: 'core',
      priority: 20,
      placement: 'prepend',
      id: `pinned-${randomUUID()}`,
      text: lines.join('\n'),
      source: { algorithm: 'pinned', scopeKey: scope, claimIds },
    })
  }

  const consolidateClaims = async (input: ConsolidateInput = {}): Promise<ConsolidateOutcome> => {
    const scope = typeof input.scopeKey === 'string' && input.scopeKey.trim() !== ''
      ? input.scopeKey.trim()
      : config.defaultScopeKey
    if (scope === '') {
      return { ok: false, consolidated: 0, created: [], skipped: [], error: 'no-scope' }
    }
    const at = input.at !== undefined && Number.isFinite(input.at) ? input.at : now()
    const limit = intOr(input.limit, config.autoConsolidate.limit, 1, 20)
    const threshold = positiveRatioOr(input.threshold, config.autoConsolidate.threshold)
    const maxClaims = intOr(input.maxClaims, config.autoConsolidate.maxClaims, 1, 1000)
    const validStore = createValidityStoreView(store, {
      now: at,
      baseDir: baseDirFromScope(scope),
      ...(options.validityValidators !== undefined ? { validators: options.validityValidators } : {}),
    })
    const plan = await planConsolidations({
      scopeKey: scope,
      claims: validStore.list({ scopeKey: scope, states: ACTIVE_CLAIM_STATES }).filter((claim) => claim.scopeKey === scope),
      existingClaims: store.list(),
      ...(algorithmPorts?.model !== undefined ? { model: algorithmPorts.model } : {}),
      now: at,
      limit,
      threshold,
      maxClaims,
    })
    if (plan.created.length === 0) {
      return { ok: true, consolidated: 0, created: [], skipped: plan.skipped }
    }

    const sessionId = typeof input.sessionId === 'string' && input.sessionId.trim() !== '' ? input.sessionId.trim() : undefined
    const claim = core.writers.acquire('memory', MEMORY_OWNER, {
      ...(sessionId !== undefined ? { sessionId } : {}),
      now: at,
    })
    if (!claim.ok) {
      return { ok: false, consolidated: 0, created: [], skipped: plan.skipped, error: 'writer-conflict' }
    }
    const lease = core.writers.beginLease('memory', MEMORY_OWNER, sessionId !== undefined ? { sessionId } : {})
    if (!lease.ok) {
      if (claim.created) core.writers.release('memory', MEMORY_OWNER, sessionId)
      return {
        ok: false,
        consolidated: 0,
        created: [],
        skipped: plan.skipped,
        error: lease.reason === 'busy' ? 'writer-busy' : 'writer-conflict',
      }
    }
    try {
      const currentClaims = store.list()
      const currentById = new Map(currentClaims.map((entry) => [entry.id, entry]))
      const existingIds = new Set(currentClaims.map((entry) => entry.id))
      const existingSourceSets = new Set<string>()
      for (const entry of currentClaims) {
        const signature = consolidationSourceSignature(entry)
        if (signature !== undefined) existingSourceSets.add(signature)
      }
      const currentAt = now()
      const currentValidIds = new Set(createValidityStoreView(store, {
        now: currentAt,
        baseDir: baseDirFromScope(scope),
        ...(options.validityValidators !== undefined ? { validators: options.validityValidators } : {}),
      }).list({ scopeKey: scope, states: ACTIVE_CLAIM_STATES }).map((entry) => entry.id))
      const written: Claim[] = []
      const skipped: ConsolidationSkip[] = [...plan.skipped]
      for (const candidate of plan.created) {
        const fromClaimIds = consolidationFromClaimIds(candidate)
        const signature = fromClaimIds.length > 0 ? [...new Set(fromClaimIds)].sort().join('\u0000') : undefined
        if (signature === undefined) {
          skipped.push({ reason: 'invalid-plan', id: candidate.id, fromClaimIds })
          continue
        }
        if (existingIds.has(candidate.id) || existingSourceSets.has(signature)) {
          skipped.push({ reason: 'already-exists', id: candidate.id, fromClaimIds })
          continue
        }
        const sources = fromClaimIds.map((id) => currentById.get(id))
        const stillValid = sources.every((source) =>
          source !== undefined
          && source.scopeKey === scope
          && source.kind === candidate.kind
          && ACTIVE_CLAIM_STATES.includes(source.state)
          && !isConsolidationOutput(source)
          && currentValidIds.has(source.id))
        if (!stillValid) {
          skipped.push({ reason: 'source-changed', id: candidate.id, fromClaimIds })
          continue
        }
        existingIds.add(candidate.id)
        existingSourceSets.add(signature)
        written.push(candidate)
      }
      if (written.length === 0) {
        return { ok: true, consolidated: 0, created: [], skipped }
      }
      let stored: readonly Claim[]
      try {
        stored = store.commit(written)
      } catch (error) {
        return {
          ok: false,
          consolidated: 0,
          created: [],
          skipped,
          error: error instanceof Error ? error.message : 'write-failed',
        }
      }
      return {
        ok: true,
        consolidated: stored.length,
        created: stored.map((entry) => {
          const fromClaimIds = consolidationFromClaimIds(entry)
          return {
            id: entry.id,
            kind: entry.kind,
            text: entry.text,
            fromClaimIds,
            supportCount: Array.isArray(entry.support) ? entry.support.length : 0,
          }
        }),
        skipped,
      }
    } finally {
      lease.lease.end()
      if (claim.created) core.writers.release('memory', MEMORY_OWNER, sessionId)
    }
  }

  const service: MemoryService = {
    version: MEMORY_VERSION,
    store,
    registry,
    config,
    registerExtractor: (extractor) => registry.registerExtractor(extractor),
    registerRecaller: (recaller) => registry.registerRecaller(recaller),

    remember(input: RememberInput): Claim {
      const text = typeof input.text === 'string' ? input.text.trim() : ''
      if (text === '') throw new Error('claim text must be a non-empty string')
      const id = store.nextId()
      const timestamp = now()
      return store.put({
        id,
        text,
        kind: input.kind ?? 'fact',
        state: input.state ?? 'observed',
        scopeKey: input.scopeKey ?? config.defaultScopeKey,
        ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
        ...(input.support !== undefined ? { support: input.support } : {}),
        ...(input.recordedBy !== undefined ? { recordedBy: input.recordedBy } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(input.importance !== undefined ? { importance: input.importance } : {}),
        ...(input.validFrom !== undefined ? { validFrom: input.validFrom } : {}),
        ...(input.validTo !== undefined ? { validTo: input.validTo } : {}),
        ...(input.preconditions !== undefined ? { preconditions: input.preconditions } : {}),
        ...(input.validity !== undefined ? { validity: input.validity } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      })
    },

    async extract(input: ExtractInput): Promise<ExtractOutcome> {
      await persistEvidence(core, input.sessionId, input.messages)
      const extractor = registry.selectExtractor(input.extractorId ?? config.extractorId)
      if (extractor === undefined) return { ok: false, claims: [], error: 'no-extractor' }
      const scopeKey = input.scopeKey ?? config.defaultScopeKey
      let outcome: { readonly ok: true; readonly claims: readonly ExtractedClaimDraft[] } | { readonly ok: false; readonly error: string }
      if (useExtractPipeline) {
        const piped = await extractWithPipeline(input, extractor.id, scopeKey)
        outcome = piped.ok ? { ok: true, claims: piped.claims } : { ok: false, error: piped.error }
      } else {
        const settings: Record<string, unknown> = {
          ...(config.extractorSettingsById[extractor.id] ?? {}),
          ...(input.settings ?? {}),
        }
        const direct = await runMemoryExtractor(
          extractor,
          {
            sessionId: input.sessionId,
            scopeKey,
            messages: input.messages,
            ...(Object.keys(settings).length > 0 ? { settings } : {}),
          },
          algorithmPorts,
        )
        outcome = direct.ok ? { ok: true, claims: direct.result.claims } : { ok: false, error: direct.message }
      }
      const extractRecord: MemoryLastExtract = outcome.ok
        ? {
            at: now(),
            ok: true,
            claims: outcome.claims.length,
            extractor: { id: extractor.id, version: extractor.version },
          }
        : {
            at: now(),
            ok: false,
            claims: 0,
            extractor: { id: extractor.id, version: extractor.version },
            error: outcome.error,
          }
      rememberSession(lastExtracts, input.sessionId, extractRecord)
      if (!outcome.ok) return { ok: false, claims: [], extractor: { id: extractor.id, version: extractor.version }, error: outcome.error }
      return { ok: true, claims: outcome.claims, extractor: { id: extractor.id, version: extractor.version } }
    },

    async ingest(input: ExtractInput): Promise<IngestOutcome> {
      return ingestWithWriter(input)
    },

    async ingestUnique(input: ExtractInput): Promise<IngestOutcome> {
      return ingestWithWriter(input)
    },

    async consolidate(input: ConsolidateInput = {}): Promise<ConsolidateOutcome> {
      return consolidateClaims(input)
    },

    async recall(input: RecallInput): Promise<readonly RecallHit[]> {
      const recaller = registry.selectRecaller(input.recallerId ?? config.recallerId)
      if (recaller === undefined) return []
      const scopeKey = input.scopeKey ?? config.defaultScopeKey
      const at = input.now !== undefined && Number.isFinite(input.now) ? input.now : now()
      const baseDir = input.baseDir !== undefined ? input.baseDir : baseDirFromScope(scopeKey)
      let hits: readonly RecallHit[]
      if (useRecallPipeline) {
        hits = await recallWithPipeline(input, recaller.id, scopeKey, at, baseDir)
      } else {
        const settings: Record<string, unknown> = {
          ...(config.recallerSettingsById[recaller.id] ?? {}),
          ...(input.settings ?? {}),
        }
        const validStore = createValidityStoreView(store, {
          now: at,
          baseDir,
          ...(options.validityValidators !== undefined ? { validators: options.validityValidators } : {}),
        })
        const outcome = await runMemoryRecaller(
          recaller,
          {
            query: input.query,
            scopeKey,
            limit: input.limit ?? config.recallLimit,
            budgetTokens: input.budgetTokens ?? config.recallBudgetTokens,
            now: at,
            baseDir,
            ...(Object.keys(settings).length > 0 ? { settings } : {}),
            ...(input.graph !== undefined ? { graph: input.graph } : {}),
          },
          validStore,
          algorithmPorts,
        )
        hits = outcome.ok ? outcome.result.hits : []
      }
      hits = hits.filter((hit) => checkClaimValidity(hit.claim, {
        now: at,
        baseDir,
        ...(options.validityValidators !== undefined ? { validators: options.validityValidators } : {}),
      }))
      if (input.sessionId !== undefined && input.sessionId !== '') {
        rememberSession(lastRecalls, input.sessionId, {
          at: now(),
          query: input.query,
          hits: hits.length,
          claimIds: hits.map((hit) => hit.claim.id),
        })
      }
      return hits
    },

    async recallInjection(
      query: string,
      scopeKey?: string,
      sessionId?: string,
      evidenceBySeq?: ReadonlyMap<number, string>,
      evidenceResolver?: (episode: string | undefined, seq: number) => Promise<string | undefined> | string | undefined,
      budgetTokens?: number,
      excludeClaimIds?: ReadonlySet<string>,
    ): Promise<Injection | null> {
      if (!config.recallEnabled || query.trim() === '') return null
      const scope = scopeKey ?? config.defaultScopeKey
      const effectiveBudget = budgetTokens !== undefined && Number.isFinite(budgetTokens) && budgetTokens >= 0
        ? Math.floor(budgetTokens)
        : config.recallBudgetTokens
      if (effectiveBudget <= 0) return null
      const recalled = await service.recall({
        query,
        scopeKey: scope,
        budgetTokens: effectiveBudget,
        ...(sessionId !== undefined ? { sessionId } : {}),
      })
      const hits = excludeClaimIds === undefined
        ? recalled
        : recalled.filter((hit) => !excludeClaimIds.has(hit.claim.id))
      if (hits.length === 0) return null
      const lines = [
        `[context-memory · recall · scope=${scope}]`,
        'Recalled claims for the current user message (may be outdated; the current message wins):',
      ]
      const selectedRecaller = registry.selectRecaller(config.recallerId)
      const verificationSettings = selectedRecaller?.id === 'tiered-verified-recall'
        ? config.recallerSettingsById['tiered-verified-recall'] ?? {}
        : {}
      const requestInteger = (value: unknown, fallback: number, min: number, max: number): number =>
        typeof value === 'number' && Number.isInteger(value) ? Math.max(min, Math.min(max, value)) : fallback
      const verifyLimit = requestInteger(verificationSettings['verifyLimit'], 2, 0, 5)
      const verifyMaxChars = requestInteger(verificationSettings['verifyMaxChars'], 240, 60, 2000)
      let used = estimateTokens(lines.join('\n'))
      const claimIds: string[] = []
      const evidenceSeqs: number[] = []
      let evidenceCount = 0
      for (const hit of hits) {
        const line = renderClaimLine(hit.claim)
        const cost = estimateTokens(line)
        if (used + cost > effectiveBudget) break
        used += cost
        lines.push(line)
        claimIds.push(hit.claim.id)
        if (evidenceCount < verifyLimit && hit.verification?.needsEscalation === true) {
          const support = Array.isArray(hit.claim.support)
            ? hit.claim.support.find((candidate) => typeof candidate.seq === 'number' && Number.isInteger(candidate.seq))
            : undefined
          const seq = support?.seq
          if (typeof seq === 'number') {
            let raw = evidenceBySeq?.get(seq)
            if (raw === undefined && evidenceResolver !== undefined) {
              try {
                raw = await evidenceResolver(support?.episode, seq)
              } catch {
                raw = undefined
              }
            }
            const evidenceLine = typeof raw === 'string' && raw.trim() !== ''
              ? `  ↳ 原文证据 seq=${seq}${support?.episode ? ` · episode=${support.episode}` : ''}: ${clipEvidence(raw, verifyMaxChars)}`
              : `  ↳ 需要核对原文：未能在当前会话取回 cite seq=${seq} 的原文`
            const evidenceCost = estimateTokens(evidenceLine)
            if (used + evidenceCost <= effectiveBudget) {
              used += evidenceCost
              lines.push(evidenceLine)
              evidenceSeqs.push(seq)
              evidenceCount += 1
            }
          }
        }
      }
      if (claimIds.length === 0) return null
      return makeInjection({
        slot: 'memory:recall',
        // Host user/message events need a stable message id; without it the persisted session fails validation.
        id: `recall-${randomUUID()}`,
        kind: 'dsh-context-memory',
        form: 'recall',
        priority: config.recallPriority,
        placement: 'append',
        text: lines.join('\n'),
        source: { scopeKey: scope, claimIds, ...(evidenceSeqs.length > 0 ? { evidenceSeqs } : {}) },
      })
    },

    pinnedInjection: (scopeKey, budgetTokens, at) => pinnedInjectionFor(scopeKey, budgetTokens, at),

    sessionActivity: (sessionId: string): MemorySessionActivity => ({
      lastRecall: lastRecalls.get(sessionId) ?? null,
      lastExtract: lastExtracts.get(sessionId) ?? null,
    }),

    listClaims: (filter) => store.list(filter),
    adjudications: () => store.listAdjudications(),
    mark: (id, state, scopeKey) => {
      const result = service.updateState(id, state, scopeKey)
      return result.ok ? result.claim : undefined
    },
    updateState: (id, state, scopeKey, claimOptions = {}) => {
      const claim = visibleClaim(id, scopeKey)
      if (claim === undefined) return { ok: false, error: { code: 'not-found', message: `claim not found: ${id}` } }
      const result = transitionClaimState(claim, state, {
        action: 'mark',
        reason: claimOptions.reason ?? null,
        at: claimOptions.at ?? now(),
      })
      return commitStateChange(result)
    },
    supersede: (id, by, scopeKey, claimOptions = {}) => {
      const claim = visibleClaim(id, scopeKey)
      if (claim === undefined) return { ok: false, error: { code: 'not-found', message: `claim not found: ${id}` } }
      const replacement = visibleClaim(by, scopeKey)
      if (replacement === undefined) return { ok: false, error: { code: 'not-found', message: `replacement claim not found: ${by}` } }
      const result = supersedeClaimState(claim, {
        by: replacement.id,
        reason: claimOptions.reason ?? null,
        at: claimOptions.at ?? now(),
      })
      return commitStateChange(result)
    },
    invalidate: (id, scopeKey, claimOptions = {}) => {
      const claim = visibleClaim(id, scopeKey)
      if (claim === undefined) return { ok: false, error: { code: 'not-found', message: `claim not found: ${id}` } }
      const result = invalidateClaimState(claim, {
        reason: claimOptions.reason ?? null,
        at: claimOptions.at ?? now(),
      })
      return commitStateChange(result)
    },
    adjudicate: (input, scopeKey) => {
      const claimIds = Array.isArray(input.claimIds)
        ? input.claimIds.filter((id): id is string => typeof id === 'string' && id !== '')
        : []
      const loserInput = Array.isArray(input.loserIds)
        ? input.loserIds.filter((id): id is string => typeof id === 'string' && id !== '')
        : null
      const winnerId = typeof input.winnerId === 'string' ? input.winnerId : ''
      const ids = [...new Set([...claimIds, winnerId, ...(loserInput ?? [])].filter((id) => id !== ''))]
      if (ids.length < 2) return { ok: false, error: { code: 'invalid-arguments', message: 'adjudication needs at least two claims' } }
      const claims: Claim[] = []
      for (const id of ids) {
        const claim = visibleClaim(id, scopeKey)
        if (claim === undefined) return { ok: false, error: { code: 'not-found', message: `claim not found: ${id}` } }
        claims.push(claim)
      }
      const at = input.at !== undefined && Number.isFinite(input.at) ? input.at : now()
      const adjudicationId = typeof input.adjudicationId === 'string' && input.adjudicationId.trim() !== ''
        ? input.adjudicationId.trim()
        : `adj-${at}-${randomUUID().slice(0, 8)}`
      const result = adjudicateClaimSet({
        claims,
        winnerId,
        loserIds: loserInput,
        winnerState: input.winnerState ?? null,
        loserState: input.loserState ?? 'invalidated',
        adjudicationId,
        scopeKey: scopeKey ?? null,
        at,
        reason: input.reason ?? null,
      })
      if (!result.ok) return result
      const storedClaims = store.commit(result.claims, [result.adjudication])
      return { ...result, claims: storedClaims }
    },
    pin: (id, pinned, scopeKey, at) => {
      const claim = visibleClaim(id, scopeKey)
      if (claim === undefined) return { ok: false, error: { code: 'not-found', message: `claim not found: ${id}` } }
      if (typeof pinned !== 'boolean') return { ok: false, error: { code: 'invalid-arguments', message: 'pinned must be a boolean' } }
      if ((claim.pinned === true) === pinned) return { ok: true, changed: false, claim }
      const timestamp = at !== undefined && Number.isFinite(at) ? at : now()
      const metadata = {
        ...(claim._store ?? {}),
        ...(pinned ? { pinnedAt: timestamp } : { unpinnedAt: timestamp }),
      }
      const next: Claim = pinned
        ? { ...claim, pinned: true, _store: metadata }
        : (() => {
            const { pinned: _dropped, ...rest } = claim
            return { ...rest, _store: metadata }
          })()
      return { ok: true, changed: true, claim: store.put(next) }
    },
    claimWriter: (sessionId) => core.writers.acquire('memory', MEMORY_OWNER, sessionId !== undefined ? { sessionId } : {}),
    releaseWriter: (sessionId) => core.writers.release('memory', MEMORY_OWNER, sessionId),
    status: () => ({
      version: MEMORY_VERSION,
      claimCount: store.size(),
      algorithms: registry.summaries(),
      config,
      writers: core.writers.snapshot().filter((claim) => claim.kind === 'memory'),
    }),
    dispose: () => {
      disposePhase?.()
      disposePhase = undefined
      disposeStrategy?.()
      disposeStrategy = undefined
      disposeRecallStrategy?.()
      disposeRecallStrategy = undefined
    },
  }

  if (options.registerPhase !== false) {
    disposePhase = core.registerPhase({
      id: 'memory:recall',
      order: 20,
      async run(context) {
        const scope = resolveMemoryScopeKey(config.defaultScopeKey, context.scopeKey)
        let remaining = context.budget?.remainingTokens('memory')
        const injections: Injection[] = []
        let pinnedClaimIds = new Set<string>()
        if (config.pinnedEnabled) {
          const pinnedBudget = remaining !== undefined
            ? Math.min(config.pinnedBudgetTokens, remaining)
            : config.pinnedBudgetTokens
          const pinned = service.pinnedInjection(scope, pinnedBudget)
          if (pinned !== null) {
            injections.push(pinned)
            if (remaining !== undefined) remaining = Math.max(0, remaining - pinned.tokens)
            const rawIds = pinned.message.source['claimIds']
            if (Array.isArray(rawIds)) {
              pinnedClaimIds = new Set(rawIds.filter((id): id is string => typeof id === 'string'))
            }
          }
        }
        if (!config.recallEnabled || context.query.trim() === '' || (remaining !== undefined && remaining <= 0)) {
          return injections.length > 0 ? { injections } : {}
        }
        const evidenceBySeq = context.evidenceBySeq
        const evidenceResolver = async (episode: string | undefined, seq: number): Promise<string | undefined> => {
          const targetSession = episode !== undefined && episode !== '' ? episode : context.sessionId
          const item = await core.context.retrieve(memoryEvidenceId(targetSession, seq))
          return item?.content
        }
        const recallBudget = remaining !== undefined
          ? Math.min(config.recallBudgetTokens, remaining)
          : config.recallBudgetTokens
        const injection = await service.recallInjection(
          context.query,
          scope,
          context.sessionId,
          evidenceBySeq,
          evidenceResolver,
          recallBudget,
          pinnedClaimIds,
        )
        if (injection !== null) injections.push(injection)
        return injections.length > 0 ? { injections } : {}
      },
    })
  }

  return service
}
