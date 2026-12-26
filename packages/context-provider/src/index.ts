/**
 * @morning-start/dsh-context-provider
 *
 * Row 4 of the Context Suite bundle. Control plane only: it provides the
 * `contextProvider` service (registry + lazy lifecycle) and never writes
 * session history or the claim store.
 *
 * Providers are opt-in: list built-in ids or inline manifests in `providers`.
 * MCP servers are mounted through the host's `mcpClientHost` service and
 * `skills` entries are registered through the host skills registry; both are
 * released when the provider stops. Start happens at activation and is retried
 * on `agent/created` / `agent/pre-step` (bounded wait), then idle-swept.
 */
import {
  readConfigObject,
  sessionIdOf,
  type DshPluginContext,
} from '@morning-start/dsh-context-core'
import {
  defineProviderPack,
  type ProviderManifest,
  type ProviderPack,
} from '@morning-start/dsh-context-provider-sdk'
import { BUILTIN_PROVIDER_IDS, findBuiltinProviderPack } from './builtins.js'
import { createProviderDriver } from './driver.js'
import {
  createProviderService,
  CONTEXT_PROVIDER_SERVICE,
  readProviderServiceConfig,
} from './service.js'

export * from './builtins.js'
export * from './driver.js'
export * from './registry.js'
export * from './lifecycle.js'
export * from './service.js'

export const name = 'dsh-context-provider'
export const inject: readonly string[] = []

const DEFAULT_START_TIMEOUT_MS = 15_000

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function warn(ctx: DshPluginContext, message: string): void {
  try {
    ctx.logger?.warn?.(`[dsh-context-provider] ${message}`)
  } catch {
    /* ignore */
  }
}

function debugLog(enabled: boolean, message: string): void {
  if (!enabled) return
  try {
    console.error(`[dsh-context-provider] ${message}`)
  } catch {
    /* ignore */
  }
}

function provide(ctx: DshPluginContext, name: string, value: unknown): boolean {
  if (typeof ctx.provide !== 'function') return false
  try {
    ctx.provide(name, value)
    return true
  } catch (error) {
    warn(ctx, `could not provide ${name}: ${describeError(error)}`)
    return false
  }
}

function positiveInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

function collectProviderPacks(raw: Record<string, unknown>): { packs: ProviderPack[]; warnings: string[] } {
  const list = raw['providers']
  if (list === undefined) return { packs: [], warnings: [] }
  if (!Array.isArray(list)) return { packs: [], warnings: ['providers must be an array of ids or manifests'] }
  const packs: ProviderPack[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  for (const entry of list) {
    let pack: ProviderPack
    try {
      if (typeof entry === 'string') {
        const found = findBuiltinProviderPack(entry)
        if (found === undefined) {
          warnings.push(`unknown built-in provider "${entry}" (known: ${BUILTIN_PROVIDER_IDS.join(', ')})`)
          continue
        }
        pack = found
      } else if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
        const record = entry as Record<string, unknown>
        pack = record['manifest'] !== undefined
          ? defineProviderPack(record as unknown as ProviderPack)
          : defineProviderPack({ manifest: record as unknown as ProviderManifest })
      } else {
        warnings.push('provider entry must be a built-in id or a manifest object')
        continue
      }
    } catch (error) {
      warnings.push(`invalid provider entry: ${describeError(error)}`)
      continue
    }
    if (seen.has(pack.manifest.id)) {
      warnings.push(`duplicate provider id "${pack.manifest.id}"`)
      continue
    }
    seen.add(pack.manifest.id)
    packs.push(pack)
  }
  return { packs, warnings }
}

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const raw = readConfigObject(config)
    const { packs, warnings } = collectProviderPacks(raw)
    const debug = raw['debug'] === true
    for (const message of warnings) {
      warn(ctx, message)
      debugLog(debug, message)
    }
    const driver = createProviderDriver({ ctx, ...(debug ? { debug: true } : {}) })
    const service = createProviderService({ config, driver })
    if (!provide(ctx, CONTEXT_PROVIDER_SERVICE, service)) return
    for (const pack of packs) {
      try {
        service.registerProvider(pack)
      } catch (error) {
        warn(ctx, `could not register ${pack.manifest.id}: ${describeError(error)}`)
      }
    }
    if (packs.length === 0) return

    const autoStart = raw['autoStart'] !== false
    if (autoStart) {
      // Start now so a mounted MCP server has time to register its tools before
      // the first agent step builds its tool list. A failed boot start is
      // retried by agent/created and every agent/pre-step.
      for (const pack of packs) {
        const provider = pack
        void service.startProvider(provider.manifest.id, { scope: provider.manifest.scope }).catch((error) => {
          warn(ctx, `boot start of ${provider.manifest.id} failed: ${describeError(error)}`)
        })
      }
      if (typeof ctx.on === 'function') {
        try {
          ctx.on('agent/created', (payload: unknown) => {
            const sessionId = sessionIdOf(payload)
            for (const pack of service.registry.list()) {
              void service.startProvider(pack.manifest.id, {
                scope: pack.manifest.scope,
                ...(sessionId !== '' ? { sessionId } : {}),
              }).catch(() => undefined)
            }
          })
        } catch (error) {
          warn(ctx, `could not register agent/created: ${describeError(error)}`)
        }
      }
    }
    if (autoStart && typeof ctx.on === 'function') {
      const startTimeoutMs = positiveInt(raw['startTimeoutMs'], DEFAULT_START_TIMEOUT_MS)
      try {
        ctx.on('agent/pre-step', async (payload: unknown, next: () => unknown) => {
          // agent/pre-step is a waterfall: we must always call next() and return
          // its decision, otherwise the step loses its decision (undefined).
          const decision = await next()
          try {
            const sessionId = sessionIdOf(payload)
            const tasks = service.registry.list().map((pack) =>
              service.startProvider(pack.manifest.id, {
                scope: pack.manifest.scope,
                ...(sessionId !== '' ? { sessionId } : {}),
              }),
            )
            let timer: ReturnType<typeof setTimeout> | undefined
            try {
              await Promise.race([
                Promise.allSettled(tasks),
                new Promise<void>((resolve) => {
                  timer = setTimeout(resolve, startTimeoutMs)
                  timer.unref?.()
                }),
              ])
            } finally {
              if (timer !== undefined) clearTimeout(timer)
            }
            if (debug) {
              for (const provider of service.status().providers) {
                debugLog(true, `pre-step ${provider.id}: state=${provider.state} error=${provider.lastError ?? 'none'}`)
              }
            }
          } catch (error) {
            warn(ctx, `pre-step provider start failed: ${describeError(error)}`)
            debugLog(debug, `pre-step provider start failed: ${describeError(error)}`)
          }
          return decision
        })
      } catch (error) {
        warn(ctx, `could not register agent/pre-step: ${describeError(error)}`)
      }
    }

    const idleMs = readProviderServiceConfig(raw).idleMs
    const interval = positiveInt(raw['sweepIntervalMs'], Math.min(60_000, Math.max(1_000, Math.floor(idleMs / 2) || 30_000)))
    const timer = setInterval(() => {
      void service.idleSweep().catch(() => undefined)
    }, interval)
    timer.unref?.()
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => {
        clearInterval(timer)
        void service.stopAll().catch(() => undefined)
      }, 'context-provider: lifecycle')
    }
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-provider] failed to activate: ${describeError(error)}`)
    } catch {
      /* ignore */
    }
  }
}
