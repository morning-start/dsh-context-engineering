/**
 * @morning-start/dsh-context-memory-sdk
 *
 * The contract between the memory engine and a memory algorithm author:
 * the Claim shape, the store port, and the extractor / recaller contracts.
 * It imports nothing: no host, no engine, no built-in algorithm.
 */

export const MEMORY_SDK_VERSION = '0.1.0'

export class ContractError extends Error {
  readonly code: string
  readonly path: string

  constructor(code: string, message: string, path = '') {
    super(message)
    this.name = 'ContractError'
    this.code = code
    this.path = path
  }
}

export interface ContractIssue {
  readonly path: string
  readonly code: string
  readonly message: string
}

export interface ValidationResult {
  readonly ok: boolean
  readonly errors: readonly ContractIssue[]
  readonly warnings?: readonly string[]
}

export const ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** Recommended → stable → experimental → deprecated → retired. */
export const LIFECYCLE_STAGES = ['experimental', 'stable', 'recommended', 'deprecated', 'retired'] as const
export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number]

export interface AlgorithmLifecycle {
  readonly stage: LifecycleStage
  readonly since: string
  /** Marks the category default when no explicit algorithm id is configured. */
  readonly default?: boolean
  readonly replacedBy?: string | null
  readonly removeAfter?: string | null
  readonly note?: string | null
}

export type SettingType = 'number' | 'boolean' | 'string'

export interface SettingsFieldSchema {
  readonly type: SettingType
  readonly description?: string
  readonly default?: number | boolean | string
  readonly min?: number
  readonly max?: number
  readonly enum?: readonly (string | number)[]
}

export interface SettingsSchema {
  readonly fields: Readonly<Record<string, SettingsFieldSchema>>
}

export type AlgorithmSettings = Readonly<Record<string, unknown>>

/** Same estimation rule as the core: not a tokenizer, only a budget heuristic. */
export function estimateTokens(text: unknown): number {
  const chars = [...String(text ?? '')].length
  return chars === 0 ? 0 : Math.ceil(chars / 3)
}

export const CLAIM_KINDS = ['fact', 'rule', 'antipattern', 'preference', 'pattern'] as const
export type ClaimKind = (typeof CLAIM_KINDS)[number]

export const CLAIM_STATES = ['observed', 'candidate', 'semantic', 'invalidated', 'stale', 'disputed'] as const
export type ClaimState = (typeof CLAIM_STATES)[number]

/** States a recaller should consider. The rest are kept for management, not injection. */
export const ACTIVE_CLAIM_STATES: readonly ClaimState[] = Object.freeze(['observed', 'candidate', 'semantic'])

export interface ClaimSupport {
  readonly episode?: string
  readonly seq?: number
  readonly quote?: string
  /** Optional anchor into the caller's context graph. */
  readonly edgeId?: string
  readonly nodeId?: string
}

export interface ClaimRecordedBy {
  readonly algorithm: string
  readonly version?: number
}

export type ClaimLink = string | {
  readonly claimId: string
  readonly type?: string
  readonly at?: number
  readonly similarity?: number
}

export interface ClaimPrecondition {
  readonly check: string
  readonly value?: unknown
  readonly [key: string]: unknown
}

export interface ClaimValidity {
  readonly type?: string
  readonly value?: unknown
  readonly expect?: string
  readonly [key: string]: unknown
}

export interface ClaimValidityValidatorContext {
  readonly baseDir?: string | null
  readonly now: number
  readonly validity: ClaimValidity
}

export type ClaimValidityValidatorResult =
  | boolean
  | {
      readonly ok?: boolean
      readonly valid?: boolean
      readonly reason?: string
    }

export type ClaimValidityValidator = (
  claim: Claim,
  context: ClaimValidityValidatorContext,
) => ClaimValidityValidatorResult

export type ClaimValidityValidators = Readonly<Record<string, ClaimValidityValidator>>

export interface Claim {
  readonly id: string
  readonly text: string
  readonly kind: ClaimKind
  readonly state: ClaimState
  readonly scopeKey: string
  readonly pinned?: boolean
  readonly support?: readonly ClaimSupport[]
  readonly recordedBy?: ClaimRecordedBy
  readonly createdAt?: number
  readonly updatedAt?: number
  readonly validFrom?: number
  readonly validTo?: number
  readonly preconditions?: readonly ClaimPrecondition[]
  readonly validity?: ClaimValidity
  readonly supersededBy?: string
  readonly tags?: readonly string[]
  /** Optional 0..1 importance used by hybrid recall. */
  readonly importance?: number | null
  /** Optional note links; both this clean field and legacy `_store.links` are read. */
  readonly links?: readonly ClaimLink[]
  /** Legacy store metadata supported for forge-compatible claims. */
  readonly _store?: {
    readonly links?: readonly ClaimLink[]
    readonly importance?: number | null
    readonly reconcile?: Readonly<Record<string, unknown>>
    readonly validToAuto?: boolean
    readonly [key: string]: unknown
  }
}

export interface ClaimAdjudication {
  readonly id: string
  readonly action: 'adjudicate'
  readonly at: number
  readonly createdAt: number
  readonly scopeKey: string | null
  readonly claimIds: readonly string[]
  readonly winnerId: string
  readonly winnerState: ClaimState
  readonly loserIds: readonly string[]
  readonly loserState: ClaimState
  readonly reason?: string
}

export interface ClaimFilter {
  readonly scopeKey?: string
  readonly kinds?: readonly ClaimKind[]
  readonly states?: readonly ClaimState[]
  readonly pinned?: boolean
}

/** Minimal read surface a recaller may use. Writes belong to the engine, not the algorithm. */
export interface ClaimStorePort {
  list(filter?: ClaimFilter): readonly Claim[]
  get?(id: string): Claim | undefined
}

/** Normalize a filesystem path into the stable path portion of a workspace scope. */
function normalizeWorkspacePath(path: string): string {
  let raw = path.trim().replace(/\\/g, '/')
  if (raw === '') return ''
  const unc = raw.startsWith('//')
  raw = raw.replace(/\/+/g, '/')
  const drive = /^([A-Za-z]):(?:\/|$)/.exec(raw)
  const relative = drive !== null ? raw.slice(2) : raw.startsWith('/') ? raw.slice(1) : raw
  const segments: string[] = []
  for (const segment of relative.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (segments.length > 0) segments.pop()
      continue
    }
    segments.push(segment)
  }
  const normalized = drive !== null || unc
    ? segments.map((segment) => segment.toLowerCase())
    : segments
  const driveLetter = drive?.[1]
  if (driveLetter !== undefined) return `${driveLetter.toLowerCase()}:/${normalized.join('/')}`
  if (unc) return `//${normalized.join('/')}`
  if (raw.startsWith('/')) return `/${normalized.join('/')}`
  return normalized.join('/')
}

/**
 * Build the memory scope for a canonical workspace directory. The adapter
 * canonicalizes the cwd first (resolve + realpath when possible); this helper
 * keeps separators, trailing slashes, dot segments, drive letters and Windows
 * case consistent across hosts and SDK consumers.
 */
export function workspaceScopeKey(cwd: string): string | undefined {
  const path = normalizeWorkspacePath(cwd)
  return path === '' ? undefined : `w:${path}`
}

/** True when the workspace scope `ancestor` covers `child` at a path boundary. */
export function isWorkspaceScopeAncestor(ancestor: string, child: string): boolean {
  if (!ancestor.startsWith('w:') || !child.startsWith('w:')) return false
  const parent = normalizeWorkspacePath(ancestor.slice(2))
  const target = normalizeWorkspacePath(child.slice(2))
  if (parent === '' || target === '') return false
  if (parent === target) return true
  return parent.endsWith('/') ? target.startsWith(parent) : target.startsWith(`${parent}/`)
}

/**
 * A `*` claim is explicit global memory. A `u:` user scope is visible to
 * workspaces, and a `w:` scope is visible to descendants of the same
 * workspace. All other scopes keep exact-match semantics.
 */
export function isClaimVisible(claim: Pick<Claim, 'scopeKey'>, scopeKey: string): boolean {
  const claimed = claim.scopeKey
  if (claimed === '*') return true
  if (scopeKey === '*') return false
  if (claimed === scopeKey) return true
  if (!scopeKey.startsWith('w:')) return false
  if (claimed.startsWith('u:')) return true
  return claimed.startsWith('w:') && isWorkspaceScopeAncestor(claimed, scopeKey)
}

export interface ConversationMessage {
  readonly seq: number
  readonly role: string
  readonly text: string
}

export interface ExtractionRequest {
  readonly sessionId: string
  readonly scopeKey: string
  readonly messages: readonly ConversationMessage[]
  readonly settings?: AlgorithmSettings
}

export interface ExtractedClaimDraft {
  readonly text: string
  readonly kind?: ClaimKind
  readonly scopeKey?: string
  readonly importance?: number | null
  readonly pinned?: boolean
  readonly support?: readonly ClaimSupport[]
  readonly tags?: readonly string[]
  readonly validFrom?: number
  readonly validTo?: number
  readonly preconditions?: readonly ClaimPrecondition[]
  readonly validity?: ClaimValidity
}

export interface ExtractionResult {
  readonly claims: readonly ExtractedClaimDraft[]
  readonly meta?: Readonly<Record<string, unknown>>
}

export interface ModelPrompt {
  readonly system?: string
  readonly user: string
  readonly maxTokens?: number
}

export interface ModelPort {
  complete(prompt: ModelPrompt): Promise<string> | string
}

export interface EmbeddingPort {
  embed(texts: readonly string[], options?: { readonly purpose?: string }): Promise<unknown> | unknown
}

export interface RerankRequest {
  readonly query: string
  readonly documents: readonly string[]
  readonly topK: number
}

export interface RerankPort {
  rerank(request: RerankRequest): Promise<unknown> | unknown
}

export interface MemoryPorts {
  readonly model?: ModelPort
  readonly now?: () => number
  readonly embedding?: EmbeddingPort
  readonly rerank?: RerankPort
}

export type MemoryExtractorRun = (
  request: ExtractionRequest,
  ports?: MemoryPorts,
) => Promise<ExtractionResult> | ExtractionResult

export interface MemoryExtractorDefinition {
  readonly id: string
  readonly version: number
  readonly title: string
  readonly description?: string
  /** Lifecycle / maturity metadata used by selection UI. Missing means stable. */
  readonly lifecycle?: AlgorithmLifecycle
  readonly deterministic: boolean
  readonly usesModel: boolean
  readonly settings?: SettingsSchema
  readonly run: MemoryExtractorRun
}

export type MemoryExtractor = MemoryExtractorDefinition

export interface RecallRequest {
  readonly query: string
  readonly scopeKey: string
  readonly limit?: number
  readonly budgetTokens?: number
  readonly settings?: AlgorithmSettings
  /** Clock snapshot used by validity-aware recallers. */
  readonly now?: number
  /** Workspace root used to verify relative file preconditions. */
  readonly baseDir?: string | null
  /** Optional graph snapshot for graph-anchored recallers. */
  readonly graph?: RecallGraph
}

export interface RecallGraph {
  readonly edges?: Readonly<Record<string, unknown>>
  readonly nodes?: Readonly<Record<string, unknown>>
}

export interface RecallSignalSet {
  readonly lexical?: number
  readonly embedding?: number
  readonly evidence?: number
  readonly recency?: number
  readonly anchored?: number
  readonly importance?: number | null
  readonly entity?: number
}

export interface RecallIntentSignals {
  readonly kindBoost?: number
  readonly recencyBoost?: number
  readonly entityBoost?: number
}

export interface RecallVerification {
  readonly enabled: boolean
  readonly status: 'verbatim' | 'summary' | 'needs-evidence'
  readonly summaryOnly: boolean
  readonly needsEscalation: boolean
  readonly missingEntities?: readonly string[]
  readonly candidate?: boolean
}

export interface RecallHit {
  readonly claim: Claim
  readonly score: number
  /** Optional signal breakdown for downstream intent/verification recallers. */
  readonly signals?: RecallSignalSet
  /** Optional intent planning contribution attached by intent-aware recall. */
  readonly intentSignals?: RecallIntentSignals
  /** Optional evidence-verification metadata attached by tiered recall. */
  readonly verification?: RecallVerification
}

export interface RecallResult {
  readonly hits: readonly RecallHit[]
  readonly meta?: Readonly<Record<string, unknown>>
}

export type MemoryRecallerRun = (
  request: RecallRequest,
  store: ClaimStorePort,
  ports?: MemoryPorts,
) => Promise<RecallResult> | RecallResult

export interface MemoryRecallerDefinition {
  readonly id: string
  readonly version: number
  readonly title: string
  readonly description?: string
  /** Lifecycle / maturity metadata used by selection UI. Missing means stable. */
  readonly lifecycle?: AlgorithmLifecycle
  readonly deterministic: boolean
  readonly usesModel: boolean
  readonly settings?: SettingsSchema
  readonly run: MemoryRecallerRun
}

export type MemoryRecaller = MemoryRecallerDefinition

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateFieldSchema(path: string, value: unknown, errors: ContractIssue[]): void {
  const bad = (fieldPath: string, message: string): void => {
    errors.push({ path: fieldPath, code: 'settings/invalid', message })
  }
  if (!isObject(value)) {
    bad(path, 'field schema must be an object')
    return
  }
  const type = value['type']
  if (type !== 'number' && type !== 'boolean' && type !== 'string') bad(`${path}.type`, 'type must be number|boolean|string')
  if (value['description'] !== undefined && typeof value['description'] !== 'string') bad(`${path}.description`, 'description must be a string when present')
  const defaultValue = value['default']
  if (defaultValue !== undefined) {
    const typeOk =
      (type === 'number' && typeof defaultValue === 'number' && Number.isFinite(defaultValue)) ||
      (type === 'boolean' && typeof defaultValue === 'boolean') ||
      (type === 'string' && typeof defaultValue === 'string')
    if (!typeOk) bad(`${path}.default`, `default must match type ${String(type)}`)
  }
  for (const key of ['min', 'max'] as const) {
    const bound = value[key]
    if (bound !== undefined && (typeof bound !== 'number' || !Number.isFinite(bound))) bad(`${path}.${key}`, `${key} must be a finite number when present`)
  }
  if (typeof value['min'] === 'number' && typeof value['max'] === 'number' && value['min'] > value['max']) bad(`${path}.min`, 'min must not exceed max')
  const allowed = value['enum']
  if (allowed !== undefined && (!Array.isArray(allowed) || allowed.length === 0 || allowed.some((x) => typeof x !== 'string' && typeof x !== 'number'))) {
    bad(`${path}.enum`, 'enum must be a non-empty array of strings or numbers')
  }
  if ((type === 'boolean' || type === 'string') && (value['min'] !== undefined || value['max'] !== undefined)) bad(path, 'min/max are only valid on number fields')
}

export function validateSettingsSchema(value: unknown, basePath = 'settings'): ValidationResult {
  const errors: ContractIssue[] = []
  if (value === undefined) return { ok: true, errors: [] }
  if (!isObject(value)) return { ok: false, errors: [{ path: basePath, code: 'settings/invalid', message: 'settings schema must be an object' }] }
  const fields = value['fields']
  if (!isObject(fields)) return { ok: false, errors: [{ path: `${basePath}.fields`, code: 'settings/invalid', message: 'fields must be an object' }] }
  for (const [key, field] of Object.entries(fields)) validateFieldSchema(`${basePath}.fields.${key}`, field, errors)
  return { ok: errors.length === 0, errors }
}

export function validateSettings(schema: SettingsSchema | undefined, input: unknown, basePath = 'settings'): ValidationResult {
  const errors: ContractIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'settings/invalid', message })
  }
  if (input !== undefined && !isObject(input)) {
    bad(basePath, 'settings must be an object when present')
    return { ok: false, errors }
  }
  if (schema === undefined) return { ok: true, errors }
  const provided = (input ?? {}) as Record<string, unknown>
  for (const key of Object.keys(provided)) if (!(key in schema.fields)) bad(`${basePath}.${key}`, `unknown setting: ${key}`)
  for (const [key, field] of Object.entries(schema.fields)) {
    const value = provided[key] ?? field.default
    if (value === undefined) continue
    if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        bad(`${basePath}.${key}`, 'must be a finite number')
        continue
      }
      if (field.min !== undefined && value < field.min) bad(`${basePath}.${key}`, `must be >= ${field.min}`)
      if (field.max !== undefined && value > field.max) bad(`${basePath}.${key}`, `must be <= ${field.max}`)
    } else if (field.type === 'boolean' && typeof value !== 'boolean') {
      bad(`${basePath}.${key}`, 'must be a boolean')
    } else if (field.type === 'string' && typeof value !== 'string') {
      bad(`${basePath}.${key}`, 'must be a string')
    }
    if (field.enum !== undefined && !(field.enum as readonly unknown[]).includes(value)) bad(`${basePath}.${key}`, `must be one of ${field.enum.map(String).join('|')}`)
  }
  return { ok: errors.length === 0, errors }
}

export function normalizeSettings(schema: SettingsSchema | undefined, input: unknown): Record<string, unknown> {
  const check = validateSettings(schema, input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(first?.code ?? 'settings/invalid', `settings invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
  }
  if (schema === undefined) return { ...((isObject(input) ? input : {}) as Record<string, unknown>) }
  const provided = (input ?? {}) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(schema.fields)) {
    const value = provided[key] ?? field.default
    if (value !== undefined) out[key] = value
  }
  return out
}

function validateAlgorithmCommon(input: unknown, kind: 'extractor' | 'recaller'): { errors: ContractIssue[]; warnings: string[]; x: Record<string, unknown> | null } {
  const errors: ContractIssue[] = []
  const warnings: string[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: `memory/${kind}-invalid`, message })
  }
  if (!isObject(input)) {
    errors.push({ path: '', code: `memory/${kind}-invalid`, message: `memory ${kind} must be an object` })
    return { errors, warnings, x: null }
  }
  const x = input
  if (typeof x['id'] !== 'string' || !ID_PATTERN.test(x['id'])) bad('id', `id must be kebab-case (${String(ID_PATTERN)})`)
  if (typeof x['version'] !== 'number' || !Number.isInteger(x['version']) || x['version'] < 1) bad('version', 'version must be a positive integer')
  if (typeof x['title'] !== 'string' || x['title'].trim() === '') bad('title', 'title must be a non-empty string')
  if (x['description'] !== undefined && typeof x['description'] !== 'string') bad('description', 'description must be a string when present')
  validateLifecycle(x['lifecycle'], bad)
  if (typeof x['deterministic'] !== 'boolean') bad('deterministic', 'deterministic must be declared (boolean)')
  if (typeof x['usesModel'] !== 'boolean') bad('usesModel', 'usesModel must be declared (boolean)')
  if (typeof x['run'] !== 'function') bad('run', 'run must be a function')
  const settingsCheck = validateSettingsSchema(x['settings'])
  for (const issue of settingsCheck.errors) errors.push(issue)
  if (x['deterministic'] === true && x['usesModel'] === true) warnings.push('deterministic=true with usesModel=true: the host will not cache this algorithm')
  return { errors, warnings, x }
}

function validateLifecycle(value: unknown, bad: (path: string, message: string) => void): void {
  if (value === undefined) return
  if (!isObject(value)) {
    bad('lifecycle', 'lifecycle must be an object when present')
    return
  }
  const stage = value['stage']
  if (typeof stage !== 'string' || !(LIFECYCLE_STAGES as readonly string[]).includes(stage)) {
    bad('lifecycle.stage', `lifecycle.stage must be one of ${LIFECYCLE_STAGES.join('|')}`)
  }
  if (typeof value['since'] !== 'string' || value['since'].trim() === '') bad('lifecycle.since', 'lifecycle.since must be a non-empty string')
  const isDefault = value['default']
  if (isDefault !== undefined && typeof isDefault !== 'boolean') {
    bad('lifecycle.default', 'lifecycle.default must be a boolean when present')
  } else if (isDefault === true && stage !== 'recommended') {
    bad('lifecycle.default', 'only recommended algorithms can be the default')
  }
  const replacedBy = value['replacedBy']
  if (replacedBy !== undefined && replacedBy !== null && (typeof replacedBy !== 'string' || !ID_PATTERN.test(replacedBy))) {
    bad('lifecycle.replacedBy', 'lifecycle.replacedBy must be a kebab-case id or null when present')
  }
  const removeAfter = value['removeAfter']
  if (removeAfter !== undefined && removeAfter !== null && (typeof removeAfter !== 'string' || removeAfter.trim() === '')) {
    bad('lifecycle.removeAfter', 'lifecycle.removeAfter must be a non-empty string or null when present')
  }
  const note = value['note']
  if (note !== undefined && note !== null && typeof note !== 'string') bad('lifecycle.note', 'lifecycle.note must be a string when present')
  if (stage === 'deprecated' && !(typeof replacedBy === 'string' && replacedBy !== '') && !(typeof note === 'string' && note.trim() !== '')) {
    bad('lifecycle.replacedBy', 'deprecated algorithms need replacedBy or note')
  }
}

export function validateMemoryExtractor(input: unknown): ValidationResult {
  const common = validateAlgorithmCommon(input, 'extractor')
  return { ok: common.errors.length === 0, errors: common.errors, warnings: common.warnings }
}

export function defineMemoryExtractor(input: MemoryExtractorDefinition): MemoryExtractor {
  const check = validateMemoryExtractor(input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(first?.code ?? 'memory/extractor-invalid', `memory extractor invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
  }
  const settings = input.settings
  if (settings !== undefined) {
    Object.freeze(settings.fields)
    for (const field of Object.values(settings.fields)) Object.freeze(field)
    Object.freeze(settings)
  }
  return Object.freeze({ ...input })
}

export function validateMemoryRecaller(input: unknown): ValidationResult {
  const common = validateAlgorithmCommon(input, 'recaller')
  return { ok: common.errors.length === 0, errors: common.errors, warnings: common.warnings }
}

export function defineMemoryRecaller(input: MemoryRecallerDefinition): MemoryRecaller {
  const check = validateMemoryRecaller(input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(first?.code ?? 'memory/recaller-invalid', `memory recaller invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
  }
  const settings = input.settings
  if (settings !== undefined) {
    Object.freeze(settings.fields)
    for (const field of Object.values(settings.fields)) Object.freeze(field)
    Object.freeze(settings)
  }
  return Object.freeze({ ...input })
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function validateExtractionResult(result: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'memory/invalid-result', message })
  }
  if (!isObject(result)) return { ok: false, errors: [{ path: '', code: 'memory/invalid-result', message: 'result must be an object' }] }
  const claims = result['claims']
  if (!Array.isArray(claims)) {
    bad('claims', 'claims must be an array')
  } else {
    claims.forEach((claim, index) => {
      if (!isObject(claim)) {
        bad(`claims[${index}]`, 'claim must be an object')
        return
      }
      if (typeof claim['text'] !== 'string' || claim['text'].trim() === '') bad(`claims[${index}].text`, 'text must be a non-empty string')
      if (claim['kind'] !== undefined && !(CLAIM_KINDS as readonly unknown[]).includes(claim['kind'])) bad(`claims[${index}].kind`, `kind must be one of ${CLAIM_KINDS.join('|')}`)
    })
  }
  return { ok: errors.length === 0, errors }
}

export function validateRecallResult(result: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'memory/invalid-result', message })
  }
  if (!isObject(result)) return { ok: false, errors: [{ path: '', code: 'memory/invalid-result', message: 'result must be an object' }] }
  const hits = result['hits']
  if (!Array.isArray(hits)) {
    bad('hits', 'hits must be an array')
  } else {
    hits.forEach((hit, index) => {
      if (!isObject(hit)) {
        bad(`hits[${index}]`, 'hit must be an object')
        return
      }
      if (!isObject(hit['claim'])) bad(`hits[${index}].claim`, 'claim must be an object')
      if (typeof hit['score'] !== 'number' || !Number.isFinite(hit['score'])) bad(`hits[${index}].score`, 'score must be a finite number')
    })
  }
  return { ok: errors.length === 0, errors }
}

export type ExtractionOutcome =
  | { readonly ok: true; readonly result: ExtractionResult }
  | { readonly ok: false; readonly reason: 'algorithm-error' | 'invalid-result'; readonly message: string }

export async function runMemoryExtractor(
  extractor: MemoryExtractor,
  request: ExtractionRequest,
  ports?: MemoryPorts,
): Promise<ExtractionOutcome> {
  let result: ExtractionResult
  try {
    result = await extractor.run(request, ports)
  } catch (error) {
    return { ok: false, reason: 'algorithm-error', message: describeError(error) }
  }
  const valid = validateExtractionResult(result)
  if (!valid.ok) {
    const first = valid.errors[0]
    return { ok: false, reason: 'invalid-result', message: first ? `${first.path}: ${first.message}` : 'invalid extraction result' }
  }
  return { ok: true, result }
}

export type RecallOutcome =
  | { readonly ok: true; readonly result: RecallResult }
  | { readonly ok: false; readonly reason: 'algorithm-error' | 'invalid-result'; readonly message: string }

export async function runMemoryRecaller(
  recaller: MemoryRecaller,
  request: RecallRequest,
  store: ClaimStorePort,
  ports?: MemoryPorts,
): Promise<RecallOutcome> {
  let result: RecallResult
  try {
    result = await recaller.run(request, store, ports)
  } catch (error) {
    return { ok: false, reason: 'algorithm-error', message: describeError(error) }
  }
  const valid = validateRecallResult(result)
  if (!valid.ok) {
    const first = valid.errors[0]
    return { ok: false, reason: 'invalid-result', message: first ? `${first.path}: ${first.message}` : 'invalid recall result' }
  }
  return { ok: true, result }
}

export * from './lifecycle.js'
