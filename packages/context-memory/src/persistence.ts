import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Claim } from '@morning-start/dsh-context-memory-sdk'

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

export const CLAIMS_STORE_VERSION = 1

/** Read claims from `<file>`; a missing or malformed file is an empty store, never a throw. */
export function loadClaimsFromFile(file: string): readonly Claim[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    const list = Array.isArray(parsed) ? parsed : isObject(parsed) && Array.isArray(parsed['claims']) ? parsed['claims'] : []
    return list.filter(isClaimRecord).map((claim) => Object.freeze({ ...claim }))
  } catch {
    return []
  }
}

/** Write claims atomically (tmp + rename). Returns false on any error; memory keeps working in-process. */
export function saveClaimsToFile(file: string, claims: readonly Claim[]): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(tmp, `${JSON.stringify({ version: CLAIMS_STORE_VERSION, claims }, null, 2)}\n`, 'utf8')
    renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}
