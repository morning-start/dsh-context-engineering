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
import { errorMessage, getService, provideService, type DshPluginContext } from '@morning-start/dsh-context-core'
import { createContextModeIndexInterceptor, type ToolExecutorLike } from './context-mode.js'
import { createReadDenyHook, createToolPostExecuteHook } from './hook.js'
import { createToolOutputService, CONTEXT_TOOL_OUTPUT_SERVICE } from './service.js'

export * from './context-mode.js'
export * from './hook.js'
export * from './truncate.js'
export * from './pipeline.js'
export * from './service.js'

export const name = 'dsh-context-tool-output'
export const inject: readonly string[] = []

function warn(ctx: DshPluginContext, message: string): void {
  try {
    ctx.logger?.warn?.(`[dsh-context-tool-output] ${message}`)
  } catch {
    /* ignore */
  }
}

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const service = createToolOutputService(config !== undefined ? { config } : {})
    provideService(ctx, CONTEXT_TOOL_OUTPUT_SERVICE, service)
    const contextMode = service.config.contextMode
    if (contextMode.enabled) {
      const mount = (toolsCtx: DshPluginContext): void => {
        const tools = getService<ToolExecutorLike>(toolsCtx, 'tools') ?? getService<ToolExecutorLike>(ctx, 'tools')
        if (tools === undefined || typeof tools.execute !== 'function') {
          warn(ctx, 'contextMode.enabled is true but the host tools service is unavailable; large outputs will only be truncated')
          return
        }
        try {
          service.registerInterceptor(
            createContextModeIndexInterceptor({
              tools,
              serverName: contextMode.serverName,
              replaceTriggerBytes: contextMode.replaceTriggerBytes,
              errorPreviewChars: contextMode.errorPreviewChars,
            }),
          )
        } catch (error) {
          warn(ctx, `could not register Context Mode interceptor: ${errorMessage(error)}`)
        }
      }
      // `tools` may not be active yet while this row mounts; wait for it instead of silently skipping.
      if (typeof ctx.inject === 'function') {
        try {
          ctx.inject(['tools'], (toolsCtx) => mount(toolsCtx))
        } catch (error) {
          warn(ctx, `could not wait for the tools service: ${errorMessage(error)}`)
        }
      } else {
        mount(ctx)
      }
    }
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
    if (service.config.contextMode.enabled && typeof ctx.on === 'function') {
      const readHandler = createReadDenyHook({
        serverName: service.config.contextMode.serverName,
        readDenyBytes: service.config.contextMode.readDenyBytes,
      })
      const registerRead = (): unknown => ctx.on?.('tools/pre-execute', readHandler)
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          const dispose = registerRead()
          return () => {
            if (typeof dispose === 'function') dispose()
          }
        }, 'context-tool-output: pre-execute read deny')
      } else {
        registerRead()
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
