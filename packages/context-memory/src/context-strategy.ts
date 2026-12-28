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
  type ConversationMessage,
  type ExtractedClaimDraft,
  type MemoryPorts,
} from '@morning-start/dsh-context-memory-sdk'
import type { MemoryAlgorithmRegistry } from './registry.js'
import type { MemoryServiceConfig } from './service.js'

export const MEMORY_EXTRACT_STAGE = 'memory-extract'
export const MEMORY_EXTRACT_STRATEGY_ID = 'memory:extract'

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
