/**
 * @morning-start/dsh-context-provider
 *
 * Row 4 of the Context Suite bundle. Control plane only: it provides the
 * `contextProvider` service (registry + lazy lifecycle) and never writes
 * session history or the claim store. Built-in providers and the real MCP
 * driver arrive in the migration step; a third-party plugin can register packs
 * through the service today.
 */
import type { DshPluginContext } from '@morning-start/dsh-context-core'
import { createProviderService, CONTEXT_PROVIDER_SERVICE } from './service.js'

export * from './registry.js'
export * from './lifecycle.js'
export * from './service.js'

export const name = 'dsh-context-provider'
export const inject: readonly string[] = []

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function provide(ctx: DshPluginContext, name: string, value: unknown): boolean {
  if (typeof ctx.provide !== 'function') return false
  try {
    ctx.provide(name, value)
    return true
  } catch (error) {
    try {
      ctx.logger?.warn?.(`[context-provider] could not provide ${name}: ${describeError(error)}`)
    } catch {
      /* ignore */
    }
    return false
  }
}

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const service = createProviderService(config !== undefined ? { config } : {})
    provide(ctx, CONTEXT_PROVIDER_SERVICE, service)
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-provider] failed to activate: ${describeError(error)}`)
    } catch {
      /* ignore */
    }
  }
}
