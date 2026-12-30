/**
 * Memory row of the Context Engineering bundle. This is the DSH host entry for
 * the host-independent memory core: it provides the `contextMemory` service,
 * runs threshold-gated incremental extraction from `agent/turn-stopping`,
 * accounts steps/compressions/session-end in the adapter, registers memory
 * tools when the host has a tools service, and persists claims to
 * `<DSH_HOME>/context-engineering/memory/claims.json` (override with
 * `storagePath`, disable with `persist: false`). Per-session extraction state
 * is stored beside it under `memory-auto/` (override with
 * `memoryAutoStateDir`, disable with `persist: false`).
 */
import { homedir } from 'node:os'
import { dirname, join, resolve as resolvePath } from 'node:path'
import {
  CONTEXT_CORE_SERVICE,
  errorMessage,
  readConfigObject,
  type ContextCore,
} from '@morning-start/dsh-context-core'
import {
  CONTEXT_MEMORY_SERVICE,
  InMemoryClaimStore,
  createMemoryHttpPorts,
  createMemoryService,
  loadMemoryStoreFromFile,
  resolveMemoryAutoPolicy,
  saveMemoryStoreToFile,
} from '@morning-start/dsh-context-memory'
import { getService, provideService, type DshPluginContext, type ToolRegistryLike } from '../context.js'
import { conversationMessagesFromEvents, maxEventSeqOf, sessionEventsOf, sessionIdOf } from '../dsh-payload.js'
import { createHostModelPort } from '../model.js'
import {
  createFileMemoryAutoStateStore,
  createMemoryAutoFlow,
  createMemoryAutoStateStore,
} from '../memory/auto.js'
import { resolveHostMemoryScope } from '../memory/scope.js'
import { registerMemoryTools } from '../memory/tools.js'

export * from '@morning-start/dsh-context-memory'
export * from '../memory/tools.js'

export const name = 'dsh-context-memory'
export const inject: readonly string[] = ['contextCore']

function resolveStorePath(config: Record<string, unknown>): string {
  const explicit = config['storagePath']
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit
  const home = typeof process.env['DSH_HOME'] === 'string' && process.env['DSH_HOME'].trim() !== '' ? process.env['DSH_HOME'] : join(homedir(), '.dsh')
  return join(home, 'context-engineering', 'memory', 'claims.json')
}

function resolveAutoStateDir(config: Record<string, unknown>): string {
  const explicit = config['memoryAutoStateDir']
  if (typeof explicit === 'string' && explicit.trim() !== '') return resolvePath(explicit)
  return join(dirname(resolvePath(resolveStorePath(config))), 'memory-auto')
}

function configuredInteger(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

interface CompressionRunsLike {
  recentRuns?(): readonly unknown[]
}

export function apply(ctx: DshPluginContext, config?: unknown): void {
  const core = getService<ContextCore>(ctx, CONTEXT_CORE_SERVICE)
  if (core === undefined) {
    try {
      ctx.logger?.warn?.('[dsh-context-memory] contextCore service is unavailable; row stays inactive')
    } catch {
      /* ignore */
    }
    return
  }
  try {
    const raw = readConfigObject(config)
    const persist = raw['persist'] !== false
    const autoPolicy = resolveMemoryAutoPolicy(raw['memoryAuto'], raw['extractOnTurnEnd'] !== false)
    let store: InMemoryClaimStore | undefined
    if (persist) {
      const storagePath = resolveStorePath(raw)
      const snapshot = loadMemoryStoreFromFile(storagePath)
      store = new InMemoryClaimStore({
        initialClaims: snapshot.claims,
        initialAdjudications: snapshot.adjudications,
        idFactory: (sequence) => `claim-${Date.now().toString(36)}-${sequence}`,
        onSnapshotChange: (claims, adjudications) => {
          saveMemoryStoreToFile(storagePath, claims, adjudications)
        },
      })
    }
    const model = createHostModelPort(ctx, { role: 'memory', config: raw['model'] })
    const httpPorts = createMemoryHttpPorts({ config })
    const ports = {
      ...(model !== undefined ? { model } : {}),
      ...(httpPorts.embedding !== undefined ? { embedding: httpPorts.embedding } : {}),
      ...(httpPorts.rerank !== undefined ? { rerank: httpPorts.rerank } : {}),
    }
    const service = createMemoryService({
      core,
      ...(config !== undefined ? { config } : {}),
      ...(store !== undefined ? { store } : {}),
      ...(Object.keys(ports).length > 0 ? { ports } : {}),
    })
    const auto = createMemoryAutoFlow({
      service,
      stateStore: persist
        ? createFileMemoryAutoStateStore(resolveAutoStateDir(raw))
        : createMemoryAutoStateStore(),
      getPolicy: () => autoPolicy,
      limit: configuredInteger(raw['memoryAutoBatchLimit'], 12, 1, 200),
      messageWindow: configuredInteger(raw['memoryAutoBatchMessages'], 40, 1, 200),
    })
    provideService(ctx, CONTEXT_MEMORY_SERVICE, service)
    if (typeof ctx.effect === 'function') {
      try {
        ctx.effect(() => () => service.dispose(), 'context-memory: phase')
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-memory] could not bind phase cleanup: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    }

    const observedCompressions = new WeakSet<object>()
    const observeCompressions = async (sessionId: string, scopeKey: string): Promise<void> => {
      if (autoPolicy.enabled !== true || autoPolicy.afterCompressions <= 0) return
      const compression = getService<CompressionRunsLike>(ctx, 'contextCompression')
      if (compression === undefined || typeof compression.recentRuns !== 'function') return
      let runs: readonly unknown[]
      try {
        runs = compression.recentRuns()
      } catch {
        return
      }
      let count = 0
      for (const run of runs) {
        if (!isObject(run) || observedCompressions.has(run)) continue
        const result = run['result']
        if (
          run['sessionId'] === sessionId
          && run['manual'] === false
          && isObject(result)
          && result['ok'] === true
          && result['reason'] === 'compressed'
        ) {
          observedCompressions.add(run)
          count += 1
        }
      }
      if (count > 0) await auto.compression({ sessionId, scopeKey, count })
    }

    const consolidateRunning = new Set<string>()
    const runAutoConsolidate = async (sessionId: string, scopeKey: string): Promise<void> => {
      const policy = service.config.autoConsolidate
      if (policy.enabled !== true) return
      if (consolidateRunning.has(scopeKey)) return
      consolidateRunning.add(scopeKey)
      try {
        await service.consolidate({ sessionId, scopeKey })
      } catch {
        /* offline consolidation must never break session cleanup */
      } finally {
        consolidateRunning.delete(scopeKey)
      }
    }

    const listen = (event: string, listener: (...args: never[]) => unknown): void => {
      if (typeof ctx.on !== 'function') return
      try {
        ctx.on(event, listener as (...args: never[]) => unknown)
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-memory] could not register ${event}: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    }

    if (autoPolicy.enabled) {
      listen('agent/pre-step', async (payload: unknown, next: unknown) => {
        const decision = typeof next === 'function' ? await (next as () => Promise<unknown>)() : undefined
        try {
          if (isObject(decision) && decision['kind'] === 'enter') {
            const sessionId = sessionIdOf(payload)
            if (sessionId !== '') {
              const scopeKey = await resolveHostMemoryScope(ctx, service, payload)
              await auto.preStep({ sessionId, scopeKey })
              await observeCompressions(sessionId, scopeKey)
            }
          }
        } catch {
          /* step accounting never breaks the waterfall */
        }
        return decision
      })

      listen('agent/turn-stopping', async (payload: unknown) => {
        try {
          const events = sessionEventsOf(payload)
          const sessionId = sessionIdOf(payload)
          if (sessionId === '') return
          const scopeKey = await resolveHostMemoryScope(ctx, service, payload)
          await observeCompressions(sessionId, scopeKey)
          await auto.turnStopping({
            sessionId,
            scopeKey,
            messages: conversationMessagesFromEvents(events),
            maxSeq: maxEventSeqOf(events),
          })
        } catch {
          /* never break turn stopping */
        }
      })

      if (autoPolicy.onSessionEnd) {
        listen('agent/disposed', async (payload: unknown) => {
          try {
            const events = sessionEventsOf(payload)
            const sessionId = sessionIdOf(payload)
            if (sessionId === '') return
            const scopeKey = await resolveHostMemoryScope(ctx, service, payload)
            await observeCompressions(sessionId, scopeKey)
            await auto.sessionEnd({
              sessionId,
              scopeKey,
              messages: conversationMessagesFromEvents(events),
              maxSeq: maxEventSeqOf(events),
              reasons: ['session-end'],
            })
            await runAutoConsolidate(sessionId, scopeKey)
          } catch {
            /* session cleanup must never throw */
          }
        })
      }
    }

    // When automatic extraction is disabled (or its session-end hook is off),
    // consolidation still owns its own opt-in session-end trigger.
    if (service.config.autoConsolidate.enabled && !(autoPolicy.enabled && autoPolicy.onSessionEnd)) {
      listen('agent/disposed', async (payload: unknown) => {
        try {
          const sessionId = sessionIdOf(payload)
          if (sessionId === '') return
          const scopeKey = await resolveHostMemoryScope(ctx, service, payload)
          await runAutoConsolidate(sessionId, scopeKey)
        } catch {
          /* session cleanup must never throw */
        }
      })
    }

    const tools = getService<ToolRegistryLike>(ctx, 'tools')
    const mount = (target: DshPluginContext): void => {
      const registry = getService<ToolRegistryLike>(target, 'tools') ?? tools
      if (registry !== undefined && typeof registry.register === 'function') registerMemoryTools(ctx, service, registry, auto)
    }
    if (typeof ctx.inject === 'function') {
      try {
        // The tools service may activate after this row; wait for it so memory tools are not silently skipped.
        ctx.inject(['tools'], (target) => mount(target))
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-memory] could not wait for tools service: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    } else {
      mount(ctx)
    }
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-memory] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}
