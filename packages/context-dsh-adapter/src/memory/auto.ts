import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyMemoryAutoOutcome,
  emptyMemoryAutoState,
  memoryAutoDue,
  normalizeMemoryAutoState,
  tickMemoryAutoCounter,
  withMemoryAutoLastResult,
  type Claim,
  type ConversationMessage,
  type MemoryAutoCounter,
  type MemoryAutoPolicy,
  type MemoryAutoRunState,
  type MemoryService,
} from '@morning-start/dsh-context-memory'

/**
 * Per-session automatic extraction state. The key includes both session and
 * workspace scope, so a session whose cwd changes cannot reuse another
 * workspace's cursor or counters.
 */
export interface MemoryAutoStateStore {
  load(key: string): unknown
  save(key: string, state: MemoryAutoRunState): boolean
}

export function createMemoryAutoStateStore(): MemoryAutoStateStore {
  const states = new Map<string, MemoryAutoRunState>()
  return {
    load: (key) => states.get(key),
    save: (key, state) => {
      states.set(key, normalizeMemoryAutoState(state))
      return true
    },
  }
}

export function memoryAutoStateFileName(sessionId: string, scopeKey: string): string {
  const safe = String(sessionId).replace(/[^0-9a-zA-Z._-]/g, '_').slice(0, 80) || 'unknown'
  const digest = createHash('sha256').update(`${sessionId}\u0000${scopeKey}`).digest('hex').slice(0, 24)
  return `${safe}-${digest}.json`
}

/** Atomically persist each session/scope state under one directory. */
export function createFileMemoryAutoStateStore(directory: string): MemoryAutoStateStore {
  return {
    load(key) {
      try {
        const file = join(directory, key)
        const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
        return normalizeMemoryAutoState(parsed)
      } catch {
        return emptyMemoryAutoState()
      }
    },
    save(key, state) {
      try {
        mkdirSync(directory, { recursive: true })
        const file = join(directory, key)
        const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
        writeFileSync(tmp, `${JSON.stringify(normalizeMemoryAutoState(state), null, 2)}\n`, 'utf8')
        renameSync(tmp, file)
        return true
      } catch {
        return false
      }
    },
  }
}

export interface MemoryAutoSessionInput {
  readonly sessionId: string
  readonly scopeKey: string
  /** Conversation messages from the current session snapshot. */
  readonly messages: readonly ConversationMessage[]
  /** Highest event seq in the snapshot, including events not sent to extractors. */
  readonly maxSeq: number
  readonly reasons?: readonly string[]
}

export interface MemoryAutoRunResult {
  readonly ok: boolean
  readonly sessionId: string
  readonly scopeKey: string
  readonly reasons: readonly string[]
  readonly extracted: number
  readonly added: number
  readonly addedClaims: readonly Claim[]
  readonly batches: number
  readonly lastSeq: number | null
  readonly at: number
  readonly error?: string
}

export interface CreateMemoryAutoOptions {
  readonly service: MemoryService
  readonly stateStore: MemoryAutoStateStore
  readonly getPolicy: () => MemoryAutoPolicy
  readonly now?: () => number
  /** Raw extractor draft count that means another older batch may exist. Default 12. */
  readonly limit?: number
  /** Maximum messages shown to one extraction call. Default 40. */
  readonly messageWindow?: number
}

export interface MemoryAutoFlow {
  state(sessionId: string, scopeKey: string): MemoryAutoRunState
  preStep(input: { readonly sessionId: string; readonly scopeKey: string }): Promise<{ readonly saved: boolean; readonly steps?: number }>
  compression(input: { readonly sessionId: string; readonly scopeKey: string; readonly count?: number }): Promise<{ readonly saved: boolean; readonly compressions?: number }>
  turnStopping(input: MemoryAutoSessionInput): Promise<MemoryAutoRunResult | { readonly ok: false; readonly skipped: string }>
  sessionEnd(input: MemoryAutoSessionInput): Promise<MemoryAutoRunResult | { readonly ok: false; readonly skipped: string }>
  agentCall(input: MemoryAutoSessionInput): Promise<MemoryAutoRunResult>
  runOnce(input: MemoryAutoSessionInput): Promise<MemoryAutoRunResult>
}

function stateKeyOf(sessionId: string, scopeKey: string): string {
  return memoryAutoStateFileName(sessionId, scopeKey)
}

function normalizedMessages(messages: readonly ConversationMessage[]): readonly ConversationMessage[] {
  const bySeq = new Map<number, ConversationMessage>()
  for (const message of messages) {
    if (typeof message.seq === 'number' && Number.isInteger(message.seq)) bySeq.set(message.seq, message)
  }
  return [...bySeq.values()].sort((left, right) => left.seq - right.seq)
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback
}

export function createMemoryAutoFlow(options: CreateMemoryAutoOptions): MemoryAutoFlow {
  const now = options.now ?? (() => Date.now())
  const limit = positiveInteger(options.limit, 12)
  const messageWindow = positiveInteger(options.messageWindow, 40)
  const queues = new Map<string, Promise<void>>()

  const readState = (sessionId: string, scopeKey: string): MemoryAutoRunState => {
    try {
      return normalizeMemoryAutoState(options.stateStore.load(stateKeyOf(sessionId, scopeKey)))
    } catch {
      return emptyMemoryAutoState()
    }
  }

  const writeState = (sessionId: string, scopeKey: string, state: MemoryAutoRunState): void => {
    try {
      options.stateStore.save(stateKeyOf(sessionId, scopeKey), normalizeMemoryAutoState(state))
    } catch {
      /* state persistence must never break a turn */
    }
  }

  const serial = <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = queues.get(key) ?? Promise.resolve()
    const run = previous.catch(() => undefined).then(task)
    const settled = run.then(() => undefined, () => undefined)
    queues.set(key, settled)
    void settled.then(() => {
      if (queues.get(key) === settled) queues.delete(key)
    })
    return run
  }

  const baseInput = (input: MemoryAutoSessionInput) => {
    const sessionId = input.sessionId.trim()
    const scopeKey = input.scopeKey.trim() === '' ? '*' : input.scopeKey.trim()
    return { sessionId, scopeKey }
  }

  const fail = (
    input: MemoryAutoSessionInput,
    state: MemoryAutoRunState,
    status: { readonly extracted: number; readonly added: readonly Claim[]; readonly batches: number; readonly error: string },
  ): MemoryAutoRunResult => {
    const { sessionId, scopeKey } = baseInput(input)
    const at = now()
    const result = withMemoryAutoLastResult(state, {
      ok: false,
      at,
      reasons: input.reasons ?? [],
      extracted: status.extracted,
      added: status.added.length,
      batches: status.batches,
      error: status.error,
    })
    writeState(sessionId, scopeKey, result)
    return {
      ok: false,
      sessionId,
      scopeKey,
      reasons: input.reasons ?? [],
      extracted: status.extracted,
      added: status.added.length,
      addedClaims: status.added,
      batches: status.batches,
      lastSeq: state.lastSeq,
      at,
      error: status.error,
    }
  }

  const runUnlocked = async (input: MemoryAutoSessionInput): Promise<MemoryAutoRunResult> => {
    const { sessionId, scopeKey } = baseInput(input)
    if (sessionId === '') {
      return {
        ok: false,
        sessionId,
        scopeKey,
        reasons: input.reasons ?? [],
        extracted: 0,
        added: 0,
        addedClaims: [],
        batches: 0,
        lastSeq: null,
        at: now(),
        error: 'no-session',
      }
    }

    const state0 = readState(sessionId, scopeKey)
    const messages = normalizedMessages(input.messages)
    const cursor = state0.lastSeq ?? -1
    const messageMax = messages[messages.length - 1]?.seq ?? cursor
    const maxSeq = Math.max(cursor, messageMax, Number.isInteger(input.maxSeq) ? input.maxSeq : cursor)
    const addedById = new Map<string, Claim>()
    let extracted = 0
    let batches = 0
    const reasons = input.reasons ?? []

    const finishSuccess = (): MemoryAutoRunResult => {
      const at = now()
      const next = applyMemoryAutoOutcome(state0, { ok: true, at, lastSeq: maxSeq })
      const addedClaims = [...addedById.values()]
      writeState(sessionId, scopeKey, withMemoryAutoLastResult(next, {
        ok: true,
        at,
        reasons,
        extracted,
        added: addedClaims.length,
        batches,
      }))
      return {
        ok: true,
        sessionId,
        scopeKey,
        reasons,
        extracted,
        added: addedClaims.length,
        addedClaims,
        batches,
        lastSeq: next.lastSeq,
        at,
      }
    }

    const fresh = messages.filter((message) => message.seq > cursor)
    if (fresh.length === 0) return finishSuccess()

    let remaining = fresh
    try {
      while (remaining.length > 0) {
        const window = remaining.slice(-messageWindow)
        const windowFloor = window[0]?.seq
        if (windowFloor === undefined) break
        let upperExclusive = Number.POSITIVE_INFINITY

        for (;;) {
          const active = window.filter((message) => message.seq < upperExclusive)
          if (active.length === 0) break
          const outcome = await options.service.ingestUnique({
            sessionId,
            scopeKey,
            messages: active,
          })
          batches += 1
          if (!outcome.ok) {
            return fail(input, state0, {
              extracted,
              added: [...addedById.values()],
              batches,
              error: outcome.error ?? 'extract-failed',
            })
          }
          const rawCount = outcome.extracted ?? outcome.added.length
          extracted += rawCount
          for (const claim of outcome.added) addedById.set(claim.id, claim)

          const oldest = outcome.oldestSupportSeq
          if (
            rawCount >= limit
            && typeof oldest === 'number'
            && oldest > cursor
            && oldest < upperExclusive
            && active.some((message) => message.seq < oldest)
          ) {
            // A full extractor result tends to cover the newest messages first.
            // Re-run only events older than its oldest cited support.
            upperExclusive = oldest
            continue
          }
          break
        }
        remaining = remaining.filter((message) => message.seq < windowFloor)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : JSON.stringify(error)
      return fail(input, state0, {
        extracted,
        added: [...addedById.values()],
        batches,
        error: message === undefined ? 'extract-failed' : message,
      })
    }

    return finishSuccess()
  }

  const tick = async (sessionIdInput: string, scopeKeyInput: string, which: MemoryAutoCounter, count = 1): Promise<MemoryAutoRunState | undefined> => {
    const sessionId = sessionIdInput.trim()
    if (sessionId === '') return undefined
    const scopeKey = scopeKeyInput.trim() === '' ? '*' : scopeKeyInput.trim()
    return serial(stateKeyOf(sessionId, scopeKey), async () => {
      if (options.getPolicy().enabled !== true) return undefined
      let state = readState(sessionId, scopeKey)
      for (let index = 0; index < Math.max(0, Math.floor(count)); index += 1) {
        state = tickMemoryAutoCounter(state, which)
      }
      writeState(sessionId, scopeKey, state)
      return state
    })
  }

  const flow: MemoryAutoFlow = {
    state: (sessionId, scopeKey) => readState(sessionId, scopeKey.trim() === '' ? '*' : scopeKey.trim()),

    async preStep(input) {
      const state = await tick(input.sessionId, input.scopeKey, 'steps')
      return state === undefined ? { saved: false } : { saved: true, steps: state.sinceLast.steps }
    },

    async compression(input) {
      const state = await tick(input.sessionId, input.scopeKey, 'compressions', input.count ?? 1)
      return state === undefined ? { saved: false } : { saved: true, compressions: state.sinceLast.compressions }
    },

    async turnStopping(input) {
      const { sessionId, scopeKey } = baseInput(input)
      if (sessionId === '') return { ok: false, skipped: 'no-session' }
      return serial(stateKeyOf(sessionId, scopeKey), async () => {
        const policy = options.getPolicy()
        if (policy.enabled !== true) return { ok: false, skipped: 'disabled' }
        let state = tickMemoryAutoCounter(readState(sessionId, scopeKey), 'turns')
        writeState(sessionId, scopeKey, state)
        const due = memoryAutoDue(state.sinceLast, {
          policy,
          now: now(),
          lastRunAt: state.lastRunAt,
        })
        if (!due.due) return { ok: false, skipped: 'not-due' }
        const result = await runUnlocked({ ...input, sessionId, scopeKey, reasons: due.reasons })
        return result
      })
    },

    async sessionEnd(input) {
      const { sessionId, scopeKey } = baseInput(input)
      if (sessionId === '') return { ok: false, skipped: 'no-session' }
      return serial(stateKeyOf(sessionId, scopeKey), async () => {
        const policy = options.getPolicy()
        if (policy.enabled !== true || policy.onSessionEnd !== true) return { ok: false, skipped: 'disabled' }
        return runUnlocked({ ...input, sessionId, scopeKey, reasons: input.reasons ?? ['session-end'] })
      })
    },

    async agentCall(input) {
      const { sessionId, scopeKey } = baseInput(input)
      const policy = options.getPolicy()
      if (policy.enabled !== true || policy.onAgentCall !== true) {
        return {
          ok: false,
          sessionId,
          scopeKey,
          reasons: input.reasons ?? ['agent-call'],
          extracted: 0,
          added: 0,
          addedClaims: [],
          batches: 0,
          lastSeq: null,
          at: now(),
          error: 'memory-auto-agent-call-disabled',
        }
      }
      if (sessionId === '') {
        return {
          ok: false,
          sessionId,
          scopeKey,
          reasons: input.reasons ?? ['agent-call'],
          extracted: 0,
          added: 0,
          addedClaims: [],
          batches: 0,
          lastSeq: null,
          at: now(),
          error: 'no-session',
        }
      }
      return serial(stateKeyOf(sessionId, scopeKey), () => runUnlocked({
        ...input,
        sessionId,
        scopeKey,
        reasons: input.reasons ?? ['agent-call'],
      }))
    },

    async runOnce(input) {
      const { sessionId, scopeKey } = baseInput(input)
      if (sessionId === '') {
        return {
          ok: false,
          sessionId,
          scopeKey,
          reasons: input.reasons ?? [],
          extracted: 0,
          added: 0,
          addedClaims: [],
          batches: 0,
          lastSeq: null,
          at: now(),
          error: 'no-session',
        }
      }
      return serial(stateKeyOf(sessionId, scopeKey), () => runUnlocked({ ...input, sessionId, scopeKey }))
    },
  }

  return flow
}
