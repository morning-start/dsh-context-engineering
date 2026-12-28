import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  validateContextItem,
  type ContextItem,
  type ContextStorePort,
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

/** Default suite path: `<DSH_HOME>/context-suite/context-store`. */
export function defaultContextStorePath(): string {
  return join(defaultHome(), 'context-suite', 'context-store')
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
}
