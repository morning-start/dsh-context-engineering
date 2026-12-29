import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  validateContextItem,
  type ContextItem,
  type ContextStorePort,
  type ContextStoreQuery,
} from '@morning-start/dsh-context-sdk'

export interface FileContextStoreOptions {
  /** Root directory for item JSON files. */
  readonly root: string
}

function defaultHome(): string {
  return typeof process.env['DSH_HOME'] === 'string' && process.env['DSH_HOME'].trim() !== ''
    ? process.env['DSH_HOME']
    : join(homedir(), '.dsh')
}

/** Default bundle path: `<DSH_HOME>/context-engineering/context-store`. */
export function defaultContextStorePath(): string {
  return join(defaultHome(), 'context-engineering', 'context-store')
}

function checkedItem(item: ContextItem): ContextItem {
  const check = validateContextItem(item)
  if (!check.ok) {
    const first = check.errors[0]
    throw new Error(first ? `${first.path}: ${first.message}` : 'invalid context item')
  }
  return Object.freeze({
    ...item,
    ...(item.provenance !== undefined ? { provenance: Object.freeze([...item.provenance]) } : {}),
    ...(item.derivedFrom !== undefined ? { derivedFrom: Object.freeze([...item.derivedFrom]) } : {}),
    ...(item.metadata !== undefined ? { metadata: Object.freeze({ ...item.metadata }) } : {}),
  })
}

function matchesQuery(item: ContextItem, query: ContextStoreQuery | undefined): boolean {
  if (query === undefined) return true
  if (query.idPrefix !== undefined && !item.id.startsWith(query.idPrefix)) return false
  if (query.source !== undefined && item.source !== query.source) return false
  if (query.kind !== undefined && item.kind !== query.kind) return false
  if (query.scope !== undefined && item.scope !== query.scope) return false
  return true
}

function limitOf(query: ContextStoreQuery | undefined, items: readonly ContextItem[]): readonly ContextItem[] {
  const limit = query?.limit
  if (limit === undefined || !Number.isFinite(limit) || limit <= 0) return items
  return items.slice(0, Math.floor(limit))
}

/** In-memory store for tests and custom hosts. */
export class InMemoryContextStore implements ContextStorePort {
  private readonly items = new Map<string, ContextItem>()

  put(item: ContextItem): void {
    const stored = checkedItem(item)
    this.items.set(stored.id, stored)
  }

  get(id: string): ContextItem | undefined {
    const item = this.items.get(id)
    return item === undefined ? undefined : checkedItem(item)
  }

  list(query?: ContextStoreQuery): readonly ContextItem[] {
    const items = [...this.items.values()]
      .filter((item) => matchesQuery(item, query))
      .sort((left, right) => left.id.localeCompare(right.id))
    return limitOf(query, items).map((item) => checkedItem(item))
  }

  size(): number {
    return this.items.size
  }
}

/**
 * Durable item store. File names are SHA-256 hashes of the item id, so an id
 * containing path separators or `..` can never choose a path outside root.
 */
export class FileContextStore implements ContextStorePort {
  readonly root: string

  constructor(options: FileContextStoreOptions) {
    this.root = options.root
  }

  private pathOf(id: string): string {
    const digest = createHash('sha256').update(id, 'utf8').digest('hex')
    return join(this.root, `${digest}.json`)
  }

  put(item: ContextItem): void {
    const stored = checkedItem(item)
    mkdirSync(this.root, { recursive: true })
    const path = this.pathOf(stored.id)
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(tmp, `${JSON.stringify(stored, null, 2)}\n`, 'utf8')
    renameSync(tmp, path)
  }

  get(id: string): ContextItem | undefined {
    if (typeof id !== 'string' || id.trim() === '') return undefined
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.pathOf(id), 'utf8'))
      const check = validateContextItem(parsed)
      if (!check.ok) return undefined
      const item = parsed as ContextItem
      if (item.id !== id) return undefined
      return checkedItem(item)
    } catch {
      return undefined
    }
  }

  list(query?: ContextStoreQuery): readonly ContextItem[] {
    let names: readonly string[]
    try {
      names = readdirSync(this.root).filter((name) => name.endsWith('.json'))
    } catch {
      return []
    }
    const items: ContextItem[] = []
    for (const name of names) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(join(this.root, name), 'utf8'))
        const check = validateContextItem(parsed)
        if (!check.ok) continue
        const item = checkedItem(parsed as ContextItem)
        if (matchesQuery(item, query)) items.push(item)
      } catch {
        /* ignore unreadable/corrupt entries in a listing */
      }
    }
    items.sort((left, right) => left.id.localeCompare(right.id))
    return limitOf(query, items)
  }
}
