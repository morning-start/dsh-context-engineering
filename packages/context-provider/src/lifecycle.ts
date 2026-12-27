import type { ProviderPack, ProviderScope } from '@morning-start/dsh-context-provider-sdk'
import { createHash } from 'node:crypto'
import type { ProviderRegistry } from './registry.js'

export const PROVIDER_STATES = ['registered', 'starting', 'ready', 'failed', 'stopped'] as const
export type ProviderLifecycleState = (typeof PROVIDER_STATES)[number]

export interface ProviderRuntimeContext {
  readonly scope: ProviderScope
  readonly sessionId?: string
  readonly projectRoot?: string
  /** Effective MCP serverName (session-scoped instances get a unique suffix). */
  readonly serverName?: string
  /** Optional agent-scoped skills registry for session providers. */
  readonly skills?: unknown
  /** Register skills outside the provider lifecycle (per-agent shared providers). */
  readonly skipSkills?: boolean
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
  readonly instanceKey?: string
  readonly serverName?: string
  readonly sessionId?: string
  readonly projectRoot?: string
}

interface InstanceRecord {
  readonly providerId: string
  readonly instanceKey: string
  state: ProviderLifecycleState
  context: ProviderRuntimeContext
  handle: unknown
  startedAt: number | null
  lastUsedAt: number | null
  lastError: string | null
  serverName: string | undefined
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

const MAX_SERVER_NAME = 32

function sessionInstanceKey(id: string, sessionId: string): string {
  return `${id}\u0000session:${sessionId}`
}

/** Normalize a project root for instance keys/tool visibility comparisons. */
export function normalizeProjectRoot(value: string): string {
  let normalized = value.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (normalized === '') normalized = '/'
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function projectInstanceKey(id: string, projectRoot: string): string {
  return `${id}\u0000project:${projectRoot}`
}

function instanceServerName(id: string, scopeKey: string): string {
  const suffix = `-${createHash('sha256').update(`${id}\0${scopeKey}`).digest('hex').slice(0, 12)}`
  const room = Math.max(1, MAX_SERVER_NAME - suffix.length)
  const prefix = id.slice(0, room).replace(/[-_]+$/, '') || 'mcp'
  return `${prefix}${suffix}`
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

  private record(id: string, scope: ProviderScope, key = id): InstanceRecord {
    let record = this.instances.get(key)
    if (record === undefined) {
      record = {
        providerId: id,
        instanceKey: key,
        state: 'registered',
        context: { scope },
        handle: undefined,
        startedAt: null,
        lastUsedAt: null,
        lastError: null,
        serverName: undefined,
      }
      this.instances.set(key, record)
    }
    return record
  }

  private recordsOf(id: string): InstanceRecord[] {
    return [...this.instances.values()].filter((record) => record.providerId === id)
  }

  private representativeRecord(id: string): InstanceRecord {
    const base = this.instances.get(id)
    if (base !== undefined) return base
    const records = this.recordsOf(id)
    if (records.length === 0) {
      const pack = this.registry.get(id)
      if (pack === undefined) throw new Error(`unknown provider: ${id}`)
      return this.record(id, pack.manifest.scope)
    }
    return records.find((record) => record.state === 'ready')
      ?? records.find((record) => record.state === 'starting')
      ?? records[0]!
  }

  private view(record: InstanceRecord): ProviderInstance {
    const pack = this.registry.get(record.providerId)
    if (pack === undefined) throw new Error(`unknown provider: ${record.providerId}`)
    return {
      id: record.providerId,
      state: record.state,
      scope: pack.manifest.scope,
      startedAt: record.startedAt,
      lastUsedAt: record.lastUsedAt,
      lastError: record.lastError,
      instanceKey: record.instanceKey,
      ...(record.serverName !== undefined ? { serverName: record.serverName } : {}),
      ...(record.context.sessionId !== undefined ? { sessionId: record.context.sessionId } : {}),
      ...(record.context.projectRoot !== undefined ? { projectRoot: record.context.projectRoot } : {}),
      ...(record.handle !== undefined ? { handle: record.handle } : {}),
    }
  }

  stateOf(id: string): ProviderLifecycleState {
    return this.representativeRecord(id).state
  }

  /** One representative per provider (backwards compatible status view). */
  snapshot(): readonly ProviderInstance[] {
    return this.registry.list().map((pack) => this.view(this.representativeRecord(pack.manifest.id)))
  }

  /** All live instance records, including one per session for session-scoped providers. */
  instancesSnapshot(): readonly ProviderInstance[] {
    return [...this.instances.values()]
      .filter((record) => this.registry.has(record.providerId))
      .map((record) => this.view(record))
  }

  /** Start once on first use. Ready providers are touched and returned without restarting. */
  async ensureStarted(id: string, context: ProviderRuntimeContext): Promise<ProviderInstance> {
    const pack = this.registry.get(id)
    if (pack === undefined) throw new Error(`unknown provider: ${id}`)
    const sessionId = context.scope === 'session' && typeof context.sessionId === 'string' && context.sessionId !== ''
      ? context.sessionId
      : undefined
    const normalizedContextRoot = typeof context.projectRoot === 'string' && context.projectRoot !== ''
      ? normalizeProjectRoot(context.projectRoot)
      : undefined
    const projectRoot = context.scope === 'project' ? normalizedContextRoot : undefined
    const scopeKey = sessionId !== undefined ? `session:${sessionId}` : projectRoot !== undefined ? `project:${projectRoot}` : undefined
    const effectiveContext: ProviderRuntimeContext = scopeKey !== undefined
      ? {
          ...context,
          ...(normalizedContextRoot !== undefined ? { projectRoot: normalizedContextRoot } : {}),
          ...(context.serverName === undefined ? { serverName: instanceServerName(id, scopeKey) } : {}),
        }
      : context
    const key = sessionId !== undefined
      ? sessionInstanceKey(id, sessionId)
      : projectRoot !== undefined ? projectInstanceKey(id, projectRoot) : id
    const record = this.record(id, pack.manifest.scope, key)
    if (context.scope !== pack.manifest.scope) {
      record.state = 'failed'
      record.lastError = `scope-mismatch: provider is ${pack.manifest.scope}, started with ${context.scope}`
      return this.view(record)
    }
    if (sessionId !== undefined && record.state === 'ready' && normalizedContextRoot !== undefined
      && record.context.projectRoot !== undefined && normalizeProjectRoot(record.context.projectRoot) !== normalizedContextRoot) {
      await this.stopRecord(id, record)
    }
    if (record.state === 'ready') {
      record.lastUsedAt = this.now()
      return this.view(record)
    }
    const inFlight = this.pending.get(key)
    if (inFlight !== undefined) return inFlight
    record.state = 'starting'
    record.context = effectiveContext
    record.lastError = null
    record.serverName = effectiveContext.serverName
    const run = (async (): Promise<ProviderInstance> => {
      try {
        const result = await this.driver.start(pack, effectiveContext)
        if (!result.ok) {
          record.state = 'failed'
          record.lastError = result.message ?? result.reason
          return this.view(record)
        }
        record.state = 'ready'
        record.handle = result.handle
        record.startedAt = this.now()
        record.lastUsedAt = record.startedAt
        return this.view(record)
      } catch (error) {
        record.state = 'failed'
        record.lastError = describeError(error)
        return this.view(record)
      } finally {
        this.pending.delete(key)
      }
    })()
    this.pending.set(key, run)
    return run
  }

  /** Mark all ready records of a provider as used (idle accounting). */
  touch(id: string): void {
    for (const record of this.recordsOf(id)) {
      if (record.state === 'ready') record.lastUsedAt = this.now()
    }
  }

  private async stopRecord(id: string, record: InstanceRecord): Promise<boolean> {
    const pack = this.registry.get(id)
    if (pack === undefined) throw new Error(`unknown provider: ${id}`)
    if (record.state !== 'ready' && record.state !== 'failed') return false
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

  /** Stop all instances of one provider (global, project and every session). */
  async stop(id: string): Promise<boolean> {
    if (this.registry.get(id) === undefined) throw new Error(`unknown provider: ${id}`)
    const records = this.recordsOf(id)
    let anyReady = false
    for (const record of records) {
      if (await this.stopRecord(id, record)) anyReady = true
    }
    return anyReady
  }

  /** Stop the per-session records owned by one session id. */
  async stopSession(sessionId: string): Promise<readonly string[]> {
    if (sessionId === '') return []
    const stopped: string[] = []
    for (const record of [...this.instances.values()]) {
      if (record.context.scope !== 'session' || record.context.sessionId !== sessionId) continue
      if (await this.stopRecord(record.providerId, record) && !stopped.includes(record.providerId)) stopped.push(record.providerId)
    }
    return stopped
  }

  async stopAll(): Promise<readonly string[]> {
    const stopped: string[] = []
    for (const record of [...this.instances.values()]) {
      if (record.state === 'ready' && (await this.stopRecord(record.providerId, record)) && !stopped.includes(record.providerId)) {
        stopped.push(record.providerId)
      }
    }
    return stopped
  }

  /** Stop ready instances whose last use is older than idleMs. */
  async idleSweep(at?: number): Promise<readonly string[]> {
    const time = at ?? this.now()
    const stopped: string[] = []
    for (const record of [...this.instances.values()]) {
      if (record.state !== 'ready' || record.lastUsedAt === null) continue
      if (time - record.lastUsedAt <= this.idleMs) continue
      if (await this.stopRecord(record.providerId, record) && !stopped.includes(record.providerId)) stopped.push(record.providerId)
    }
    return stopped
  }
}
