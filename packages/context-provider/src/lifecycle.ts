import type { ProviderPack, ProviderScope } from '@morning-start/dsh-context-provider-sdk'
import type { ProviderRegistry } from './registry.js'

export const PROVIDER_STATES = ['registered', 'starting', 'ready', 'failed', 'stopped'] as const
export type ProviderLifecycleState = (typeof PROVIDER_STATES)[number]

export interface ProviderRuntimeContext {
  readonly scope: ProviderScope
  readonly sessionId?: string
  readonly projectRoot?: string
}

export type ProviderStartResult =
  | { readonly ok: true; readonly handle?: unknown }
  | { readonly ok: false; readonly reason: string; readonly message?: string }

/** The engine never spawns processes itself; a driver port does (MCP / skills in a later step). */
export interface ProviderDriver {
  start(pack: ProviderPack, context: ProviderRuntimeContext): Promise<ProviderStartResult> | ProviderStartResult
  stop(pack: ProviderPack, handle: unknown, context: ProviderRuntimeContext): Promise<void> | void
}

export interface ProviderInstance {
  readonly id: string
  readonly state: ProviderLifecycleState
  readonly scope: ProviderScope
  readonly startedAt: number | null
  readonly lastUsedAt: number | null
  readonly lastError: string | null
  readonly handle?: unknown
}

interface InstanceRecord {
  state: ProviderLifecycleState
  context: ProviderRuntimeContext
  handle: unknown
  startedAt: number | null
  lastUsedAt: number | null
  lastError: string | null
}

export const DEFAULT_PROVIDER_IDLE_MS = 5 * 60_000

export interface ProviderLifecycleOptions {
  readonly registry: ProviderRegistry
  readonly driver?: ProviderDriver
  readonly idleMs?: number
  readonly now?: () => number
}

export const unavailableDriver: ProviderDriver = {
  start: () => ({ ok: false, reason: 'no-driver', message: 'no provider driver is configured' }),
  stop: () => undefined,
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Lazy lifecycle: a provider is registered without starting anything; the first
 * `ensureStarted` starts it once (single-flight), `idleSweep` stops providers
 * unused for longer than `idleMs`.
 */
export class ProviderLifecycleManager {
  private readonly registry: ProviderRegistry
  private readonly driver: ProviderDriver
  private readonly idleMs: number
  private readonly now: () => number
  private readonly instances = new Map<string, InstanceRecord>()
  private readonly pending = new Map<string, Promise<ProviderInstance>>()

  constructor(options: ProviderLifecycleOptions) {
    this.registry = options.registry
    this.driver = options.driver ?? unavailableDriver
    this.idleMs = options.idleMs ?? DEFAULT_PROVIDER_IDLE_MS
    this.now = options.now ?? (() => Date.now())
  }

  private record(id: string, scope: ProviderScope): InstanceRecord {
    let record = this.instances.get(id)
    if (record === undefined) {
      record = { state: 'registered', context: { scope }, handle: undefined, startedAt: null, lastUsedAt: null, lastError: null }
      this.instances.set(id, record)
    }
    return record
  }

  private view(id: string): ProviderInstance {
    const pack = this.registry.get(id)
    if (pack === undefined) throw new Error(`unknown provider: ${id}`)
    const record = this.record(id, pack.manifest.scope)
    return {
      id,
      state: record.state,
      scope: pack.manifest.scope,
      startedAt: record.startedAt,
      lastUsedAt: record.lastUsedAt,
      lastError: record.lastError,
      ...(record.handle !== undefined ? { handle: record.handle } : {}),
    }
  }

  stateOf(id: string): ProviderLifecycleState {
    return this.view(id).state
  }

  snapshot(): readonly ProviderInstance[] {
    return this.registry.list().map((pack) => this.view(pack.manifest.id))
  }

  /** Start once on first use. Ready providers are touched and returned without restarting. */
  async ensureStarted(id: string, context: ProviderRuntimeContext): Promise<ProviderInstance> {
    const pack = this.registry.get(id)
    if (pack === undefined) throw new Error(`unknown provider: ${id}`)
    const record = this.record(id, pack.manifest.scope)
    if (record.state === 'ready') {
      record.lastUsedAt = this.now()
      return this.view(id)
    }
    if (context.scope !== pack.manifest.scope) {
      record.state = 'failed'
      record.lastError = `scope-mismatch: provider is ${pack.manifest.scope}, started with ${context.scope}`
      return this.view(id)
    }
    const inFlight = this.pending.get(id)
    if (inFlight !== undefined) return inFlight
    record.state = 'starting'
    record.context = context
    record.lastError = null
    const run = (async (): Promise<ProviderInstance> => {
      try {
        const result = await this.driver.start(pack, context)
        if (!result.ok) {
          record.state = 'failed'
          record.lastError = result.message ?? result.reason
          return this.view(id)
        }
        record.state = 'ready'
        record.handle = result.handle
        record.startedAt = this.now()
        record.lastUsedAt = record.startedAt
        return this.view(id)
      } catch (error) {
        record.state = 'failed'
        record.lastError = describeError(error)
        return this.view(id)
      } finally {
        this.pending.delete(id)
      }
    })()
    this.pending.set(id, run)
    return run
  }

  /** Mark a ready provider as used (idle accounting). */
  touch(id: string): void {
    const record = this.instances.get(id)
    if (record !== undefined && record.state === 'ready') record.lastUsedAt = this.now()
  }

  /** Stop one provider. Returns false when it was not running. */
  async stop(id: string): Promise<boolean> {
    const pack = this.registry.get(id)
    if (pack === undefined) throw new Error(`unknown provider: ${id}`)
    const record = this.instances.get(id)
    if (record === undefined || (record.state !== 'ready' && record.state !== 'failed')) return false
    const wasReady = record.state === 'ready'
    if (wasReady) {
      try {
        await this.driver.stop(pack, record.handle, record.context)
      } catch (error) {
        record.lastError = describeError(error)
      }
    }
    record.state = 'stopped'
    record.handle = undefined
    record.startedAt = null
    record.lastUsedAt = null
    return wasReady
  }

  async stopAll(): Promise<readonly string[]> {
    const stopped: string[] = []
    for (const instance of this.snapshot()) {
      if (instance.state === 'ready' && (await this.stop(instance.id))) stopped.push(instance.id)
    }
    return stopped
  }

  /** Stop ready providers whose last use is older than idleMs. */
  async idleSweep(at?: number): Promise<readonly string[]> {
    const time = at ?? this.now()
    const stopped: string[] = []
    for (const instance of this.snapshot()) {
      if (instance.state !== 'ready' || instance.lastUsedAt === null) continue
      if (time - instance.lastUsedAt <= this.idleMs) continue
      if (await this.stop(instance.id)) stopped.push(instance.id)
    }
    return stopped
  }
}
