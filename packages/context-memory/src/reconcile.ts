import type {
  Claim,
  ClaimKind,
  ClaimState,
  ClaimSupport,
} from '@morning-start/dsh-context-memory-sdk'

const LIVE_STATES = new Set<ClaimState>(['observed', 'candidate', 'semantic'])
const VALID_OPS = new Set(['add', 'update', 'delete', 'noop'] as const)

type ReconcileOp = 'add' | 'update' | 'delete' | 'noop'
type LinkObject = {
  readonly claimId: string
  readonly type?: string
  readonly at?: number
  readonly similarity?: number
}

export interface ReconcileIncomingClaim extends Claim {
  readonly op?: ReconcileOp
  readonly targetClaimId?: string
}

export interface ReconcileOperation {
  readonly op: ReconcileOp
  readonly claimId: string
  readonly targetId?: string
  readonly reason: string
}

export interface ReconcileSummary {
  readonly add: number
  readonly update: number
  readonly delete: number
  readonly noop: number
}

export interface ReconcileSettings {
  readonly updateSimilarity: number
  readonly relatedSimilarity: number
  readonly maxRelated: number
}

export interface ReconcileResult {
  readonly ok: true
  readonly operations: readonly ReconcileOperation[]
  readonly toWrite: readonly Claim[]
  readonly summary: ReconcileSummary
  readonly skippedNoop: number
  readonly settings: ReconcileSettings
}

function normText(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function tokenSet(text: unknown): Set<string> {
  const value = normText(text)
  const out = new Set<string>()
  for (const match of value.matchAll(/[a-z0-9_]+/g)) {
    if (match[0].length >= 2) out.add(match[0])
  }
  for (const match of value.matchAll(/[\u4e00-\u9fff]+/g)) {
    const run = match[0]
    if (run.length === 1) out.add(run)
    for (let index = 0; index + 1 < run.length; index += 1) out.add(run.slice(index, index + 2))
  }
  return out
}

/** Deterministic token Jaccard: ASCII words plus Chinese 2-grams. */
export function textSimilarity(a: unknown, b: unknown): number {
  const left = tokenSet(a)
  const right = tokenSet(b)
  if (left.size === 0 || right.size === 0) return 0
  let intersection = 0
  for (const token of left) if (right.has(token)) intersection += 1
  const union = left.size + right.size - intersection
  return union === 0 ? 0 : intersection / union
}

function claimTextForMatch(claim: Partial<Claim> | undefined): string {
  return String(claim?.text || claim?.support?.[0]?.quote || '')
}

function supportKey(support: ClaimSupport): string {
  return `${support.episode ?? ''}\u0000${support.seq ?? ''}\u0000${support.quote ?? ''}`
}

function mergeSupport(primary: readonly ClaimSupport[] | undefined, secondary: readonly ClaimSupport[] | undefined): ClaimSupport[] {
  const out: ClaimSupport[] = []
  const seen = new Set<string>()
  for (const support of [...(Array.isArray(primary) ? primary : []), ...(Array.isArray(secondary) ? secondary : [])]) {
    if (support === null || typeof support !== 'object') continue
    const key = supportKey(support)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(support)
  }
  return out
}

function linksOf(claim: Claim): LinkObject[] {
  const raw = claim._store?.links
  if (!Array.isArray(raw)) return []
  const out: LinkObject[] = []
  for (const link of raw) {
    if (typeof link === 'string' && link !== '') out.push({ claimId: link })
    else if (link !== null && typeof link === 'object' && typeof link.claimId === 'string' && link.claimId !== '') out.push(link)
  }
  return out
}

function addLink(claim: Claim, link: LinkObject): Claim {
  const existing = linksOf(claim)
  if (existing.some((candidate) => candidate.type === link.type && candidate.claimId === link.claimId)) return claim
  const store = claim._store !== undefined && typeof claim._store === 'object' ? { ...claim._store } : {}
  return { ...claim, _store: { ...store, links: [...existing, link] } }
}

function withMeta(claim: Claim, patch: Readonly<Record<string, unknown>>): Claim {
  const store = claim._store !== undefined && typeof claim._store === 'object' ? { ...claim._store } : {}
  return { ...claim, _store: { ...store, ...patch } }
}

function endValidity(claim: Claim, at: number): Claim {
  if (Number.isFinite(Number(claim.validTo)) && Number(claim.validTo) <= at) return claim
  const store = claim._store !== undefined && typeof claim._store === 'object' ? { ...claim._store } : {}
  store['validToAuto'] = true
  return { ...claim, validTo: at, _store: store }
}

function cleanIncoming(claim: ReconcileIncomingClaim): Claim {
  const { op: _op, targetClaimId: _target, ...rest } = claim
  return rest
}

function isLive(claim: Claim): boolean {
  return LIVE_STATES.has(claim.state ?? 'observed')
}

export function reconcileClaims(input: {
  readonly incoming?: readonly ReconcileIncomingClaim[]
  readonly existing?: readonly Claim[]
  readonly now?: number
  readonly settings?: Readonly<Record<string, unknown>>
} = {}): ReconcileResult {
  const now = Number.isFinite(Number(input.now)) ? Number(input.now) : Date.now()
  const configured = input.settings ?? {}
  const updateSimilarity = typeof configured['updateSimilarity'] === 'number' && Number.isFinite(configured['updateSimilarity']) && configured['updateSimilarity'] >= 0 && configured['updateSimilarity'] <= 1
    ? configured['updateSimilarity']
    : 0.6
  const relatedSimilarity = typeof configured['relatedSimilarity'] === 'number' && Number.isFinite(configured['relatedSimilarity']) && configured['relatedSimilarity'] >= 0 && configured['relatedSimilarity'] <= 1
    ? configured['relatedSimilarity']
    : 0.25
  const maxRelated = Number.isInteger(configured['maxRelated']) && Number(configured['maxRelated']) >= 0
    ? Number(configured['maxRelated'])
    : 3
  const settings: ReconcileSettings = { updateSimilarity, relatedSimilarity, maxRelated }

  const byId = new Map<string, Claim>()
  for (const claim of Array.isArray(input.existing) ? input.existing : []) {
    if (claim !== null && typeof claim === 'object' && typeof claim.id === 'string' && claim.id !== '') byId.set(claim.id, claim)
  }
  const operations: ReconcileOperation[] = []
  const toWrite = new Map<string, Claim>()
  const write = (claim: Claim): void => {
    if (claim !== null && typeof claim === 'object' && typeof claim.id === 'string' && claim.id !== '') toWrite.set(claim.id, claim)
  }
  const summary = { add: 0, update: 0, delete: 0, noop: 0 }
  let skippedNoop = 0

  const incoming = (Array.isArray(input.incoming) ? input.incoming : [])
    .filter((candidate): candidate is ReconcileIncomingClaim => candidate !== null && typeof candidate === 'object' && typeof candidate.id === 'string' && candidate.id !== '')
  for (const raw of incoming) {
    const opHint = typeof raw.op === 'string' && VALID_OPS.has(raw.op) ? raw.op : null
    const targetHint = typeof raw.targetClaimId === 'string' && raw.targetClaimId !== '' ? raw.targetClaimId : null
    const candidate = cleanIncoming(raw)
    const scope = normText(candidate.scopeKey)
    const pool = [...byId.values()].filter((claim) => claim !== null && typeof claim === 'object' && isLive(claim) && normText(claim.scopeKey) === scope)
    const matches = pool
      .filter((claim) => claim.id !== candidate.id)
      .map((claim) => ({ claim, similarity: textSimilarity(claimTextForMatch(claim), claimTextForMatch(candidate)), sameKind: claim.kind === candidate.kind }))
      .sort((a, b) => b.similarity - a.similarity)
    const exact = matches.find((match) => match.sameKind && match.similarity >= 0.999) ?? null
    const bestSameKind = matches.find((match) => match.sameKind) ?? null

    if (opHint === 'delete') {
      const target = targetHint ? byId.get(targetHint) : null
      if (target === null || target === undefined || !isLive(target) || normText(target.scopeKey) !== scope) {
        operations.push({ op: 'noop', claimId: candidate.id, reason: 'delete-target-missing' })
        summary.noop += 1
        skippedNoop += 1
        continue
      }
      const ended = endValidity({ ...target, state: 'invalidated' }, now)
      byId.set(target.id, ended)
      write(ended)
      operations.push({ op: 'delete', claimId: candidate.id, targetId: target.id, reason: 'reconciled:delete' })
      summary.delete += 1
      continue
    }

    let targetMatch: { claim: Claim; similarity: number; sameKind: boolean } | null = null
    if (targetHint) {
      const target = byId.get(targetHint)
      if (target !== undefined && isLive(target) && normText(target.scopeKey) === scope) {
        targetMatch = { claim: target, similarity: textSimilarity(claimTextForMatch(target), claimTextForMatch(candidate)), sameKind: target.kind === candidate.kind }
      }
    }
    if (targetMatch === null && opHint === 'update') {
      targetMatch = exact ?? (bestSameKind !== null && bestSameKind.similarity >= updateSimilarity ? bestSameKind : null)
    }

    if (opHint === 'noop' || (opHint !== 'update' && exact !== null && normText(claimTextForMatch(exact.claim)) === normText(claimTextForMatch(candidate)))) {
      const target = targetMatch?.claim ?? exact?.claim ?? (targetHint ? byId.get(targetHint) : undefined)
      if (target === undefined || !isLive(target)) {
        operations.push({ op: 'noop', claimId: candidate.id, reason: 'noop-without-target' })
        summary.noop += 1
        skippedNoop += 1
        continue
      }
      const mergedSupport = mergeSupport(target.support, candidate.support)
      const changed = mergedSupport.length !== (Array.isArray(target.support) ? target.support.length : 0)
        || JSON.stringify(mergedSupport) !== JSON.stringify(target.support)
      if (changed) {
        const updated: Claim = { ...target, support: mergedSupport }
        byId.set(target.id, updated)
        write(updated)
      } else {
        skippedNoop += 1
      }
      operations.push({ op: 'noop', claimId: candidate.id, targetId: target.id, reason: 'exact-match' })
      summary.noop += 1
      continue
    }

    if (targetMatch === null && opHint !== 'add' && bestSameKind !== null && bestSameKind.similarity >= updateSimilarity) {
      targetMatch = bestSameKind
    }

    if (targetMatch !== null) {
      const old = targetMatch.claim
      if (old.id === candidate.id) {
        const updated = withMeta({ ...old, ...candidate, state: 'observed' }, {
          reconcile: { op: 'update', targetClaimId: old.id, at: now, similarity: Math.round(targetMatch.similarity * 1000) / 1000, mode: 'in-place' },
        })
        byId.set(old.id, updated)
        write(updated)
        operations.push({ op: 'update', claimId: updated.id, targetId: old.id, reason: 'reconciled:in-place' })
        summary.update += 1
        continue
      }
      const ended = endValidity({ ...old, state: 'invalidated', supersededBy: candidate.id }, now)
      byId.set(old.id, ended)
      write(ended)
      let next: Claim = {
        ...candidate,
        state: candidate.state ?? 'observed',
        support: mergeSupport(candidate.support, old.support),
        ...(candidate.importance === undefined && old.importance !== undefined ? { importance: old.importance } : {}),
      }
      next = withMeta(next, {
        reconcile: { op: 'update', targetClaimId: old.id, at: now, similarity: Math.round(targetMatch.similarity * 1000) / 1000 },
      })
      next = addLink(next, { type: 'supersedes', claimId: old.id, at: now })
      byId.set(next.id, next)
      write(next)
      operations.push({ op: 'update', claimId: next.id, targetId: old.id, reason: 'reconciled:update' })
      summary.update += 1
      continue
    }

    let next: Claim = { ...candidate, state: candidate.state ?? 'observed' }
    const related = matches
      .filter((match) => match.similarity >= relatedSimilarity && match.claim.id !== next.id)
      .slice(0, maxRelated)
    for (const relation of related) {
      next = addLink(next, { type: 'related', claimId: relation.claim.id, at: now, similarity: Math.round(relation.similarity * 1000) / 1000 })
    }
    if (opHint !== null) next = withMeta(next, { reconcile: { op: 'add', at: now } })
    byId.set(next.id, next)
    write(next)
    operations.push({ op: 'add', claimId: next.id, reason: 'new' })
    summary.add += 1
  }

  return {
    ok: true,
    operations,
    toWrite: [...toWrite.values()],
    summary,
    skippedNoop,
    settings,
  }
}

export type { ClaimKind, ClaimState }
