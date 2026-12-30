/**
 * Row 1 of the Context Engineering bundle. This is the DSH host entry for the
 * host-independent context core: it provides `contextCore`, registers host
 * tools, loads strategy packages and forwards `agent/pre-step` into the core.
 */
import {
  CONTEXT_CORE_SERVICE,
  createContextCore,
  errorMessage,
  type ContextCore,
} from '@morning-start/dsh-context-core'
import { defaultContextStorePath, FileContextStore } from '@morning-start/dsh-context-store'
import { registerContextStrategyPackages } from '@morning-start/dsh-context-strategy-loader'
import { getService, provideService, type DshPluginContext, type ToolRegistryLike } from '../context.js'
import { readDshPreStep, withDshDecisionMessages } from '../dsh-payload.js'
import { resolveWorkspaceScope } from '../memory/scope.js'
import { readUsageFromHost } from '../usage.js'
import { createContextRetrieveTool, createContextSearchTool } from '../tools.js'

export * from '@morning-start/dsh-context-core'
export * from '../tools.js'
export { createHostModelPort, type HostModelPort, type HostModelPrompt } from '../model.js'
export { readUsageFromHost } from '../usage.js'
export { readDshPreStep } from '../dsh-payload.js'
export type { DshPluginContext } from '../context.js'

export const name = 'dsh-context-core'
export const inject: readonly string[] = []

export async function apply(ctx: DshPluginContext, config?: unknown): Promise<void> {
  const core: ContextCore = createContextCore({
    ...(config !== undefined ? { config } : {}),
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
        try {
          const scopeKey = await resolveWorkspaceScope(ctx, payload)
          const input = readDshPreStep(payload, decision, {
            readUsage: (call) => readUsageFromHost(ctx, call),
            ...(scopeKey !== undefined ? { scopeKey } : {}),
          })
          if (input === null) return decision
          const result = await core.applyPreStep(input)
          return withDshDecisionMessages(decision, result.messages, result.changed)
        } catch (error) {
          try {
            ctx.logger?.warn?.(`[dsh-context-core] pre-step failed: ${errorMessage(error)}`)
          } catch {
            /* ignore */
          }
          return decision
        }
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

export type { CoreConfig } from '@morning-start/dsh-context-core'
