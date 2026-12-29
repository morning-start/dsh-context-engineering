import type { CompressionService } from './service.js'
import type { DshPluginContext } from '../context.js'
import { readUsageFromHost } from '../usage.js'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Host tool `context_compress_now`: manual compression of the current session.
 * It skips the pressure valve and cooldown, but still selects the configured
 * algorithm, validates the digest, requires net saving and replaces in place.
 */
export function createCompressNowTool(service: CompressionService, ctx: DshPluginContext): unknown {
  return {
    name: 'context_compress_now',
    description:
      'Immediately try to compress the current session context. Manual trigger: ignores the automatic trigger ratio/cooldown, still runs the selected algorithm with the same validation and net-saving check. Returns { ok, reason?, algorithm?, replacedSeqs?, removedTokens?, digestTokens? }.',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
    output: {
      schema: { type: 'object' },
      render(_args: unknown, value: unknown) {
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    isConcurrencySafe: () => false,
    execute: async (_args: unknown, exec: unknown) => {
      try {
        const agent = isObject(exec) ? exec['agent'] : undefined
        if (!isObject(agent)) return { ok: false, reason: 'no-session' }
        const session = agent['session']
        const sessionId = typeof agent['id'] === 'string' ? agent['id'] : isObject(session) && typeof session['id'] === 'string' ? session['id'] : ''
        if (!isObject(session) || sessionId === '') return { ok: false, reason: 'no-session' }
        const usage = readUsageFromHost(ctx, { agent })
        if (usage === null) return { ok: false, reason: 'usage-unavailable' }
        return await service.compressSession({ sessionId, session, usage })
      } catch (error) {
        return { ok: false, reason: 'internal-error', error: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}

function restoreSeqFromArgs(args: unknown): { readonly ok: true; readonly seq: number } | { readonly ok: false; readonly reason: string } {
  if (!isObject(args)) return { ok: false, reason: 'missing-seq' }
  const rawSeq = args['seq']
  const rawBookmark = args['bookmark']
  let seq: number | null = null
  if (rawSeq !== undefined) {
    const candidate = typeof rawSeq === 'string' && /^\d+$/.test(rawSeq) ? Number(rawSeq) : rawSeq
    if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < 0) return { ok: false, reason: 'invalid-seq' }
    seq = candidate
  }
  let bookmarkSeq: number | null = null
  if (rawBookmark !== undefined) {
    if (typeof rawBookmark !== 'string') return { ok: false, reason: 'invalid-bookmark' }
    const match = /^p(\d+)\.[a-z]$/i.exec(rawBookmark.trim())
    if (match === null) return { ok: false, reason: 'invalid-bookmark' }
    bookmarkSeq = Number(match[1])
  }
  if (seq === null) seq = bookmarkSeq
  if (seq === null) return { ok: false, reason: 'missing-seq' }
  if (bookmarkSeq !== null && bookmarkSeq !== seq) return { ok: false, reason: 'bookmark-seq-mismatch' }
  return { ok: true, seq }
}

/**
 * Host tool `context_restore`: recover the full original message behind a
 * recoverable-cascade bookmark for the current live session. Read-only and
 * idempotent; it never modifies the session surface or the bookmark store.
 */
export function createRestoreTool(service: CompressionService): unknown {
  return {
    name: 'context_restore',
    description:
      'Restore the full original message text for a recoverable-cascade bookmark in the current session. Pass seq from a `[bookmarks] p<seq>.<kind>=<seq>` line, or the bookmark id itself. Uses the compatibility bookmark store first, then the shared Context Store. Returns { ok, seq, role, bookmark, text } or { ok:false, reason }.',
    parameters: {
      type: 'object',
      properties: {
        seq: { type: 'integer', minimum: 0, description: 'Original message seq from a bookmark.' },
        bookmark: { type: 'string', description: 'Optional bookmark id, for example p12.t.' },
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
        const parsed = restoreSeqFromArgs(args)
        if (!parsed.ok) return parsed
        const agent = isObject(exec) ? exec['agent'] : undefined
        if (!isObject(agent)) return { ok: false, reason: 'no-session' }
        const session = agent['session']
        const sessionId = typeof agent['id'] === 'string' ? agent['id'] : isObject(session) && typeof session['id'] === 'string' ? session['id'] : ''
        if (!isObject(session) || sessionId === '') return { ok: false, reason: 'no-session' }
        const record = await service.restoreOriginal(sessionId, parsed.seq)
        if (record === null) return { ok: false, reason: 'not-found', seq: parsed.seq }
        return { ok: true, seq: record.seq, role: record.role, bookmark: record.bookmark, text: record.text }
      } catch (error) {
        return { ok: false, reason: 'internal-error', error: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}
