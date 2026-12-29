import {
  defineMemoryExtractor,
  defineMemoryRecaller,
  type AlgorithmLifecycle,
  type MemoryExtractor,
  type MemoryRecaller,
  type SettingsSchema,
} from '@morning-start/dsh-context-memory-sdk'

function stageOf(algorithm: MemoryExtractor | MemoryRecaller): AlgorithmLifecycle['stage'] {
  const stage = algorithm.lifecycle?.stage
  return stage ?? 'stable'
}

/**
 * Default preference: the recommended algorithm marked `lifecycle.default`,
 * then any recommended, stable, experimental, and any selectable algorithm.
 */
function pickDefault(map: ReadonlyMap<string, MemoryExtractor | MemoryRecaller>): MemoryExtractor | MemoryRecaller | undefined {
  const list = [...map.values()]
  return list.find((algorithm) => stageOf(algorithm) === 'recommended' && algorithm.lifecycle?.default === true)
    ?? list.find((algorithm) => stageOf(algorithm) === 'recommended')
    ?? list.find((algorithm) => stageOf(algorithm) === 'stable')
    ?? list.find((algorithm) => stageOf(algorithm) === 'experimental')
    ?? list.find((algorithm) => stageOf(algorithm) !== 'deprecated' && stageOf(algorithm) !== 'retired')
    ?? list[0]
}

/** Per-kind registries: ids are unique within extractors and within recallers. */
export class MemoryAlgorithmRegistry {
  private readonly extractors = new Map<string, MemoryExtractor>()
  private readonly recallers = new Map<string, MemoryRecaller>()

  registerExtractor(candidate: MemoryExtractor): MemoryExtractor {
    const extractor = defineMemoryExtractor(candidate)
    if (this.extractors.has(extractor.id)) throw new Error(`memory extractor already registered: ${extractor.id}`)
    this.extractors.set(extractor.id, extractor)
    return extractor
  }

  registerRecaller(candidate: MemoryRecaller): MemoryRecaller {
    const recaller = defineMemoryRecaller(candidate)
    if (this.recallers.has(recaller.id)) throw new Error(`memory recaller already registered: ${recaller.id}`)
    this.recallers.set(recaller.id, recaller)
    return recaller
  }

  getExtractor(id: string): MemoryExtractor | undefined {
    return this.extractors.get(id)
  }

  getRecaller(id: string): MemoryRecaller | undefined {
    return this.recallers.get(id)
  }

  selectExtractor(preferred?: string | null): MemoryExtractor | undefined {
    if (typeof preferred === 'string' && preferred !== '') return this.extractors.get(preferred)
    return pickDefault(this.extractors) as MemoryExtractor | undefined
  }

  selectRecaller(preferred?: string | null): MemoryRecaller | undefined {
    if (typeof preferred === 'string' && preferred !== '') return this.recallers.get(preferred)
    return pickDefault(this.recallers) as MemoryRecaller | undefined
  }

  listExtractors(): readonly MemoryExtractor[] {
    return [...this.extractors.values()]
  }

  listRecallers(): readonly MemoryRecaller[] {
    return [...this.recallers.values()]
  }

  summaries(): {
    readonly extractors: readonly { id: string; version: number; title: string; description: string; lifecycle?: AlgorithmLifecycle; settings?: SettingsSchema; deterministic: boolean; usesModel: boolean }[]
    readonly recallers: readonly { id: string; version: number; title: string; description: string; lifecycle?: AlgorithmLifecycle; settings?: SettingsSchema; deterministic: boolean; usesModel: boolean }[]
  } {
    const summary = (algorithm: MemoryExtractor | MemoryRecaller) => ({
      id: algorithm.id,
      version: algorithm.version,
      title: algorithm.title,
      description: typeof algorithm.description === 'string' ? algorithm.description : '',
      ...(algorithm.lifecycle !== undefined ? { lifecycle: algorithm.lifecycle } : {}),
      ...(algorithm.settings !== undefined ? { settings: algorithm.settings } : {}),
      deterministic: algorithm.deterministic,
      usesModel: algorithm.usesModel,
    })
    return { extractors: this.listExtractors().map(summary), recallers: this.listRecallers().map(summary) }
  }
}
