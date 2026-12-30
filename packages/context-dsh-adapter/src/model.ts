import { getService, type DshPluginContext } from './context.js'

/**
 * Host model adapter shared by the compression and memory rows. Algorithms only
 * see `complete(prompt) -> text`; provider/model selection and streaming stay
 * with the DSH host. Selection is read on every call so the port follows the
 * user's current default model.
 */

export interface HostModelPrompt {
  readonly system?: string
  readonly user: string
  readonly maxTokens?: number
}

export interface HostModelPort {
  complete(prompt: HostModelPrompt): Promise<string>
}

export interface HostModelPortOptions {
  /** The host role this port serves; used by the compression and memory rows independently. */
  readonly role?: ModelRole
  /** The row's `model` object. Missing/invalid values read as the safe follow defaults. */
  readonly config?: unknown
  /** Compatibility override for callers that constructed the old port directly. */
  readonly temperature?: number
}

export const MODEL_ROLES = ['compression', 'memory'] as const
export type ModelRole = (typeof MODEL_ROLES)[number]

export interface ModelRoleConfig {
  readonly mode: 'follow' | 'fixed'
  readonly provider: string
  readonly model: string
  readonly maxTokens: number
  readonly temperature: number
}

export const DEFAULT_MODEL_ROLE_CONFIG: ModelRoleConfig = Object.freeze({
  mode: 'follow',
  provider: '',
  model: '',
  maxTokens: 1024,
  temperature: 0,
})

/** Read-side normalization: corrupt/legacy values fall back instead of breaking a row. */
export function normalizeModelRoleConfig(input: unknown): ModelRoleConfig {
  const raw = isObject(input) ? input : {}
  return {
    mode: raw['mode'] === 'fixed' ? 'fixed' : 'follow',
    provider: typeof raw['provider'] === 'string' ? raw['provider'].trim() : '',
    model: typeof raw['model'] === 'string' ? raw['model'].trim() : '',
    maxTokens: typeof raw['maxTokens'] === 'number' && Number.isInteger(raw['maxTokens'])
      && raw['maxTokens'] > 0 && raw['maxTokens'] <= 1_000_000
      ? raw['maxTokens']
      : DEFAULT_MODEL_ROLE_CONFIG.maxTokens,
    temperature: typeof raw['temperature'] === 'number' && Number.isFinite(raw['temperature'])
      && raw['temperature'] >= 0 && raw['temperature'] <= 2
      ? raw['temperature']
      : DEFAULT_MODEL_ROLE_CONFIG.temperature,
  }
}

/** Strict validation for a complete role object after normalization. */
export function modelRoleConfigError(input: unknown): string | undefined {
  if (!isObject(input)) return 'model config must be an object'
  const allowed = new Set(['mode', 'provider', 'model', 'maxTokens', 'temperature'])
  const unknown = Object.keys(input).find((key) => !allowed.has(key))
  if (unknown !== undefined) return `unknown model config field: ${unknown}`
  if (input['mode'] !== 'follow' && input['mode'] !== 'fixed') return 'mode must be follow or fixed'
  for (const key of ['provider', 'model'] as const) {
    const value = input[key]
    if (typeof value !== 'string' || value.length > 200 || /\s/.test(value)) {
      return `${key} must be a string of at most 200 characters without whitespace`
    }
  }
  if (input['mode'] === 'fixed' && (input['provider'] === '' || input['model'] === '')) {
    return 'fixed mode requires provider and model'
  }
  if (typeof input['maxTokens'] !== 'number' || !Number.isInteger(input['maxTokens'])
    || input['maxTokens'] < 1 || input['maxTokens'] > 1_000_000) {
    return 'maxTokens must be an integer between 1 and 1000000'
  }
  if (typeof input['temperature'] !== 'number' || !Number.isFinite(input['temperature'])
    || input['temperature'] < 0 || input['temperature'] > 2) {
    return 'temperature must be a number between 0 and 2'
  }
  return undefined
}

interface ModelSelectionLike {
  readonly provider?: unknown
  readonly model?: unknown
}

interface AgentDefaultModelLike {
  currentSelection?(): ModelSelectionLike | null | undefined
}

interface LlmServiceLike {
  stream(options: Record<string, unknown>): AsyncIterable<unknown>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finishError(reason: unknown): string {
  if (!isObject(reason)) return 'unknown'
  const failure = isObject(reason['failure']) ? reason['failure'] : undefined
  const error = failure !== undefined && isObject(failure['error']) ? failure['error'] : undefined
  if (failure !== undefined && typeof failure['message'] === 'string') return failure['message']
  if (error !== undefined && typeof error['message'] === 'string') return error['message']
  if (failure !== undefined && typeof failure['kind'] === 'string') return failure['kind']
  if (typeof reason['kind'] === 'string') return reason['kind']
  return 'unknown'
}

export function createHostModelPort(ctx: DshPluginContext, options: HostModelPortOptions = {}): HostModelPort | undefined {
  const llm = getService<LlmServiceLike>(ctx, 'llm')
  if (llm === undefined || typeof llm.stream !== 'function') return undefined
  const role = options.role === 'memory' ? 'memory' : 'compression'
  const config = normalizeModelRoleConfig(options.config)
  const temperature = options.temperature ?? config.temperature
  return {
    async complete(prompt: HostModelPrompt): Promise<string> {
      let provider: unknown
      let model: unknown
      if (config.mode === 'fixed') {
        if (config.provider === '' || config.model === '') {
          throw new Error(`fixed ${role} model requires provider and model`)
        }
        provider = config.provider
        model = config.model
      } else {
        const selector = getService<AgentDefaultModelLike>(ctx, 'agentDefaultModel')
        let selection: ModelSelectionLike | null | undefined
        try {
          selection = selector?.currentSelection?.() ?? null
        } catch {
          selection = null
        }
        provider = selection?.provider
        model = selection?.model
      }
      if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') {
        throw new Error('no default model selection is available; choose a model in DSH first')
      }
      const request: Record<string, unknown> = {
        provider,
        model,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt.user }] }],
      }
      if (prompt.system !== undefined) request['system'] = prompt.system
      request['maxTokens'] = prompt.maxTokens !== undefined ? prompt.maxTokens : config.maxTokens
      request['temperature'] = temperature
      let text = ''
      for await (const raw of llm.stream(request)) {
        if (!isObject(raw)) continue
        if (raw['type'] === 'text-delta' && typeof raw['text'] === 'string') {
          text += raw['text']
          continue
        }
        if (raw['type'] === 'finish') {
          const kind = isObject(raw['reason']) ? raw['reason']['kind'] : undefined
          if (kind === 'error' || kind === 'aborted') {
            throw new Error(`model call ${kind === 'aborted' ? 'aborted' : 'failed'}: ${finishError(raw['reason'])}`)
          }
          continue
        }
        if (raw['type'] === 'error') {
          throw new Error(`model call failed: ${finishError(raw)}`)
        }
      }
      return text
    },
  }
}
