import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Claim, ClaimAdjudication } from '@morning-start/dsh-context-memory-sdk'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isClaimRecord(value: unknown): value is Claim {
  return (
    isObject(value) &&
    typeof value['id'] === 'string' &&
    value['id'] !== '' &&
    typeof value['text'] === 'string' &&
    value['text'] !== '' &&
    typeof value['kind'] === 'string' &&
    typeof value['state'] === 'string' &&
    typeof value['scopeKey'] === 'string'
  )
}

function isAdjudicationRecord(value: unknown): value is ClaimAdjudication {
  return (
    isObject(value) &&
    typeof value['id'] === 'string' &&
    value['id'] !== '' &&
    value['action'] === 'adjudicate' &&
    typeof value['winnerId'] === 'string' &&
    Array.isArray(value['claimIds']) &&
    Array.isArray(value['loserIds']) &&
    typeof value['winnerState'] === 'string' &&
    typeof value['loserState'] === 'string'
  )
}

export const CLAIMS_STORE_VERSION = 2

export interface MemoryStoreSnapshot {
  readonly claims: readonly Claim[]
  readonly adjudications: readonly ClaimAdjudication[]
}

function readStoreSnapshot(file: string): MemoryStoreSnapshot {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    const list = Array.isArray(parsed) ? parsed : isObject(parsed) && Array.isArray(parsed['claims']) ? parsed['claims'] : []
    const adjudications = !Array.isArray(parsed) && isObject(parsed) && Array.isArray(parsed['adjudications'])
      ? parsed['adjudications']
      : []
    return {
      claims: list.filter(isClaimRecord).map((claim) => Object.freeze({ ...claim })),
      adjudications: adjudications.filter(isAdjudicationRecord).map((adjudication) => Object.freeze({ ...adjudication })),
    }
  } catch {
    return { claims: [], adjudications: [] }
  }
}

/** Read claims from `<file>`; a missing or malformed file is an empty store, never a throw. */
export function loadClaimsFromFile(file: string): readonly Claim[] {
  return readStoreSnapshot(file).claims
}

/** Read both claims and adjudication records from the current store file. */
export function loadMemoryStoreFromFile(file: string): MemoryStoreSnapshot {
  return readStoreSnapshot(file)
}

/** Write the durable claims + adjudications snapshot atomically. */
export function saveMemoryStoreToFile(
  file: string,
  claims: readonly Claim[],
  adjudications: readonly ClaimAdjudication[],
): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(tmp, `${JSON.stringify({ version: CLAIMS_STORE_VERSION, claims, adjudications }, null, 2)}\n`, 'utf8')
    renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

/** Write claims atomically (tmp + rename). Returns false on any error; memory keeps working in-process. */
export function saveClaimsToFile(file: string, claims: readonly Claim[]): boolean {
  return saveMemoryStoreToFile(file, claims, [])
}
