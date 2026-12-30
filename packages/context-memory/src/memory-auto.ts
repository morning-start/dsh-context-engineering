/**
 * Pure policy and per-session state helpers for automatic memory extraction.
 *
 * This module is host-independent: it never reads files, the clock or DSH
 * payloads. The adapter supplies persisted state and resolved timestamps.
 */

export interface MemoryAutoPolicy {
  readonly enabled: boolean
  readonly afterTurns: number
  readonly afterSteps: number
  readonly afterCompressions: number
  /** Zero disables the wall-clock trigger. */
  readonly afterMinutes: number
  readonly onSessionEnd: boolean
  readonly onAgentCall: boolean
}

export interface MemoryAutoSinceLast {
  readonly turns: number
  readonly steps: number
  readonly compressions: number
}

export interface MemoryAutoLastResult {
  readonly ok: boolean
  readonly at: number
  readonly reasons: readonly string[]
  readonly extracted?: number
  readonly added?: number
  readonly batches?: number
  readonly error?: string
}

export interface MemoryAutoRunState {
  readonly version: 1
  readonly lastSeq: number | null
  readonly sinceLast: MemoryAutoSinceLast
  readonly lastRunAt: number | null
  readonly lastResult?: MemoryAutoLastResult
}

export interface MemoryAutoDue {
  readonly due: boolean
  readonly reasons: readonly string[]
}

export const MEMORY_AUTO_STATE_VERSION = 1 as const

/** Defaults restored from forge: 10 turns / 100 steps / 5 compressions, OR. */
export const DEFAULT_MEMORY_AUTO_POLICY: MemoryAutoPolicy = Object.freeze({
  enabled: true,
  afterTurns: 10,
  afterSteps: 100,
  afterCompressions: 5,
  afterMinutes: 0,
  onSessionEnd: true,
  onAgentCall: true,
})

export const EMPTY_MEMORY_AUTO_SINCE: MemoryAutoSinceLast = Object.freeze({
  turns: 0,
  steps: 0,
  compressions: 0,
})

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nonNegativeInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback
}

function validPolicy(value: unknown): value is MemoryAutoPolicy {
  if (!isObject(value)) return false
  for (const key of ['enabled', 'onSessionEnd', 'onAgentCall'] as const) {
    if (typeof value[key] !== 'boolean') return false
  }
  for (const key of ['afterTurns', 'afterSteps', 'afterCompressions', 'afterMinutes'] as const) {
    const threshold = value[key]
    if (typeof threshold !== 'number' || !Number.isInteger(threshold) || threshold < 0) return false
  }
  return true
}

/**
 * Resolve a partial `memoryAuto` policy. The legacy `extractOnTurnEnd` boolean
 * supplies the `enabled` default when the newer object does not name it. A
 * malformed partial object falls back to the defaults, as the former forge did.
 */
export function resolveMemoryAutoPolicy(raw: unknown, legacyEnabled: boolean = true): MemoryAutoPolicy {
  const defaults: MemoryAutoPolicy = { ...DEFAULT_MEMORY_AUTO_POLICY, enabled: legacyEnabled !== false }
  if (!isObject(raw)) return defaults
  const merged = { ...defaults, ...raw }
  return validPolicy(merged) ? { ...merged } : defaults
}

export function emptyMemoryAutoState(): MemoryAutoRunState {
  return {
    version: MEMORY_AUTO_STATE_VERSION,
    lastSeq: null,
    sinceLast: { ...EMPTY_MEMORY_AUTO_SINCE },
    lastRunAt: null,
  }
}

/** Defensive state load: unknown versions become an empty state, counters never go negative. */
export function normalizeMemoryAutoState(raw: unknown): MemoryAutoRunState {
  if (!isObject(raw)) return emptyMemoryAutoState()
  if (raw['version'] !== undefined && raw['version'] !== MEMORY_AUTO_STATE_VERSION) return emptyMemoryAutoState()
  const since = isObject(raw['sinceLast']) ? raw['sinceLast'] : {}
  const lastSeq = raw['lastSeq']
  const lastRunAt = raw['lastRunAt']
  const result = raw['lastResult']
  const normalizedResult = isObject(result) && typeof result['ok'] === 'boolean' && typeof result['at'] === 'number'
    ? {
        ok: result['ok'],
        at: result['at'],
        reasons: Array.isArray(result['reasons']) ? result['reasons'].filter((reason): reason is string => typeof reason === 'string') : [],
        ...(typeof result['extracted'] === 'number' ? { extracted: result['extracted'] } : {}),
        ...(typeof result['added'] === 'number' ? { added: result['added'] } : {}),
        ...(typeof result['batches'] === 'number' ? { batches: result['batches'] } : {}),
        ...(typeof result['error'] === 'string' ? { error: result['error'] } : {}),
      }
    : undefined
  return {
    version: MEMORY_AUTO_STATE_VERSION,
    lastSeq: typeof lastSeq === 'number' && Number.isInteger(lastSeq) && lastSeq >= 0 ? lastSeq : null,
    sinceLast: {
      turns: nonNegativeInteger(since['turns'], 0),
      steps: nonNegativeInteger(since['steps'], 0),
      compressions: nonNegativeInteger(since['compressions'], 0),
    },
    lastRunAt: typeof lastRunAt === 'number' && Number.isFinite(lastRunAt) ? lastRunAt : null,
    ...(normalizedResult !== undefined ? { lastResult: normalizedResult } : {}),
  }
}

export type MemoryAutoCounter = keyof MemoryAutoSinceLast

export function tickMemoryAutoCounter(state: MemoryAutoRunState, which: MemoryAutoCounter): MemoryAutoRunState {
  const current = normalizeMemoryAutoState(state)
  return {
    ...current,
    sinceLast: { ...current.sinceLast, [which]: current.sinceLast[which] + 1 },
  }
}

/** Trigger when any enabled threshold is reached (OR), matching the former forge policy. */
export function memoryAutoDue(
  sinceLast: MemoryAutoSinceLast,
  input: { readonly policy: MemoryAutoPolicy; readonly now?: number | null; readonly lastRunAt?: number | null },
): MemoryAutoDue {
  const policy = input.policy
  if (policy.enabled !== true) return { due: false, reasons: [] }
  const reasons: string[] = []
  const reached = (name: string, value: number | undefined, threshold: number): void => {
    if (Number.isInteger(threshold) && threshold > 0 && Number(value ?? 0) >= threshold) reasons.push(name)
  }
  reached('turns', sinceLast.turns, policy.afterTurns)
  reached('steps', sinceLast.steps, policy.afterSteps)
  reached('compressions', sinceLast.compressions, policy.afterCompressions)
  if (
    Number.isInteger(policy.afterMinutes)
    && policy.afterMinutes > 0
    && typeof input.now === 'number'
    && Number.isFinite(input.now)
    && typeof input.lastRunAt === 'number'
    && Number.isFinite(input.lastRunAt)
    && input.now - input.lastRunAt >= policy.afterMinutes * 60_000
  ) {
    reasons.push('minutes')
  }
  return { due: reasons.length > 0, reasons }
}

/**
 * Apply a completed extraction. Success clears counters and advances the
 * cursor monotonically; failure leaves both exactly where they were.
 */
export function applyMemoryAutoOutcome(
  state: MemoryAutoRunState,
  outcome: { readonly ok: boolean; readonly at?: number | null; readonly lastSeq?: number | null },
): MemoryAutoRunState {
  const current = normalizeMemoryAutoState(state)
  if (!outcome.ok) return current
  const previous = current.lastSeq ?? -1
  const next = typeof outcome.lastSeq === 'number' && Number.isInteger(outcome.lastSeq)
    ? Math.max(previous, outcome.lastSeq)
    : current.lastSeq
  return {
    ...current,
    lastSeq: next,
    sinceLast: { ...EMPTY_MEMORY_AUTO_SINCE },
    lastRunAt: typeof outcome.at === 'number' && Number.isFinite(outcome.at) ? outcome.at : current.lastRunAt,
  }
}

export function withMemoryAutoLastResult(
  state: MemoryAutoRunState,
  result: MemoryAutoLastResult,
): MemoryAutoRunState {
  return { ...normalizeMemoryAutoState(state), lastResult: result }
}
