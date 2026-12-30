import {
  defineCompressionAlgorithm,
  ContractError,
  validateCompressionAlgorithm,
  type AlgorithmLifecycle,
  type CompressionAlgorithm,
  type CompressionAutoTrigger,
  type SettingsSchema,
} from '@morning-start/dsh-context-compression-sdk'

export interface AlgorithmSummary {
  readonly id: string
  readonly version: number
  readonly title: string
  readonly description: string
  readonly lifecycle?: AlgorithmLifecycle
  readonly autoTrigger?: CompressionAutoTrigger
  readonly settings?: SettingsSchema
  readonly deterministic: boolean
  readonly usesModel: boolean
}

function stageOf(algorithm: CompressionAlgorithm): AlgorithmLifecycle['stage'] {
  const stage = algorithm.lifecycle?.stage
  return stage ?? 'stable'
}

/**
 * Default preference: the recommended algorithm marked `lifecycle.default`,
 * then any recommended, stable, experimental, and any selectable algorithm.
 * An explicitly preferred id always wins, even when it is deprecated.
 */
function pickDefault(algorithms: readonly CompressionAlgorithm[]): CompressionAlgorithm | undefined {
  return algorithms.find((algorithm) => stageOf(algorithm) === 'recommended' && algorithm.lifecycle?.default === true)
    ?? algorithms.find((algorithm) => stageOf(algorithm) === 'recommended')
    ?? algorithms.find((algorithm) => stageOf(algorithm) === 'stable')
    ?? algorithms.find((algorithm) => stageOf(algorithm) === 'experimental')
    ?? algorithms.find((algorithm) => stageOf(algorithm) !== 'deprecated' && stageOf(algorithm) !== 'retired')
    ?? algorithms[0]
}

/**
 * One registry per service. Ids are unique; registering a different version of
 * an existing id requires unregistering it first, so selection never flips
 * silently.
 */
export class CompressionAlgorithmRegistry {
  private readonly algorithms = new Map<string, CompressionAlgorithm>()

  /** Validate and register. Throws ContractError when the descriptor is invalid or the id is taken. */
  register(candidate: CompressionAlgorithm): CompressionAlgorithm {
    const check = validateCompressionAlgorithm(candidate)
    if (!check.ok) {
      const first = check.errors[0]
      throw new ContractError(first?.code ?? 'compression/invalid', `compression algorithm invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
    }
    const algorithm = defineCompressionAlgorithm(candidate)
    if (this.algorithms.has(algorithm.id)) throw new ContractError('compression/duplicate-id', `compression algorithm already registered: ${algorithm.id}`, 'id')
    this.algorithms.set(algorithm.id, algorithm)
    return algorithm
  }

  unregister(id: string): boolean {
    return this.algorithms.delete(id)
  }

  has(id: string): boolean {
    return this.algorithms.has(id)
  }

  get(id: string): CompressionAlgorithm | undefined {
    return this.algorithms.get(id)
  }

  list(): readonly CompressionAlgorithm[] {
    return [...this.algorithms.values()]
  }

  /** Preferred id when registered, else the lifecycle default. */
  select(preferred?: string | null): CompressionAlgorithm | undefined {
    const picked = typeof preferred === 'string' && preferred !== '' ? this.algorithms.get(preferred) : undefined
    if (picked !== undefined) return picked
    return pickDefault(this.list())
  }

  summaries(): readonly AlgorithmSummary[] {
    return this.list().map((algorithm) => ({
      id: algorithm.id,
      version: algorithm.version,
      title: algorithm.title,
      description: typeof algorithm.description === 'string' ? algorithm.description : '',
      ...(algorithm.lifecycle !== undefined ? { lifecycle: algorithm.lifecycle } : {}),
      ...(algorithm.autoTrigger !== undefined ? { autoTrigger: algorithm.autoTrigger } : {}),
      ...(algorithm.settings !== undefined ? { settings: algorithm.settings } : {}),
      deterministic: algorithm.deterministic,
      usesModel: algorithm.usesModel,
    }))
  }
}
