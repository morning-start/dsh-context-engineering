import { sessionIdOf } from './types.js'
import type { ContextPipeline } from './context-pipeline.js'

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
