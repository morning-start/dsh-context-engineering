import {
  ACTIVE_CLAIM_STATES,
  defineMemoryExtractor,
  defineMemoryRecaller,
  estimateTokens,
  normalizeSettings,
  type Claim,
  type ClaimStorePort,
  type ExtractedClaimDraft,
  type ExtractionRequest,
  type ExtractionResult,
  type MemoryExtractor,
  type MemoryRecaller,
  type RecallHit,
  type RecallRequest,
  type RecallResult,
} from '@morning-start/dsh-context-memory-sdk'

const RULE_HINTS = /(必须|务必|一律|始终|总是|不要|不能|别再|以后|记得|must\b|never\b|always\b|remember\b|do not\b|don't\b|should\b)/i

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function truncate(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(0, maxChars - 1))}…`
}

const EXTRACTOR_SCHEMA = {
  fields: {
    maxClaims: { type: 'number' as const, default: 20, min: 1, max: 200, description: 'Maximum claims extracted from one request.' },
    minChars: { type: 'number' as const, default: 6, min: 1, max: 500 },
    maxChars: { type: 'number' as const, default: 300, min: 20, max: 2000 },
  },
}

/**
 * Deterministic built-in extractor: a user message containing a directive hint
 * becomes one claim. No model call; a later model extractor registers through
 * the same contract.
 */
export const ruledExtractor: MemoryExtractor = defineMemoryExtractor({
  id: 'ruled-extractor',
  version: 1,
  title: 'Ruled extractor',
  description: 'Extracts directive sentences from user messages by keyword. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: EXTRACTOR_SCHEMA,
  run(request: ExtractionRequest): ExtractionResult {
    const settings = normalizeSettings(EXTRACTOR_SCHEMA, request.settings)
    const maxClaims = Number(settings['maxClaims'] ?? 20)
    const minChars = Number(settings['minChars'] ?? 6)
    const maxChars = Number(settings['maxChars'] ?? 300)
    const claims: ExtractedClaimDraft[] = []
    const seen = new Set<string>()
    for (const message of request.messages) {
      if (message.role !== 'user') continue
      const text = normalizeText(message.text)
      if (text.length < minChars || !RULE_HINTS.test(text)) continue
      const key = text.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const kind = /(不要|不能|别再|never\b|do not\b|don't\b)/i.test(text) ? 'antipattern' : 'rule'
      claims.push({
        text: truncate(text, maxChars),
        kind,
        scopeKey: request.scopeKey,
        support: [{ ...(request.sessionId !== '' ? { episode: request.sessionId } : {}), seq: message.seq, quote: truncate(text, 200) }],
      })
      if (claims.length >= maxClaims) break
    }
    return { claims }
  },
})

const RECALLER_SCHEMA = {
  fields: {
    minScore: { type: 'number' as const, default: 0.2, min: 0, max: 1 },
  },
}

/** Extract ASCII words and CJK bigrams for lexical matching. */
export function tokenize(text: string): readonly string[] {
  const lower = text.toLowerCase()
  const out = new Set<string>()
  for (const word of lower.match(/[a-z0-9_]+/g) ?? []) if (word.length >= 2) out.add(word)
  for (const run of lower.match(/[\u4e00-\u9fff]+/g) ?? []) {
    if (run.length === 1) out.add(run)
    for (let index = 0; index < run.length - 1; index += 1) out.add(run.slice(index, index + 2))
  }
  return [...out]
}

function lexicalScore(queryTokens: readonly string[], claim: Claim): number {
  if (queryTokens.length === 0) return 0
  const lower = claim.text.toLowerCase()
  let matched = 0
  for (const token of queryTokens) if (lower.includes(token)) matched += 1
  const base = matched / queryTokens.length
  return claim.pinned === true ? Math.min(1, base + 0.1) : base
}

export function renderClaimLine(claim: Claim): string {
  const episode = claim.support?.[0]?.episode
  const seq = claim.support?.[0]?.seq
  const citation = episode !== undefined && seq !== undefined ? ` — (${episode} seq ${seq})` : seq !== undefined ? ` — (seq ${seq})` : ''
  return `- [${claim.kind}] ${claim.text}${citation}`
}

/**
 * Deterministic built-in recaller: token-overlap scoring over active claims in
 * scope, pinned claims get a small boost. Budget counts whole lines.
 */
export const lexicalRecaller: MemoryRecaller = defineMemoryRecaller({
  id: 'lexical-recall',
  version: 1,
  title: 'Lexical recall',
  description: 'Scores active claims by word/CJK-bigram overlap with the query. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: RECALLER_SCHEMA,
  run(request: RecallRequest, store: ClaimStorePort): RecallResult {
    const settings = normalizeSettings(RECALLER_SCHEMA, request.settings)
    const minScore = Number(settings['minScore'] ?? 0.2)
    const queryTokens = tokenize(request.query)
    const limit = Math.max(1, Math.floor(request.limit ?? 5))
    const budget = typeof request.budgetTokens === 'number' && Number.isFinite(request.budgetTokens) ? request.budgetTokens : null
    const candidates = store
      .list({ scopeKey: request.scopeKey, states: ACTIVE_CLAIM_STATES })
      .filter((claim) => claim.scopeKey === request.scopeKey || claim.scopeKey === '*')
    const scored: RecallHit[] = []
    for (const claim of candidates) {
      const score = lexicalScore(queryTokens, claim)
      if (score >= minScore && score > 0) scored.push({ claim, score })
    }
    scored.sort((a, b) => b.score - a.score || (b.claim.pinned === true ? 1 : 0) - (a.claim.pinned === true ? 1 : 0) || a.claim.id.localeCompare(b.claim.id))
    const hits: RecallHit[] = []
    let used = 0
    for (const hit of scored) {
      if (hits.length >= limit) break
      const cost = estimateTokens(renderClaimLine(hit.claim))
      if (budget !== null && used + cost > budget) continue
      used += cost
      hits.push(hit)
    }
    return { hits, meta: { candidates: candidates.length, queryTokens: queryTokens.length } }
  },
})

export const BUILTIN_MEMORY_EXTRACTORS: readonly MemoryExtractor[] = Object.freeze([ruledExtractor])
export const BUILTIN_MEMORY_RECALLERS: readonly MemoryRecaller[] = Object.freeze([lexicalRecaller])
