/**
 * Single-writer arbitration. One session may have at most one automatic
 * compression writer and one memory writer. Claims are registration-time
 * (owner + kind + sessionId); the registry refuses a second owner and reports
 * who holds the claim.
 */
export type WriterKind = 'compression' | 'memory'

export const WRITER_KINDS: readonly WriterKind[] = Object.freeze(['compression', 'memory'])

/** Session id used for a host-wide (all sessions) claim. */
export const GLOBAL_WRITER_SESSION = '*'

export interface WriterClaim {
  readonly kind: WriterKind
  readonly owner: string
  readonly sessionId: string
  readonly acquiredAt: number
}

export type AcquireResult =
  | { readonly ok: true; readonly claim: WriterClaim; readonly created: boolean }
  | { readonly ok: false; readonly heldBy: WriterClaim }

export interface WriterLeaseInfo {
  readonly kind: WriterKind
  readonly owner: string
  readonly sessionId: string
}

export interface WriterLease extends WriterLeaseInfo {
  /** End this lease. Idempotent and never touches an owner claim. */
  end(): boolean
}

export type LeaseResult =
  | { readonly ok: true; readonly lease: WriterLease }
  | { readonly ok: false; readonly reason: 'writer-conflict' | 'busy'; readonly heldBy: WriterClaim | WriterLeaseInfo }

export function writerKey(kind: WriterKind, sessionId: string): string {
  return `${kind}:${sessionId}`
}

function isWriterKind(value: unknown): value is WriterKind {
  return typeof value === 'string' && (WRITER_KINDS as readonly string[]).includes(value)
}

export class WriterRegistry {
  private readonly claims = new Map<string, WriterClaim>()
  private readonly leases = new Map<string, WriterLeaseInfo>()

  /**
   * A global (`*`) claim covers every session and conflicts with session claims
   * of another owner; a session claim also conflicts with another owner's
   * global claim. Same-owner slots never conflict.
   */
  private conflictsWith(kind: WriterKind, owner: string, sessionId: string): WriterClaim | undefined {
    let exact: WriterClaim | undefined
    let global: WriterClaim | undefined
    let any: WriterClaim | undefined
    for (const claim of this.claims.values()) {
      if (claim.kind !== kind || claim.owner === owner) continue
      if (claim.sessionId === sessionId) exact = claim
      else if (claim.sessionId === GLOBAL_WRITER_SESSION) global = claim
      else any = any ?? claim
    }
    if (exact !== undefined) return exact
    if (global !== undefined) return global
    if (sessionId === GLOBAL_WRITER_SESSION) return any
    return undefined
  }

  /** Acquire the writer slot. Re-acquiring the same owner is idempotent. */
  acquire(kind: WriterKind, owner: string, options: { sessionId?: string; now?: number } = {}): AcquireResult {
    if (!isWriterKind(kind)) throw new Error(`unknown writer kind: ${String(kind)}`)
    if (typeof owner !== 'string' || owner.trim() === '') throw new Error('writer owner must be a non-empty string')
    const sessionId = options.sessionId ?? GLOBAL_WRITER_SESSION
    const conflict = this.conflictsWith(kind, owner, sessionId)
    if (conflict !== undefined) return { ok: false, heldBy: conflict }
    const key = writerKey(kind, sessionId)
    const existing = this.claims.get(key)
    if (existing !== undefined) return { ok: true, claim: existing, created: false }
    const claim: WriterClaim = Object.freeze({ kind, owner, sessionId, acquiredAt: options.now ?? Date.now() })
    this.claims.set(key, claim)
    return { ok: true, claim, created: true }
  }

  /**
   * Execution-time lease: unlike the owner claim it is not idempotent, so two
   * in-flight operations by the same owner on the same slot cannot overlap. A
   * lease never creates or removes a claim.
   */
  beginLease(kind: WriterKind, owner: string, options: { sessionId?: string } = {}): LeaseResult {
    if (!isWriterKind(kind)) throw new Error(`unknown writer kind: ${String(kind)}`)
    if (typeof owner !== 'string' || owner.trim() === '') throw new Error('writer owner must be a non-empty string')
    const sessionId = options.sessionId ?? GLOBAL_WRITER_SESSION
    const conflict = this.conflictsWith(kind, owner, sessionId)
    if (conflict !== undefined) return { ok: false, reason: 'writer-conflict', heldBy: conflict }
    const key = writerKey(kind, sessionId)
    const active = this.leases.get(key)
    if (active !== undefined) return { ok: false, reason: 'busy', heldBy: active }
    const info: WriterLeaseInfo = Object.freeze({ kind, owner, sessionId })
    this.leases.set(key, info)
    let ended = false
    return {
      ok: true,
      lease: {
        ...info,
        end: (): boolean => {
          if (ended) return false
          ended = true
          if (this.leases.get(key) !== info) return false
          this.leases.delete(key)
          return true
        },
      },
    }
  }

  /** Active execution leases, for health reports. */
  leasesSnapshot(): readonly WriterLeaseInfo[] {
    return [...this.leases.values()]
  }

  /** Release a slot. A different owner cannot release someone else's claim. */
  release(kind: WriterKind, owner: string, sessionId: string = GLOBAL_WRITER_SESSION): boolean {
    const key = writerKey(kind, sessionId)
    const existing = this.claims.get(key)
    if (existing === undefined || existing.owner !== owner) return false
    this.claims.delete(key)
    return true
  }

  /** Who holds the slot; a session slot shadows nothing — a global claim is reported when no session-specific one exists. */
  holder(kind: WriterKind, sessionId: string = GLOBAL_WRITER_SESSION): WriterClaim | undefined {
    return this.claims.get(writerKey(kind, sessionId))
  }

  /** All current claims, for health reports. */
  snapshot(): readonly WriterClaim[] {
    return [...this.claims.values()]
  }

  /** True when an owner holds any claim of the given kind (session-specific or global). */
  hasOwner(kind: WriterKind, owner: string): boolean {
    for (const claim of this.claims.values()) if (claim.kind === kind && claim.owner === owner) return true
    return false
  }

  clear(): void {
    this.claims.clear()
  }
}

export function createWriterRegistry(): WriterRegistry {
  return new WriterRegistry()
}
