import { readUsageFromHost, type DshPluginContext } from '@morning-start/dsh-context-core'
import type { CompressionService } from './service.js'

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
