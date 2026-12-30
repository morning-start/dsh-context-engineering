import { createHash } from 'node:crypto'
import {
  ACTIVE_CLAIM_STATES,
  type Claim,
  type ClaimSupport,
  type ModelPort,
} from '@morning-start/dsh-context-memory-sdk'
import { textSimilarity } from './reconcile.js'

export const CONSOLIDATION_ALGORITHM = 'consolidation-reflection'
export const CONSOLIDATION_ALGORITHM_VERSION = 1

export interface AutoConsolidatePolicy {
  readonly enabled: boolean
  readonly limit: number
  readonly threshold: number
  readonly maxClaims: number
}

/** Offline consolidation is opt-in because it spends model calls outside a turn. */
export const DEFAULT_AUTO_CONSOLIDATE_POLICY: AutoConsolidatePolicy = Object.freeze({
  enabled: false,
  limit: 5,
  threshold: 0.45,
  maxClaims: 60,
})

export interface ConsolidationCluster {
  readonly kind: Claim['kind']
  readonly scopeKey: string
  readonly claims: readonly Claim[]
}

export interface ConsolidationSkip {
  readonly reason: string
  readonly id?: string
  readonly fromClaimIds?: readonly string[]
}

export interface ConsolidationPlan {
  readonly ok: true
  readonly created: readonly Claim[]
  readonly skipped: readonly ConsolidationSkip[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positiveIntegerOr(value: unknown, fallback: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max
    ? value
    : fallback
}

function thresholdOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1
    ? value
    : fallback
}

export function normalizeAutoConsolidatePolicy(raw: unknown): AutoConsolidatePolicy {
  const source = isObject(raw) ? raw : {}
  return {
    enabled: typeof source['enabled'] === 'boolean'
      ? source['enabled']
      : DEFAULT_AUTO_CONSOLIDATE_POLICY.enabled,
    limit: positiveIntegerOr(source['limit'], DEFAULT_AUTO_CONSOLIDATE_POLICY.limit, 20),
    threshold: thresholdOr(source['threshold'], DEFAULT_AUTO_CONSOLIDATE_POLICY.threshold),
    maxClaims: positiveIntegerOr(source['maxClaims'], DEFAULT_AUTO_CONSOLIDATE_POLICY.maxClaims, 1000),
  }
}

function normText(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function isLive(claim: Claim): boolean {
  return ACTIVE_CLAIM_STATES.includes(claim.state)
}

/** Consolidation outputs are derived summaries; do not feed them straight back as sources. */
export function isConsolidationOutput(claim: Pick<Claim, '_store'>): boolean {
  const metadata = claim._store?.['consolidation']
  return isObject(metadata) && metadata['algorithm'] === CONSOLIDATION_ALGORITHM
}

/** Stable signature of the exact source set recorded on a consolidation output. */
export function consolidationSourceSignature(claim: Pick<Claim, '_store'>): string | undefined {
  const metadata = claim._store?.['consolidation']
  if (!isObject(metadata) || metadata['algorithm'] !== CONSOLIDATION_ALGORITHM) return undefined
  const ids = Array.isArray(metadata['fromClaimIds'])
    ? metadata['fromClaimIds'].filter((id): id is string => typeof id === 'string' && id !== '')
    : []
  if (ids.length === 0) return undefined
  return [...new Set(ids)].sort().join('\u0000')
}

function supportKey(support: ClaimSupport): string {
  return `${support.episode ?? ''}\u0000${support.seq ?? ''}\u0000${support.quote ?? ''}`
}

function mergeSupport(claims: readonly Claim[], max = 8): readonly ClaimSupport[] {
  const out: ClaimSupport[] = []
  const seen = new Set<string>()
  for (const claim of claims) {
    for (const support of Array.isArray(claim.support) ? claim.support : []) {
      if (!isObject(support)) continue
      const key = supportKey(support as ClaimSupport)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(support)
      if (out.length >= max) return out
    }
  }
  return out
}

/**
 * Greedy lexical clustering within one exact scope and kind. At least two
 * distinct wordings are required; identical duplicates are already handled by
 * reconcile and should not spend a model call.
 */
export function clusterConsolidatableClaims(
  claims: readonly Claim[],
  options: { readonly threshold?: number; readonly maxClusters?: number } = {},
): readonly ConsolidationCluster[] {
  const threshold = thresholdOr(options.threshold, DEFAULT_AUTO_CONSOLIDATE_POLICY.threshold)
  const maxClusters = positiveIntegerOr(options.maxClusters, DEFAULT_AUTO_CONSOLIDATE_POLICY.limit, 20)
  const list = claims.filter((claim) =>
    claim !== null
    && typeof claim === 'object'
    && typeof claim.id === 'string'
    && typeof claim.scopeKey === 'string'
    && isLive(claim)
    && !isConsolidationOutput(claim))
  const used = new Set<string>()
  const clusters: ConsolidationCluster[] = []
  for (let index = 0; index < list.length && clusters.length < maxClusters; index += 1) {
    const seed = list[index]
    if (seed === undefined || used.has(seed.id)) continue
    const group: Claim[] = [seed]
    for (let otherIndex = index + 1; otherIndex < list.length; otherIndex += 1) {
      const other = list[otherIndex]
      if (other === undefined || used.has(other.id)) continue
      if (other.scopeKey !== seed.scopeKey || other.kind !== seed.kind) continue
      if (normText(other.text) === normText(seed.text)) continue
      if (textSimilarity(seed.text, other.text) >= threshold) group.push(other)
    }
    if (group.length < 2) continue
    const distinct = new Set(group.map((claim) => normText(claim.text)))
    if (distinct.size < 2) continue
    for (const claim of group) used.add(claim.id)
    clusters.push({ kind: seed.kind, scopeKey: seed.scopeKey, claims: group })
  }
  return clusters
}

function parseSummary(raw: unknown): string {
  const text = String(raw ?? '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  if (text === '') return ''
  const looksStructured = text.startsWith('{') || text.startsWith('[')
  const attempt = (value: string): string => {
    try {
      const parsed: unknown = JSON.parse(value)
      if (typeof parsed === 'string') return parsed.trim()
      if (isObject(parsed) && typeof parsed['text'] === 'string') return parsed['text'].trim()
    } catch {
      /* fall through to a plain-text response */
    }
    return ''
  }
  const direct = attempt(text)
  if (direct !== '') return direct
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    const embedded = attempt(text.slice(start, end + 1))
    if (embedded !== '') return embedded
    return ''
  }
  return looksStructured ? '' : text
}

function consolidationId(scopeKey: string, kind: string, text: string): string {
  return `r-${createHash('sha256').update(`${scopeKey}\u0000${kind}\u0000${normText(text)}`).digest('hex').slice(0, 16)}`
}

const SUMMARY_SYSTEM_PROMPT = [
  '你是长期记忆整合器。把同一主题的多条记忆合并成一条更短、更准确、可独立理解的结论。',
  '只输出一个 JSON 对象：{"text":"<合并后的结论>"}，不要解释、不要 markdown 代码块。',
  '不得编造这些记忆中没有的新事实；保留关键名称、路径、命令和版本号；使用中文。',
].join('\n')

export interface PlanConsolidationsInput {
  readonly scopeKey: string
  /** Candidate claims; this function applies scope/state/source filters itself. */
  readonly claims: readonly Claim[]
  /** All claims in the domain, used for stable ids and source-set idempotency. */
  readonly existingClaims?: readonly Claim[]
  readonly model?: ModelPort
  readonly now: number
  readonly limit?: number
  readonly threshold?: number
  readonly maxClaims?: number
}

/**
 * Ask the memory-role model for one candidate per cluster. The plan is pure
 * with respect to the claim store: callers must revalidate and commit under
 * the memory writer lease.
 */
export async function planConsolidations(input: PlanConsolidationsInput): Promise<ConsolidationPlan> {
  const scopeKey = typeof input.scopeKey === 'string' ? input.scopeKey.trim() : ''
  if (scopeKey === '') return { ok: true, created: [], skipped: [{ reason: 'no-scope' }] }
  const maxClaims = positiveIntegerOr(input.maxClaims, DEFAULT_AUTO_CONSOLIDATE_POLICY.maxClaims, 1000)
  const limit = positiveIntegerOr(input.limit, DEFAULT_AUTO_CONSOLIDATE_POLICY.limit, 20)
  const threshold = thresholdOr(input.threshold, DEFAULT_AUTO_CONSOLIDATE_POLICY.threshold)
  const allClaims = input.existingClaims ?? input.claims
  const existingIds = new Set(allClaims.map((claim) => claim.id))
  const existingSourceSets = new Set<string>()
  for (const claim of allClaims) {
    const signature = consolidationSourceSignature(claim)
    if (signature !== undefined) existingSourceSets.add(signature)
  }
  const eligible = input.claims
    .filter((claim) =>
      claim.scopeKey === scopeKey
      && isLive(claim)
      && !isConsolidationOutput(claim))
    .slice()
    .sort((left, right) => {
      const leftTime = left.updatedAt ?? left.createdAt ?? 0
      const rightTime = right.updatedAt ?? right.createdAt ?? 0
      return rightTime - leftTime || left.id.localeCompare(right.id)
    })
    .slice(0, maxClaims)
  const clusters = clusterConsolidatableClaims(eligible, { threshold, maxClusters: limit })
  if (clusters.length === 0) return { ok: true, created: [], skipped: [] }
  if (input.model === undefined || typeof input.model.complete !== 'function') {
    return { ok: true, created: [], skipped: [{ reason: 'no-model' }] }
  }

  const created: Claim[] = []
  const skipped: ConsolidationSkip[] = []
  const pendingIds = new Set<string>()
  for (const cluster of clusters) {
    const fromClaimIds = cluster.claims.map((claim) => claim.id)
    const sourceSignature = [...new Set(fromClaimIds)].sort().join('\u0000')
    if (existingSourceSets.has(sourceSignature)) {
      skipped.push({ reason: 'already-exists', fromClaimIds })
      continue
    }
    const lines = cluster.claims.map((claim, index) => `${index + 1}. [${claim.id}] ${claim.text}`).join('\n')
    let summary = ''
    try {
      const response = await input.model.complete({
        system: SUMMARY_SYSTEM_PROMPT,
        user: `kind=${cluster.kind}，候选记忆：\n${lines}`,
        maxTokens: 240,
      })
      summary = parseSummary(response).slice(0, 400)
    } catch {
      skipped.push({ reason: 'model-error', fromClaimIds })
      continue
    }
    if (summary === '') {
      skipped.push({ reason: 'empty-summary', fromClaimIds })
      continue
    }
    const normalizedSummary = normText(summary)
    if (cluster.claims.some((claim) => normText(claim.text) === normalizedSummary)) {
      skipped.push({ reason: 'same-as-source', fromClaimIds })
      continue
    }
    const support = mergeSupport(cluster.claims)
    if (support.length === 0) {
      skipped.push({ reason: 'no-support', fromClaimIds })
      continue
    }
    const id = consolidationId(cluster.scopeKey, cluster.kind, summary)
    if (existingIds.has(id) || pendingIds.has(id)) {
      skipped.push({ reason: 'already-exists', id, fromClaimIds })
      continue
    }
    const at = Number.isFinite(input.now) ? input.now : Date.now()
    const claim: Claim = {
      id,
      text: summary,
      kind: cluster.kind,
      state: 'candidate',
      scopeKey: cluster.scopeKey,
      support,
      recordedBy: { algorithm: CONSOLIDATION_ALGORITHM, version: CONSOLIDATION_ALGORITHM_VERSION },
      createdAt: at,
      updatedAt: at,
      _store: {
        createdAt: at,
        updatedAt: at,
        recordedBy: { algorithm: CONSOLIDATION_ALGORITHM, version: CONSOLIDATION_ALGORITHM_VERSION, at },
        consolidation: {
          algorithm: CONSOLIDATION_ALGORITHM,
          version: CONSOLIDATION_ALGORITHM_VERSION,
          at,
          fromClaimIds,
          model: true,
        },
        links: fromClaimIds.map((claimId) => ({ type: 'derived_from', claimId, at })),
      },
    }
    pendingIds.add(id)
    existingIds.add(id)
    existingSourceSets.add(sourceSignature)
    created.push(claim)
  }
  return { ok: true, created, skipped }
}
