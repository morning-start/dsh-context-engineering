/** Small, host-independent values shared by the core packages. */

export interface UsageSnapshot {
  readonly promptTokens: number
  readonly windowTokens: number
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readConfigObject(input: unknown): Record<string, unknown> {
  return isObject(input) ? input : {}
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True for a positive finite number, else the fallback. */
export function positiveNumberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}
