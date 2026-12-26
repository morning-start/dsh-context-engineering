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
  | { readonly ok: true; readonly claim: WriterClaim }
  | { readonly ok: false; readonly heldBy: WriterClaim }

export function writerKey(kind: WriterKind, sessionId: string): string {
  return `${kind}:${sessionId}`
}

function isWriterKind(value: unknown): value is WriterKind {
  return typeof value === 'string' && (WRITER_KINDS as readonly string[]).includes(value)
}

export class WriterRegistry {
  private readonly claims = new Map<string, WriterClaim>()

  /** Acquire the writer slot. Re-acquiring the same owner is idempotent. */
  acquire(kind: WriterKind, owner: string, options: { sessionId?: string; now?: number } = {}): AcquireResult {
    if (!isWriterKind(kind)) throw new Error(`unknown writer kind: ${String(kind)}`)
    if (typeof owner !== 'string' || owner.trim() === '') throw new Error('writer owner must be a non-empty string')
    const sessionId = options.sessionId ?? GLOBAL_WRITER_SESSION
    const key = writerKey(kind, sessionId)
    const existing = this.claims.get(key)
    if (existing !== undefined && existing.owner !== owner) return { ok: false, heldBy: existing }
    if (existing !== undefined) return { ok: true, claim: existing }
    const claim: WriterClaim = Object.freeze({ kind, owner, sessionId, acquiredAt: options.now ?? Date.now() })
    this.claims.set(key, claim)
    return { ok: true, claim }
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
