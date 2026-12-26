/**
 * @morning-start/dsh-context-memory
 *
 * Row 3 of the Context Suite bundle. Provides the `contextMemory` service and
 * registers the `memory:recall` phase on contextCore so recalled claims go
 * through the one shared injection pipeline (order, budget, slot dedupe).
 *
 * v0 store is process-local. Extraction is not hooked to turn end yet and the
 * store is not persisted; both are the next migration step (see README).
 */
import { CONTEXT_CORE_SERVICE, errorMessage, getService, provideService, type ContextCore, type DshPluginContext } from '@morning-start/dsh-context-core'
import { createMemoryService, CONTEXT_MEMORY_SERVICE } from './service.js'

export * from './store.js'
export * from './algorithms.js'
export * from './registry.js'
export * from './service.js'

export const name = 'dsh-context-memory'
export const inject: readonly string[] = ['contextCore']

export function apply(ctx: DshPluginContext, config?: unknown): void {
  const core = getService<ContextCore>(ctx, CONTEXT_CORE_SERVICE)
  if (core === undefined) {
    try {
      ctx.logger?.warn?.('[dsh-context-memory] contextCore service is unavailable; row stays inactive')
    } catch {
      /* ignore */
    }
    return
  }
  try {
    const service = createMemoryService({ core, ...(config !== undefined ? { config } : {}) })
    provideService(ctx, CONTEXT_MEMORY_SERVICE, service)
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-memory] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}
