import type { ProviderPack } from '@morning-start/dsh-context-provider-sdk'
import {
  DEFAULT_PROVIDER_IDLE_MS,
  ProviderLifecycleManager,
  type ProviderDriver,
  type ProviderInstance,
  type ProviderRuntimeContext,
} from './lifecycle.js'
import { ProviderRegistry } from './registry.js'

export const CONTEXT_PROVIDER_SERVICE = 'contextProvider'
export const PROVIDER_SERVICE_VERSION = '0.1.0'

export interface ProviderServiceConfig {
  readonly idleMs: number
}

export function readProviderServiceConfig(input: unknown): ProviderServiceConfig {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const idle = raw['idleMs']
  return { idleMs: typeof idle === 'number' && Number.isFinite(idle) && idle >= 0 ? idle : DEFAULT_PROVIDER_IDLE_MS }
}

export interface ProviderService {
  readonly version: string
  readonly registry: ProviderRegistry
  readonly lifecycle: ProviderLifecycleManager
  registerProvider(pack: ProviderPack): ProviderPack
  unregisterProvider(id: string): boolean
  startProvider(id: string, context: ProviderRuntimeContext): Promise<ProviderInstance>
  stopProvider(id: string): Promise<boolean>
  stopAll(): Promise<readonly string[]>
  idleSweep(now?: number): Promise<readonly string[]>
  status(): {
    readonly version: string
    readonly idleMs: number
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

export interface CreateProviderServiceOptions {
  readonly config?: unknown
  readonly registry?: ProviderRegistry
  readonly driver?: ProviderDriver
  readonly now?: () => number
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

  return {
    version: PROVIDER_SERVICE_VERSION,
    registry,
    lifecycle,
    registerProvider: (pack) => registry.register(pack),
    unregisterProvider: (id) => registry.unregister(id),
    startProvider: (id, context) => lifecycle.ensureStarted(id, context),
    stopProvider: (id) => lifecycle.stop(id),
    stopAll: () => lifecycle.stopAll(),
    idleSweep: (now) => lifecycle.idleSweep(now),
    status: () => ({
      version: PROVIDER_SERVICE_VERSION,
      idleMs: config.idleMs,
      providers: (() => {
        const instances = new Map(lifecycle.snapshot().map((instance) => [instance.id, instance]))
        return registry.summaries().map((summary) => {
          const instance = instances.get(summary.id)
          return {
            ...summary,
            state: instance?.state ?? lifecycle.stateOf(summary.id),
            lastError: instance?.lastError ?? null,
          }
        })
      })(),
    }),
  }
}
