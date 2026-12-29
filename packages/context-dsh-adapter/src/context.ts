import { errorMessage } from '@morning-start/dsh-context-core'

/**
 * The slice of a Cordis-style DSH plugin context the bundle touches. This is
 * an adapter type: no core package may import it.
 */
export interface LoggerLike {
  info?(message: string): void
  warn?(message: string): void
  error?(message: string): void
  debug?(message: string): void
}

export interface ToolRegistryLike {
  register?(tool: unknown): unknown
}

export interface DshPluginContext {
  on?(event: string, listener: (...args: never[]) => unknown): unknown
  get?(name: string): unknown
  provide?(name: string, value: unknown): unknown
  inject?(names: readonly string[], callback: (ctx: DshPluginContext) => void): unknown
  tools?: ToolRegistryLike
  logger?: LoggerLike
  effect?(callback: () => void, label?: string): unknown
}

/** Publish a service on the host context. Returns false when the host has no provide(). */
export function provideService(ctx: DshPluginContext, name: string, value: unknown): boolean {
  if (typeof ctx.provide !== 'function') return false
  try {
    ctx.provide(name, value)
    return true
  } catch (error) {
    try {
      ctx.logger?.warn?.(`[dsh-context-adapter] could not provide service ${name}: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
    return false
  }
}

export function getService<T = unknown>(ctx: DshPluginContext, name: string): T | undefined {
  try {
    const service = typeof ctx.get === 'function' ? ctx.get(name) : undefined
    return service === undefined || service === null ? undefined : (service as T)
  } catch {
    return undefined
  }
}
