/**
 * @morning-start/dsh-context-compression
 *
 * Row 2 of the Context Suite bundle. Provides the `contextCompression` service:
 * algorithm registry, pressure policy, built-in `window-digest` algorithm and
 * the engine. It claims no writer and registers no pre-step phase by default;
 * the host adapter that turns a plan into a session surface replacement is the
 * next migration step (see README).
 */
import { CONTEXT_CORE_SERVICE, errorMessage, getService, provideService, type ContextCore, type DshPluginContext } from '@morning-start/dsh-context-core'
import { createCompressionService, CONTEXT_COMPRESSION_SERVICE } from './service.js'

export * from './registry.js'
export * from './policy.js'
export * from './algorithms.js'
export * from './engine.js'
export * from './service.js'

export const name = 'dsh-context-compression'
export const inject: readonly string[] = ['contextCore']

export function apply(ctx: DshPluginContext, config?: unknown): void {
  const core = getService<ContextCore>(ctx, CONTEXT_CORE_SERVICE)
  if (core === undefined) {
    try {
      ctx.logger?.warn?.('[dsh-context-compression] contextCore service is unavailable; row stays inactive')
    } catch {
      /* ignore */
    }
    return
  }
  try {
    const service = createCompressionService({ core, ...(config !== undefined ? { config } : {}) })
    provideService(ctx, CONTEXT_COMPRESSION_SERVICE, service)
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-compression] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}
