import type { ContextPipeline } from '@morning-start/dsh-context-core'
import { sessionIdOf } from './dsh-payload.js'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Host tool `context_retrieve`: read a stored context item by its stable id.
 * It is read-only; cross-session items are hidden rather than returned.
 */
export function createContextRetrieveTool(pipeline: ContextPipeline): unknown {
  return {
    name: 'context_retrieve',
    description:
      'Retrieve a stored context item by id. Used for original tool output or other recoverable context referenced by a pointer. Returns { ok, item } or { ok:false, reason }.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Stable context item id from a pointer.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render(_args: unknown, value: unknown) {
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    isConcurrencySafe: () => true,
    execute: async (args: unknown, exec: unknown) => {
      try {
        const id = isObject(args) && typeof args['id'] === 'string' ? args['id'].trim() : ''
        if (id === '') return { ok: false, reason: 'missing-id' }
        const agent = isObject(exec) ? exec['agent'] : undefined
        const sessionId = sessionIdOf({ agent })
        if (sessionId === '') return { ok: false, reason: 'no-session' }
        const item = await pipeline.retrieve(id)
        if (item === undefined) return { ok: false, reason: 'not-found' }
        if (item.scope !== '*' && item.scope !== sessionId) return { ok: false, reason: 'forbidden' }
        return {
          ok: true,
          item: {
            id: item.id,
            source: item.source,
            kind: item.kind,
            content: item.content,
            tokens: item.tokens,
            recoverable: item.recoverable,
            ...(item.derivedFrom !== undefined ? { derivedFrom: item.derivedFrom } : {}),
          },
        }
      } catch (error) {
        return { ok: false, reason: 'internal-error', error: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}

/**
 * Host tool `context_search`: list/search stored context items without
 * exposing cross-session scopes. It returns compact previews; use
 * `context_retrieve` for the full item.
 */
export function createContextSearchTool(pipeline: ContextPipeline): unknown {
  return {
    name: 'context_search',
    description:
      'Search stored context items in the current session or global scope by text, source, kind, or id prefix. Returns compact items; use context_retrieve with an id for the full content.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional case-insensitive text to match in item content.' },
        source: { type: 'string', description: 'Optional source filter, for example tool, memory, compression.' },
        kind: { type: 'string', description: 'Optional kind filter, for example tool-output, bookmark, message.' },
        idPrefix: { type: 'string', description: 'Optional stable id prefix filter.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum items to return (default 10).' },
      },
      required: [],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render(_args: unknown, value: unknown) {
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    isConcurrencySafe: () => true,
    execute: async (args: unknown, exec: unknown) => {
      try {
        const agent = isObject(exec) ? exec['agent'] : undefined
        const sessionId = sessionIdOf({ agent })
        if (sessionId === '') return { ok: false, reason: 'no-session' }
        const input = isObject(args) ? args : {}
        const rawLimit = input['limit']
        const limit = typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(50, Math.floor(rawLimit))
          : 10
        const query = {
          ...(typeof input['query'] === 'string' && input['query'].trim() !== '' ? { text: input['query'].trim() } : {}),
          ...(typeof input['source'] === 'string' && input['source'] !== '' ? { source: input['source'] } : {}),
          ...(typeof input['kind'] === 'string' && input['kind'] !== '' ? { kind: input['kind'] } : {}),
          ...(typeof input['idPrefix'] === 'string' && input['idPrefix'] !== '' ? { idPrefix: input['idPrefix'] } : {}),
          limit,
        }
        const current = await pipeline.search({ ...query, scope: sessionId })
        const global = sessionId === '*' ? [] : await pipeline.search({ ...query, scope: '*' })
        const seen = new Set<string>()
        const items = [...current, ...global]
          .filter((item) => {
            if (seen.has(item.id)) return false
            seen.add(item.id)
            return true
          })
          .sort((left, right) => left.id.localeCompare(right.id))
          .slice(0, limit)
        return {
          ok: true,
          items: items.map((item) => ({
            id: item.id,
            source: item.source,
            kind: item.kind,
            scope: item.scope,
            tokens: item.tokens,
            recoverable: item.recoverable,
            contentPreview: item.content.length > 240 ? `${item.content.slice(0, 240)}…` : item.content,
          })),
        }
      } catch (error) {
        return { ok: false, reason: 'internal-error', error: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}
