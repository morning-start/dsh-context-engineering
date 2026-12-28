/**
 * @morning-start/dsh-context-sdk
 *
 * Common context contract shared by the framework core, strategy authors and
 * backend adapters. It imports nothing: no host, no store implementation and
 * no built-in strategy.
 */

export const CONTEXT_SDK_VERSION = '0.1.0'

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

/** A single model-visible unit of context. */
export interface ContextItem {
  readonly id: string
  readonly source: string
  readonly kind: string
  readonly content: string
  readonly tokens: number
  readonly priority: number
  readonly scope: string
  readonly provenance?: readonly string[]
  readonly derivedFrom?: readonly string[]
  readonly recoverable: boolean
  readonly retention?: string
  readonly metadata?: Readonly<Record<string, unknown>>
}

export type ContextProposalOp =
  | { readonly type: 'add'; readonly item: ContextItem }
  | { readonly type: 'replace'; readonly itemId: string; readonly item: ContextItem }
  | { readonly type: 'remove'; readonly itemId: string }
  | { readonly type: 'reorder'; readonly itemIds: readonly string[] }
  | { readonly type: 'annotate'; readonly itemId: string; readonly metadata: Readonly<Record<string, unknown>> }

/** A strategy's proposal. The core validates, budgets and commits it. */
export interface ContextProposal {
  readonly ops: readonly ContextProposalOp[]
  readonly evidence?: Readonly<Record<string, unknown>>
}

export interface ContextBudget {
  /** Total token budget for this context run. */
  readonly limitTokens: number
  /** Optional tokens kept for later stages. */
  readonly reserveTokens?: number
}

export interface ContextBudgetDecision {
  readonly allowed: boolean
  readonly inputTokens: number
  readonly outputTokens: number
  readonly limitTokens: number
  readonly reason?: 'over-budget'
}

export type ContextTraceDecision = 'commit' | 'noop' | 'fallback'

export type ContextTraceEventType =
  | 'strategy-start'
  | 'strategy-end'
  | 'strategy-error'
  | 'budget-reject'
  | 'commit'
  | 'fallback'

export interface ContextTraceEvent {
  readonly at: number
  readonly type: ContextTraceEventType
  readonly strategyId?: string
  readonly message?: string
}

export interface ContextTrace {
  readonly id: string
  readonly at: number
  readonly stage: string
  readonly inputTokens: number
  readonly outputTokens: number
  readonly budgetTokens: number
  readonly decision: ContextTraceDecision
  readonly strategyIds: readonly string[]
  readonly events: readonly ContextTraceEvent[]
}

export type ContextRunReason =
  | 'committed'
  | 'noop'
  | 'no-strategy'
  | 'strategy-failed'
  | 'store-failed'
  | 'invalid-proposal'
  | 'over-budget'

export interface ContextRunResult {
  readonly items: readonly ContextItem[]
  readonly changed: boolean
  readonly trace: ContextTrace
  readonly reason: ContextRunReason
}

/** Store port: originals and derived items are addressed by stable item id. */
export interface ContextStorePort {
  put(item: ContextItem): void | Promise<void>
  get(id: string): ContextItem | undefined | Promise<ContextItem | undefined>
  /** Optional listing capability used by the unified retrieval interface. */
  list?(query?: ContextStoreQuery): readonly ContextItem[] | Promise<readonly ContextItem[]>
}

export interface ContextStoreQuery {
  readonly idPrefix?: string
  readonly source?: string
  readonly kind?: string
  readonly scope?: string
  readonly limit?: number
}

export interface ContextStrategyInput {
  readonly stage: string
  readonly item: ContextItem
  readonly settings?: Readonly<Record<string, unknown>>
  readonly budget: ContextBudget
}

export interface ContextStrategyPorts {
  readonly now?: () => number
  readonly store?: ContextStorePort
}

export interface ContextStrategy {
  readonly id: string
  readonly version: number
  readonly stage: string
  readonly title: string
  readonly description?: string
  readonly deterministic: boolean
  readonly usesModel: boolean
  /** Ascending order inside a stage; lower runs first. */
  readonly order?: number
  readonly settings?: SettingsSchema
  plan(
    input: ContextStrategyInput,
    ports: ContextStrategyPorts,
  ): Promise<ContextProposal> | ContextProposal
}

export type ContextStrategyOutcome =
  | { readonly ok: true; readonly proposal: ContextProposal }
  | { readonly ok: false; readonly reason: 'strategy-error' | 'invalid-proposal'; readonly message: string }

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function pushIssue(issues: ContractIssue[], path: string, code: string, message: string): void {
  issues.push({ path, code, message })
}

export function validateContextItem(value: unknown, basePath = 'item'): ValidationResult {
  const errors: ContractIssue[] = []
  if (!isObject(value)) {
    pushIssue(errors, basePath, 'context/item-invalid', 'item must be an object')
    return { ok: false, errors }
  }
  if (!isNonEmptyString(value['id'])) pushIssue(errors, `${basePath}.id`, 'context/id-invalid', 'id must be a non-empty string')
  if (!isNonEmptyString(value['source'])) pushIssue(errors, `${basePath}.source`, 'context/source-invalid', 'source must be a non-empty string')
  if (!isNonEmptyString(value['kind'])) pushIssue(errors, `${basePath}.kind`, 'context/kind-invalid', 'kind must be a non-empty string')
  if (typeof value['content'] !== 'string') pushIssue(errors, `${basePath}.content`, 'context/content-invalid', 'content must be a string')
  if (typeof value['tokens'] !== 'number' || !Number.isFinite(value['tokens']) || value['tokens'] < 0) {
    pushIssue(errors, `${basePath}.tokens`, 'context/tokens-invalid', 'tokens must be a non-negative finite number')
  }
  if (typeof value['priority'] !== 'number' || !Number.isFinite(value['priority'])) {
    pushIssue(errors, `${basePath}.priority`, 'context/priority-invalid', 'priority must be a finite number')
  }
  if (!isNonEmptyString(value['scope'])) pushIssue(errors, `${basePath}.scope`, 'context/scope-invalid', 'scope must be a non-empty string')
  if (typeof value['recoverable'] !== 'boolean') pushIssue(errors, `${basePath}.recoverable`, 'context/recoverable-invalid', 'recoverable must be a boolean')
  if (value['provenance'] !== undefined && !isStringArray(value['provenance'])) {
    pushIssue(errors, `${basePath}.provenance`, 'context/provenance-invalid', 'provenance must be an array of strings')
  }
  if (value['derivedFrom'] !== undefined && !isStringArray(value['derivedFrom'])) {
    pushIssue(errors, `${basePath}.derivedFrom`, 'context/derivedFrom-invalid', 'derivedFrom must be an array of strings')
  }
  if (value['retention'] !== undefined && typeof value['retention'] !== 'string') {
    pushIssue(errors, `${basePath}.retention`, 'context/retention-invalid', 'retention must be a string when present')
  }
  if (value['metadata'] !== undefined && !isObject(value['metadata'])) {
    pushIssue(errors, `${basePath}.metadata`, 'context/metadata-invalid', 'metadata must be an object when present')
  }
  return { ok: errors.length === 0, errors }
}

export function validateContextProposal(value: unknown, basePath = 'proposal'): ValidationResult {
  const errors: ContractIssue[] = []
  if (!isObject(value)) {
    pushIssue(errors, basePath, 'context/proposal-invalid', 'proposal must be an object')
    return { ok: false, errors }
  }
  if (!Array.isArray(value['ops'])) {
    pushIssue(errors, `${basePath}.ops`, 'context/ops-invalid', 'ops must be an array')
    return { ok: false, errors }
  }
  value['ops'].forEach((candidate, index) => {
    const path = `${basePath}.ops[${index}]`
    if (!isObject(candidate)) {
      pushIssue(errors, path, 'context/op-invalid', 'operation must be an object')
      return
    }
    const type = candidate['type']
    if (type === 'add') {
      const item = validateContextItem(candidate['item'], `${path}.item`)
      errors.push(...item.errors)
      return
    }
    if (type === 'replace') {
      if (!isNonEmptyString(candidate['itemId'])) pushIssue(errors, `${path}.itemId`, 'context/itemId-invalid', 'itemId must be a non-empty string')
      const item = validateContextItem(candidate['item'], `${path}.item`)
      errors.push(...item.errors)
      return
    }
    if (type === 'remove') {
      if (!isNonEmptyString(candidate['itemId'])) pushIssue(errors, `${path}.itemId`, 'context/itemId-invalid', 'itemId must be a non-empty string')
      return
    }
    if (type === 'reorder') {
      if (!isStringArray(candidate['itemIds'])) pushIssue(errors, `${path}.itemIds`, 'context/itemIds-invalid', 'itemIds must be an array of strings')
      return
    }
    if (type === 'annotate') {
      if (!isNonEmptyString(candidate['itemId'])) pushIssue(errors, `${path}.itemId`, 'context/itemId-invalid', 'itemId must be a non-empty string')
      if (!isObject(candidate['metadata'])) pushIssue(errors, `${path}.metadata`, 'context/metadata-invalid', 'metadata must be an object')
      return
    }
    pushIssue(errors, `${path}.type`, 'context/op-type-invalid', 'type must be add|replace|remove|reorder|annotate')
  })
  return { ok: errors.length === 0, errors }
}

function validateSettingsSchema(value: unknown, basePath = 'settings'): ValidationResult {
  const errors: ContractIssue[] = []
  if (value === undefined) return { ok: true, errors }
  if (!isObject(value) || !isObject(value['fields'])) {
    pushIssue(errors, basePath, 'context/settings-invalid', 'settings must be an object with a fields object')
    return { ok: false, errors }
  }
  for (const [key, field] of Object.entries(value['fields'])) {
    if (!isObject(field) || (field['type'] !== 'number' && field['type'] !== 'boolean' && field['type'] !== 'string')) {
      pushIssue(errors, `${basePath}.fields.${key}.type`, 'context/settings-field-invalid', 'field type must be number|boolean|string')
    }
  }
  return { ok: errors.length === 0, errors }
}

export function validateContextStrategy(value: unknown, basePath = 'strategy'): ValidationResult {
  const errors: ContractIssue[] = []
  if (!isObject(value)) {
    pushIssue(errors, basePath, 'context/strategy-invalid', 'strategy must be an object')
    return { ok: false, errors }
  }
  if (!isNonEmptyString(value['id'])) pushIssue(errors, `${basePath}.id`, 'context/id-invalid', 'id must be a non-empty string')
  if (typeof value['version'] !== 'number' || !Number.isInteger(value['version']) || value['version'] < 1) {
    pushIssue(errors, `${basePath}.version`, 'context/version-invalid', 'version must be a positive integer')
  }
  if (!isNonEmptyString(value['stage'])) pushIssue(errors, `${basePath}.stage`, 'context/stage-invalid', 'stage must be a non-empty string')
  if (!isNonEmptyString(value['title'])) pushIssue(errors, `${basePath}.title`, 'context/title-invalid', 'title must be a non-empty string')
  if (typeof value['deterministic'] !== 'boolean') pushIssue(errors, `${basePath}.deterministic`, 'context/deterministic-invalid', 'deterministic must be a boolean')
  if (typeof value['usesModel'] !== 'boolean') pushIssue(errors, `${basePath}.usesModel`, 'context/usesModel-invalid', 'usesModel must be a boolean')
  if (value['order'] !== undefined && (typeof value['order'] !== 'number' || !Number.isFinite(value['order']))) {
    pushIssue(errors, `${basePath}.order`, 'context/order-invalid', 'order must be a finite number when present')
  }
  if (typeof value['plan'] !== 'function') pushIssue(errors, `${basePath}.plan`, 'context/plan-invalid', 'plan must be a function')
  if (value['description'] !== undefined && typeof value['description'] !== 'string') {
    pushIssue(errors, `${basePath}.description`, 'context/description-invalid', 'description must be a string when present')
  }
  const settings = validateSettingsSchema(value['settings'], `${basePath}.settings`)
  errors.push(...settings.errors)
  return { ok: errors.length === 0, errors }
}

export function defineContextStrategy(input: ContextStrategy): ContextStrategy {
  const check = validateContextStrategy(input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(
      first?.code ?? 'context/strategy-invalid',
      `context strategy invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`,
      first?.path ?? '',
    )
  }
  return Object.freeze({ ...input })
}

/** Run one strategy and never throw; the core decides whether to commit the proposal. */
export async function runContextStrategy(
  strategy: ContextStrategy,
  input: ContextStrategyInput,
  ports: ContextStrategyPorts = {},
): Promise<ContextStrategyOutcome> {
  let proposal: ContextProposal
  try {
    proposal = await strategy.plan(input, ports)
  } catch (error) {
    return { ok: false, reason: 'strategy-error', message: error instanceof Error ? error.message : String(error) }
  }
  const check = validateContextProposal(proposal)
  if (!check.ok) {
    const first = check.errors[0]
    return { ok: false, reason: 'invalid-proposal', message: first ? `${first.path}: ${first.message}` : 'invalid proposal' }
  }
  return { ok: true, proposal }
}
