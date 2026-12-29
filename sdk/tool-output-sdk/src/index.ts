/**
 * @morning-start/dsh-context-tool-output-sdk
 *
 * Contract for tool-output interceptors. The bundle runtime owns the hook,
 * registration, ordering and truncation configuration; an interceptor only
 * transforms one tool result at a time.
 */

export const TOOL_OUTPUT_SDK_VERSION = '0.1.0'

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

/** One tool result as seen by an interceptor. */
export interface ToolOutputInput {
  readonly toolName: string
  readonly text: string
  readonly meta?: Readonly<Record<string, unknown>>
}

/** Return value of an interceptor; `changed` is advisory, the runtime compares text. */
export interface ToolOutputResult {
  readonly text: string
  readonly changed?: boolean
  readonly notes?: readonly string[]
}

export type ToolOutputInterceptResult = ToolOutputResult | null | undefined | void

export type ToolOutputInterceptorRun = (
  input: ToolOutputInput,
) => ToolOutputInterceptResult | Promise<ToolOutputInterceptResult>

export interface ToolOutputInterceptor {
  /** Stable id, unique inside one pipeline. */
  readonly id: string
  /** Optional interceptor version for diagnostics. */
  readonly version?: number
  readonly title?: string
  readonly description?: string
  /** Ascending order; lower runs first. */
  readonly order: number
  readonly intercept: ToolOutputInterceptorRun
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function validateToolOutputInterceptor(input: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'tool-output/interceptor-invalid', message })
  }
  if (!isObject(input)) {
    bad('', 'interceptor must be an object')
    return { ok: false, errors }
  }
  if (typeof input['id'] !== 'string' || input['id'].trim() === '') bad('id', 'id must be a non-empty string')
  if (input['version'] !== undefined && (typeof input['version'] !== 'number' || !Number.isInteger(input['version']) || input['version'] < 1)) {
    bad('version', 'version must be a positive integer when present')
  }
  if (input['title'] !== undefined && typeof input['title'] !== 'string') bad('title', 'title must be a string when present')
  if (input['description'] !== undefined && typeof input['description'] !== 'string') bad('description', 'description must be a string when present')
  if (typeof input['order'] !== 'number' || !Number.isFinite(input['order'])) bad('order', 'order must be a finite number')
  if (typeof input['intercept'] !== 'function') bad('intercept', 'intercept must be a function')
  return { ok: errors.length === 0, errors }
}

export function defineToolOutputInterceptor(input: ToolOutputInterceptor): ToolOutputInterceptor {
  const check = validateToolOutputInterceptor(input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(
      first?.code ?? 'tool-output/interceptor-invalid',
      `tool-output interceptor invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`,
      first?.path ?? '',
    )
  }
  return Object.freeze({ ...input })
}

export function validateToolOutputResult(result: unknown): ValidationResult {
  if (result === undefined || result === null) return { ok: true, errors: [] }
  const errors: ContractIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'tool-output/invalid-result', message })
  }
  if (!isObject(result)) {
    bad('', 'result must be an object, null, undefined or void')
    return { ok: false, errors }
  }
  if (typeof result['text'] !== 'string') bad('text', 'text must be a string')
  if (result['changed'] !== undefined && typeof result['changed'] !== 'boolean') bad('changed', 'changed must be a boolean when present')
  if (result['notes'] !== undefined && (!Array.isArray(result['notes']) || result['notes'].some((note) => typeof note !== 'string'))) {
    bad('notes', 'notes must be an array of strings when present')
  }
  return { ok: errors.length === 0, errors }
}

export type ToolOutputInterceptorOutcome =
  | { readonly ok: true; readonly result: ToolOutputResult | undefined }
  | { readonly ok: false; readonly reason: 'algorithm-error' | 'invalid-result'; readonly message: string }

/** Run one interceptor and never throw; the pipeline can isolate its errors. */
export async function runToolOutputInterceptor(
  interceptor: ToolOutputInterceptor,
  input: ToolOutputInput,
): Promise<ToolOutputInterceptorOutcome> {
  let result
  try {
    result = await interceptor.intercept(input)
  } catch (error) {
    return { ok: false, reason: 'algorithm-error', message: error instanceof Error ? error.message : String(error) }
  }
  const valid = validateToolOutputResult(result)
  if (!valid.ok) {
    const first = valid.errors[0]
    return { ok: false, reason: 'invalid-result', message: first ? `${first.path}: ${first.message}` : 'invalid tool output result' }
  }
  return { ok: true, result: result === null || result === undefined ? undefined : result }
}

export type { ContractError as ToolOutputContractError }
