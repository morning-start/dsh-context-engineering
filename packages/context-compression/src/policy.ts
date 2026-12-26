import type { UsageSnapshot } from '@morning-start/dsh-context-compression-sdk'

export interface CompressionPolicy {
  readonly enabled: boolean
  /** Compress when promptTokens / windowTokens reaches this ratio. */
  readonly triggerRatio: number
  /** Minimum time between two automatic compressions. */
  readonly cooldownMs: number
  /** Target size after compression, as a ratio of the context window. */
  readonly targetRatio: number
}

export const DEFAULT_COMPRESSION_POLICY: CompressionPolicy = Object.freeze({
  enabled: true,
  triggerRatio: 0.35,
  cooldownMs: 60_000,
  targetRatio: 0.5,
})

function ratioOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1 ? value : fallback
}

function nonNegativeOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

/** Merge user config with defaults; invalid values fall back to the default. */
export function readCompressionPolicy(input: unknown): CompressionPolicy {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const policy: CompressionPolicy = {
    enabled: typeof raw['enabled'] === 'boolean' ? (raw['enabled'] as boolean) : DEFAULT_COMPRESSION_POLICY.enabled,
    triggerRatio: ratioOr(raw['triggerRatio'], DEFAULT_COMPRESSION_POLICY.triggerRatio),
    cooldownMs: nonNegativeOr(raw['cooldownMs'], DEFAULT_COMPRESSION_POLICY.cooldownMs),
    targetRatio: ratioOr(raw['targetRatio'], DEFAULT_COMPRESSION_POLICY.targetRatio),
  }
  return policy
}

export type PolicyReason = 'disabled' | 'usage-unavailable' | 'below-trigger' | 'cooldown' | 'triggered'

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
  if (pressure < policy.triggerRatio) return { compress: false, reason: 'below-trigger', pressure, targetTokens: null }
  const last = input.lastCompressedAt ?? null
  if (last !== null && input.now - last < policy.cooldownMs) return { compress: false, reason: 'cooldown', pressure, targetTokens: null }
  const targetTokens = Math.max(1, Math.floor(usage.windowTokens * policy.targetRatio))
  return { compress: true, reason: 'triggered', pressure, targetTokens }
}
