import {
  defineMemoryExtractor,
  defineMemoryRecaller,
  type MemoryExtractor,
  type MemoryRecaller,
} from '@morning-start/dsh-context-memory-sdk'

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
    return this.extractors.values().next().value as MemoryExtractor | undefined
  }

  selectRecaller(preferred?: string | null): MemoryRecaller | undefined {
    if (typeof preferred === 'string' && preferred !== '') return this.recallers.get(preferred)
    return this.recallers.values().next().value as MemoryRecaller | undefined
  }

  listExtractors(): readonly MemoryExtractor[] {
    return [...this.extractors.values()]
  }

  listRecallers(): readonly MemoryRecaller[] {
    return [...this.recallers.values()]
  }

  summaries(): {
    readonly extractors: readonly { id: string; version: number; title: string; deterministic: boolean; usesModel: boolean }[]
    readonly recallers: readonly { id: string; version: number; title: string; deterministic: boolean; usesModel: boolean }[]
  } {
    const summary = (algorithm: MemoryExtractor | MemoryRecaller) => ({
      id: algorithm.id,
      version: algorithm.version,
      title: algorithm.title,
      deterministic: algorithm.deterministic,
      usesModel: algorithm.usesModel,
    })
    return { extractors: this.listExtractors().map(summary), recallers: this.listRecallers().map(summary) }
  }
}
