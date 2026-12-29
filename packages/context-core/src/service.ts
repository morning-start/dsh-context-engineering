import {
  applyInjections,
  injectionCategoryOf,
  lastUserText,
  mergeInjections,
  type Injection,
  type InjectionContribution,
  type MergeDropReason,
} from './injection.js'
import { WriterRegistry } from './writers.js'
import type { ContextStorePort } from '@morning-start/dsh-context-sdk'
import { InMemoryContextStore } from '@morning-start/dsh-context-store'
import { createContextPipeline, type ContextPipeline } from './context-pipeline.js'
import {
  agentSessionOf,
  errorMessage,
  positiveNumberOr,
  readConfigObject,
  sessionIdOf,
  type PreStepDecision,
  type PreStepPayload,
  type UsageSnapshot,
} from './types.js'

export const CONTEXT_CORE_SERVICE = 'contextCore'
export const CORE_VERSION = '0.1.0'

export const DEFAULT_INJECTION_BUDGET_TOKENS = 4000

export interface CoreConfig {
  readonly injectionBudgetTokens: number
  /** Per-source injection quotas keyed by category (`memory`, `compression`, `tool-output`, ...). */
  readonly injectionQuotas: Readonly<Record<string, number>>
  readonly strategyPackages: readonly string[]
  readonly strategySettingsById: Readonly<Record<string, Readonly<Record<string, unknown>>>>
}

export interface ContextBudgetSnapshot {
  readonly limitTokens: number
  readonly usedTokens: number
  readonly remainingTokens: number
  readonly bySource: Readonly<Record<string, number>>
  readonly byCategory: Readonly<Record<string, number>>
  readonly quotas: Readonly<Record<string, number>>
}

export interface ContextBudgetLedger {
  readonly limitTokens: number
  readonly usedTokens: number
  /** Remaining global tokens, or the remaining tokens for one quota category when it is capped. */
  remainingTokens(category?: string): number
  spend(source: string, tokens: number, category?: string): boolean
  snapshot(): ContextBudgetSnapshot
}

export function createContextBudgetLedger(limitTokens: number, quotasInput?: Readonly<Record<string, number>>): ContextBudgetLedger {
  const limit = Math.max(0, Math.floor(Number.isFinite(limitTokens) ? limitTokens : 0))
  let used = 0
  const bySource: Record<string, number> = {}
  const byCategory: Record<string, number> = {}
  const quotas: Record<string, number> = {}
  if (quotasInput !== undefined && quotasInput !== null && typeof quotasInput === 'object') {
    for (const [category, value] of Object.entries(quotasInput)) {
      if (category === '' || typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue
      quotas[category] = Math.floor(value)
    }
  }
  return {
    limitTokens: limit,
    get usedTokens() {
      return used
    },
    remainingTokens: (category?: string) => {
      const global = Math.max(0, limit - used)
      if (category === undefined) return global
      const quota = quotas[category]
      return quota === undefined ? global : Math.min(global, Math.max(0, quota - (byCategory[category] ?? 0)))
    },
    spend(source: string, tokens: number, category?: string): boolean {
      const amount = Math.max(0, Math.ceil(Number.isFinite(tokens) ? tokens : 0))
      if (used + amount > limit) return false
      if (category !== undefined) {
        const quota = quotas[category]
        if (quota !== undefined && (byCategory[category] ?? 0) + amount > quota) return false
      }
      used += amount
      bySource[source] = (bySource[source] ?? 0) + amount
      if (category !== undefined) byCategory[category] = (byCategory[category] ?? 0) + amount
      return true
    },
    snapshot: () => ({
      limitTokens: limit,
      usedTokens: used,
      remainingTokens: Math.max(0, limit - used),
      bySource: { ...bySource },
      byCategory: { ...byCategory },
      quotas: { ...quotas },
    }),
  }
}

/**
 * The snapshot that matches what actually survived the final merge: only kept
 * injections count, attributed back to the phase that contributed them. The
 * live ledger passed to phases stays advisory (it cannot see later phases).
 */
function injectedBudgetSnapshot(
  injections: readonly Injection[],
  originByInjection: WeakMap<Injection, string>,
  limitTokens: number,
  quotasInput: Readonly<Record<string, number>> | undefined,
): ContextBudgetSnapshot {
  const limit = Math.max(0, Math.floor(Number.isFinite(limitTokens) ? limitTokens : 0))
  const quotas: Record<string, number> = {}
  if (quotasInput !== undefined && quotasInput !== null && typeof quotasInput === 'object') {
    for (const [category, value] of Object.entries(quotasInput)) {
      if (category === '' || typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue
      quotas[category] = Math.floor(value)
    }
  }
  const bySource: Record<string, number> = {}
  const byCategory: Record<string, number> = {}
  let used = 0
  for (const injection of injections) {
    used += injection.tokens
    const source = originByInjection.get(injection) ?? 'unknown'
    bySource[source] = (bySource[source] ?? 0) + injection.tokens
    const category = injectionCategoryOf(injection.message.source.kind)
    byCategory[category] = (byCategory[category] ?? 0) + injection.tokens
  }
  return {
    limitTokens: limit,
    usedTokens: used,
    remainingTokens: Math.max(0, limit - used),
    bySource,
    byCategory,
    quotas,
  }
}

export function readCoreConfig(input: unknown): CoreConfig {
  const raw = readConfigObject(input)
  const rawPackages = raw['strategyPackages']
  const strategyPackages = Array.isArray(rawPackages)
    ? rawPackages.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    : []
  const rawStrategySettings = raw['strategySettingsById']
  const strategySettingsById: Record<string, Readonly<Record<string, unknown>>> = {}
  if (rawStrategySettings !== null && typeof rawStrategySettings === 'object' && !Array.isArray(rawStrategySettings)) {
    for (const [id, value] of Object.entries(rawStrategySettings)) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        strategySettingsById[id] = { ...(value as Record<string, unknown>) }
      }
    }
  }
  const injectionQuotas: Record<string, number> = {}
  const rawQuotas = raw['injectionQuotas']
  if (rawQuotas !== null && typeof rawQuotas === 'object' && !Array.isArray(rawQuotas)) {
    for (const [category, value] of Object.entries(rawQuotas)) {
      if (category === '' || typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue
      injectionQuotas[category] = Math.floor(value)
    }
  }
  return {
    injectionBudgetTokens: Math.floor(positiveNumberOr(raw['injectionBudgetTokens'], DEFAULT_INJECTION_BUDGET_TOKENS)),
    injectionQuotas,
    strategyPackages,
    strategySettingsById,
  }
}

/** What a phase sees. Phases run in ascending `order`; a phase failure never breaks the step. */
export interface PreStepRunContext {
  readonly core: ContextCore
  readonly sessionId: string
  readonly session: unknown
  readonly payload: unknown
  readonly claimed: readonly unknown[] | null
  readonly decisionMessages: readonly unknown[]
  readonly query: string
  readonly usage: UsageSnapshot | null
  readonly budgetTokens: number
  readonly budget?: ContextBudgetLedger
}

export interface PhaseResult {
  readonly injections?: readonly (Injection | InjectionContribution)[]
  readonly [key: string]: unknown
}

export interface PreStepPhase {
  readonly id: string
  readonly order: number
  run(context: PreStepRunContext): PhaseResult | Promise<PhaseResult>
}

export interface PhaseRunError {
  readonly phaseId?: string
  readonly message: string
}

export interface PhaseReport {
  readonly phasesRun: number
  readonly injections: readonly Injection[]
  readonly dropped: readonly { readonly slot: string; readonly reason: MergeDropReason }[]
  readonly errors: readonly PhaseRunError[]
  readonly tokensEstimate: number
  readonly budget: ContextBudgetSnapshot
}

export interface ContextCore {
  readonly version: string
  readonly config: CoreConfig
  readonly writers: WriterRegistry
  readonly context: ContextPipeline
  registerPhase(phase: PreStepPhase): () => void
  listPhases(): readonly PreStepPhase[]
  runPhases(context: Omit<PreStepRunContext, 'core' | 'budgetTokens'> & { readonly budgetTokens?: number }): Promise<PhaseReport>
  /** The unified pipeline: call it with the host decision, get the decision back. */
  applyPreStep(payload: unknown, decision: unknown): Promise<unknown>
  /** Last real usage observed for a session, when a pre-step carried one. */
  lastUsage(sessionId: string): { readonly at: number; readonly usage: UsageSnapshot } | null
  /** Last pre-step budget snapshot observed for a session (M6a observation). */
  lastBudget(sessionId: string): { readonly at: number; readonly budget: ContextBudgetSnapshot } | null
}

export interface CreateContextCoreOptions {
  readonly config?: unknown
  readonly readUsage?: (payload: unknown) => UsageSnapshot | null
  readonly store?: ContextStorePort
  readonly pipeline?: ContextPipeline
  readonly now?: () => number
}

function isDecisionEnter(value: unknown): value is PreStepDecision & { messages: readonly unknown[] } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const candidate = value as PreStepDecision
  return candidate.kind === 'enter' && Array.isArray(candidate.messages)
}

function arrayOrNull(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? value : null
}

export function createContextCore(options: CreateContextCoreOptions = {}): ContextCore {
  const config = readCoreConfig(options.config)
  const writers = new WriterRegistry()
  const context = options.pipeline ?? createContextPipeline({
    store: options.store ?? new InMemoryContextStore(),
    ...(options.now !== undefined ? { now: options.now } : {}),
    strategySettingsById: config.strategySettingsById,
  })
  const phases: { phase: PreStepPhase; sequence: number }[] = []
  const usageBySession = new Map<string, { readonly at: number; readonly usage: UsageSnapshot }>()
  const budgetBySession = new Map<string, { readonly at: number; readonly budget: ContextBudgetSnapshot }>()
  const now = options.now ?? (() => Date.now())
  let sequence = 0

  const listPhases = (): readonly PreStepPhase[] =>
    phases
      .slice()
      .sort((a, b) => a.phase.order - b.phase.order || a.sequence - b.sequence)
      .map((entry) => entry.phase)

  const core: ContextCore = {
    version: CORE_VERSION,
    config,
    writers,
    context,

    registerPhase(phase: PreStepPhase): () => void {
      if (typeof phase?.id !== 'string' || phase.id.trim() === '') throw new Error('phase id must be a non-empty string')
      if (typeof phase.order !== 'number' || !Number.isFinite(phase.order)) throw new Error('phase order must be a finite number')
      if (typeof phase.run !== 'function') throw new Error('phase run must be a function')
      if (phases.some((entry) => entry.phase.id === phase.id)) throw new Error(`duplicate phase id: ${phase.id}`)
      const entry = { phase, sequence: sequence++ }
      phases.push(entry)
      return () => {
        const index = phases.indexOf(entry)
        if (index >= 0) phases.splice(index, 1)
        return undefined
      }
    },

    listPhases,

    async runPhases(context): Promise<PhaseReport> {
      const errors: PhaseRunError[] = []
      const normalized: Injection[] = []
      const originByInjection = new WeakMap<Injection, string>()
      const dropped: { readonly slot: string; readonly reason: MergeDropReason }[] = []
      let phasesRun = 0
      const effectiveBudgetTokens = context.budgetTokens ?? config.injectionBudgetTokens
      const budget = createContextBudgetLedger(effectiveBudgetTokens, config.injectionQuotas)
      for (const phase of listPhases()) {
        phasesRun += 1
        try {
          const result = await phase.run({
            ...context,
            core,
            budgetTokens: effectiveBudgetTokens,
            budget,
          })
          if (result !== null && typeof result === 'object' && Array.isArray(result.injections)) {
            const phaseMerged = mergeInjections(result.injections, { budgetTokens: Number.MAX_SAFE_INTEGER })
            for (const issue of phaseMerged.errors) errors.push({ phaseId: phase.id, message: `${issue.path}: ${issue.message}` })
            for (const entry of phaseMerged.dropped) dropped.push({ slot: entry.slot, reason: entry.reason })
            for (const injection of phaseMerged.injections) {
              normalized.push(injection)
              originByInjection.set(injection, phase.id)
              budget.spend(phase.id, injection.tokens, injectionCategoryOf(injection.message.source.kind))
            }
          }
        } catch (error) {
          errors.push({ phaseId: phase.id, message: errorMessage(error) })
        }
      }
      const merged = mergeInjections(normalized, {
        budgetTokens: effectiveBudgetTokens,
        quotas: config.injectionQuotas,
      })
      for (const issue of merged.errors) errors.push({ message: `${issue.path}: ${issue.message}` })
      for (const entry of merged.dropped) dropped.push({ slot: entry.slot, reason: entry.reason })
      const snapshot = injectedBudgetSnapshot(merged.injections, originByInjection, effectiveBudgetTokens, config.injectionQuotas)
      if (context.sessionId !== '') {
        budgetBySession.set(context.sessionId, { at: now(), budget: snapshot })
        if (budgetBySession.size > 100) {
          const oldest = budgetBySession.keys().next().value
          if (oldest !== undefined) budgetBySession.delete(oldest)
        }
      }
      return {
        phasesRun,
        injections: merged.injections,
        dropped,
        errors,
        tokensEstimate: merged.tokensEstimate,
        budget: snapshot,
      }
    },

    lastUsage(sessionId: string): { readonly at: number; readonly usage: UsageSnapshot } | null {
      if (sessionId === '') return null
      return usageBySession.get(sessionId) ?? null
    },

    lastBudget(sessionId: string): { readonly at: number; readonly budget: ContextBudgetSnapshot } | null {
      if (sessionId === '') return null
      return budgetBySession.get(sessionId) ?? null
    },

    async applyPreStep(payload: unknown, decision: unknown): Promise<unknown> {
      try {
        if (!isDecisionEnter(decision)) return decision
        const sessionId = sessionIdOf(payload)
        if (sessionId === '') return decision
        const claimed = arrayOrNull((payload as PreStepPayload | undefined)?.messages)
        const query = lastUserText(claimed ?? decision.messages)
        let usage: UsageSnapshot | null = null
        try {
          usage = options.readUsage?.(payload) ?? null
        } catch {
          usage = null
        }
        if (usage !== null) {
          usageBySession.set(sessionId, { at: now(), usage })
          if (usageBySession.size > 100) {
            const oldest = usageBySession.keys().next().value
            if (oldest !== undefined) usageBySession.delete(oldest)
          }
        }
        const report = await core.runPhases({
          sessionId,
          session: agentSessionOf(payload) ?? null,
          payload,
          claimed,
          decisionMessages: decision.messages,
          query,
          usage,
          budgetTokens: config.injectionBudgetTokens,
        })
        if (report.injections.length === 0) return decision
        const messages = applyInjections(decision.messages, claimed, report.injections)
        if (messages === decision.messages) return decision
        return { ...decision, messages }
      } catch {
        return decision
      }
    },
  }

  return core
}
