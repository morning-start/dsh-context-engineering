import type {
  Claim,
  ClaimAdjudication,
  ClaimState,
} from './index.js'

const STATES: readonly ClaimState[] = Object.freeze([
  'observed',
  'candidate',
  'semantic',
  'invalidated',
  'stale',
  'disputed',
])

/** Allowed state transitions; the same-state case is idempotent. */
export const CLAIM_STATE_TRANSITIONS: Readonly<Record<ClaimState, readonly ClaimState[]>> = Object.freeze({
  observed: Object.freeze(['candidate', 'semantic', 'disputed', 'invalidated', 'stale'] as const),
  candidate: Object.freeze(['observed', 'semantic', 'disputed', 'invalidated', 'stale'] as const),
  semantic: Object.freeze(['disputed', 'invalidated', 'stale'] as const),
  disputed: Object.freeze(['observed', 'semantic', 'invalidated', 'stale'] as const),
  invalidated: Object.freeze(['observed'] as const),
  stale: Object.freeze(['observed', 'invalidated'] as const),
})

const CLOSED_STATES: ReadonlySet<ClaimState> = new Set(['invalidated', 'stale', 'disputed'])

export interface ClaimLifecycleFailure {
  readonly ok: false
  readonly error: {
    readonly code: string
    readonly message: string
  }
}

export interface ClaimStateChangeResult {
  readonly ok: true
  readonly changed: boolean
  readonly previousState: ClaimState
  readonly newState: ClaimState
  readonly claim: Claim
}

export interface ClaimAdjudicationResult {
  readonly ok: true
  readonly changed: boolean
  readonly claims: readonly Claim[]
  readonly adjudication: ClaimAdjudication
}

function fail<T extends ClaimLifecycleFailure>(code: string, message: string): T {
  return { ok: false, error: { code, message } } as T
}

function isState(value: unknown): value is ClaimState {
  return typeof value === 'string' && (STATES as readonly string[]).includes(value)
}

function stateOf(claim: Claim): ClaimState {
  return isState(claim.state) ? claim.state : 'observed'
}

function storeOf(claim: Claim): Record<string, unknown> {
  return claim._store !== null && typeof claim._store === 'object' ? { ...claim._store } : {}
}

function lifecycleOf(store: Record<string, unknown>): Record<string, unknown> {
  const value = store['lifecycle']
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {}
}

function annotate(
  claim: Claim,
  input: {
    readonly action: string
    readonly at: number
    readonly reason?: string | null
    readonly previousState: ClaimState
    readonly extra?: Readonly<Record<string, unknown>>
  },
): Claim {
  const store = storeOf(claim)
  if (typeof input.reason === 'string' && input.reason.trim() !== '') {
    store['stateReason'] = input.reason.trim().slice(0, 500)
  }
  store['lifecycle'] = {
    action: input.action,
    at: input.at,
    ...(typeof input.reason === 'string' && input.reason.trim() !== '' ? { reason: input.reason.trim().slice(0, 500) } : {}),
    previousState: input.previousState,
    ...(input.extra ?? {}),
  }
  return { ...claim, _store: store }
}

function endValidity(claim: Claim, at: number): Claim {
  const previous = claim.validTo
  if (previous !== undefined && previous !== null && Number.isFinite(Number(previous)) && Number(previous) <= at) return claim
  const store = storeOf(claim)
  store['validToAuto'] = true
  return { ...claim, validTo: at, _store: store }
}

function reopenValidity(claim: Claim, previousState: ClaimState, nextState: ClaimState): Claim {
  if (!CLOSED_STATES.has(previousState) || CLOSED_STATES.has(nextState) || claim._store?.['validToAuto'] !== true) return claim
  const { validTo: _dropped, ...rest } = claim
  return {
    ...rest,
    _store: { ...storeOf(rest), validToAuto: false },
  }
}

export function canTransitionClaimState(from: string, to: string): boolean {
  const current = isState(from) ? from : 'observed'
  if (!isState(to)) return false
  if (current === to) return true
  return CLAIM_STATE_TRANSITIONS[current].includes(to)
}

/**
 * Move one claim to `toState`, annotating the lifecycle metadata and keeping
 * automatic validity closure/reopen rules consistent. The input is untouched.
 */
export function transitionClaimState(
  claim: Claim,
  toState: string,
  options: {
    readonly at?: number
    readonly reason?: string | null
    readonly action?: string
    readonly extra?: Readonly<Record<string, unknown>>
  } = {},
): ClaimStateChangeResult | ClaimLifecycleFailure {
  if (claim === null || typeof claim !== 'object') return fail('claim/invalid', 'claim must be an object')
  if (typeof claim.id !== 'string' || claim.id === '') return fail('claim/id', 'claim.id must be a non-empty string')
  if (!isState(toState)) return fail('claim/invalid-state', `state must be one of ${STATES.join('|')}`)
  const previousState = stateOf(claim)
  if (!canTransitionClaimState(previousState, toState)) {
    return fail('claim/invalid-transition', `${previousState} -> ${toState} is not allowed`)
  }
  const at = Number.isFinite(options.at) ? Number(options.at) : Date.now()
  let next = annotate(
    { ...claim, state: toState },
    {
      action: options.action ?? 'transition',
      at,
      reason: options.reason ?? null,
      previousState,
      ...(options.extra !== undefined ? { extra: options.extra } : {}),
    },
  )
  next = CLOSED_STATES.has(toState) ? endValidity(next, at) : reopenValidity(next, previousState, toState)
  return { ok: true, changed: previousState !== toState, previousState, newState: toState, claim: next }
}

/** Supersede `claim` with an already-existing replacement claim id. */
export function supersedeClaim(
  claim: Claim,
  options: {
    readonly by: string
    readonly at?: number
    readonly reason?: string | null
  },
): ClaimStateChangeResult | ClaimLifecycleFailure {
  if (claim === null || typeof claim !== 'object') return fail('claim/invalid', 'claim must be an object')
  if (typeof claim.id !== 'string' || claim.id === '') return fail('claim/id', 'claim.id must be a non-empty string')
  if (typeof options.by !== 'string' || options.by.trim() === '') return fail('claim/supersedes', 'supersede needs the replacement claim id')
  const by = options.by.trim()
  if (by === claim.id) return fail('claim/supersedes', 'a claim cannot supersede itself')
  const store = storeOf(claim)
  const lifecycle = lifecycleOf(store)
  const topLevel = typeof claim.supersededBy === 'string' && claim.supersededBy !== '' ? claim.supersededBy : undefined
  const legacy = typeof store['supersededBy'] === 'string' && store['supersededBy'] !== '' ? store['supersededBy'] : undefined
  const meta = lifecycle['action'] === 'supersede' && typeof lifecycle['supersededBy'] === 'string' && lifecycle['supersededBy'] !== ''
    ? lifecycle['supersededBy']
    : undefined
  const existing = topLevel ?? legacy ?? meta
  if (existing === by) {
    const previousState = stateOf(claim)
    return { ok: true, changed: false, previousState, newState: previousState, claim }
  }
  if (existing !== undefined && existing !== by) return fail('claim/already-superseded', `claim already superseded by ${existing}`)
  const previousState = stateOf(claim)
  if (!canTransitionClaimState(previousState, 'invalidated')) {
    return fail('claim/invalid-transition', `${previousState} -> invalidated is not allowed`)
  }
  const at = Number.isFinite(options.at) ? Number(options.at) : Date.now()
  let next = annotate(
    { ...claim, state: 'invalidated', supersededBy: by },
    {
      action: 'supersede',
      at,
      reason: options.reason ?? null,
      previousState,
      extra: { supersededBy: by },
    },
  )
  const nextStore = storeOf(next)
  nextStore['supersededBy'] = by
  nextStore['supersededAt'] = at
  next = endValidity({ ...next, _store: nextStore }, at)
  return {
    ok: true,
    changed: previousState !== 'invalidated' || topLevel !== by,
    previousState,
    newState: 'invalidated',
    claim: next,
  }
}

/** Invalidate one claim without a replacement. */
export function invalidateClaim(
  claim: Claim,
  options: { readonly at?: number; readonly reason?: string | null } = {},
): ClaimStateChangeResult | ClaimLifecycleFailure {
  if (claim === null || typeof claim !== 'object') return fail('claim/invalid', 'claim must be an object')
  if (!isState(claim.state ?? 'observed')) return fail('claim/invalid-state', 'claim.state is not a known state')
  if (stateOf(claim) === 'invalidated') {
    return { ok: true, changed: false, previousState: 'invalidated', newState: 'invalidated', claim }
  }
  return transitionClaimState(claim, 'invalidated', {
    ...(options.at !== undefined ? { at: options.at } : {}),
    reason: options.reason ?? null,
    action: 'invalidate',
  })
}

/** Adjudicate conflicting claims, producing all updated claims and one record. */
export function adjudicateClaims(input: {
  readonly claims: readonly Claim[]
  readonly winnerId: string
  readonly loserIds?: readonly string[] | null
  readonly winnerState?: string | null
  readonly loserState?: string
  readonly adjudicationId: string
  readonly scopeKey?: string | null
  readonly at?: number
  readonly reason?: string | null
}): ClaimAdjudicationResult | ClaimLifecycleFailure {
  if (!Array.isArray(input.claims) || input.claims.length < 2) return fail('claim/adjudicate', 'adjudication needs at least two claims')
  if (input.claims.some((claim) => claim === null || typeof claim !== 'object' || typeof claim.id !== 'string' || claim.id === '')) {
    return fail('claim/invalid', 'all claims need an id')
  }
  if (typeof input.winnerId !== 'string' || input.winnerId.trim() === '') return fail('claim/adjudicate', 'adjudication needs winnerId')
  if (typeof input.adjudicationId !== 'string' || input.adjudicationId.trim() === '') return fail('claim/adjudicate', 'adjudication needs adjudicationId')
  const byId = new Map(input.claims.map((claim) => [claim.id, claim]))
  if (byId.size !== input.claims.length) return fail('claim/adjudicate', 'adjudication claim ids must be unique')
  const winner = byId.get(input.winnerId)
  if (winner === undefined) return fail('claim/not-found', `winner claim not found: ${input.winnerId}`)
  const winnerState = input.winnerState === null || input.winnerState === undefined
    ? (stateOf(winner) === 'semantic' ? 'semantic' : 'observed')
    : input.winnerState
  const loserState = input.loserState ?? 'invalidated'
  if (!isState(winnerState) || !isState(loserState)) {
    return fail('claim/invalid-state', `winnerState/loserState must be one of ${STATES.join('|')}`)
  }
  const loserIds = input.loserIds === null || input.loserIds === undefined
    ? input.claims.map((claim) => claim.id).filter((id) => id !== input.winnerId)
    : [...new Set(input.loserIds)]
  if (loserIds.length === 0) return fail('claim/adjudicate', 'adjudication needs at least one losing claim')
  if (loserIds.includes(input.winnerId)) return fail('claim/adjudicate', 'winnerId cannot also be a loser')
  for (const id of loserIds) if (!byId.has(id)) return fail('claim/not-found', `loser claim not found: ${id}`)

  const at = Number.isFinite(input.at) ? Number(input.at) : Date.now()
  const updated: Claim[] = []
  const transition = (claim: Claim, target: ClaimState, role: 'winner' | 'loser'): ClaimLifecycleFailure | null => {
    const previousState = stateOf(claim)
    if (!canTransitionClaimState(previousState, target)) {
      return fail('claim/invalid-transition', `${claim.id}: ${previousState} -> ${target} is not allowed`)
    }
    let next = annotate(
      { ...claim, state: target },
      {
        action: 'adjudicate',
        at,
        reason: input.reason ?? null,
        previousState,
        extra: { adjudicationId: input.adjudicationId.trim(), role, winnerId: input.winnerId },
      },
    )
    next = CLOSED_STATES.has(target) ? endValidity(next, at) : reopenValidity(next, previousState, target)
    updated.push(next)
    return null
  }
  const winnerError = transition(winner, winnerState, 'winner')
  if (winnerError !== null) return winnerError
  for (const id of loserIds) {
    const loser = byId.get(id)
    if (loser === undefined) return fail('claim/not-found', `loser claim not found: ${id}`)
    const error = transition(loser, loserState, 'loser')
    if (error !== null) return error
  }
  const reason = typeof input.reason === 'string' && input.reason.trim() !== ''
    ? input.reason.trim().slice(0, 500)
    : undefined
  const adjudication: ClaimAdjudication = {
    id: input.adjudicationId.trim(),
    action: 'adjudicate',
    at,
    createdAt: at,
    scopeKey: input.scopeKey ?? winner.scopeKey ?? null,
    claimIds: [winner.id, ...loserIds],
    winnerId: winner.id,
    winnerState,
    loserIds: [...loserIds],
    loserState,
    ...(reason !== undefined ? { reason } : {}),
  }
  return { ok: true, changed: true, claims: updated, adjudication }
}
