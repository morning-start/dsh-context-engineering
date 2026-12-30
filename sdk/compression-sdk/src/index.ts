/**
 * @morning-start/dsh-context-compression-sdk
 *
 * The contract between the compression engine and a compression algorithm
 * author. It imports nothing: no host, no engine, no built-in algorithms.
 */

export const COMPRESSION_SDK_VERSION = '0.1.0'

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
  /** Error-level issues. Warnings are collected in `warnings` instead. */
  readonly errors: readonly ContractIssue[]
  readonly warnings?: readonly string[]
}

/** Kebab-case id, globally unique per kind inside a registry. */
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

/** A deliberately small settings schema: enough for a settings page, nothing more. */
export interface SettingsSchema {
  readonly fields: Readonly<Record<string, SettingsFieldSchema>>
}

export type AlgorithmSettings = Readonly<Record<string, unknown>>

export interface UsageSnapshot {
  readonly promptTokens: number
  readonly windowTokens: number
}

export interface CompressibleMessage {
  /** Host sequence number. The engine uses it to address the replaced range. */
  readonly seq: number
  readonly role: string
  readonly text: string
}

export interface CompressionRequest {
  readonly sessionId: string
  readonly messages: readonly CompressibleMessage[]
  readonly usage?: UsageSnapshot
  /** The size the compressed history should fit in, when known. */
  readonly targetTokens?: number
  readonly settings?: AlgorithmSettings
}

export interface CompressionResult {
  /** Text that survives in history in place of `replacedSeqs`. Empty = nothing to compress. */
  readonly digest: string
  readonly replacedSeqs: readonly number[]
  readonly keptSeqs?: readonly number[]
  readonly meta?: Readonly<Record<string, unknown>>
}

export interface ModelPrompt {
  readonly system?: string
  readonly user: string
  readonly maxTokens?: number
}

/** The only model surface an algorithm may assume. The host decides how it is fulfilled. */
export interface ModelPort {
  complete(prompt: ModelPrompt): Promise<string> | string
}

/**
 * Optional per-session state for stateful compression algorithms (for example
 * a hierarchical summary tree). The host decides where and how long it lives;
 * algorithms treat it as opaque JSON values keyed by session and state key.
 */
export interface CompressionStatePort {
  load(sessionId: string, key: string): unknown
  save(sessionId: string, key: string, value: unknown): void
}

export interface CompressionPorts {
  readonly model?: ModelPort
  readonly now?: () => number
  readonly state?: CompressionStatePort
}

export type CompressionRun = (
  request: CompressionRequest,
  ports?: CompressionPorts,
) => Promise<CompressionResult> | CompressionResult

/** Optional per-algorithm overrides for the automatic compression gates. */
export interface CompressionAutoTrigger {
  /** Overrides the policy pressure threshold for this algorithm, in (0,1). */
  readonly pressureThreshold?: number
  /** Overrides the absolute growth floor for this algorithm; 0 disables the floor. */
  readonly growthFloorTokens?: number
}

export interface CompressionAlgorithmDefinition {
  readonly id: string
  /** Positive integer. Change the semantics, bump the version. */
  readonly version: number
  readonly title: string
  readonly description?: string
  /** Lifecycle / maturity metadata used by selection UI. Missing means stable. */
  readonly lifecycle?: AlgorithmLifecycle
  /** Explicit: a user choosing an algorithm should see whether it calls a model. */
  readonly deterministic: boolean
  readonly usesModel: boolean
  /** Optional overrides used only by the automatic compression path. */
  readonly autoTrigger?: CompressionAutoTrigger
  readonly lossless?: boolean
  readonly settings?: SettingsSchema
  readonly run: CompressionRun
}

export type CompressionAlgorithm = CompressionAlgorithmDefinition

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
  if (value['type'] !== 'number' && value['type'] !== 'boolean' && value['type'] !== 'string') {
    bad(`${path}.type`, 'type must be number|boolean|string')
  }
  if (value['description'] !== undefined && typeof value['description'] !== 'string') {
    bad(`${path}.description`, 'description must be a string when present')
  }
  const type = value['type']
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
    if (bound !== undefined && (typeof bound !== 'number' || !Number.isFinite(bound))) {
      bad(`${path}.${key}`, `${key} must be a finite number when present`)
    }
  }
  if (value['min'] !== undefined && value['max'] !== undefined) {
    if (typeof value['min'] === 'number' && typeof value['max'] === 'number' && value['min'] > value['max']) {
      bad(`${path}.min`, 'min must not exceed max')
    }
  }
  const allowed = value['enum']
  if (allowed !== undefined) {
    if (!Array.isArray(allowed) || allowed.length === 0 || allowed.some((x) => typeof x !== 'string' && typeof x !== 'number')) {
      bad(`${path}.enum`, 'enum must be a non-empty array of strings or numbers')
    }
  }
  if (type === 'boolean' || type === 'string') {
    if (value['min'] !== undefined) bad(`${path}.min`, 'min is only valid on number fields')
    if (value['max'] !== undefined) bad(`${path}.max`, 'max is only valid on number fields')
  }
}

export function validateSettingsSchema(value: unknown, basePath = 'settings'): ValidationResult {
  const errors: ContractIssue[] = []
  if (value === undefined) return { ok: true, errors: [] }
  if (!isObject(value)) {
    return { ok: false, errors: [{ path: basePath, code: 'settings/invalid', message: 'settings schema must be an object' }] }
  }
  const fields = value['fields']
  if (!isObject(fields)) {
    return { ok: false, errors: [{ path: `${basePath}.fields`, code: 'settings/invalid', message: 'fields must be an object' }] }
  }
  for (const [key, field] of Object.entries(fields)) {
    validateFieldSchema(`${basePath}.fields.${key}`, field, errors)
  }
  return { ok: errors.length === 0, errors }
}

/**
 * Check user settings against the algorithm's schema without throwing.
 * Unknown keys are ignored by normalization but reported here.
 */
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
  for (const key of Object.keys(provided)) {
    if (!(key in schema.fields)) bad(`${basePath}.${key}`, `unknown setting: ${key}`)
  }
  for (const [key, field] of Object.entries(schema.fields)) {
    const value = provided[key] ?? field.default
    if (value === undefined) {
      if (field.type === 'number') {
        // A number without default or value is simply not set; no error.
      }
      continue
    }
    if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        bad(`${basePath}.${key}`, 'must be a finite number')
        continue
      }
      if (field.min !== undefined && value < field.min) bad(`${basePath}.${key}`, `must be >= ${field.min}`)
      if (field.max !== undefined && value > field.max) bad(`${basePath}.${key}`, `must be <= ${field.max}`)
    } else if (field.type === 'boolean') {
      if (typeof value !== 'boolean') bad(`${basePath}.${key}`, 'must be a boolean')
    } else if (field.type === 'string') {
      if (typeof value !== 'string') bad(`${basePath}.${key}`, 'must be a string')
    }
    if (field.enum !== undefined && !(field.enum as readonly unknown[]).includes(value)) {
      bad(`${basePath}.${key}`, `must be one of ${field.enum.map(String).join('|')}`)
    }
  }
  return { ok: errors.length === 0, errors }
}

/** Merge defaults into user settings. Throws ContractError on invalid input. */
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

export function validateCompressionAlgorithm(input: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  const warnings: string[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'compression/invalid', message })
  }
  if (!isObject(input)) {
    return { ok: false, errors: [{ path: '', code: 'compression/invalid', message: 'compression algorithm must be an object' }], warnings }
  }
  const x = input
  if (typeof x['id'] !== 'string' || !ID_PATTERN.test(x['id'])) bad('id', `id must be kebab-case (${String(ID_PATTERN)})`)
  if (typeof x['version'] !== 'number' || !Number.isInteger(x['version']) || x['version'] < 1) bad('version', 'version must be a positive integer')
  if (typeof x['title'] !== 'string' || x['title'].trim() === '') bad('title', 'title must be a non-empty string')
  if (x['description'] !== undefined && typeof x['description'] !== 'string') bad('description', 'description must be a string when present')
  validateLifecycle(x['lifecycle'], bad)
  if (typeof x['deterministic'] !== 'boolean') bad('deterministic', 'deterministic must be declared (boolean)')
  if (typeof x['usesModel'] !== 'boolean') bad('usesModel', 'usesModel must be declared (boolean)')
  validateAutoTrigger(x['autoTrigger'], bad)
  if (x['lossless'] !== undefined && typeof x['lossless'] !== 'boolean') bad('lossless', 'lossless must be a boolean when present')
  if (typeof x['run'] !== 'function') bad('run', 'run must be a function')
  const settingsCheck = validateSettingsSchema(x['settings'])
  for (const issue of settingsCheck.errors) errors.push(issue)
  if (x['deterministic'] === true && x['usesModel'] === true) {
    warnings.push('deterministic=true with usesModel=true: the host will not cache this algorithm')
  }
  return { ok: errors.length === 0, errors, warnings }
}

function validateAutoTrigger(value: unknown, bad: (path: string, message: string) => void): void {
  if (value === undefined) return
  if (!isObject(value)) {
    bad('autoTrigger', 'autoTrigger must be an object when present')
    return
  }
  const pressure = value['pressureThreshold']
  if (pressure !== undefined && !(typeof pressure === 'number' && Number.isFinite(pressure) && pressure > 0 && pressure < 1)) {
    bad('autoTrigger.pressureThreshold', 'pressureThreshold must be a number in (0,1)')
  }
  const growth = value['growthFloorTokens']
  if (growth !== undefined && !(typeof growth === 'number' && Number.isInteger(growth) && growth >= 0)) {
    bad('autoTrigger.growthFloorTokens', 'growthFloorTokens must be a non-negative integer')
  }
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

/** Validate, freeze, and return the descriptor. Throws ContractError with the first problem. */
export function defineCompressionAlgorithm(input: CompressionAlgorithmDefinition): CompressionAlgorithm {
  const check = validateCompressionAlgorithm(input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(first?.code ?? 'compression/invalid', `compression algorithm invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
  }
  const settings = input.settings
  if (settings !== undefined) {
    Object.freeze(settings.fields)
    for (const field of Object.values(settings.fields)) Object.freeze(field)
    Object.freeze(settings)
  }
  return Object.freeze({ ...input }) as CompressionAlgorithm
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Run one algorithm call. Never throws: failures are surfaced as `{ ok: false }`
 * so the engine can fall back or leave history untouched.
 */
export type CompressionRunOutcome =
  | { readonly ok: true; readonly result: CompressionResult }
  | { readonly ok: false; readonly reason: 'algorithm-error' | 'invalid-result'; readonly message: string }

export async function runCompressionAlgorithm(
  algorithm: CompressionAlgorithm,
  request: CompressionRequest,
  ports?: CompressionPorts,
): Promise<CompressionRunOutcome> {
  let result: CompressionResult
  try {
    result = await algorithm.run(request, ports)
  } catch (error) {
    return { ok: false, reason: 'algorithm-error', message: describeError(error) }
  }
  const valid = validateCompressionResult(result)
  if (!valid.ok) {
    const first = valid.errors[0]
    return { ok: false, reason: 'invalid-result', message: first ? `${first.path}: ${first.message}` : 'invalid compression result' }
  }
  return { ok: true, result }
}

export function validateCompressionResult(result: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'compression/invalid-result', message })
  }
  if (!isObject(result)) {
    return { ok: false, errors: [{ path: '', code: 'compression/invalid-result', message: 'result must be an object' }] }
  }
  if (typeof result['digest'] !== 'string') bad('digest', 'digest must be a string')
  const replaced = result['replacedSeqs']
  if (!Array.isArray(replaced) || replaced.some((seq) => typeof seq !== 'number' || !Number.isInteger(seq))) {
    bad('replacedSeqs', 'replacedSeqs must be an array of integer sequence numbers')
  }
  const kept = result['keptSeqs']
  if (kept !== undefined && (!Array.isArray(kept) || kept.some((seq) => typeof seq !== 'number' || !Number.isInteger(seq)))) {
    bad('keptSeqs', 'keptSeqs must be an array of integer sequence numbers when present')
  }
  return { ok: errors.length === 0, errors }
}
