/**
 * Structural types for the host surface the bundle touches. They are deliberately
 * minimal so the packages compile and test without importing the DSH runtime.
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

/** The slice of a Cordis-style plugin context the bundle uses. */
export interface DshPluginContext {
  on?(event: string, listener: (...args: never[]) => unknown): unknown
  get?(name: string): unknown
  provide?(name: string, value: unknown): unknown
  inject?(names: readonly string[], callback: (ctx: DshPluginContext) => void): unknown
  tools?: ToolRegistryLike
  logger?: LoggerLike
  effect?(callback: () => void, label?: string): unknown
}

export interface UsageSnapshot {
  readonly promptTokens: number
  readonly windowTokens: number
}

export interface PreStepAgentLike {
  readonly id?: string
  readonly session?: { readonly id?: string } & Record<string, unknown>
}

export interface PreStepPayload {
  readonly agent?: PreStepAgentLike
  readonly messages?: readonly unknown[]
  readonly [key: string]: unknown
}

export interface PreStepDecision {
  readonly kind?: string
  readonly messages?: readonly unknown[]
  readonly [key: string]: unknown
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Session id from the agent payload: `agent.id`, else `agent.session.id`. */
export function sessionIdOf(payload: unknown): string {
  if (!isObject(payload)) return ''
  const agent = isObject(payload['agent']) ? payload['agent'] : null
  if (agent === null) return ''
  if (typeof agent['id'] === 'string' && agent['id'] !== '') return agent['id']
  const session = isObject(agent['session']) ? agent['session'] : null
  if (session !== null && typeof session['id'] === 'string') return session['id']
  return ''
}

export function agentSessionOf(payload: unknown): unknown {
  if (!isObject(payload)) return undefined
  const agent = isObject(payload['agent']) ? payload['agent'] : null
  return agent === null ? undefined : agent['session']
}

/** Publish a service on the host context. Returns false when the host has no provide(). */
export function provideService(ctx: DshPluginContext, name: string, value: unknown): boolean {
  if (typeof ctx.provide !== 'function') return false
  try {
    ctx.provide(name, value)
    return true
  } catch (error) {
    try {
      ctx.logger?.warn?.(`[context-engineering] could not provide service ${name}: ${errorMessage(error)}`)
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

export function readConfigObject(input: unknown): Record<string, unknown> {
  return isObject(input) ? input : {}
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True for a positive finite number, else the fallback. */
export function positiveNumberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}
