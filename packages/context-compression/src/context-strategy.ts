/**
 * M4a: the compression digest is produced by a core ContextStrategy. The DSH
 * adapter still owns surface replacement, bookmarks, coverage and net-saving
 * checks; the algorithm itself now runs inside the core proposal pipeline
 * (validation, budget, commit, trace) like any other strategy.
 */
import {
  defineContextStrategy,
  type ContextItem,
  type ContextProposal,
  type ContextStrategy,
} from '@morning-start/dsh-context-sdk'
import { estimateTokens } from '@morning-start/dsh-context-core'
import type {
  CompressionAlgorithm,
  CompressionRequest,
  UsageSnapshot,
} from '@morning-start/dsh-context-compression-sdk'
import type { CompressionEngine } from './engine.js'
import type { CompressionAlgorithmRegistry } from './registry.js'
import type { CompressionServiceConfig } from './service.js'

export const COMPRESSION_CONTEXT_STAGE = 'compression'
export const COMPRESSION_CONTEXT_STRATEGY_ID = 'compression:digest'

export interface CompressionDigestStrategyOptions {
  readonly engine: CompressionEngine
  readonly registry: CompressionAlgorithmRegistry
  readonly config: CompressionServiceConfig
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function messagesOf(value: unknown): CompressionRequest['messages'] {
  if (!Array.isArray(value)) return []
  const messages: { seq: number; role: string; text: string }[] = []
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

function usageOf(value: unknown): UsageSnapshot | undefined {
  if (!isObject(value)) return undefined
  const promptTokens = value['promptTokens']
  const windowTokens = value['windowTokens']
  if (typeof promptTokens !== 'number' || !Number.isFinite(promptTokens)) return undefined
  if (typeof windowTokens !== 'number' || !Number.isFinite(windowTokens)) return undefined
  return { promptTokens, windowTokens }
}

/**
 * The settings one algorithm run uses: per-algorithm override, else the legacy
 * flat settings. The planned range already protects the tail, so an algorithm
 * that declares `keepRecent` folds the whole middle unless explicitly set.
 */
export function compressionAlgorithmSettings(
  config: CompressionServiceConfig,
  algorithm: CompressionAlgorithm,
): Record<string, unknown> {
  const perAlgorithm = config.algorithmSettingsById[algorithm.id]
  const settings: Record<string, unknown> = perAlgorithm !== undefined
    ? { ...perAlgorithm }
    : { ...config.algorithmSettings }
  if (!('keepRecent' in settings) && algorithm.settings?.fields['keepRecent'] !== undefined) settings['keepRecent'] = 0
  return settings
}

export function createCompressionDigestStrategy(options: CompressionDigestStrategyOptions): ContextStrategy {
  const { engine, registry, config } = options
  const selected = registry.select(config.algorithmId)
  return defineContextStrategy({
    id: COMPRESSION_CONTEXT_STRATEGY_ID,
    version: 1,
    stage: COMPRESSION_CONTEXT_STAGE,
    title: 'Compression digest',
    description: 'Runs the selected compression algorithm over the planned transcript and proposes the digest in its place.',
    deterministic: selected?.deterministic ?? true,
    usesModel: selected?.usesModel ?? false,
    order: 100,
    async plan(input): Promise<ContextProposal> {
      const metadata = isObject(input.item.metadata) ? input.item.metadata : {}
      const messages = messagesOf(metadata['messages'])
      const sessionId = typeof metadata['sessionId'] === 'string' ? metadata['sessionId'] : ''
      const algorithm = registry.select(config.algorithmId)
      if (algorithm === undefined) throw new Error('compression-failed:no-algorithm')
      if (sessionId === '' || messages.length === 0) throw new Error('compression-failed:empty-transcript')
      const usage = usageOf(metadata['usage'])
      const outcome = await engine.compress(
        {
          sessionId,
          messages,
          ...(usage !== undefined ? { usage } : {}),
          settings: compressionAlgorithmSettings(config, algorithm),
        },
        { algorithmId: algorithm.id },
      )
      if (!outcome.ok) {
        throw new Error(`compression-failed:${outcome.reason}${outcome.error !== undefined ? `:${outcome.error}` : ''}`)
      }
      const firstSeq = messages[0]?.seq ?? 0
      const lastSeq = messages[messages.length - 1]?.seq ?? 0
      const digestItem: ContextItem = {
        id: `compression:digest:${sessionId}:${firstSeq}-${lastSeq}`,
        source: 'compression',
        kind: 'digest',
        content: outcome.result.digest,
        tokens: estimateTokens(outcome.result.digest),
        priority: input.item.priority,
        scope: input.item.scope,
        recoverable: true,
        derivedFrom: [input.item.id],
        provenance: [outcome.algorithm],
        metadata: {
          sessionId,
          algorithm: outcome.algorithm,
          replacedSeqs: [...outcome.result.replacedSeqs],
          ...(outcome.result.keptSeqs !== undefined ? { keptSeqs: [...outcome.result.keptSeqs] } : {}),
          ...(outcome.result.meta !== undefined ? { compressionMeta: outcome.result.meta } : {}),
        },
      }
      return { ops: [{ type: 'replace', itemId: input.item.id, item: digestItem }] }
    },
  })
}
