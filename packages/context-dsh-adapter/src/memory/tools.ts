import type { DshPluginContext } from '../context.js'
import { conversationMessagesFromEvents, maxEventSeqOf, sessionIdOf, sessionEventsOf } from '../dsh-payload.js'
import {
  ACTIVE_CLAIM_STATES,
  CLAIM_KINDS,
  CLAIM_STATES,
  resolveMemoryAutoPolicy,
  type ClaimKind,
  type ClaimState,
  type MemoryService,
} from '@morning-start/dsh-context-memory'
import { createMemoryAutoFlow, createMemoryAutoStateStore, type MemoryAutoFlow } from './auto.js'
import { resolveHostMemoryScope } from './scope.js'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function renderJson(_args: unknown, value: unknown): readonly { type: 'text'; text: string }[] {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

const OUTPUT = { schema: { type: 'object' }, render: renderJson }

function errorCode(code: string): string {
  if (code === 'claim/not-found') return 'not-found'
  if (code.startsWith('claim/')) return code.slice('claim/'.length)
  return code
}

function lifecycleFailure(result: { readonly error: { readonly code: string } }): { ok: false; error: string } {
  return { ok: false, error: errorCode(result.error.code) }
}

function searchableText(claim: { readonly text: string; readonly support?: readonly { readonly quote?: string }[] }): string {
  return [claim.text, ...(claim.support ?? []).map((support) => support.quote ?? '')].join('\n').toLowerCase()
}

/** `memory_search`: list/search visible memory management records, including inactive claims. */
export function createMemorySearchTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_search',
    description: 'Search visible remembered claims for management. By default includes invalidated/stale/disputed records so they can be reviewed or restored. Returns { ok, claims: [{ id, text, kind, state, scopeKey, pinned, score }] }.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional case-insensitive text filter; omit or empty to list recent claims.' },
        limit: { type: 'number', description: 'Maximum claims to return (default 20, max 100).' },
        state: { type: 'string', enum: [...CLAIM_STATES], description: 'Only return one state.' },
        kind: { type: 'string', enum: [...CLAIM_KINDS], description: 'Only return one kind.' },
        includeInactive: { type: 'boolean', description: 'Include invalidated/stale/disputed claims (default true). Ignored when state is given.' },
      },
      required: [],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const query = typeof input['query'] === 'string' ? input['query'].trim().toLowerCase() : ''
      const rawLimit = input['limit']
      const limit = typeof rawLimit === 'number' && Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
        : 20
      const state = typeof input['state'] === 'string' ? input['state'] : undefined
      if (state !== undefined && !(CLAIM_STATES as readonly string[]).includes(state)) {
        return { ok: false, error: 'invalid-arguments' }
      }
      const kind = typeof input['kind'] === 'string' ? input['kind'] : undefined
      if (kind !== undefined && !(CLAIM_KINDS as readonly string[]).includes(kind)) {
        return { ok: false, error: 'invalid-arguments' }
      }
      const includeInactive = typeof input['includeInactive'] === 'boolean' ? input['includeInactive'] : true
      const states = state !== undefined
        ? [state as ClaimState]
        : includeInactive ? undefined : ACTIVE_CLAIM_STATES
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const claims = service
        .listClaims({
          scopeKey,
          ...(states !== undefined ? { states } : {}),
          ...(kind !== undefined ? { kinds: [kind as ClaimKind] } : {}),
        })
        .filter((claim) => query === '' || searchableText(claim).includes(query))
        .slice()
        .sort((left, right) => {
          const leftAt = Number(left.updatedAt ?? 0) || 0
          const rightAt = Number(right.updatedAt ?? 0) || 0
          if (leftAt !== rightAt) return rightAt - leftAt
          return left.id.localeCompare(right.id)
        })
      return {
        ok: true,
        matched: claims.length,
        returned: Math.min(claims.length, limit),
        claims: claims.slice(0, limit).map((claim) => ({
          id: claim.id,
          text: claim.text,
          kind: claim.kind,
          state: claim.state,
          scopeKey: claim.scopeKey,
          pinned: claim.pinned === true,
          score: 0,
          ...(claim.validFrom !== undefined ? { validFrom: claim.validFrom } : {}),
          ...(claim.validTo !== undefined ? { validTo: claim.validTo } : {}),
          ...(claim.updatedAt !== undefined ? { updatedAt: claim.updatedAt } : {}),
          ...(claim.supersededBy !== undefined ? { supersededBy: claim.supersededBy } : {}),
          ...(claim.recordedBy !== undefined ? { recordedBy: claim.recordedBy } : {}),
        })),
      }
    },
  }
}

/** `memory_mark`: state transition with the same rules as the richer lifecycle tools. */
export function createMemoryMarkTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_mark',
    description: `Change a visible claim's state using the guarded lifecycle state machine. Returns { ok, claim? }. States: ${CLAIM_STATES.join(' | ')}.`,
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Claim id.' },
        state: { type: 'string', enum: [...CLAIM_STATES] },
        reason: { type: 'string', description: 'Optional reason recorded with the transition.' },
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
      const result = service.updateState(id, state as ClaimState, scopeKey, {
        ...(typeof input['reason'] === 'string' ? { reason: input['reason'] } : {}),
      })
      if (!result.ok) return lifecycleFailure(result)
      return {
        ok: true,
        changed: result.changed,
        previousState: result.previousState,
        newState: result.newState,
        claim: result.claim,
      }
    },
  }
}

/** `memory_pin`: pin/unpin a visible claim as always-on core memory. */
export function createMemoryPinTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_pin',
    description: 'Pin or unpin a visible claim as core memory. Pinned active, valid claims are injected independently of query recall.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Claim id.' },
        pinned: { type: 'boolean', description: 'true pins; false unpins. Defaults to true.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const id = typeof input['id'] === 'string' ? input['id'] : ''
      if (id === '') return { ok: false, error: 'invalid-arguments' }
      const pinned = typeof input['pinned'] === 'boolean' ? input['pinned'] : true
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const result = service.pin(id, pinned, scopeKey)
      if (!result.ok) return lifecycleFailure(result)
      return { ok: true, changed: result.changed, claim: result.claim }
    },
  }
}

/** `memory_supersede`: replace an old claim with another visible claim. */
export function createMemorySupersedeTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_supersede',
    description: 'Supersede a visible old claim with an existing replacement claim in the same visible scope. The old record is invalidated, not deleted.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Old claim id.' },
        by: { type: 'string', description: 'Replacement claim id.' },
        reason: { type: 'string', description: 'Optional reason.' },
      },
      required: ['id', 'by'],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const id = typeof input['id'] === 'string' ? input['id'] : ''
      const by = typeof input['by'] === 'string' ? input['by'] : ''
      if (id === '' || by === '') return { ok: false, error: 'invalid-arguments' }
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const result = service.supersede(id, by, scopeKey, {
        ...(typeof input['reason'] === 'string' ? { reason: input['reason'] } : {}),
      })
      if (!result.ok) return lifecycleFailure(result)
      return {
        ok: true,
        id,
        by,
        changed: result.changed,
        previousState: result.previousState,
        newState: result.newState,
        claim: result.claim,
      }
    },
  }
}

/** `memory_invalidate`: invalidate one visible claim without a replacement. */
export function createMemoryInvalidateTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_invalidate',
    description: 'Invalidate one visible claim without a replacement. The record is kept and can be listed/restored later.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Claim id.' },
        reason: { type: 'string', description: 'Optional reason.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const id = typeof input['id'] === 'string' ? input['id'] : ''
      if (id === '') return { ok: false, error: 'invalid-arguments' }
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const result = service.invalidate(id, scopeKey, {
        ...(typeof input['reason'] === 'string' ? { reason: input['reason'] } : {}),
      })
      if (!result.ok) return lifecycleFailure(result)
      return {
        ok: true,
        id,
        changed: result.changed,
        previousState: result.previousState,
        newState: result.newState,
        claim: result.claim,
      }
    },
  }
}

/** `memory_adjudicate`: pick a winner among visible conflicting claims. */
export function createMemoryAdjudicateTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_adjudicate',
    description: 'Adjudicate conflicting visible claims: the winner returns to an active state, losers transition to the selected losing state, and an adjudication record is persisted.',
    parameters: {
      type: 'object',
      properties: {
        claimIds: { type: 'array', items: { type: 'string' }, description: 'At least two participating claim ids.' },
        winnerId: { type: 'string', description: 'Claim id that wins.' },
        loserIds: { type: 'array', items: { type: 'string' }, description: 'Optional explicit losers; defaults to all non-winners.' },
        winnerState: { type: 'string', enum: [...CLAIM_STATES] },
        loserState: { type: 'string', enum: [...CLAIM_STATES], description: 'Defaults to invalidated.' },
        reason: { type: 'string' },
      },
      required: ['claimIds', 'winnerId'],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      const claimIds = Array.isArray(input['claimIds'])
        ? input['claimIds'].filter((id): id is string => typeof id === 'string' && id !== '')
        : []
      const winnerId = typeof input['winnerId'] === 'string' ? input['winnerId'] : ''
      if (claimIds.length < 2 || winnerId === '') return { ok: false, error: 'invalid-arguments' }
      const loserIds = Array.isArray(input['loserIds'])
        ? input['loserIds'].filter((id): id is string => typeof id === 'string' && id !== '')
        : null
      const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
      const result = service.adjudicate({
        claimIds,
        winnerId,
        ...(loserIds !== null ? { loserIds } : {}),
        ...(typeof input['winnerState'] === 'string' ? { winnerState: input['winnerState'] } : {}),
        ...(typeof input['loserState'] === 'string' ? { loserState: input['loserState'] } : {}),
        ...(typeof input['reason'] === 'string' ? { reason: input['reason'] } : {}),
      }, scopeKey)
      if (!result.ok) return lifecycleFailure(result)
      return {
        ok: true,
        changed: result.changed,
        adjudication: result.adjudication,
        claims: result.claims.map((claim) => ({ id: claim.id, state: claim.state, supersededBy: claim.supersededBy })),
      }
    },
  }
}

/** `memory_consolidate`: model-merge similar visible claims into derived candidates. */
export function createMemoryConsolidateTool(service: MemoryService, ctx?: DshPluginContext): unknown {
  return {
    name: 'memory_consolidate',
    description: 'Use the memory-role model to merge similar same-kind claims in the current workspace into shorter candidate conclusions. Sources and their states are preserved; derived_from links and support are retained. Returns { ok, consolidated, created, skipped }.',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Maximum number of clusters to consolidate (default 5).' },
      },
      required: [],
      additionalProperties: false,
    },
    output: OUTPUT,
    isConcurrencySafe: () => false,
    execute: async (args: unknown, exec: unknown) => {
      const input = isObject(args) ? args : {}
      try {
        const scopeKey = await resolveHostMemoryScope(ctx, service, exec)
        const sessionId = sessionIdOf(exec)
        const result = await service.consolidate({
          scopeKey,
          ...(sessionId !== '' ? { sessionId } : {}),
          ...(typeof input['limit'] === 'number' ? { limit: input['limit'] } : {}),
        })
        return {
          ok: result.ok,
          consolidated: result.consolidated,
          created: result.created,
          skipped: result.skipped,
          ...(result.error !== undefined ? { error: result.error } : {}),
        }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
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
    createMemoryPinTool(service, ctx),
    createMemorySupersedeTool(service, ctx),
    createMemoryInvalidateTool(service, ctx),
    createMemoryAdjudicateTool(service, ctx),
    createMemoryConsolidateTool(service, ctx),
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
