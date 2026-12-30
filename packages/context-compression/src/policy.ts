import type { CompressionAutoTrigger, UsageSnapshot } from '@morning-start/dsh-context-compression-sdk'
import type { CompressionAutoState } from './auto-state.js'

export interface CompressionPolicy {
  readonly enabled: boolean
  /** Compress when promptTokens / windowTokens reaches this ratio. */
  readonly triggerRatio: number
  /** Minimum time between two automatic compressions. */
  readonly cooldownMs: number
  /** Target size after compression, as a ratio of the context window. */
  readonly targetRatio: number
  /** Recent history kept verbatim, as a ratio of the context window. */
  readonly retainRatio: number
  /** Pressure at which the automatic path yields to host compaction. */
  readonly yieldRatio: number
  /** Opt-in hard ceiling: bypass the growth floor once pressure reaches it. */
  readonly ceilingRatio: number
  /** Absolute growth floor in tokens; 0 disables the growth gate. */
  readonly growthFloorTokens: number
  /** Window-scaled growth floor; 0 disables scaling. */
  readonly growthFloorRatio: number
  /** Minimum pre-steps between automatic attempts; 0 disables the step gate. */
  readonly minStepsBetween: number
}

export const DEFAULT_COMPRESSION_POLICY: CompressionPolicy = Object.freeze({
  enabled: true,
  triggerRatio: 0.35,
  cooldownMs: 60_000,
  targetRatio: 0.3,
  retainRatio: 0.16,
  yieldRatio: 0.8,
  ceilingRatio: 0.5,
  growthFloorTokens: 0,
  growthFloorRatio: 0.05,
  minStepsBetween: 0,
})

function ratioOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1 ? value : fallback
}

function triggerRatioOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1 ? value : fallback
}

function nonNegativeOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

function fractionOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback
}

function nonNegativeIntegerOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Merge user config with defaults; invalid values fall back to the default. */
export function readCompressionPolicy(input: unknown): CompressionPolicy {
  const raw = asObject(input)
  const triggerRatio = triggerRatioOr(raw['triggerRatio'], DEFAULT_COMPRESSION_POLICY.triggerRatio)
  let targetRatio = ratioOr(raw['targetRatio'], DEFAULT_COMPRESSION_POLICY.targetRatio)
  if (!(targetRatio < triggerRatio)) {
    targetRatio = DEFAULT_COMPRESSION_POLICY.targetRatio < triggerRatio
      ? DEFAULT_COMPRESSION_POLICY.targetRatio
      : triggerRatio * 0.8
  }
  let retainRatio = ratioOr(raw['retainRatio'], DEFAULT_COMPRESSION_POLICY.retainRatio)
  if (!(retainRatio < targetRatio)) {
    retainRatio = DEFAULT_COMPRESSION_POLICY.retainRatio < targetRatio
      ? DEFAULT_COMPRESSION_POLICY.retainRatio
      : targetRatio * 0.5
  }
  let yieldRatio = ratioOr(raw['yieldRatio'], DEFAULT_COMPRESSION_POLICY.yieldRatio)
  if (!(yieldRatio > triggerRatio)) {
    yieldRatio = Math.min(1, triggerRatio + 0.05)
  }
  const policy: CompressionPolicy = {
    enabled: typeof raw['enabled'] === 'boolean' ? (raw['enabled'] as boolean) : DEFAULT_COMPRESSION_POLICY.enabled,
    triggerRatio,
    cooldownMs: nonNegativeOr(raw['cooldownMs'], DEFAULT_COMPRESSION_POLICY.cooldownMs),
    targetRatio,
    retainRatio,
    yieldRatio,
    ceilingRatio: ratioOr(raw['ceilingRatio'], DEFAULT_COMPRESSION_POLICY.ceilingRatio),
    growthFloorTokens: nonNegativeIntegerOr(raw['growthFloorTokens'], DEFAULT_COMPRESSION_POLICY.growthFloorTokens),
    growthFloorRatio: fractionOr(raw['growthFloorRatio'], DEFAULT_COMPRESSION_POLICY.growthFloorRatio),
    minStepsBetween: nonNegativeIntegerOr(raw['minStepsBetween'], DEFAULT_COMPRESSION_POLICY.minStepsBetween),
  }
  return policy
}

export interface CompressionPolicyIssue {
  readonly path: string
  readonly message: string
}

/**
 * Validate a proposed policy without silently repairing it. The config writer
 * uses this to reject a combination that the read path would only normalize.
 */
export function validateCompressionPolicyInput(input: unknown): readonly CompressionPolicyIssue[] {
  if (input === undefined) return []
  const raw = asObject(input)
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return [{ path: 'policy', message: 'policy must be an object' }]
  }
  const issues: CompressionPolicyIssue[] = []
  if (raw['enabled'] !== undefined && typeof raw['enabled'] !== 'boolean') {
    issues.push({ path: 'enabled', message: 'enabled must be boolean' })
  }
  if (raw['cooldownMs'] !== undefined && (!(typeof raw['cooldownMs'] === 'number') || !Number.isFinite(raw['cooldownMs']) || raw['cooldownMs'] < 0)) {
    issues.push({ path: 'cooldownMs', message: 'cooldownMs must be a non-negative number' })
  }
  for (const key of ['targetRatio', 'retainRatio', 'yieldRatio'] as const) {
    const value = raw[key]
    if (value !== undefined && !(typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1)) {
      issues.push({ path: key, message: `${key} must be a number in (0,1]` })
    }
  }
  const ceiling = raw['ceilingRatio']
  if (ceiling !== undefined && !(typeof ceiling === 'number' && Number.isFinite(ceiling) && ceiling > 0 && ceiling <= 1)) {
    issues.push({ path: 'ceilingRatio', message: 'ceilingRatio must be a number in (0,1]' })
  }
  const growthTokens = raw['growthFloorTokens']
  if (growthTokens !== undefined && !(typeof growthTokens === 'number' && Number.isInteger(growthTokens) && growthTokens >= 0)) {
    issues.push({ path: 'growthFloorTokens', message: 'growthFloorTokens must be a non-negative integer' })
  }
  const growthRatio = raw['growthFloorRatio']
  if (growthRatio !== undefined && !(typeof growthRatio === 'number' && Number.isFinite(growthRatio) && growthRatio >= 0 && growthRatio <= 1)) {
    issues.push({ path: 'growthFloorRatio', message: 'growthFloorRatio must be a number in [0,1]' })
  }
  const minSteps = raw['minStepsBetween']
  if (minSteps !== undefined && !(typeof minSteps === 'number' && Number.isInteger(minSteps) && minSteps >= 0)) {
    issues.push({ path: 'minStepsBetween', message: 'minStepsBetween must be a non-negative integer' })
  }
  const rawTrigger = raw['triggerRatio']
  if (rawTrigger !== undefined && !(typeof rawTrigger === 'number' && Number.isFinite(rawTrigger) && rawTrigger > 0 && rawTrigger < 1)) {
    issues.push({ path: 'triggerRatio', message: 'triggerRatio must be a number in (0,1)' })
  }
  const trigger = triggerRatioOr(rawTrigger, DEFAULT_COMPRESSION_POLICY.triggerRatio)
  const target = ratioOr(raw['targetRatio'], DEFAULT_COMPRESSION_POLICY.targetRatio)
  const retain = ratioOr(raw['retainRatio'], DEFAULT_COMPRESSION_POLICY.retainRatio)
  const yieldRatio = ratioOr(raw['yieldRatio'], DEFAULT_COMPRESSION_POLICY.yieldRatio)
  if (!(target < trigger)) issues.push({ path: 'targetRatio', message: 'targetRatio must be less than triggerRatio' })
  if (!(retain < target)) issues.push({ path: 'retainRatio', message: 'retainRatio must be less than targetRatio' })
  if (!(yieldRatio > trigger)) issues.push({ path: 'yieldRatio', message: 'yieldRatio must be greater than triggerRatio' })
  return issues
}

export type PolicyReason =
  | 'disabled'
  | 'usage-unavailable'
  | 'below-trigger'
  | 'cooldown'
  | 'min-steps-cooldown'
  | 'growth-floor-not-met'
  | 'triggered'
  | 'yield-to-host-compaction'

export interface PolicyDecision {
  readonly compress: boolean
  readonly reason: PolicyReason
  /** promptTokens / windowTokens; null when usage is unavailable. */
  readonly pressure: number | null
  readonly targetTokens: number | null
  /** Effective pressure threshold (algorithm override or policy default). */
  readonly pressureThreshold?: number
  /** Effective growth floor in tokens; 0 means the growth gate is disabled. */
  readonly growthFloorTokens?: number
  /** True when pressure reached the ceiling and bypassed a pending growth floor. */
  readonly ceilingBypassed?: boolean
}

export interface PolicyInput {
  readonly usage: UsageSnapshot | null
  readonly policy: CompressionPolicy
  readonly lastCompressedAt?: number | null
  readonly now: number
  /** True only when the host exposes a live compaction backend. */
  readonly hostCompaction?: boolean
  /** Persisted counters from previous automatic runs; absent means first run. */
  readonly autoState?: CompressionAutoState | null
  /** Optional per-algorithm overrides selected for this run. */
  readonly algorithmAutoTrigger?: CompressionAutoTrigger | null
}

/** Per-algorithm pressure override; the policy trigger is the default. */
export function effectivePressureThreshold(policy: CompressionPolicy, algorithmAutoTrigger?: CompressionAutoTrigger | null): number {
  const own = algorithmAutoTrigger?.pressureThreshold
  if (typeof own === 'number' && Number.isFinite(own) && own > 0 && own < 1) return own
  return policy.triggerRatio
}

/**
 * Effective growth floor: min(absolute tokens, ceil(window * ratio)).
 * An algorithm may override the absolute part; the ratio always comes from the
 * policy. Zero absolute tokens disables the growth gate.
 */
export function effectiveGrowthFloor(
  policy: CompressionPolicy,
  windowTokens: number | null | undefined,
  algorithmAutoTrigger?: CompressionAutoTrigger | null,
): number {
  const own = algorithmAutoTrigger?.growthFloorTokens
  const absolute = typeof own === 'number' && Number.isInteger(own) && own >= 0
    ? own
    : (Number.isInteger(policy.growthFloorTokens) && policy.growthFloorTokens >= 0 ? policy.growthFloorTokens : 0)
  if (absolute === 0) return 0
  const ratio = Number.isFinite(policy.growthFloorRatio) && policy.growthFloorRatio > 0 ? policy.growthFloorRatio : 0
  const window = Number(windowTokens)
  if (!Number.isFinite(window) || window <= 0 || ratio === 0) return absolute
  return Math.min(absolute, Math.ceil(window * ratio))
}

/**
 * Pressure valve: no usage means no automatic compression (never guess),
 * below the trigger ratio does nothing, cooldown suppresses repeats.
 */
export function evaluateCompressionPolicy(input: PolicyInput): PolicyDecision {
  const { usage, policy } = input
  if (!policy.enabled) return { compress: false, reason: 'disabled', pressure: null, targetTokens: null }
  if (usage === null || !Number.isFinite(usage.promptTokens) || !Number.isFinite(usage.windowTokens) || usage.promptTokens <= 0 || usage.windowTokens <= 0) {
    return { compress: false, reason: 'usage-unavailable', pressure: null, targetTokens: null }
  }
  const pressure = usage.promptTokens / usage.windowTokens
  const pressureThreshold = effectivePressureThreshold(policy, input.algorithmAutoTrigger ?? null)
  const base = { pressure, pressureThreshold, targetTokens: null }
  if (input.hostCompaction === true && pressure >= policy.yieldRatio) {
    return { compress: false, reason: 'yield-to-host-compaction', ...base }
  }
  if (pressure < pressureThreshold) return { compress: false, reason: 'below-trigger', ...base }
  const autoState = input.autoState ?? null
  const autoRuns = autoState?.autoRuns ?? 0
  const minSteps = Number.isInteger(policy.minStepsBetween) && policy.minStepsBetween > 0 ? policy.minStepsBetween : 0
  if (autoRuns > 0 && minSteps > 0 && (autoState?.stepsSinceLast ?? 0) < minSteps) {
    return { compress: false, reason: 'min-steps-cooldown', ...base }
  }
  const last = input.lastCompressedAt ?? null
  if (last !== null && input.now - last < policy.cooldownMs) return { compress: false, reason: 'cooldown', ...base }
  const growthFloorTokens = effectiveGrowthFloor(policy, usage.windowTokens, input.algorithmAutoTrigger ?? null)
  const grown = autoState?.tokensGrownSinceLast ?? 0
  const aboveCeiling = Number.isFinite(policy.ceilingRatio) && pressure >= policy.ceilingRatio
  if (autoRuns > 0 && growthFloorTokens > 0 && grown < growthFloorTokens && !aboveCeiling) {
    return { compress: false, reason: 'growth-floor-not-met', ...base, growthFloorTokens }
  }
  const ceilingBypassed = autoRuns > 0 && growthFloorTokens > 0 && grown < growthFloorTokens && aboveCeiling
  const targetTokens = Math.max(1, Math.floor(usage.windowTokens * policy.targetRatio))
  return {
    compress: true,
    reason: 'triggered',
    ...base,
    targetTokens,
    growthFloorTokens,
    ...(ceilingBypassed ? { ceilingBypassed: true } : {}),
  }
}
