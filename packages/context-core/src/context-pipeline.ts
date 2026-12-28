import {
  defineContextStrategy,
  runContextStrategy,
  type ContextBudget,
  type ContextItem,
  type ContextProposal,
  type ContextRunReason,
  type ContextRunResult,
  type ContextStorePort,
  type ContextStrategy,
  type ContextTrace,
  type ContextTraceEvent,
  type ContextTraceEventType,
} from '@morning-start/dsh-context-sdk'

export interface ContextRunInput {
  readonly stage: string
  readonly item: ContextItem
  readonly settings?: Readonly<Record<string, unknown>>
  readonly budget?: ContextBudget
}

export interface ContextPipelineOptions {
  readonly store: ContextStorePort
  readonly now?: () => number
  readonly maxTraces?: number
  readonly strategySettingsById?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
}

export interface ContextPipeline {
  registerStrategy(strategy: ContextStrategy): () => void
  listStrategies(stage?: string): readonly ContextStrategy[]
  run(input: ContextRunInput): Promise<ContextRunResult>
  /** Write a non-pipeline context item into the shared Store. */
  put(item: ContextItem): Promise<void>
  retrieve(id: string): Promise<ContextItem | undefined>
  /** Unified Store search by metadata and case-insensitive text. */
  search(query?: ContextSearchQuery): Promise<readonly ContextItem[]>
  traces(options?: { readonly stage?: string; readonly limit?: number }): readonly ContextTrace[]
}

export interface ContextSearchQuery {
  readonly text?: string
  readonly idPrefix?: string
  readonly source?: string
  readonly kind?: string
  readonly scope?: string
  readonly limit?: number
}

interface RegisteredStrategy {
  readonly strategy: ContextStrategy
  readonly sequence: number
}

interface ProposalApplication {
  readonly ok: true
  readonly items: readonly ContextItem[]
}

interface ProposalFailure {
  readonly ok: false
  readonly message: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function tokensOf(items: readonly ContextItem[]): number {
  return items.reduce((total, item) => total + item.tokens, 0)
}

function sameItems(left: readonly ContextItem[], right: readonly ContextItem[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function applyProposal(items: readonly ContextItem[], proposal: ContextProposal): ProposalApplication | ProposalFailure {
  let current = [...items]
  for (const op of proposal.ops) {
    if (op.type === 'add') {
      if (current.some((item) => item.id === op.item.id)) return { ok: false, message: `add: duplicate item id: ${op.item.id}` }
      current = [...current, op.item]
      continue
    }
    if (op.type === 'replace') {
      const index = current.findIndex((item) => item.id === op.itemId)
      if (index < 0) return { ok: false, message: `replace: unknown item id: ${op.itemId}` }
      if (op.item.id !== op.itemId && current.some((item) => item.id === op.item.id)) {
        return { ok: false, message: `replace: duplicate item id: ${op.item.id}` }
      }
      const next = [...current]
      next[index] = op.item
      current = next
      continue
    }
    if (op.type === 'remove') {
      if (!current.some((item) => item.id === op.itemId)) return { ok: false, message: `remove: unknown item id: ${op.itemId}` }
      current = current.filter((item) => item.id !== op.itemId)
      continue
    }
    if (op.type === 'reorder') {
      if (!Array.isArray(op.itemIds) || op.itemIds.length !== current.length) {
        return { ok: false, message: 'reorder: itemIds must name every current item' }
      }
      const byId = new Map(current.map((item) => [item.id, item]))
      if (new Set(op.itemIds).size !== op.itemIds.length || op.itemIds.some((id) => !byId.has(id))) {
        return { ok: false, message: 'reorder: itemIds must be unique current item ids' }
      }
      current = op.itemIds.map((id) => byId.get(id) as ContextItem)
      continue
    }
    if (op.type === 'annotate') {
      const index = current.findIndex((item) => item.id === op.itemId)
      if (index < 0) return { ok: false, message: `annotate: unknown item id: ${op.itemId}` }
      const existing = current[index] as ContextItem
      const next = [...current]
      next[index] = {
        ...existing,
        metadata: { ...(existing.metadata ?? {}), ...op.metadata },
      }
      current = next
      continue
    }
    return { ok: false, message: 'unknown proposal operation' }
  }
  return { ok: true, items: current }
}

export function createContextPipeline(options: ContextPipelineOptions): ContextPipeline {
  const now = options.now ?? (() => Date.now())
  const maxTraces = options.maxTraces !== undefined && Number.isFinite(options.maxTraces) && options.maxTraces > 0
    ? Math.floor(options.maxTraces)
    : 200
  const registered: RegisteredStrategy[] = []
  const strategySettingsById = options.strategySettingsById ?? {}
  const traces: ContextTrace[] = []
  let strategySequence = 0
  let traceSequence = 0

  const sortedFor = (stage?: string): readonly RegisteredStrategy[] =>
    registered
      .filter((entry) => stage === undefined || entry.strategy.stage === stage)
      .slice()
      .sort((left, right) => (left.strategy.order ?? 100) - (right.strategy.order ?? 100) || left.sequence - right.sequence)

  const remember = (trace: ContextTrace): void => {
    traces.push(trace)
    if (traces.length > maxTraces) traces.splice(0, traces.length - maxTraces)
  }

  const pipeline: ContextPipeline = {
    registerStrategy(candidate): () => void {
      const strategy = defineContextStrategy(candidate)
      if (registered.some((entry) => entry.strategy.id === strategy.id)) {
        throw new Error(`duplicate context strategy id: ${strategy.id}`)
      }
      const entry = { strategy, sequence: strategySequence++ }
      registered.push(entry)
      return () => {
        const index = registered.indexOf(entry)
        if (index >= 0) registered.splice(index, 1)
      }
    },

    listStrategies(stage): readonly ContextStrategy[] {
      return sortedFor(stage).map((entry) => entry.strategy)
    },

    async retrieve(id: string): Promise<ContextItem | undefined> {
      if (typeof id !== 'string' || id.trim() === '') return undefined
      try {
        return await options.store.get(id)
      } catch {
        return undefined
      }
    },

    async put(item: ContextItem): Promise<void> {
      await options.store.put(item)
    },

    async search(query: ContextSearchQuery = {}): Promise<readonly ContextItem[]> {
      if (typeof options.store.list !== 'function') return []
      const requestedLimit = query.limit !== undefined && Number.isFinite(query.limit) && query.limit > 0
        ? Math.floor(query.limit)
        : 20
      const text = typeof query.text === 'string' ? query.text.trim().toLowerCase() : ''
      const listed = await options.store.list({
        ...(query.idPrefix !== undefined ? { idPrefix: query.idPrefix } : {}),
        ...(query.source !== undefined ? { source: query.source } : {}),
        ...(query.kind !== undefined ? { kind: query.kind } : {}),
        ...(query.scope !== undefined ? { scope: query.scope } : {}),
        // Text filtering happens after listing; do not ask the store for a
        // truncated page before applying it.
        ...(text === '' ? { limit: requestedLimit } : {}),
      })
      if (text === '') return listed.slice(0, requestedLimit)
      return listed
        .filter((item) => item.content.toLowerCase().includes(text))
        .slice(0, requestedLimit)
    },

    traces(traceOptions = {}): readonly ContextTrace[] {
      const limit = traceOptions.limit !== undefined && Number.isFinite(traceOptions.limit) && traceOptions.limit > 0
        ? Math.floor(traceOptions.limit)
        : undefined
      const selected = traceOptions.stage === undefined
        ? traces
        : traces.filter((trace) => trace.stage === traceOptions.stage)
      const sliced = limit === undefined ? selected : selected.slice(-limit)
      return sliced.map((trace) => ({
        ...trace,
        strategyIds: [...trace.strategyIds],
        events: trace.events.map((event) => ({ ...event })),
      }))
    },

    async run(input): Promise<ContextRunResult> {
      const startedAt = now()
      const stage = input.stage
      const strategies = sortedFor(stage)
      const budget: ContextBudget = input.budget ?? { limitTokens: Number.MAX_SAFE_INTEGER }
      const effectiveLimit = Math.max(0, budget.limitTokens - (budget.reserveTokens ?? 0))
      const initialItems = [input.item]
      let items: readonly ContextItem[] = initialItems
      let lastFailure: ContextRunReason | null = null
      const events: ContextTraceEvent[] = []
      const event = (type: ContextTraceEventType, strategyId?: string, message?: string): ContextTraceEvent => ({
        at: now(),
        type,
        ...(strategyId !== undefined ? { strategyId } : {}),
        ...(message !== undefined ? { message } : {}),
      })

      if (input.item.recoverable) {
        try {
          await options.store.put(input.item)
        } catch (error) {
          events.push(event('fallback', undefined, `store put failed: ${error instanceof Error ? error.message : String(error)}`))
          const trace: ContextTrace = {
            id: `trace-${startedAt}-${++traceSequence}`,
            at: startedAt,
            stage,
            inputTokens: tokensOf(initialItems),
            outputTokens: tokensOf(initialItems),
            budgetTokens: budget.limitTokens,
            decision: 'fallback',
            strategyIds: strategies.map((entry) => entry.strategy.id),
            events,
          }
          remember(trace)
          return { items: initialItems, changed: false, trace, reason: 'store-failed' }
        }
      }

      for (const entry of strategies) {
        const strategy = entry.strategy
        events.push(event('strategy-start', strategy.id))
        if (items.length === 0) {
          lastFailure = 'strategy-failed'
          events.push(event('strategy-error', strategy.id, 'no current item to process'))
          continue
        }
        const outcome = await runContextStrategy(
          strategy,
          {
            stage,
            item: items[0] as ContextItem,
            ...(() => {
              const settings = {
                ...(input.settings ?? {}),
                ...(strategySettingsById[strategy.id] ?? {}),
              }
              return Object.keys(settings).length > 0 ? { settings } : {}
            })(),
            budget,
          },
          { now, store: options.store },
        )
        if (!outcome.ok) {
          lastFailure = outcome.reason === 'strategy-error' ? 'strategy-failed' : 'invalid-proposal'
          events.push(event('strategy-error', strategy.id, outcome.message))
          continue
        }
        const applied = applyProposal(items, outcome.proposal)
        if (!applied.ok) {
          lastFailure = 'invalid-proposal'
          events.push(event('strategy-error', strategy.id, applied.message))
          continue
        }
        const nextTokens = tokensOf(applied.items)
        if (nextTokens > effectiveLimit) {
          lastFailure = 'over-budget'
          events.push(event('budget-reject', strategy.id, `${nextTokens} > ${effectiveLimit}`))
          continue
        }
        events.push(event('strategy-end', strategy.id))
        items = applied.items
      }

      const changed = !sameItems(initialItems, items)
      if (changed) {
        try {
          for (const item of items) {
            if (item !== input.item && (item.recoverable || item.kind === 'pointer')) await options.store.put(item)
          }
        } catch (error) {
          events.push(event('fallback', undefined, `store put failed: ${error instanceof Error ? error.message : String(error)}`))
          items = initialItems
          lastFailure = 'store-failed'
        }
      }

      const finalChanged = !sameItems(initialItems, items)
      const reason: ContextRunReason = strategies.length === 0
        ? 'no-strategy'
        : finalChanged
          ? 'committed'
          : lastFailure ?? 'noop'
      const decision = finalChanged ? 'commit' : lastFailure !== null ? 'fallback' : 'noop'
      if (finalChanged) events.push(event('commit'))
      else if (lastFailure !== null) events.push(event('fallback', undefined, lastFailure))
      const trace: ContextTrace = {
        id: `trace-${startedAt}-${++traceSequence}`,
        at: startedAt,
        stage,
        inputTokens: tokensOf(initialItems),
        outputTokens: tokensOf(items),
        budgetTokens: budget.limitTokens,
        decision,
        strategyIds: strategies.map((entry) => entry.strategy.id),
        events,
      }
      remember(trace)
      return { items, changed: finalChanged, trace, reason }
    },
  }
  return pipeline
}

export function isContextItem(value: unknown): value is ContextItem {
  return isObject(value) && typeof value['id'] === 'string' && typeof value['content'] === 'string'
}
