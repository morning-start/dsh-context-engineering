/**
 * Row 2 of the Context Engineering bundle. Provides the `contextCompression`
 * service, registers the `compression:auto` phase on contextCore (order 10)
 * and the `context_compress_now` / `context_restore` host tools. Automatic
 * compression replaces history in place through
 * `session.append(..., { surfaceOp: { op: 'replace' } })`.
 */
import {
  CONTEXT_CORE_SERVICE,
  errorMessage,
  readConfigObject,
  type ContextCore,
} from '@morning-start/dsh-context-core'
import { CONTEXT_COMPRESSION_SERVICE } from '@morning-start/dsh-context-compression'
import { getService, provideService, type DshPluginContext, type ToolRegistryLike } from '../context.js'
import { createHostModelPort } from '../model.js'
import { createCompressionService } from '../compression/service.js'
import { createCompressNowTool, createRestoreTool } from '../compression/tools.js'

export * from '@morning-start/dsh-context-compression'
export * from '../compression/index.js'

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
    const raw = readConfigObject(config)
    const model = createHostModelPort(ctx, { role: 'compression', config: raw['model'] })
    const hostCompaction = getService<{ compactIfNeeded?: unknown }>(ctx, 'compaction')
    const service = createCompressionService({
      core,
      ...(config !== undefined ? { config } : {}),
      ...(model !== undefined ? { ports: { model } } : {}),
      hostCompaction: hostCompaction !== undefined && typeof hostCompaction.compactIfNeeded === 'function',
      logger: ctx.logger,
    })
    provideService(ctx, CONTEXT_COMPRESSION_SERVICE, service)
    if (typeof ctx.effect === 'function') {
      try {
        ctx.effect(() => () => service.dispose(), 'context-compression: phase')
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-compression] could not bind phase cleanup: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    }
    const tools = getService<ToolRegistryLike>(ctx, 'tools')
    const mount = (target: DshPluginContext): void => {
      const registry = getService<ToolRegistryLike>(target, 'tools') ?? tools
      if (registry === undefined || typeof registry.register !== 'function') return
      try {
        registry.register(createCompressNowTool(service, ctx))
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-compression] could not register context_compress_now: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
      try {
        registry.register(createRestoreTool(service))
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-compression] could not register context_restore: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    }
    if (typeof ctx.inject === 'function') {
      try {
        // The tools service may activate after this row; wait for it so the manual compress tool is not silently skipped.
        ctx.inject(['tools'], (target) => mount(target))
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-compression] could not wait for tools service: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    } else {
      mount(ctx)
    }
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-compression] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}
