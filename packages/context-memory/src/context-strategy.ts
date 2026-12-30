/**
 * M4b: memory extraction is produced by a core ContextStrategy. The adapter
 * still owns evidence mirroring, the claim store and reconciliation; the
 * extractor itself now runs inside the core proposal pipeline (validation,
 * commit, trace) like any other strategy.
 */
import {
  defineContextStrategy,
  type ContextItem,
  type ContextProposal,
  type ContextProposalOp,
  type ContextStrategy,
} from '@morning-start/dsh-context-sdk'
import { estimateTokens } from '@morning-start/dsh-context-core'
import {
  runMemoryExtractor,
  runMemoryRecaller,
  type ClaimStorePort,
  type ClaimValidityValidators,
  type ConversationMessage,
  type ExtractedClaimDraft,
  type MemoryPorts,
  type RecallGraph,
  type RecallHit,
} from '@morning-start/dsh-context-memory-sdk'
import { renderClaimLine } from './algorithms.js'
import type { MemoryAlgorithmRegistry } from './registry.js'
import type { MemoryServiceConfig } from './service.js'
import { baseDirFromScope, createValidityStoreView } from './validity.js'

export const MEMORY_EXTRACT_STAGE = 'memory-extract'
export const MEMORY_EXTRACT_STRATEGY_ID = 'memory:extract'
export const MEMORY_RECALL_STAGE = 'memory-recall'
export const MEMORY_RECALL_STRATEGY_ID = 'memory:recall-hits'

export interface MemoryExtractStrategyOptions {
  readonly registry: MemoryAlgorithmRegistry
  readonly config: MemoryServiceConfig
  readonly ports?: MemoryPorts
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function messagesOf(value: unknown): readonly ConversationMessage[] {
  if (!Array.isArray(value)) return []
  const messages: ConversationMessage[] = []
  for (const candidate of value) {
    if (!isObject(candidate)) continue
    const seq = candidate['seq']
    const role = candidate['role']
    const text = candidate['text']
    if (typeof seq !== 'number' || !Number.isInteger(seq) || typeof role !== 'string' || typeof text !== 'string') continue
    messages.push({ seq, role, text })
  }
  return messages
}

function draftOf(value: unknown): ExtractedClaimDraft | undefined {
  if (!isObject(value) || typeof value['text'] !== 'string' || value['text'].trim() === '') return undefined
  return value as unknown as ExtractedClaimDraft
}

export function createMemoryExtractStrategy(options: MemoryExtractStrategyOptions): ContextStrategy {
  const { registry, config } = options
  const selected = registry.selectExtractor(config.extractorId)
  return defineContextStrategy({
    id: MEMORY_EXTRACT_STRATEGY_ID,
    version: 1,
    stage: MEMORY_EXTRACT_STAGE,
    title: 'Memory extraction',
    description: 'Runs the selected memory extractor over the transcript and proposes claim drafts.',
    deterministic: selected?.deterministic ?? false,
    usesModel: selected?.usesModel ?? false,
    order: 100,
    async plan(input): Promise<ContextProposal> {
      const metadata = isObject(input.item.metadata) ? input.item.metadata : {}
      const messages = messagesOf(metadata['messages'])
      const sessionId = typeof metadata['sessionId'] === 'string' ? metadata['sessionId'] : ''
      const scopeKey = typeof metadata['scopeKey'] === 'string' && metadata['scopeKey'] !== ''
        ? metadata['scopeKey']
        : config.defaultScopeKey
      const requestedExtractor = typeof metadata['extractorId'] === 'string' ? metadata['extractorId'] : undefined
      const extractor = registry.selectExtractor(requestedExtractor ?? config.extractorId)
      if (extractor === undefined) throw new Error('memory-failed:no-extractor')
      if (sessionId === '' || messages.length === 0) throw new Error('memory-failed:empty-transcript')
      const settings: Record<string, unknown> = {
        ...(config.extractorSettingsById[extractor.id] ?? {}),
        ...(input.settings ?? {}),
      }
      const outcome = await runMemoryExtractor(
        extractor,
        {
          sessionId,
          scopeKey,
          messages,
          ...(Object.keys(settings).length > 0 ? { settings } : {}),
        },
        options.ports,
      )
      if (!outcome.ok) throw new Error(`memory-failed:${outcome.message}`)
      const ops: ContextProposalOp[] = []
      outcome.result.claims.forEach((draft, index) => {
        const item: ContextItem = {
          id: `memory:draft:${sessionId}:${index}`,
          source: 'memory',
          kind: 'claim-draft',
          content: draft.text,
          tokens: estimateTokens(draft.text),
          priority: 0,
          scope: draft.scopeKey ?? scopeKey,
          recoverable: false,
          derivedFrom: [input.item.id],
          provenance: [extractor.id],
          metadata: {
            draft: { ...draft },
            extractor: { id: extractor.id, version: extractor.version },
          },
        }
        ops.push({ type: 'add', item })
      })
      return { ops }
    },
  })
}

/** Read the claim drafts back out of a committed extraction run. */
export function claimDraftsOf(items: readonly ContextItem[]): readonly ExtractedClaimDraft[] {
  const drafts: ExtractedClaimDraft[] = []
  for (const item of items) {
    if (item.kind !== 'claim-draft') continue
    const metadata = isObject(item.metadata) ? item.metadata : {}
    const draft = draftOf(metadata['draft'])
    if (draft !== undefined) drafts.push(draft)
  }
  return drafts
}

function integerOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback
}

function hitOf(value: unknown): RecallHit | undefined {
  if (!isObject(value)) return undefined
  const claim = value['claim']
  const score = value['score']
  if (!isObject(claim) || typeof claim['text'] !== 'string' || typeof score !== 'number' || !Number.isFinite(score)) return undefined
  return value as unknown as RecallHit
}

export interface MemoryRecallStrategyOptions {
  readonly registry: MemoryAlgorithmRegistry
  readonly config: MemoryServiceConfig
  readonly store: ClaimStorePort
  readonly ports?: MemoryPorts
  readonly validityValidators?: ClaimValidityValidators
}

export function createMemoryRecallStrategy(options: MemoryRecallStrategyOptions): ContextStrategy {
  const { registry, config, store } = options
  const selected = registry.selectRecaller(config.recallerId)
  return defineContextStrategy({
    id: MEMORY_RECALL_STRATEGY_ID,
    version: 1,
    stage: MEMORY_RECALL_STAGE,
    title: 'Memory recall hits',
    description: 'Runs the selected memory recaller for the query and proposes one recall-hit item per hit.',
    deterministic: selected?.deterministic ?? false,
    usesModel: selected?.usesModel ?? false,
    order: 100,
    async plan(input): Promise<ContextProposal> {
      const metadata = isObject(input.item.metadata) ? input.item.metadata : {}
      const query = typeof metadata['query'] === 'string' ? metadata['query'] : input.item.content
      const scopeKey = typeof metadata['scopeKey'] === 'string' && metadata['scopeKey'] !== ''
        ? metadata['scopeKey']
        : config.defaultScopeKey
      const now = typeof metadata['now'] === 'number' && Number.isFinite(metadata['now'])
        ? metadata['now']
        : Date.now()
      const baseDirValue = metadata['baseDir']
      const baseDir = typeof baseDirValue === 'string' || baseDirValue === null
        ? baseDirValue
        : baseDirFromScope(scopeKey)
      const validStore = createValidityStoreView(store, {
        now,
        baseDir,
        ...(options.validityValidators !== undefined ? { validators: options.validityValidators } : {}),
      })
      const requestedRecaller = typeof metadata['recallerId'] === 'string' ? metadata['recallerId'] : undefined
      const recaller = registry.selectRecaller(requestedRecaller ?? config.recallerId)
      if (recaller === undefined) throw new Error('memory-recall-failed:no-recaller')
      if (query.trim() === '') throw new Error('memory-recall-failed:empty-query')
      const settings: Record<string, unknown> = {
        ...(config.recallerSettingsById[recaller.id] ?? {}),
        ...(input.settings ?? {}),
      }
      const graphValue = metadata['graph']
      const graph = isObject(graphValue) ? (graphValue as unknown as RecallGraph) : undefined
      const outcome = await runMemoryRecaller(
        recaller,
        {
          query,
          scopeKey,
          limit: integerOr(metadata['limit'], config.recallLimit),
          budgetTokens: integerOr(metadata['budgetTokens'], config.recallBudgetTokens),
          now,
          baseDir,
          ...(Object.keys(settings).length > 0 ? { settings } : {}),
          ...(graph !== undefined ? { graph } : {}),
        },
        validStore,
        options.ports,
      )
      if (!outcome.ok) throw new Error(`memory-recall-failed:${outcome.message}`)
      const ops: ContextProposalOp[] = []
      outcome.result.hits.forEach((hit, index) => {
        const line = renderClaimLine(hit.claim)
        const item: ContextItem = {
          id: `memory:hit:${index}:${hit.claim.id}`,
          source: 'memory',
          kind: 'recall-hit',
          content: line,
          tokens: estimateTokens(line),
          priority: 0,
          scope: hit.claim.scopeKey,
          recoverable: false,
          derivedFrom: [input.item.id],
          provenance: [recaller.id],
          metadata: { hit: { ...hit }, recaller: { id: recaller.id, version: recaller.version } },
        }
        ops.push({ type: 'add', item })
      })
      return { ops }
    },
  })
}

/** Read recall hits back out of a committed recall run. */
export function recallHitsOf(items: readonly ContextItem[]): readonly RecallHit[] {
  const hits: RecallHit[] = []
  for (const item of items) {
    if (item.kind !== 'recall-hit') continue
    const metadata = isObject(item.metadata) ? item.metadata : {}
    const hit = hitOf(metadata['hit'])
    if (hit !== undefined) hits.push(hit)
  }
  return hits
}
