/**
 * @morning-start/dsh-context-memory
 *
 * Row 3 of the Context Engineering bundle. Provides the `contextMemory` service,
 * registers the `memory:recall` phase on contextCore, extracts claims at
 * `agent/turn-stopping`, persists claims to `<DSH_HOME>/context-engineering/memory/claims.json`
 * (override with `storagePath`, disable with `persist: false`) and registers
 * memory_search / memory_mark / memory_extract_now tools when the host has a
 * tools service.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  CONTEXT_CORE_SERVICE,
  createHostModelPort,
  errorMessage,
  getService,
  provideService,
  readConfigObject,
  sessionIdOf,
  type ContextCore,
  type DshPluginContext,
} from '@morning-start/dsh-context-core'
import { conversationMessagesFromEvents, sessionEventsOf } from './events.js'
import { loadClaimsFromFile, saveClaimsToFile } from './persistence.js'
import { createMemoryService, CONTEXT_MEMORY_SERVICE } from './service.js'
import { createMemoryHttpPorts } from './http-adapters.js'
import { InMemoryClaimStore } from './store.js'
import { registerMemoryTools } from './tools.js'

export * from './store.js'
export * from './algorithms.js'
export * from './context-strategy.js'
export * from './registry.js'
export * from './reconcile.js'
export * from './http-adapters.js'
export * from './events.js'
export * from './persistence.js'
export * from './tools.js'
export * from './service.js'

export const name = 'dsh-context-memory'
export const inject: readonly string[] = ['contextCore']

interface ToolRegistryLike {
  register?(tool: unknown): unknown
}

function resolveStorePath(config: Record<string, unknown>): string {
  const explicit = config['storagePath']
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit
  const home = typeof process.env['DSH_HOME'] === 'string' && process.env['DSH_HOME'].trim() !== '' ? process.env['DSH_HOME'] : join(homedir(), '.dsh')
  return join(home, 'context-engineering', 'memory', 'claims.json')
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
    let store: InMemoryClaimStore | undefined
    if (persist) {
      const storagePath = resolveStorePath(raw)
      store = new InMemoryClaimStore({
        initialClaims: loadClaimsFromFile(storagePath),
        idFactory: (sequence) => `claim-${Date.now().toString(36)}-${sequence}`,
        onChange: (claims) => {
          saveClaimsToFile(storagePath, claims)
        },
      })
    }
    const model = createHostModelPort(ctx)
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

    if (service.config.extractOnTurnEnd && typeof ctx.on === 'function') {
      try {
        ctx.on('agent/turn-stopping', async (payload: unknown) => {
          try {
            const messages = conversationMessagesFromEvents(sessionEventsOf(payload))
            if (messages.length === 0) return
            const sessionId = sessionIdOf(payload)
            await service.ingestUnique({ sessionId: sessionId === '' ? 'unknown' : sessionId, messages })
          } catch {
            /* never break turn stopping */
          }
        })
      } catch (error) {
        try {
          ctx.logger?.warn?.(`[dsh-context-memory] could not register agent/turn-stopping: ${errorMessage(error)}`)
        } catch {
          /* ignore */
        }
      }
    }

    const tools = getService<ToolRegistryLike>(ctx, 'tools')
    const mount = (target: DshPluginContext): void => {
      const registry = getService<ToolRegistryLike>(target, 'tools') ?? tools
      if (registry !== undefined && typeof registry.register === 'function') registerMemoryTools(ctx, service, registry)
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
