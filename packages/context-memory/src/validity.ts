import { existsSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import type {
  Claim,
  ClaimFilter,
  ClaimStorePort,
  ClaimValidityValidators,
} from '@morning-start/dsh-context-memory-sdk'

/** Extract the workspace root from a `w:<path>` scope; other scopes have none. */
export function baseDirFromScope(scopeKey: string | undefined): string | null {
  const raw = String(scopeKey ?? '')
  if (!raw.startsWith('w:')) return null
  const path = raw.slice(2).trim()
  return path === '' ? null : path
}

function validatorSaysValid(result: unknown): boolean {
  if (result === false) return false
  if (result !== null && typeof result === 'object') {
    const record = result as { ok?: unknown; valid?: unknown }
    if (record.ok === false || record.valid === false) return false
  }
  return true
}

/**
 * Temporal validity: a missing/non-numeric bound is unbounded. The boundary
 * itself is valid, matching the legacy forge contract.
 */
export function temporalValidity(
  claim: Pick<Claim, 'validFrom' | 'validTo'>,
  now: number = Date.now(),
): { readonly ok: boolean; readonly reason?: 'not-yet-valid' | 'expired' } {
  const at = Number(now)
  if (!Number.isFinite(at)) return { ok: true }
  const from = claim.validFrom
  if (from !== undefined && from !== null && Number.isFinite(Number(from)) && at < Number(from)) {
    return { ok: false, reason: 'not-yet-valid' }
  }
  const to = claim.validTo
  if (to !== undefined && to !== null && Number.isFinite(Number(to)) && at > Number(to)) {
    return { ok: false, reason: 'expired' }
  }
  return { ok: true }
}

/**
 * Verify `preconditions[].check === "file-exists"` entries. Unknown checks are
 * ignored; an empty path or a missing workspace root is unverifiable and thus
 * allowed. `validity.expect === "missing"` reverses the check direction.
 */
export function fileExistsPreconditionOk(
  claim: Pick<Claim, 'preconditions' | 'validity'>,
  options: { readonly baseDir?: string | null } = {},
): boolean {
  const preconditions = Array.isArray(claim.preconditions) ? claim.preconditions : []
  if (preconditions.length === 0) return true
  const expectRaw = typeof claim.validity?.expect === 'string' ? claim.validity.expect.trim().toLowerCase() : ''
  const validityValue = String(claim.validity?.value ?? '')
  for (const item of preconditions) {
    if (item === null || typeof item !== 'object' || item.check !== 'file-exists') continue
    const value = typeof item.value === 'string' ? item.value.trim() : ''
    if (value === '') continue
    if (typeof options.baseDir !== 'string' || options.baseDir === '') return true
    const absolute = isAbsolute(value) ? value : resolve(options.baseDir, value)
    let exists = false
    try {
      exists = existsSync(absolute)
    } catch {
      exists = false
    }
    const expect = expectRaw === 'missing' || expectRaw === 'exists'
      ? expectRaw
      : (validityValue !== '' && validityValue === value ? 'missing' : 'exists')
    if (expect === 'missing' ? exists : !exists) return false
  }
  return true
}

/**
 * Full mechanical validity check: temporal bounds, file preconditions, and
 * optional `validity.type` validators. A missing/unavailable validator leaves
 * the claim valid rather than guessing it is obsolete.
 */
export function checkClaimValidity(
  claim: Claim,
  options: {
    readonly baseDir?: string | null
    readonly validators?: ClaimValidityValidators | null
    readonly now?: number
  } = {},
): boolean {
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now()
  if (!temporalValidity(claim, now).ok) return false
  if (!fileExistsPreconditionOk(claim, { baseDir: options.baseDir ?? null })) return false
  const validity = claim.validity
  if (validity === undefined || validity === null || typeof validity !== 'object') return true
  const type = typeof validity.type === 'string' ? validity.type : ''
  if (type === '' || type === 'none') return true
  const validator = options.validators !== null && options.validators !== undefined
    ? options.validators[type]
    : undefined
  if (typeof validator === 'function') {
    try {
      return validatorSaysValid(validator(claim, { baseDir: options.baseDir ?? null, now, validity }))
    } catch {
      return true
    }
  }
  if (type !== 'file') return true
  const value = typeof validity.value === 'string' ? validity.value.trim() : ''
  if (value === '') return true
  const preconditions = Array.isArray(claim.preconditions) ? claim.preconditions : []
  if (preconditions.some((item) => item !== null && typeof item === 'object'
    && item.check === 'file-exists' && typeof item.value === 'string' && item.value.trim() === value)) return true
  if (typeof options.baseDir !== 'string' || options.baseDir === '') return true
  const absolute = isAbsolute(value) ? value : resolve(options.baseDir, value)
  let exists = false
  try {
    exists = existsSync(absolute)
  } catch {
    exists = false
  }
  const expect = String(validity.expect ?? 'exists').trim().toLowerCase()
  return expect === 'missing' ? !exists : exists
}

/**
 * A ClaimStorePort view that mechanically filters claims for one recall
 * snapshot. The underlying store and its state remain untouched.
 */
export function createValidityStoreView(
  store: ClaimStorePort,
  options: {
    readonly now?: number
    readonly baseDir?: string | null
    readonly validators?: ClaimValidityValidators | null
  } = {},
): ClaimStorePort {
  const check = (claim: Claim): boolean => checkClaimValidity(claim, options)
  const view: {
    list(filter?: ClaimFilter): readonly Claim[]
    get?(id: string): Claim | undefined
  } = {
    list(filter: ClaimFilter = {}): readonly Claim[] {
      return store.list(filter).filter(check)
    },
  }
  if (typeof store.get === 'function') {
    view.get = (id: string): Claim | undefined => {
      const claim = store.get?.(id)
      return claim !== undefined && check(claim) ? claim : undefined
    }
  }
  return view
}
