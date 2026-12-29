import { getService, type DshPluginContext } from './types.js'

/**
 * Host model adapter shared by the compression and memory engines. It keeps the
 * bundle's SDK contracts free of DSH specifics: an algorithm only sees
 * `complete(prompt) -> text`, while provider/model selection and streaming stay
 * with the host. Selection is read on every call so the port follows the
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
  readonly temperature?: number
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
  return {
    async complete(prompt: HostModelPrompt): Promise<string> {
      const selector = getService<AgentDefaultModelLike>(ctx, 'agentDefaultModel')
      let selection: ModelSelectionLike | null | undefined
      try {
        selection = selector?.currentSelection?.() ?? null
      } catch {
        selection = null
      }
      const provider = selection?.provider
      const model = selection?.model
      if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') {
        throw new Error('no default model selection is available; choose a model in DSH first')
      }
      const request: Record<string, unknown> = {
        provider,
        model,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt.user }] }],
      }
      if (prompt.system !== undefined) request['system'] = prompt.system
      if (prompt.maxTokens !== undefined) request['maxTokens'] = prompt.maxTokens
      if (options.temperature !== undefined) request['temperature'] = options.temperature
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
