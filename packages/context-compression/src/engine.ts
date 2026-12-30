import {
  runCompressionAlgorithm,
  type CompressionAutoTrigger,
  type CompressionPorts,
  type CompressionRequest,
  type CompressionResult,
  type UsageSnapshot,
} from '@morning-start/dsh-context-compression-sdk'
import { evaluateCompressionPolicy, type CompressionPolicy, type PolicyDecision } from './policy.js'
import type { CompressionAutoState } from './auto-state.js'
import type { CompressionAlgorithmRegistry } from './registry.js'

export interface CompressionEngineOptions {
  readonly registry: CompressionAlgorithmRegistry
  readonly policy: CompressionPolicy
  readonly now?: () => number
  readonly ports?: CompressionPorts
}

export interface CompressOptions {
  readonly algorithmId?: string | null
  readonly ports?: CompressionPorts
}

export type CompressFailureReason = 'no-algorithm' | 'algorithm-failed' | 'invalid-result' | 'empty-digest' | 'invalid-replacement'

export type CompressOutcome =
  | { readonly ok: true; readonly algorithm: string; readonly result: CompressionResult }
  | { readonly ok: false; readonly reason: CompressFailureReason; readonly error?: string; readonly algorithm?: string }

export type PlanReason = PolicyDecision['reason'] | 'compressed' | CompressFailureReason

export interface CompressionPlanInput {
  readonly sessionId: string
  readonly messages: CompressionRequest['messages']
  readonly usage: UsageSnapshot | null
  readonly lastCompressedAt?: number | null
  readonly hostCompaction?: boolean
  readonly algorithmId?: string | null
  readonly autoState?: CompressionAutoState | null
  readonly algorithmAutoTrigger?: CompressionAutoTrigger | null
  readonly settings?: CompressionRequest['settings']
}

export type CompressionPlan =
  | { readonly ran: false; readonly reason: PlanReason; readonly algorithm?: string }
  | { readonly ran: true; readonly reason: 'compressed'; readonly algorithm: string; readonly targetTokens: number; readonly result: CompressionResult }

/**
 * Selects an algorithm, runs it, and sanity-checks its answer. It never mutates
 * session history: the host adapter turns a successful result into a surface
 * replacement.
 */
export class CompressionEngine {
  private readonly registry: CompressionAlgorithmRegistry
  private readonly policy: CompressionPolicy
  private readonly now: () => number
  private readonly ports: CompressionPorts | undefined

  constructor(options: CompressionEngineOptions) {
    this.registry = options.registry
    this.policy = options.policy
    this.now = options.now ?? (() => Date.now())
    this.ports = options.ports
  }

  async compress(request: CompressionRequest, options: CompressOptions = {}): Promise<CompressOutcome> {
    const algorithm = this.registry.select(options.algorithmId)
    if (algorithm === undefined) return { ok: false, reason: 'no-algorithm' }
    const outcome = await runCompressionAlgorithm(
      algorithm,
      request,
      options.ports !== undefined ? options.ports : this.ports,
    )
    if (!outcome.ok) {
      return outcome.reason === 'algorithm-error'
        ? { ok: false, reason: 'algorithm-failed', error: outcome.message, algorithm: algorithm.id }
        : { ok: false, reason: 'invalid-result', error: outcome.message, algorithm: algorithm.id }
    }
    if (outcome.result.digest.trim() === '') {
      return { ok: false, reason: 'empty-digest', algorithm: algorithm.id }
    }
    const known = new Set(request.messages.map((message) => message.seq))
    if (outcome.result.replacedSeqs.some((seq) => !known.has(seq))) {
      return { ok: false, reason: 'invalid-replacement', algorithm: algorithm.id }
    }
    return { ok: true, algorithm: algorithm.id, result: outcome.result }
  }

  evaluatePolicy(input: {
    usage: UsageSnapshot | null
    lastCompressedAt?: number | null
    hostCompaction?: boolean
    autoState?: CompressionAutoState | null
    algorithmAutoTrigger?: CompressionAutoTrigger | null
  }): PolicyDecision {
    return evaluateCompressionPolicy({
      usage: input.usage,
      policy: this.policy,
      lastCompressedAt: input.lastCompressedAt ?? null,
      now: this.now(),
      ...(input.hostCompaction !== undefined ? { hostCompaction: input.hostCompaction } : {}),
      ...(input.autoState !== undefined ? { autoState: input.autoState } : {}),
      ...(input.algorithmAutoTrigger !== undefined ? { algorithmAutoTrigger: input.algorithmAutoTrigger } : {}),
    })
  }

  /** Policy check + one compression attempt; the automatic path's decision. */
  async plan(input: CompressionPlanInput, options: Omit<CompressOptions, 'algorithmId'> = {}): Promise<CompressionPlan> {
    const algorithm = this.registry.select(input.algorithmId)
    const decision = this.evaluatePolicy({
      ...input,
      ...(input.algorithmAutoTrigger !== undefined
        ? {}
        : algorithm?.autoTrigger !== undefined ? { algorithmAutoTrigger: algorithm.autoTrigger } : {}),
    })
    if (!decision.compress) return { ran: false, reason: decision.reason }
    if (algorithm === undefined) return { ran: false, reason: 'no-algorithm' }
    const request: CompressionRequest = {
      sessionId: input.sessionId,
      messages: input.messages,
      ...(input.usage !== null ? { usage: input.usage } : {}),
      ...(decision.targetTokens !== null ? { targetTokens: decision.targetTokens } : {}),
      ...(input.settings !== undefined ? { settings: input.settings } : {}),
    }
    const compressOptions: CompressOptions = {
      ...(input.algorithmId !== undefined ? { algorithmId: input.algorithmId } : {}),
      ...(options.ports !== undefined ? { ports: options.ports } : {}),
    }
    const outcome = await this.compress(request, compressOptions)
    if (!outcome.ok) return { ran: false, reason: outcome.reason, algorithm: algorithm.id }
    return { ran: true, reason: 'compressed', algorithm: outcome.algorithm, targetTokens: decision.targetTokens ?? 0, result: outcome.result }
  }
}
