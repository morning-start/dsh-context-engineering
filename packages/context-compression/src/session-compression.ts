import { estimateTokens, type ContextCore } from '@morning-start/dsh-context-core'
import type { CompressionRequest, UsageSnapshot } from '@morning-start/dsh-context-compression-sdk'
import { compressionBookmarkContextId, type CompressionBookmarkRecord, type CompressionBookmarkStore } from './bookmarks.js'
import type { CompressionEngine } from './engine.js'
import { evaluateCompressionPolicy } from './policy.js'
import type { CompressionAlgorithmRegistry } from './registry.js'
import type { CompressionServiceConfig } from './service.js'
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
}

export interface SessionCompressionOutcome {
  readonly ok: boolean
  readonly reason: string
  readonly algorithm?: string
  readonly replacedSeqs?: readonly number[]
  readonly removedTokens?: number
  readonly digestTokens?: number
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
        id: compressionBookmarkContextId(sessionId, record.bookmark),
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
  const lastCompressedAt = new Map<string, number>()
  const runs: CompressionRunRecord[] = []

  const record = (sessionId: string, manual: boolean, result: SessionCompressionOutcome): SessionCompressionOutcome => {
    runs.push({ sessionId, at: now(), manual, result })
    while (runs.length > 20) runs.shift()
    return result
  }

  async function attempt(input: SessionCompressionInput, manual: boolean): Promise<SessionCompressionOutcome> {
    const startedAt = now()
    const claim = core.writers.acquire('compression', owner, { sessionId: input.sessionId, now: startedAt })
    if (!claim.ok) return record(input.sessionId, manual, failure('writer-conflict'))
    const session = asSessionLike(input.session)
    if (session === null) return record(input.sessionId, manual, failure('session-invalid'))
    const plan = planSurfaceReplacement(session, {
      keepRecentTurns: config.keepRecentTurns,
      tailProtectMessages: config.tailProtectMessages,
    })
    if (!plan.ok) return record(input.sessionId, manual, failure(`plan:${plan.reason}`))
    const algorithm = registry.select(config.algorithmId)
    if (algorithm === undefined) return record(input.sessionId, manual, failure('no-algorithm'))
    const middle = plan.middleEntries
    if (middle.length === 0) return record(input.sessionId, manual, failure('no-middle', { algorithm: algorithm.id }))

    const messages = middle.map((entry) => ({ seq: entry.seq, role: messageRole(entry.message), text: messageText(entry.message) }))
    const perAlgorithm = config.algorithmSettingsById[algorithm.id]
    const settings: Record<string, unknown> = perAlgorithm !== undefined
      ? { ...perAlgorithm }
      : { ...config.algorithmSettings }
    // The tail is protected by keepRecentTurns; an algorithm with its own keepRecent knob should fold the whole middle range.
    if (!('keepRecent' in settings) && algorithm.settings?.fields['keepRecent'] !== undefined) settings['keepRecent'] = 0
    const request: CompressionRequest = {
      sessionId: input.sessionId,
      messages,
      usage: input.usage,
      settings,
    }
    const outcome = await engine.compress(request, { algorithmId: algorithm.id })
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
      return record(input.sessionId, manual, failure('not-enough-net-saving', { algorithm: outcome.algorithm, removedTokens, digestTokens }))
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
    return record(input.sessionId, manual, {
      ok: true,
      reason: 'compressed',
      algorithm: outcome.algorithm,
      replacedSeqs: middleSeqs,
      removedTokens,
      digestTokens,
    })
  }

  return {
    async auto(input: SessionCompressionInput): Promise<SessionCompressionOutcome> {
      const decision = evaluateCompressionPolicy({
        usage: input.usage,
        policy: config.policy,
        lastCompressedAt: lastCompressedAt.get(input.sessionId) ?? null,
        now: now(),
      })
      if (!decision.compress) return record(input.sessionId, false, failure(decision.reason))
      return attempt(input, false)
    },

    async compressNow(input: SessionCompressionInput): Promise<SessionCompressionOutcome> {
      return attempt(input, true)
    },

    recentRuns(): readonly CompressionRunRecord[] {
      return runs.slice()
    },
  }
}
