import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export interface CompressionBookmarkRecord {
  readonly seq: number
  readonly role: string
  readonly text: string
  readonly bookmark: string
  readonly capturedAt: number
}

export interface CompressionBookmarkStore {
  save(sessionId: string, records: readonly CompressionBookmarkRecord[]): boolean
  restore(sessionId: string, seq: number): CompressionBookmarkRecord | null
  list(sessionId: string): readonly CompressionBookmarkRecord[]
}

/** Stable shared-Store id for a compression bookmark's original text. */
export function compressionBookmarkContextId(sessionId: string, seq: number): string {
  return `compression:bookmark:${sessionId}:${seq}`
}

interface BookmarkFile {
  version: 1
  sessions: Record<string, Record<string, CompressionBookmarkRecord>>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeRecord(value: unknown): CompressionBookmarkRecord | null {
  if (!isObject(value)) return null
  const seq = value['seq']
  const role = value['role']
  const text = value['text']
  const bookmark = value['bookmark']
  const capturedAt = value['capturedAt']
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) return null
  if (typeof role !== 'string' || role === '') return null
  if (typeof text !== 'string') return null
  if (typeof bookmark !== 'string' || bookmark === '') return null
  if (typeof capturedAt !== 'number' || !Number.isFinite(capturedAt)) return null
  return { seq, role, text, bookmark, capturedAt }
}

function emptyFile(): BookmarkFile {
  return { version: 1, sessions: {} }
}

export function defaultCompressionBookmarkPath(): string {
  const home = typeof process.env['DSH_HOME'] === 'string' && process.env['DSH_HOME'].trim() !== ''
    ? process.env['DSH_HOME']
    : join(homedir(), '.dsh')
  return join(home, 'context-engineering', 'compression', 'bookmarks.json')
}

/** In-memory implementation used by unit tests and custom hosts. */
export class InMemoryCompressionBookmarkStore implements CompressionBookmarkStore {
  private readonly sessions = new Map<string, Map<number, CompressionBookmarkRecord>>()

  save(sessionId: string, records: readonly CompressionBookmarkRecord[]): boolean {
    if (sessionId === '') return false
    let session = this.sessions.get(sessionId)
    if (session === undefined) {
      session = new Map<number, CompressionBookmarkRecord>()
      this.sessions.set(sessionId, session)
    }
    for (const record of records) {
      const normalized = normalizeRecord(record)
      if (normalized !== null) session.set(normalized.seq, normalized)
    }
    return true
  }

  restore(sessionId: string, seq: number): CompressionBookmarkRecord | null {
    const record = this.sessions.get(sessionId)?.get(seq)
    return record === undefined ? null : { ...record }
  }

  list(sessionId: string): readonly CompressionBookmarkRecord[] {
    const session = this.sessions.get(sessionId)
    if (session === undefined) return []
    return [...session.values()].map((record) => ({ ...record })).sort((a, b) => a.seq - b.seq)
  }
}

/** Persistent store: `<DSH_HOME>/context-engineering/compression/bookmarks.json`. */
export class FileCompressionBookmarkStore implements CompressionBookmarkStore {
  readonly path: string

  constructor(path: string = defaultCompressionBookmarkPath()) {
    this.path = path
  }

  save(sessionId: string, records: readonly CompressionBookmarkRecord[]): boolean {
    if (sessionId === '') return false
    const normalized = records.map(normalizeRecord).filter((record): record is CompressionBookmarkRecord => record !== null)
    if (normalized.length === 0) return true
    try {
      const data = this.read()
      const rows = data.sessions[sessionId] ?? {}
      for (const record of normalized) rows[String(record.seq)] = record
      data.sessions[sessionId] = rows
      mkdirSync(dirname(this.path), { recursive: true })
      const tmp = `${this.path}.tmp-${process.pid}-${Date.now()}`
      writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
      renameSync(tmp, this.path)
      return true
    } catch {
      return false
    }
  }

  restore(sessionId: string, seq: number): CompressionBookmarkRecord | null {
    const record = this.read().sessions[sessionId]?.[String(seq)]
    return record === undefined ? null : { ...record }
  }

  list(sessionId: string): readonly CompressionBookmarkRecord[] {
    const rows = this.read().sessions[sessionId] ?? {}
    return Object.values(rows).sort((a, b) => a.seq - b.seq).map((record) => ({ ...record }))
  }

  private read(): BookmarkFile {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.path, 'utf8'))
      if (!isObject(parsed) || !isObject(parsed['sessions'])) return emptyFile()
      const sessions: Record<string, Record<string, CompressionBookmarkRecord>> = {}
      for (const [sessionId, rows] of Object.entries(parsed['sessions'])) {
        if (!isObject(rows)) continue
        const out: Record<string, CompressionBookmarkRecord> = {}
        for (const [key, value] of Object.entries(rows)) {
          const record = normalizeRecord(value)
          if (record !== null) out[key] = record
        }
        sessions[sessionId] = out
      }
      return { version: 1, sessions }
    } catch {
      return emptyFile()
    }
  }
}
