import type { UsageSnapshot } from '@morning-start/dsh-context-compression-sdk'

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
}

export const DEFAULT_COMPRESSION_POLICY: CompressionPolicy = Object.freeze({
  enabled: true,
  triggerRatio: 0.35,
  cooldownMs: 60_000,
  targetRatio: 0.3,
  retainRatio: 0.16,
  yieldRatio: 0.8,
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

export type PolicyReason = 'disabled' | 'usage-unavailable' | 'below-trigger' | 'cooldown' | 'triggered' | 'yield-to-host-compaction'

export interface PolicyDecision {
  readonly compress: boolean
  readonly reason: PolicyReason
  /** promptTokens / windowTokens; null when usage is unavailable. */
  readonly pressure: number | null
  readonly targetTokens: number | null
}

export interface PolicyInput {
  readonly usage: UsageSnapshot | null
  readonly policy: CompressionPolicy
  readonly lastCompressedAt?: number | null
  readonly now: number
  /** True only when the host exposes a live compaction backend. */
  readonly hostCompaction?: boolean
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
  if (input.hostCompaction === true && pressure >= policy.yieldRatio) {
    return { compress: false, reason: 'yield-to-host-compaction', pressure, targetTokens: null }
  }
  if (pressure < policy.triggerRatio) return { compress: false, reason: 'below-trigger', pressure, targetTokens: null }
  const last = input.lastCompressedAt ?? null
  if (last !== null && input.now - last < policy.cooldownMs) return { compress: false, reason: 'cooldown', pressure, targetTokens: null }
  const targetTokens = Math.max(1, Math.floor(usage.windowTokens * policy.targetRatio))
  return { compress: true, reason: 'triggered', pressure, targetTokens }
}
