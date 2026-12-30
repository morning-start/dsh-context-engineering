import type { UsageSnapshot } from '@morning-start/dsh-context-compression-sdk'

/** State-store key for the automatic compression policy counters. */
export const AUTO_COMPRESSION_STATE_KEY = 'auto-policy:v1'

export interface CompressionAutoState {
  readonly version: 1
  readonly autoRuns: number
  readonly stepsSinceLast: number
  readonly tokensGrownSinceLast: number
  readonly consecutiveNoBenefit: number
  readonly baselinePromptTokens: number | null
  readonly windowTokens: number | null
  readonly lastRunAt: number | null
  readonly lastOutcome: string | null
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function initialCompressionAutoState(): CompressionAutoState {
  return {
    version: 1,
    autoRuns: 0,
    stepsSinceLast: 0,
    tokensGrownSinceLast: 0,
    consecutiveNoBenefit: 0,
    baselinePromptTokens: null,
    windowTokens: null,
    lastRunAt: null,
    lastOutcome: null,
  }
}

/** Validate persisted state without throwing; unknown/corrupt fields fall back to zero. */
export function readCompressionAutoState(value: unknown): CompressionAutoState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return initialCompressionAutoState()
  const raw = value as Record<string, unknown>
  const baseline = finiteOrNull(raw['baselinePromptTokens'])
  return {
    version: 1,
    autoRuns: nonNegativeInteger(raw['autoRuns']),
    stepsSinceLast: nonNegativeInteger(raw['stepsSinceLast']),
    tokensGrownSinceLast: nonNegativeInteger(raw['tokensGrownSinceLast']),
    consecutiveNoBenefit: nonNegativeInteger(raw['consecutiveNoBenefit']),
    baselinePromptTokens: baseline !== null && baseline > 0 ? baseline : null,
    windowTokens: finiteOrNull(raw['windowTokens']),
    lastRunAt: finiteOrNull(raw['lastRunAt']),
    lastOutcome: typeof raw['lastOutcome'] === 'string' ? raw['lastOutcome'] : null,
  }
}

/**
 * Advance one pre-step and recompute growth since the baseline stored by the
 * previous automatic run. The first run has no baseline, so growth stays zero.
 */
export function advanceCompressionAutoStep(state: CompressionAutoState, usage: UsageSnapshot): CompressionAutoState {
  const grown = state.baselinePromptTokens === null
    ? 0
    : Math.max(0, usage.promptTokens - state.baselinePromptTokens)
  return {
    ...state,
    stepsSinceLast: state.stepsSinceLast + 1,
    tokensGrownSinceLast: grown,
    windowTokens: usage.windowTokens,
  }
}

export interface CompressionAutoRunRecord {
  readonly benefit: boolean
  readonly promptTokens?: number
  readonly now?: number
  readonly outcome?: string | null
}

/** Record one automatic attempt: reset steps/growth, advance the baseline and benefit streak. */
export function recordCompressionAutoRun(state: CompressionAutoState, run: CompressionAutoRunRecord): CompressionAutoState {
  const baseline = run.promptTokens !== undefined && Number.isFinite(run.promptTokens)
    ? run.promptTokens
    : state.baselinePromptTokens
  return {
    ...state,
    autoRuns: state.autoRuns + 1,
    stepsSinceLast: 0,
    tokensGrownSinceLast: 0,
    consecutiveNoBenefit: run.benefit ? 0 : state.consecutiveNoBenefit + 1,
    baselinePromptTokens: baseline,
    lastRunAt: run.now ?? state.lastRunAt,
    lastOutcome: run.outcome ?? null,
  }
}
