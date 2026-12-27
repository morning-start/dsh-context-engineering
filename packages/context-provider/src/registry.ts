import {
  ContractError,
  defineProviderPack,
  type ProviderPack,
  type ProviderDirectSpec,
  type ProviderScope,
} from '@morning-start/dsh-context-provider-sdk'

export interface ProviderSummary {
  readonly id: string
  readonly title: string
  readonly scope: ProviderScope
  readonly hasMcp: boolean
  readonly skillCount: number
  readonly direct?: ProviderDirectSpec
}

export class ProviderRegistry {
  private readonly packs = new Map<string, ProviderPack>()

  /** Validate and register. Throws ContractError on invalid manifests or duplicate ids. */
  register(candidate: ProviderPack): ProviderPack {
    const pack = defineProviderPack(candidate)
    if (this.packs.has(pack.manifest.id)) throw new ContractError('provider/duplicate-id', `provider already registered: ${pack.manifest.id}`, 'manifest.id')
    this.packs.set(pack.manifest.id, pack)
    return pack
  }

  unregister(id: string): boolean {
    return this.packs.delete(id)
  }

  get(id: string): ProviderPack | undefined {
    return this.packs.get(id)
  }

  has(id: string): boolean {
    return this.packs.has(id)
  }

  list(): readonly ProviderPack[] {
    return [...this.packs.values()]
  }

  listByScope(scope: ProviderScope): readonly ProviderPack[] {
    return this.list().filter((pack) => pack.manifest.scope === scope)
  }

  summaries(): readonly ProviderSummary[] {
    return this.list().map((pack) => ({
      id: pack.manifest.id,
      title: pack.manifest.title,
      scope: pack.manifest.scope,
      hasMcp: pack.manifest.mcp !== undefined,
      skillCount: pack.manifest.skills?.length ?? 0,
      ...(pack.manifest.direct !== undefined ? { direct: pack.manifest.direct } : {}),
    }))
  }
}
