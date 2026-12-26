import {
  defineCompressionAlgorithm,
  normalizeSettings,
  type CompressionAlgorithm,
  type CompressionRequest,
  type CompressionResult,
} from '@morning-start/dsh-context-compression-sdk'
import { estimateTokens } from '@morning-start/dsh-context-core'

const SCHEMA = {
  fields: {
    keepRecent: { type: 'number' as const, default: 4, min: 0, max: 100, description: 'How many recent messages stay verbatim.' },
    perMessageChars: { type: 'number' as const, default: 160, min: 20, max: 2000, description: 'Maximum characters kept from each folded message.' },
    maxDigestChars: { type: 'number' as const, default: 2000, min: 100, max: 20000, description: 'Maximum characters in the digest.' },
  },
}

function trimText(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length <= maxChars ? normalized : `${normalized.slice(0, Math.max(0, maxChars - 1))}…`
}

/**
 * Built-in deterministic algorithm: fold the oldest messages into a bullet
 * digest, keep the newest `keepRecent` messages verbatim. When a target size is
 * supplied, fold further (oldest first) until the remaining history fits.
 */
export const windowDigestAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'window-digest',
  version: 1,
  title: 'Window digest',
  description: 'Folds the oldest messages into a deterministic bullet digest and keeps the most recent messages verbatim.',
  deterministic: true,
  usesModel: false,
  settings: SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(SCHEMA, request.settings)
    const keepRecent = Number(settings['keepRecent'] ?? 4)
    const perMessageChars = Number(settings['perMessageChars'] ?? 160)
    const maxDigestChars = Number(settings['maxDigestChars'] ?? 2000)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const tokensOf = (text: string): number => estimateTokens(text)
    const totalTokens = messages.reduce((sum, message) => sum + tokensOf(message.text), 0)
    let cut = Math.max(0, messages.length - Math.floor(keepRecent))
    if (request.targetTokens !== undefined) {
      // Keep at least the last message; fold additional oldest messages while the remainder is over target.
      while (cut < messages.length - 1) {
        const remaining = messages.slice(cut).reduce((sum, message) => sum + tokensOf(message.text), 0)
        if (remaining <= request.targetTokens) break
        cut += 1
      }
    }
    const folded = messages.slice(0, cut)
    const kept = messages.slice(cut)
    if (folded.length === 0) {
      return { digest: '', replacedSeqs: [], keptSeqs: kept.map((message) => message.seq), meta: { foldedCount: 0 } }
    }
    const lines = [
      `[context-compression · window-digest] ${folded.length} earlier message(s) folded (seqs ${folded[0]?.seq ?? 0}..${folded[folded.length - 1]?.seq ?? 0}). Use the history if a detail is missing.`,
    ]
    for (const message of folded) lines.push(`- #${message.seq} [${message.role}] ${trimText(message.text, perMessageChars)}`)
    let digest = lines.join('\n')
    if (digest.length > maxDigestChars) digest = `${digest.slice(0, Math.max(0, maxDigestChars - 1))}…`
    return {
      digest,
      replacedSeqs: folded.map((message) => message.seq),
      keptSeqs: kept.map((message) => message.seq),
      meta: {
        foldedCount: folded.length,
        keptCount: kept.length,
        inputTokensEstimate: totalTokens,
        digestTokensEstimate: estimateTokens(digest),
      },
    }
  },
})

export const BUILTIN_COMPRESSION_ALGORITHMS: readonly CompressionAlgorithm[] = Object.freeze([windowDigestAlgorithm])
