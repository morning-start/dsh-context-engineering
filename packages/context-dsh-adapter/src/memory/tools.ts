import type { DshPluginContext } from '../context.js'
import { conversationMessagesFromEvents, maxEventSeqOf, sessionIdOf, sessionEventsOf } from '../dsh-payload.js'
import { CLAIM_STATES, resolveMemoryAutoPolicy, type ClaimState, type MemoryService } from '@morning-start/dsh-context-memory'
import { createMemoryAutoFlow, createMemoryAutoStateStore, type MemoryAutoFlow } from './auto.js'
import { resolveHostMemoryScope } from './scope.js'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function renderJson(_args: unknown, value: unknown): readonly { type: 'text'; text: string }[] {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

const OUTPUT = { schema: { type: 'object' }, render: renderJson }

/** `memory_search`: recall active claims relevant to a query. */
export function createMemorySearchTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_search',
    description: 'Search remembered claims relevant to a query. Returns { ok, claims: [{ id, text, kind, state, scopeKey, pinned, score }] }.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What you are trying to recall.' },
        limit: { type: 'number', description: 'Maximum claims to return.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const query = typeof input['query'] === 'string' ? input['query'] : ''
      if (query.trim() === '') return { ok: true, claims: [] }
      const rawLimit = input['limit']
      const limit = typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : undefined
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const hits = await service.recall({ query, scopeKey, ...(limit !== undefined ? { limit } : {}) })
      return {
        ok: true,
        claims: hits.map((hit) => ({
          id: hit.claim.id,
          text: hit.claim.text,
          kind: hit.claim.kind,
          state: hit.claim.state,
          scopeKey: hit.claim.scopeKey,
          pinned: hit.claim.pinned === true,
          score: hit.score,
        })),
      }
    },
  }
}

/** `memory_mark`: change a claim's state (e.g. invalidated). */
export function createMemoryMarkTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_mark',
    description: `Change a claim's state. Returns { ok, claim? }. States: ${CLAIM_STATES.join(' | ')}.`,
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Claim id.' },
        state: { type: 'string', enum: [...CLAIM_STATES] },
      },
      required: ['id', 'state'],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const id = typeof input['id'] === 'string' ? input['id'] : ''
      const state = input['state']
      if (id === '' || typeof state !== 'string' || !(CLAIM_STATES as readonly string[]).includes(state)) {
        return { ok: false, error: 'invalid-arguments' }
      }
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const claim = service.mark(id, state as ClaimState, scopeKey)
      if (claim === undefined) return { ok: false, error: 'not-found' }
      return { ok: true, claim }
    },
  }
}

/** `memory_extract_now`: bypass thresholds, but only when the automatic call gate is enabled. */
export function createMemoryExtractTool(service: MemoryService, ctx?: DshPluginContext, auto?: MemoryAutoFlow): unknown {
  const policy = resolveMemoryAutoPolicy(undefined, service.config.extractOnTurnEnd)
  const flow = auto ?? createMemoryAutoFlow({
    service,
    stateStore: createMemoryAutoStateStore(),
    getPolicy: () => policy,
  })
  return {
    name: 'memory_extract_now',
    description: 'Run one incremental memory extraction for the current session now, ignoring thresholds but respecting the agent-call gate. Returns { ok, added: [{ id, text, kind }], extracted, batches }.',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (_args: unknown, exec: unknown) => {
      try {
        const agent = isObject(exec) ? exec['agent'] : undefined
        const payload = { agent }
        const sessionId = sessionIdOf(payload)
        if (sessionId === '') return { ok: false, error: 'no-session' }
        const events = sessionEventsOf(payload)
        const messages = conversationMessagesFromEvents(events)
        const scopeKey = await resolveHostMemoryScope(ctx, service, payload)
        const outcome = await flow.agentCall({
          sessionId,
          scopeKey,
          messages,
          maxSeq: maxEventSeqOf(events),
        })
        return {
          ok: outcome.ok,
          added: outcome.addedClaims.map((claim) => ({ id: claim.id, text: claim.text, kind: claim.kind })),
          extracted: outcome.extracted,
          batches: outcome.batches,
          ...(outcome.error !== undefined ? { error: outcome.error } : {}),
        }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}

export function createMemoryTools(service: MemoryService, ctx?: DshPluginContext, auto?: MemoryAutoFlow): readonly unknown[] {
  return [
    createMemorySearchTool(service, ctx),
    createMemoryMarkTool(service, ctx),
    createMemoryExtractTool(service, ctx, auto),
  ]
}

/** Register all memory tools on a tools registry if it is available; returns the number registered. */
export function registerMemoryTools(
  ctx: DshPluginContext,
  service: MemoryService,
  tools: { register?(tool: unknown): unknown },
  auto?: MemoryAutoFlow,
): number {
  let count = 0
  for (const tool of createMemoryTools(service, ctx, auto)) {
    try {
      const off = tools.register?.(tool)
      void off
      count += 1
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-memory] could not register memory tool: ${error instanceof Error ? error.message : String(error)}`)
      } catch {
        /* ignore */
      }
    }
  }
  return count
}
