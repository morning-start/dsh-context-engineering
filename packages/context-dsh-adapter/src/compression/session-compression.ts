import { estimateTokens, type ContextCore } from '@morning-start/dsh-context-core'
import {
  COMPRESSION_CONTEXT_STAGE,
  AUTO_COMPRESSION_STATE_KEY,
  advanceCompressionAutoStep,
  compressionAlgorithmSettings,
  compressionBookmarkContextId,
  readCompressionAutoState,
  recordCompressionAutoRun,
  evaluateCompressionPolicy,
  type CompressionAlgorithmRegistry,
  type CompressionAutoState,
  type CompressionBookmarkRecord,
  type CompressionBookmarkStore,
  type CompressionEngine,
  type CompressionServiceConfig,
  type CompressionRequest,
  type CompressionResult,
  type CompressionStateStore,
  type ContextItem,
  type ContextRunResult,
  type UsageSnapshot,
} from '@morning-start/dsh-context-compression'
import {
  applySurfaceReplacement,
  messageRole,
  messageText,
  planSurfaceReplacement,
  type SessionLike,
} from './session-adapter.js'

export interface SessionCompressionInput {
  readonly sessionId: string
  readonly session: unknown
  readonly usage: UsageSnapshot
  /** Per-step host capability, for example read from the initiating agent's scope. */
  readonly hostCompaction?: boolean
}

export interface SessionCompressionOutcome {
  readonly ok: boolean
  readonly reason: string
  readonly algorithm?: string
  readonly replacedSeqs?: readonly number[]
  readonly removedTokens?: number
  readonly digestTokens?: number
  /** Estimated prompt pressure before this attempt. */
  readonly pressureBefore?: number
  /** Estimated prompt pressure after a successful replacement. */
  readonly pressureAfter?: number
  /** Estimated post-compression pressure is at or below policy.targetRatio. */
  readonly targetMet?: boolean
  /** Estimated tokens selected as the protected recent tail for this attempt. */
  readonly tailTokens?: number
}

export interface CompressionRunRecord {
  readonly sessionId: string
  readonly at: number
  readonly manual: boolean
  readonly result: SessionCompressionOutcome
}

export interface SessionCompressionController {
  /** Policy-gated automatic compression (cooldown, pressure, writer claim). */
  auto(input: SessionCompressionInput): Promise<SessionCompressionOutcome>
  /** Manual "compress once now": skips policy and cooldown, still validates and checks net saving. */
  compressNow(input: SessionCompressionInput): Promise<SessionCompressionOutcome>
  /** Drop this session's in-memory cooldown after a host compaction epoch change. */
  resetSession(sessionId: string): void
  /** Current persisted automatic-policy counters, or null before the first step. */
  autoState(sessionId: string): CompressionAutoState | null
  recentRuns(): readonly CompressionRunRecord[]
}

export interface SessionCompressionControllerOptions {
  readonly core: ContextCore
  readonly engine: CompressionEngine
  readonly registry: CompressionAlgorithmRegistry
  readonly config: CompressionServiceConfig
  readonly owner: string
  readonly now?: () => number
  readonly bookmarkStore?: CompressionBookmarkStore
  /** Run the digest step through the core strategy pipeline (M4a). Off keeps the direct engine path. */
  readonly usePipeline?: boolean
  /** True only when a live host compaction service is available. */
  readonly hostCompaction?: boolean
  /** Per-session counters for the opt-in automatic policy gates. */
  readonly stateStore?: CompressionStateStore
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asSessionLike(value: unknown): SessionLike | null {
  return isObject(value) ? (value as unknown as SessionLike) : null
}

function failure(reason: string, extra: Partial<SessionCompressionOutcome> = {}): SessionCompressionOutcome {
  return { ok: false, reason, ...extra }
}

type DigestAttempt =
  | { readonly ok: true; readonly algorithm: string; readonly result: CompressionResult }
  | { readonly ok: false; readonly reason: string; readonly algorithm?: string }

function bookmarkRecordsFrom(meta: unknown, messages: readonly CompressionRequest['messages'][number][], capturedAt: number): CompressionBookmarkRecord[] {
  if (!isObject(meta) || !Array.isArray(meta['bookmarks'])) return []
  const bySeq = new Map(messages.map((message) => [message.seq, message]))
  const records: CompressionBookmarkRecord[] = []
  for (const candidate of meta['bookmarks']) {
    if (!isObject(candidate)) continue
    const seq = candidate['seq']
    const bookmark = candidate['id']
    if (typeof seq !== 'number' || !Number.isInteger(seq) || typeof bookmark !== 'string' || bookmark === '') continue
    const message = bySeq.get(seq)
    if (message === undefined) continue
    records.push({ seq, role: message.role, text: message.text, bookmark, capturedAt })
  }
  return records
}

async function mirrorBookmarksToContextStore(
  core: ContextCore,
  sessionId: string,
  records: readonly CompressionBookmarkRecord[],
): Promise<void> {
  for (const record of records) {
    try {
      await core.context.put({
        id: compressionBookmarkContextId(sessionId, record.seq),
        source: 'compression',
        kind: 'bookmark',
        content: record.text,
        tokens: estimateTokens(record.text),
        priority: 0,
        scope: sessionId,
        recoverable: true,
        metadata: {
          sessionId,
          seq: record.seq,
          role: record.role,
          bookmark: record.bookmark,
          capturedAt: record.capturedAt,
        },
      })
    } catch {
      // The bookmark store remains the compatibility source of truth; the
      // shared Store mirror is additive and must not break compression.
    }
  }
}

/**
 * One session compression attempt: plan a safe surface range, let the selected
 * algorithm digest exactly that range, require net saving, then replace the
 * range in place via `session.append(..., { surfaceOp: replace })`.
 */
export function createSessionCompressionController(options: SessionCompressionControllerOptions): SessionCompressionController {
  const { core, engine, registry, config, owner, bookmarkStore } = options
  const now = options.now ?? (() => Date.now())
  const usePipeline = options.usePipeline === true
  const hostCompaction = options.hostCompaction === true
  const lastCompressedAt = new Map<string, number>()
  const autoStates = new Map<string, CompressionAutoState>()
  const runs: CompressionRunRecord[] = []

  const rawAutoState = (sessionId: string): unknown => {
    if (options.stateStore !== undefined) {
      try {
        return options.stateStore.load(sessionId, AUTO_COMPRESSION_STATE_KEY)
      } catch {
        return undefined
      }
    }
    return autoStates.get(sessionId)
  }

  const saveAutoState = (sessionId: string, state: CompressionAutoState): void => {
    if (options.stateStore !== undefined) {
      try {
        options.stateStore.save(sessionId, AUTO_COMPRESSION_STATE_KEY, state)
      } catch {
        /* auto state is diagnostic and must never break compression */
      }
      return
    }
    autoStates.set(sessionId, state)
  }

  const shouldRecordAutoAttempt = (outcome: SessionCompressionOutcome): boolean => {
    if (outcome.ok) return true
    if (outcome.reason.startsWith('plan:')) return false
    return !['writer-conflict', 'writer-busy', 'session-invalid', 'no-algorithm', 'no-middle', 'usage-unavailable'].includes(outcome.reason)
  }

  async function digestDirect(algorithmId: string, sessionId: string, messages: CompressionRequest['messages'], usage: UsageSnapshot): Promise<DigestAttempt> {
    const algorithm = registry.select(algorithmId)
    if (algorithm === undefined) return { ok: false, reason: 'no-algorithm' }
    const request: CompressionRequest = {
      sessionId,
      messages,
      usage,
      settings: compressionAlgorithmSettings(config, algorithm),
    }
    const outcome = await engine.compress(request, { algorithmId: algorithm.id })
    if (!outcome.ok) {
      return {
        ok: false,
        reason: outcome.reason,
        ...(outcome.algorithm !== undefined ? { algorithm: outcome.algorithm } : {}),
      }
    }
    return { ok: true, algorithm: outcome.algorithm, result: outcome.result }
  }

  /**
   * The transcript item is the strategy input. Its metadata carries the seq
   * addressed messages and usage; the strategy proposes the digest item, and
   * the core validates, budgets and traces that proposal. The digest item's
   * metadata carries back replacedSeqs / keptSeqs / algorithm meta.
   */
  async function digestWithPipeline(sessionId: string, messages: CompressionRequest['messages'], usage: UsageSnapshot): Promise<DigestAttempt> {
    const firstSeq = messages[0]?.seq ?? 0
    const lastSeq = messages[messages.length - 1]?.seq ?? 0
    const transcript: ContextItem = {
      id: `compression:transcript:${sessionId}:${firstSeq}-${lastSeq}`,
      source: 'compression',
      kind: 'transcript',
      content: messages.map((message) => `[seq ${message.seq} · ${message.role}]\n${message.text}`).join('\n'),
      tokens: messages.reduce((total, message) => total + estimateTokens(message.text), 0),
      priority: 0,
      scope: sessionId,
      recoverable: false,
      metadata: { sessionId, messages, usage },
    }
    let run: ContextRunResult
    try {
      run = await core.context.run({
        stage: COMPRESSION_CONTEXT_STAGE,
        item: transcript,
        budget: { limitTokens: Math.max(1, Math.floor(usage.windowTokens)) },
      })
    } catch {
      return { ok: false, reason: 'pipeline-error' }
    }
    if (!run.changed) {
      const detail = run.trace.events
        .slice()
        .reverse()
        .find((event) => event.type === 'strategy-error' && typeof event.message === 'string' && event.message.startsWith('compression-failed:'))
      if (detail?.message !== undefined) {
        const rest = detail.message.slice('compression-failed:'.length)
        const colon = rest.indexOf(':')
        const reason = colon >= 0 ? rest.slice(0, colon) : rest
        return { ok: false, reason: reason === '' ? 'algorithm-failed' : reason }
      }
      return { ok: false, reason: run.reason === 'noop' ? 'no-change' : run.reason }
    }
    const item = run.items[0]
    if (item === undefined) return { ok: false, reason: 'no-result' }
    const metadata = isObject(item.metadata) ? item.metadata : {}
    const replacedSeqs = Array.isArray(metadata['replacedSeqs'])
      ? metadata['replacedSeqs'].filter((seq): seq is number => typeof seq === 'number' && Number.isInteger(seq))
      : []
    const keptSeqs = Array.isArray(metadata['keptSeqs'])
      ? metadata['keptSeqs'].filter((seq): seq is number => typeof seq === 'number' && Number.isInteger(seq))
      : undefined
    const compressionMeta = isObject(metadata['compressionMeta']) ? metadata['compressionMeta'] : undefined
    const algorithm = typeof metadata['algorithm'] === 'string' && metadata['algorithm'] !== ''
      ? metadata['algorithm']
      : (config.algorithmId ?? 'unknown')
    return {
      ok: true,
      algorithm,
      result: {
        digest: item.content,
        replacedSeqs,
        ...(keptSeqs !== undefined ? { keptSeqs } : {}),
        ...(compressionMeta !== undefined ? { meta: compressionMeta } : {}),
      },
    }
  }

  const record = (sessionId: string, manual: boolean, result: SessionCompressionOutcome): SessionCompressionOutcome => {
    runs.push({ sessionId, at: now(), manual, result })
    while (runs.length > 20) runs.shift()
    return result
  }

  async function attempt(input: SessionCompressionInput, manual: boolean): Promise<SessionCompressionOutcome> {
    const startedAt = now()
    const claim = core.writers.acquire('compression', owner, { sessionId: input.sessionId, now: startedAt })
    if (!claim.ok) return record(input.sessionId, manual, failure('writer-conflict'))
    const lease = core.writers.beginLease('compression', owner, { sessionId: input.sessionId })
    if (!lease.ok) {
      return record(input.sessionId, manual, failure(lease.reason === 'busy' ? 'writer-busy' : 'writer-conflict'))
    }
    try {
      return await attemptBody(input, manual)
    } finally {
      lease.lease.end()
    }
  }

  async function attemptBody(input: SessionCompressionInput, manual: boolean): Promise<SessionCompressionOutcome> {
    const session = asSessionLike(input.session)
    if (session === null) return record(input.sessionId, manual, failure('session-invalid'))
    const tailTokens = Number.isFinite(input.usage.windowTokens) && input.usage.windowTokens > 0
      ? Math.max(1, Math.floor(input.usage.windowTokens * config.policy.retainRatio))
      : 0
    const pressureBefore = Number.isFinite(input.usage.windowTokens) && input.usage.windowTokens > 0
      ? input.usage.promptTokens / input.usage.windowTokens
      : undefined
    const plan = planSurfaceReplacement(session, {
      tailTokens,
    })
    if (!plan.ok) return record(input.sessionId, manual, failure(`plan:${plan.reason}`))
    const algorithm = registry.select(config.algorithmId)
    if (algorithm === undefined) return record(input.sessionId, manual, failure('no-algorithm'))
    const middle = plan.middleEntries
    if (middle.length === 0) return record(input.sessionId, manual, failure('no-middle', { algorithm: algorithm.id }))

    const messages = middle.map((entry) => ({ seq: entry.seq, role: messageRole(entry.message), text: messageText(entry.message) }))
    const outcome = usePipeline
      ? await digestWithPipeline(input.sessionId, messages, input.usage)
      : await digestDirect(algorithm.id, input.sessionId, messages, input.usage)
    if (!outcome.ok) {
      return record(input.sessionId, manual, failure(outcome.reason, { ...(outcome.algorithm !== undefined ? { algorithm: outcome.algorithm } : {}) }))
    }
    const replaced = new Set(outcome.result.replacedSeqs)
    const middleSeqs = middle.map((entry) => entry.seq)
    const covered = replaced.size === middleSeqs.length && middleSeqs.every((seq) => replaced.has(seq))
    if (!covered) return record(input.sessionId, manual, failure('partial-replacement', { algorithm: outcome.algorithm }))

    const removedTokens = messages.reduce((sum, message) => sum + estimateTokens(message.text), 0)
    const digestTokens = estimateTokens(outcome.result.digest)
    const dropped = removedTokens - digestTokens
    const threshold = Math.max(config.minNetSavingTokens, Math.ceil(input.usage.windowTokens * config.minNetSavingRatio))
    if (!(dropped > 0 && dropped >= threshold)) {
      return record(input.sessionId, manual, failure('not-enough-net-saving', {
        algorithm: outcome.algorithm,
        removedTokens,
        digestTokens,
        ...(pressureBefore !== undefined ? { pressureBefore } : {}),
        tailTokens,
      }))
    }
    try {
      applySurfaceReplacement(session, outcome.result.digest, plan)
    } catch {
      return record(input.sessionId, manual, failure('apply-failed', { algorithm: outcome.algorithm }))
    }
    if (bookmarkStore !== undefined) {
      const records = bookmarkRecordsFrom(outcome.result.meta, messages, now())
      if (records.length > 0) {
        bookmarkStore.save(input.sessionId, records)
        await mirrorBookmarksToContextStore(core, input.sessionId, records)
      }
    }
    lastCompressedAt.set(input.sessionId, now())
    const pressureAfter = Number.isFinite(input.usage.windowTokens) && input.usage.windowTokens > 0
      ? Math.max(0, input.usage.promptTokens - dropped) / input.usage.windowTokens
      : undefined
    return record(input.sessionId, manual, {
      ok: true,
      reason: 'compressed',
      algorithm: outcome.algorithm,
      replacedSeqs: middleSeqs,
      removedTokens,
      digestTokens,
      ...(pressureBefore !== undefined ? { pressureBefore } : {}),
      ...(pressureAfter !== undefined ? { pressureAfter } : {}),
      ...(pressureAfter !== undefined ? { targetMet: pressureAfter <= config.policy.targetRatio } : {}),
      tailTokens,
    })
  }

  return {
    async auto(input: SessionCompressionInput): Promise<SessionCompressionOutcome> {
      const algorithm = registry.select(config.algorithmId)
      const usageAvailable = input.usage !== null
        && Number.isFinite(input.usage.promptTokens)
        && Number.isFinite(input.usage.windowTokens)
        && input.usage.promptTokens > 0
        && input.usage.windowTokens > 0
      const state = usageAvailable
        ? advanceCompressionAutoStep(readCompressionAutoState(rawAutoState(input.sessionId)), input.usage)
        : readCompressionAutoState(rawAutoState(input.sessionId))
      const decision = evaluateCompressionPolicy({
        usage: input.usage,
        policy: config.policy,
        lastCompressedAt: lastCompressedAt.get(input.sessionId) ?? null,
        now: now(),
        hostCompaction: input.hostCompaction !== undefined ? input.hostCompaction : hostCompaction,
        autoState: state,
        algorithmAutoTrigger: algorithm?.autoTrigger ?? null,
      })
      if (!decision.compress) {
        if (usageAvailable && decision.reason !== 'disabled') saveAutoState(input.sessionId, state)
        return record(input.sessionId, false, failure(decision.reason, {
          ...(decision.pressure !== null ? { pressureBefore: decision.pressure } : {}),
        }))
      }
      const outcome = await attempt(input, false)
      if (shouldRecordAutoAttempt(outcome)) {
        saveAutoState(input.sessionId, recordCompressionAutoRun(state, {
          benefit: outcome.ok && outcome.targetMet !== false,
          promptTokens: input.usage.promptTokens,
          now: now(),
          outcome: outcome.reason,
        }))
      } else {
        saveAutoState(input.sessionId, state)
      }
      return outcome
    },

    async compressNow(input: SessionCompressionInput): Promise<SessionCompressionOutcome> {
      return attempt(input, true)
    },

    resetSession(sessionId: string): void {
      lastCompressedAt.delete(sessionId)
      autoStates.delete(sessionId)
      if (options.stateStore !== undefined) {
        try {
          options.stateStore.save(sessionId, AUTO_COMPRESSION_STATE_KEY, undefined)
        } catch {
          /* never break a host epoch reset */
        }
      }
    },

    autoState(sessionId: string): CompressionAutoState | null {
      const raw = rawAutoState(sessionId)
      return raw === undefined ? null : readCompressionAutoState(raw)
    },

    recentRuns(): readonly CompressionRunRecord[] {
      return runs.slice()
    },
  }
}
