/**
 * Compression configuration values shared by the host-independent engine and
 * the DSH adapter. This module has no DSH imports: the row/service wiring in
 * `@morning-start/dsh-context-dsh-adapter` consumes these names.
 */
import { readCompressionPolicy, type CompressionPolicy } from './policy.js'

export const CONTEXT_COMPRESSION_SERVICE = 'contextCompression'
export const COMPRESSION_OWNER = 'dsh-context-compression'
export const COMPRESSION_VERSION = '0.1.0'
export const COMPRESSION_PHASE_ID = 'compression:auto'
export const COMPRESSION_HIERARCHY_PHASE_ID = 'compression:hierarchy'

export interface CompressionServiceConfig {
  readonly policy: CompressionPolicy
  readonly algorithmId: string | null
  /** Legacy flat settings, kept for backwards compatibility when no per-algorithm entry exists. */
  readonly algorithmSettings: Readonly<Record<string, unknown>>
  /** Per-algorithm settings overrides keyed by algorithm id and field key. */
  readonly algorithmSettingsById: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  /** @deprecated Accepted for compatibility; automatic range selection uses policy.retainRatio instead. */
  readonly keepRecentTurns: number
  /** @deprecated Accepted for compatibility; automatic range selection uses policy.retainRatio instead. */
  readonly tailProtectMessages: number
  readonly minNetSavingTokens: number
  readonly minNetSavingRatio: number
  /** Log each automatic attempt outcome through the plugin logger. */
  readonly debug: boolean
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

function intOr(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function ratioOr(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return fallback
  return value
}

export function readCompressionServiceConfig(input: unknown): CompressionServiceConfig {
  const raw = asObject(input)
  const policy = readCompressionPolicy(raw['policy'])
  const algorithmId = typeof raw['algorithmId'] === 'string' && raw['algorithmId'] !== '' ? raw['algorithmId'] : null
  const algorithmSettings = asObject(raw['algorithmSettings'] ?? raw['settings'])
  const algorithmSettingsById = settingsByAlgorithm(raw['algorithmSettingsById'])
  return {
    policy,
    algorithmId,
    algorithmSettings,
    algorithmSettingsById,
    keepRecentTurns: intOr(raw['keepRecentTurns'], 2, 0, 100),
    tailProtectMessages: intOr(raw['tailProtectMessages'], 8, 1, 200),
    minNetSavingTokens: intOr(raw['minNetSavingTokens'], 1000, 0, 1_000_000),
    minNetSavingRatio: ratioOr(raw['minNetSavingRatio'], 0.02),
    debug: raw['debug'] === true,
  }
}
