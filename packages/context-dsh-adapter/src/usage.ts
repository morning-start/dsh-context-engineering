import type { UsageSnapshot } from '@morning-start/dsh-context-core'
import { getService, type DshPluginContext } from './context.js'
import { agentSessionOf } from './dsh-payload.js'

interface TokenMeterLike {
  contextPressure?(session: unknown): unknown
}

/** Read real usage from the host token meter; null when unavailable (never guess). */
export function readUsageFromHost(ctx: DshPluginContext, payload: unknown): UsageSnapshot | null {
  try {
    const meter = getService<TokenMeterLike>(ctx, 'tokenMeter')
    if (meter === undefined || typeof meter.contextPressure !== 'function') return null
    const session = agentSessionOf(payload)
    if (session === undefined || session === null) return null
    const pressure = meter.contextPressure(session) as { pressureTokens?: unknown; contextWindow?: unknown } | null | undefined
    const promptTokens = Number(pressure?.pressureTokens)
    const windowTokens = Number(pressure?.contextWindow)
    if (!Number.isFinite(promptTokens) || promptTokens <= 0 || !Number.isFinite(windowTokens) || windowTokens <= 0) return null
    return { promptTokens, windowTokens }
  } catch {
    return null
  }
}
