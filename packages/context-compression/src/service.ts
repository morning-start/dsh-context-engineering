import type { ContextCore, WriterClaim } from '@morning-start/dsh-context-core'
import type {
  CompressionAlgorithm,
  CompressionPorts,
  CompressionRequest,
} from '@morning-start/dsh-context-compression-sdk'
import { BUILTIN_COMPRESSION_ALGORITHMS } from './algorithms.js'
import { CompressionEngine, type CompressOutcome, type CompressOptions } from './engine.js'
import { readCompressionPolicy, type CompressionPolicy } from './policy.js'
import { CompressionAlgorithmRegistry, type AlgorithmSummary } from './registry.js'

export const CONTEXT_COMPRESSION_SERVICE = 'contextCompression'
export const COMPRESSION_OWNER = 'dsh-context-compression'
export const COMPRESSION_VERSION = '0.1.0'

export interface CompressionServiceConfig {
  readonly policy: CompressionPolicy
  readonly algorithmId: string | null
}

export function readCompressionServiceConfig(input: unknown): CompressionServiceConfig {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const policy = readCompressionPolicy(raw['policy'])
  const algorithmId = typeof raw['algorithmId'] === 'string' && raw['algorithmId'] !== '' ? raw['algorithmId'] : null
  return { policy, algorithmId }
}

export interface CompressionService {
  readonly version: string
  readonly registry: CompressionAlgorithmRegistry
  readonly engine: CompressionEngine
  readonly policy: CompressionPolicy
  readonly algorithmId: string | null
  registerAlgorithm(algorithm: CompressionAlgorithm): CompressionAlgorithm
  unregisterAlgorithm(id: string): boolean
  listAlgorithms(): readonly AlgorithmSummary[]
  compressNow(request: CompressionRequest, options?: CompressOptions): Promise<CompressOutcome>
  /** Claim the compression writer slot for a session (or all sessions with '*'). */
  claimWriter(sessionId?: string): { readonly ok: true; readonly claim: WriterClaim } | { readonly ok: false; readonly heldBy: WriterClaim }
  releaseWriter(sessionId?: string): boolean
  status(): {
    readonly version: string
    readonly algorithmId: string | null
    readonly algorithms: readonly AlgorithmSummary[]
    readonly policy: CompressionPolicy
    readonly writers: readonly WriterClaim[]
  }
}

export interface CreateCompressionServiceOptions {
  readonly core: ContextCore
  readonly config?: unknown
  readonly registry?: CompressionAlgorithmRegistry
  readonly now?: () => number
}

export function createCompressionService(options: CreateCompressionServiceOptions): CompressionService {
  const config = readCompressionServiceConfig(options.config)
  const registry = options.registry ?? new CompressionAlgorithmRegistry()
  if (registry.list().length === 0) {
    for (const algorithm of BUILTIN_COMPRESSION_ALGORITHMS) registry.register(algorithm)
  }
  const engine = new CompressionEngine({
    registry,
    policy: config.policy,
    ...(options.now !== undefined ? { now: options.now } : {}),
  })
  const core = options.core

  const service: CompressionService = {
    version: COMPRESSION_VERSION,
    registry,
    engine,
    policy: config.policy,
    algorithmId: config.algorithmId,
    registerAlgorithm: (algorithm) => registry.register(algorithm),
    unregisterAlgorithm: (id) => registry.unregister(id),
    listAlgorithms: () => registry.summaries(),
    compressNow: (request, compressOptions) => engine.compress(request, compressOptions),
    claimWriter: (sessionId) => core.writers.acquire('compression', COMPRESSION_OWNER, sessionId !== undefined ? { sessionId } : {}),
    releaseWriter: (sessionId) => core.writers.release('compression', COMPRESSION_OWNER, sessionId),
    status: () => ({
      version: COMPRESSION_VERSION,
      algorithmId: config.algorithmId,
      algorithms: registry.summaries(),
      policy: config.policy,
      writers: core.writers.snapshot().filter((claim) => claim.kind === 'compression'),
    }),
  }
  return service
}

export type { CompressionPorts }
