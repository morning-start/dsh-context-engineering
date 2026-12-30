import type {
  Claim,
  ClaimFilter,
  ClaimState,
  ClaimStorePort,
} from '@morning-start/dsh-context-memory-sdk'
import { isClaimVisible } from '@morning-start/dsh-context-memory-sdk'

export interface InMemoryClaimStoreOptions {
  readonly now?: () => number
  readonly idFactory?: (sequence: number) => string
  /** Claims loaded from durable storage on start. Initial load never triggers onChange. */
  readonly initialClaims?: readonly Claim[]
  /** Called after every mutation with the full claim list (used to persist). */
  readonly onChange?: (claims: readonly Claim[]) => void
}

/**
 * Process-local claim store. It implements the read port recallers see and the
 * write surface the memory service owns. Persistence is a later migration step
 * (the forge store lands here behind the same methods).
 *
 * `list({ scopeKey })` treats `scopeKey` as visibility: global claims, user
 * scopes for workspaces, and workspace ancestors are returned according to
 * the SDK's `isClaimVisible` rules.
 */
export class InMemoryClaimStore implements ClaimStorePort {
  private readonly claims = new Map<string, Claim>()
  private sequence = 0
  private readonly now: () => number
  private readonly idFactory: (sequence: number) => string
  private readonly onChange: ((claims: readonly Claim[]) => void) | undefined

  constructor(options: InMemoryClaimStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.idFactory = options.idFactory ?? ((sequence) => `claim-${sequence}`)
    this.onChange = options.onChange
    for (const claim of options.initialClaims ?? []) {
      if (typeof claim?.id === 'string' && claim.id !== '') this.claims.set(claim.id, Object.freeze({ ...claim }))
    }
  }

  private notify(): void {
    try {
      this.onChange?.(this.list())
    } catch {
      /* persistence failure must not break memory operations */
    }
  }

  nextId(): string {
    this.sequence += 1
    return this.idFactory(this.sequence)
  }

  size(): number {
    return this.claims.size
  }

  list(filter: ClaimFilter = {}): readonly Claim[] {
    const out: Claim[] = []
    for (const claim of this.claims.values()) {
      if (filter.scopeKey !== undefined && !isClaimVisible(claim, filter.scopeKey)) continue
      if (filter.kinds !== undefined && !filter.kinds.includes(claim.kind)) continue
      if (filter.states !== undefined && !filter.states.includes(claim.state)) continue
      if (filter.pinned !== undefined && (claim.pinned === true) !== filter.pinned) continue
      out.push(claim)
    }
    return out
  }

  get(id: string): Claim | undefined {
    return this.claims.get(id)
  }

  put(claim: Claim): Claim {
    if (typeof claim.id !== 'string' || claim.id.trim() === '') throw new Error('claim id must be a non-empty string')
    if (typeof claim.text !== 'string' || claim.text.trim() === '') throw new Error('claim text must be a non-empty string')
    const stored = Object.freeze({ ...claim, updatedAt: this.now() })
    this.claims.set(claim.id, stored)
    this.notify()
    return stored
  }

  update(id: string, patch: Partial<Omit<Claim, 'id'>>): Claim | undefined {
    const existing = this.claims.get(id)
    if (existing === undefined) return undefined
    const next = Object.freeze({ ...existing, ...patch, id, updatedAt: this.now() })
    this.claims.set(id, next)
    this.notify()
    return next
  }

  mark(id: string, state: ClaimState): Claim | undefined {
    return this.update(id, { state })
  }

  delete(id: string): boolean {
    const removed = this.claims.delete(id)
    if (removed) this.notify()
    return removed
  }

  clear(): void {
    this.claims.clear()
    this.notify()
  }
}

export function createInMemoryClaimStore(options: InMemoryClaimStoreOptions = {}): InMemoryClaimStore {
  return new InMemoryClaimStore(options)
}

export type { ClaimStorePort }
