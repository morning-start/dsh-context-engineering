import type { ProviderDirectSpec, ProviderPack } from '@morning-start/dsh-context-provider-sdk'
import {
  DEFAULT_PROVIDER_IDLE_MS,
  ProviderLifecycleManager,
  type ProviderDriver,
  type ProviderInstance,
  type ProviderRuntimeContext,
} from './lifecycle.js'
import { ProviderRegistry } from './registry.js'
import type { BootstrapProgress, ProviderBootstrap } from './bootstrap.js'

export const CONTEXT_PROVIDER_SERVICE = 'contextProvider'
export const PROVIDER_SERVICE_VERSION = '0.1.0'

export interface ProviderServiceConfig {
  readonly idleMs: number
  readonly direct: Readonly<Record<string, unknown>>
}

export function readProviderServiceConfig(input: unknown): ProviderServiceConfig {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const idle = raw['idleMs']
  const directRaw = raw['direct']
  const direct: Record<string, unknown> = {}
  if (directRaw !== null && typeof directRaw === 'object' && !Array.isArray(directRaw)) {
    for (const [id, value] of Object.entries(directRaw)) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) direct[id] = { ...(value as Record<string, unknown>) }
    }
  }
  return {
    idleMs: typeof idle === 'number' && Number.isFinite(idle) && idle >= 0 ? idle : DEFAULT_PROVIDER_IDLE_MS,
    direct,
  }
}

export interface ProviderService {
  readonly version: string
  readonly registry: ProviderRegistry
  readonly lifecycle: ProviderLifecycleManager
  registerProvider(pack: ProviderPack): ProviderPack
  unregisterProvider(id: string): boolean
  startProvider(id: string, context: ProviderRuntimeContext): Promise<ProviderInstance>
  stopProvider(id: string): Promise<boolean>
  /** Stop all session-scoped instances owned by one session. */
  stopSession(sessionId: string): Promise<readonly string[]>
  stopAll(): Promise<readonly string[]>
  retryBootstrap(providerId: string, root: string): Promise<BootstrapProgress | undefined>
  cancelBootstrap(providerId: string, root: string): boolean
  installBootstrap(providerId: string, root: string): Promise<BootstrapProgress | undefined>
  idleSweep(now?: number): Promise<readonly string[]>
  /** Providers touched by this session (from startProvider's session context). */
  sessionProviders(sessionId: string): readonly ProviderStatusEntry[]
  status(): {
    readonly version: string
    readonly idleMs: number
    readonly direct: Readonly<Record<string, unknown>>
    readonly bootstrap: readonly BootstrapProgress[]
    readonly providers: readonly {
      readonly id: string
      readonly title: string
      readonly scope: string
      readonly state: string
      readonly hasMcp: boolean
      readonly skillCount: number
      readonly lastError: string | null
    }[]
  }
}

export interface ProviderToolsApiLike {
  restrict?(constraint: { readonly deny: readonly string[] }): (() => void) | undefined
  getAll?(scope?: unknown): readonly { readonly name?: string }[] | undefined
}

export interface ProviderStatusEntry {
  readonly id: string
  readonly title: string
  readonly scope: string
  readonly state: string
  readonly hasMcp: boolean
  readonly skillCount: number
  readonly lastError: string | null
  readonly direct?: ProviderDirectSpec
}

export interface CreateProviderServiceOptions {
  readonly config?: unknown
  readonly registry?: ProviderRegistry
  readonly driver?: ProviderDriver
  readonly now?: () => number
  /** Host tools service used to enforce manifest tools.deny for ready providers. */
  readonly tools?: ProviderToolsApiLike
  readonly bootstrap?: ProviderBootstrap
}

export function createProviderService(options: CreateProviderServiceOptions = {}): ProviderService {
  const config = readProviderServiceConfig(options.config)
  const registry = options.registry ?? new ProviderRegistry()
  const lifecycle = new ProviderLifecycleManager({
    registry,
    idleMs: config.idleMs,
    ...(options.driver !== undefined ? { driver: options.driver } : {}),
    ...(options.now !== undefined ? { now: options.now } : {}),
  })
  const providersBySession = new Map<string, Set<string>>()
  const toolsApi = options.tools
  let disposeRestriction: (() => void) | undefined
  let deniedKey = ''
  const rememberSessionProvider = (sessionId: string | undefined, providerId: string): void => {
    if (sessionId === undefined || sessionId === '') return
    let ids = providersBySession.get(sessionId)
    if (ids === undefined) {
      ids = new Set<string>()
      providersBySession.set(sessionId, ids)
    }
    ids.add(providerId)
    if (providersBySession.size > 100) {
      const oldest = providersBySession.keys().next().value
      if (oldest !== undefined) providersBySession.delete(oldest)
    }
  }
  const statusOf = (): readonly ProviderStatusEntry[] => {
    const instances = new Map(lifecycle.snapshot().map((instance) => [instance.id, instance]))
    return registry.summaries().map((summary) => {
      const instance = instances.get(summary.id)
      return {
        ...summary,
        state: instance?.state ?? lifecycle.stateOf(summary.id),
        lastError: instance?.lastError ?? null,
      }
    })
  }

  /** Re-apply the union of manifest tools.deny lists for currently ready providers. */
  const refreshRestrictions = (): void => {
    const deny: string[] = []
    for (const instance of lifecycle.instancesSnapshot()) {
      if (instance.state !== 'ready') continue
      const pack = registry.get(instance.id)
      if (pack === undefined) continue
      const serverName = instance.serverName ?? instance.id
      for (const raw of pack.manifest.tools?.deny ?? []) {
        deny.push(`mcp__${serverName}__${raw}`)
      }
    }
    const unique = [...new Set(deny)].sort()
    const key = unique.join('\n')
    if (key === deniedKey) return
    try {
      disposeRestriction?.()
    } catch {
      /* lifting an old restriction must not block applying the new one */
    }
    disposeRestriction = undefined
    deniedKey = key
    if (unique.length === 0) return
    try {
      if (toolsApi === undefined || typeof toolsApi.restrict !== 'function') return
      disposeRestriction = toolsApi.restrict({ deny: unique })
    } catch {
      /* a host without working tool restrictions must not fail provider startup */
    }
  }

  return {
    version: PROVIDER_SERVICE_VERSION,
    registry,
    lifecycle,
    registerProvider: (pack) => registry.register(pack),
    unregisterProvider: (id) => {
      const removed = registry.unregister(id)
      if (removed) refreshRestrictions()
      return removed
    },
    startProvider: (id, context) => {
      rememberSessionProvider(context.sessionId, id)
      return lifecycle.ensureStarted(id, context).then((instance) => {
        refreshRestrictions()
        return instance
      })
    },
    stopProvider: (id) => lifecycle.stop(id).then((stopped) => {
      refreshRestrictions()
      return stopped
    }),
    stopSession: (sessionId) => lifecycle.stopSession(sessionId).then((stopped) => {
      refreshRestrictions()
      return stopped
    }),
    stopAll: () => lifecycle.stopAll().then((stopped) => {
      refreshRestrictions()
      return stopped
    }),
    idleSweep: (now) => lifecycle.idleSweep(now).then((stopped) => {
      refreshRestrictions()
      return stopped
    }),
    retryBootstrap: (providerId, root) => options.bootstrap === undefined
      ? Promise.resolve(undefined)
      : options.bootstrap.retry(providerId, root),
    cancelBootstrap: (providerId, root) => options.bootstrap?.cancel(providerId, root) ?? false,
    installBootstrap: (providerId, root) => options.bootstrap === undefined
      ? Promise.resolve(undefined)
      : options.bootstrap.install(providerId, root),
    sessionProviders: (sessionId: string): readonly ProviderStatusEntry[] => {
      const ids = providersBySession.get(sessionId)
      if (ids === undefined) return []
      return statusOf().filter((provider) => ids.has(provider.id))
    },
    status: () => ({
      version: PROVIDER_SERVICE_VERSION,
      idleMs: config.idleMs,
      direct: config.direct,
      bootstrap: options.bootstrap?.status() ?? [],
      providers: statusOf(),
    }),
  }
}
