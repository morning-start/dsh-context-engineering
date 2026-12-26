/**
 * @morning-start/dsh-context-tool-output
 *
 * Row 5 of the Context Suite bundle (optional). Provides the
 * `contextToolOutput` service: an ordered interceptor pipeline plus a
 * deterministic truncation interceptor. It owns its own control-plane surface
 * and never writes session history or the claim store.
 *
 * The DSH tool pipeline hook is not registered yet; that adapter arrives in the
 * migration step (see README).
 */
import { errorMessage, provideService, type DshPluginContext } from '@morning-start/dsh-context-core'
import { createToolOutputService, CONTEXT_TOOL_OUTPUT_SERVICE } from './service.js'

export * from './truncate.js'
export * from './pipeline.js'
export * from './service.js'

export const name = 'dsh-context-tool-output'
export const inject: readonly string[] = []

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const service = createToolOutputService(config !== undefined ? { config } : {})
    provideService(ctx, CONTEXT_TOOL_OUTPUT_SERVICE, service)
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-tool-output] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}
