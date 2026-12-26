/**
 * @morning-start/dsh-context-tool-output
 *
 * Row 5 of the Context Suite bundle (optional). Provides the
 * `contextToolOutput` service: an ordered interceptor pipeline plus a
 * deterministic truncation interceptor. It owns its own control-plane surface
 * and never writes session history or the claim store.
 *
 * Registers a `tools/post-execute` waterfall: accepted results pass through the
 * pipeline, text blocks are replaced when changed and non-text blocks are kept.
 * The hook can be disabled, or tool names excluded, through `hook` config.
 */
import { errorMessage, provideService, type DshPluginContext } from '@morning-start/dsh-context-core'
import { createToolPostExecuteHook } from './hook.js'
import { createToolOutputService, CONTEXT_TOOL_OUTPUT_SERVICE } from './service.js'

export * from './hook.js'
export * from './truncate.js'
export * from './pipeline.js'
export * from './service.js'

export const name = 'dsh-context-tool-output'
export const inject: readonly string[] = []

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const service = createToolOutputService(config !== undefined ? { config } : {})
    provideService(ctx, CONTEXT_TOOL_OUTPUT_SERVICE, service)
    if (service.config.hook.enabled && typeof ctx.on === 'function') {
      const handler = createToolPostExecuteHook({ service, excludeTools: service.config.hook.excludeTools })
      const register = (): unknown => ctx.on?.('tools/post-execute', handler)
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          const dispose = register()
          return () => {
            if (typeof dispose === 'function') dispose()
          }
        }, 'context-tool-output: post-execute hook')
      } else {
        register()
      }
    }
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-tool-output] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}
