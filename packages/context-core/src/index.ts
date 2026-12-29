/**
 * @morning-start/dsh-context-core
 *
 * Row 1 of the Context Engineering bundle. It owns the shared protocol (injection
 * shape + merge rules), the single-writer registry, the competing-plugin list
 * and the one `agent/pre-step` pipeline every injection goes through.
 *
 * Other rows depend on the `contextCore` service this module provides.
 */
import { createContextCore, CONTEXT_CORE_SERVICE, type CoreConfig, type ContextCore } from './service.js'
import { createContextRetrieveTool, createContextSearchTool } from './retrieve-tool.js'
import { defaultContextStorePath, FileContextStore } from '@morning-start/dsh-context-store'
import { registerContextStrategyPackages } from '@morning-start/dsh-context-strategy-loader'
import {
  errorMessage,
  getService,
  provideService,
  type DshPluginContext,
  type UsageSnapshot,
} from './types.js'

export * from './tokens.js'
export * from './injection.js'
export * from './model.js'
export * from './writers.js'
export * from './conflicts.js'
export * from './context-mode.js'
export * from './context-pipeline.js'
export * from './retrieve-tool.js'
export * from './types.js'
export * from './service.js'

export const name = 'dsh-context-core'
export const inject: readonly string[] = []

interface TokenMeterLike {
  contextPressure?(session: unknown): unknown
}

interface ToolRegistryLike {
  register?(tool: unknown): unknown
}

/** Read real usage from the host token meter; null when unavailable (never guess). */
export function readUsageFromHost(ctx: DshPluginContext, payload: unknown): UsageSnapshot | null {
  try {
    const meter = getService<TokenMeterLike>(ctx, 'tokenMeter')
    if (meter === undefined || typeof meter.contextPressure !== 'function') return null
    const agent = payload !== null && typeof payload === 'object' ? (payload as { agent?: { session?: unknown } }).agent : undefined
    const session = agent?.session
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

export async function apply(ctx: DshPluginContext, config?: unknown): Promise<void> {
  const core: ContextCore = createContextCore({
    ...(config !== undefined ? { config } : {}),
    readUsage: (payload) => readUsageFromHost(ctx, payload),
    store: new FileContextStore({ root: defaultContextStorePath() }),
  })
  provideService(ctx, CONTEXT_CORE_SERVICE, core)
  const tools = getService<ToolRegistryLike>(ctx, 'tools')
  const mountRetrieve = (target: DshPluginContext): void => {
    const registry = getService<ToolRegistryLike>(target, 'tools') ?? tools
    if (registry === undefined || typeof registry.register !== 'function') return
    try {
      registry.register(createContextRetrieveTool(core.context))
      registry.register(createContextSearchTool(core.context))
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-core] could not register context retrieval tools: ${errorMessage(error)}`)
      } catch {
        /* ignore */
      }
    }
  }
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['tools'], (target) => mountRetrieve(target))
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-core] could not wait for tools service: ${errorMessage(error)}`)
      } catch {
        /* ignore */
      }
    }
  } else {
    mountRetrieve(ctx)
  }
  if (typeof ctx.on === 'function') {
    try {
      ctx.on('agent/pre-step', async (payload: unknown, next: unknown) => {
        if (typeof next !== 'function') throw new Error('agent/pre-step listener needs a next() function')
        const decision = await (next as () => Promise<unknown>)()
        return core.applyPreStep(payload, decision)
      })
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-core] could not register agent/pre-step: ${errorMessage(error)}`)
      } catch {
        /* ignore */
      }
    }
  }
  if (core.config.strategyPackages.length > 0) {
    try {
      await registerContextStrategyPackages(core.context, core.config.strategyPackages, {
        onFailure: (failure) => {
          try {
            ctx.logger?.warn?.(`[dsh-context-core] strategy package ${failure.specifier}: ${failure.reason}: ${failure.message}`)
          } catch {
            /* ignore */
          }
        },
      })
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-core] could not load strategy packages: ${errorMessage(error)}`)
      } catch {
        /* ignore */
      }
    }
  }
}

export type { CoreConfig }
