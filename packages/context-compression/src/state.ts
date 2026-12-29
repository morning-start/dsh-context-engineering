import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CompressionStatePort } from '@morning-start/dsh-context-compression-sdk'

export interface CompressionStateStore extends CompressionStatePort {}

interface StateFile {
  version: 1
  sessions: Record<string, Record<string, unknown>>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cloneValue(value: unknown): unknown {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value)) as unknown
}

export function defaultCompressionStatePath(): string {
  const home = typeof process.env['DSH_HOME'] === 'string' && process.env['DSH_HOME'].trim() !== ''
    ? process.env['DSH_HOME']
    : join(homedir(), '.dsh')
  return join(home, 'context-engineering', 'compression', 'state.json')
}

/** In-memory state used by tests and custom hosts. */
export class InMemoryCompressionStateStore implements CompressionStateStore {
  private readonly sessions = new Map<string, Map<string, unknown>>()

  load(sessionId: string, key: string): unknown {
    const value = this.sessions.get(sessionId)?.get(key)
    return value === undefined ? undefined : cloneValue(value)
  }

  save(sessionId: string, key: string, value: unknown): void {
    if (sessionId === '' || key === '') return
    let session = this.sessions.get(sessionId)
    if (session === undefined) {
      session = new Map<string, unknown>()
      this.sessions.set(sessionId, session)
    }
    const cloned = cloneValue(value)
    if (cloned === undefined) session.delete(key)
    else session.set(key, cloned)
  }
}

/** Persistent per-session algorithm state: `<DSH_HOME>/context-engineering/compression/state.json`. */
export class FileCompressionStateStore implements CompressionStateStore {
  readonly path: string

  constructor(path: string = defaultCompressionStatePath()) {
    this.path = path
  }

  load(sessionId: string, key: string): unknown {
    const value = this.read().sessions[sessionId]?.[key]
    return value === undefined ? undefined : cloneValue(value)
  }

  save(sessionId: string, key: string, value: unknown): void {
    if (sessionId === '' || key === '') return
    try {
      const data = this.read()
      const rows = data.sessions[sessionId] ?? {}
      const cloned = cloneValue(value)
      if (cloned === undefined) delete rows[key]
      else rows[key] = cloned
      data.sessions[sessionId] = rows
      mkdirSync(dirname(this.path), { recursive: true })
      const tmp = `${this.path}.tmp-${process.pid}-${Date.now()}`
      writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
      renameSync(tmp, this.path)
    } catch {
      /* state persistence must never break compression */
    }
  }

  private read(): StateFile {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.path, 'utf8'))
      if (!isObject(parsed) || !isObject(parsed['sessions'])) return { version: 1, sessions: {} }
      const sessions: Record<string, Record<string, unknown>> = {}
      for (const [sessionId, rows] of Object.entries(parsed['sessions'])) {
        if (!isObject(rows)) continue
        const out: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(rows)) out[key] = value
        sessions[sessionId] = out
      }
      return { version: 1, sessions }
    } catch {
      return { version: 1, sessions: {} }
    }
  }
}
