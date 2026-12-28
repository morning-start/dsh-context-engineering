import { ToolOutputPipeline, type ToolOutputInterceptor, type ToolOutputResult } from './pipeline.js'
import { DEFAULT_TRUNCATE_MODE, truncateOutput, type TruncateMode } from './truncate.js'
import { estimateTokens, type ContextPipeline } from '@morning-start/dsh-context-core'
import type { ContextItem } from '@morning-start/dsh-context-sdk'
import { randomUUID } from 'node:crypto'

export const CONTEXT_TOOL_OUTPUT_SERVICE = 'contextToolOutput'
export const TOOL_OUTPUT_VERSION = '0.1.0'

export interface ToolOutputStats {
  readonly processed: number
  readonly changed: number
  readonly errors: number
  readonly savedChars: number
  readonly results: number
  readonly errorResults: number
}

export interface ToolOutputConfig {
  readonly truncate: {
    readonly enabled: boolean
    readonly maxChars: number
    readonly maxLines: number
    readonly mode: TruncateMode
  }
  readonly hook: {
    readonly enabled: boolean
    /** Tool names whose results must never be rewritten by the hook. */
    readonly excludeTools: readonly string[]
  }
  readonly contextMode: {
    /** Opt-in: requires a mounted Context Mode MCP server. */
    readonly enabled: boolean
    readonly serverName: string
    readonly replaceTriggerBytes: number
    readonly errorPreviewChars: number
    /** Whole-file read over this size is denied with a ctx_execute suggestion. */
    readonly readDenyBytes: number
  }
  readonly contextStore: {
    /** Opt-in M1 slice: store large tool output and replace it with a retrieve pointer. */
    readonly enabled: boolean
    readonly minChars: number
    readonly previewChars: number
    readonly maxInlineTokens: number
    /** Retrieval tools must not be re-stored into a pointer, or recovery loops. */
    readonly excludeTools: readonly string[]
  }
}

export const DEFAULT_TOOL_OUTPUT_CONFIG: ToolOutputConfig = Object.freeze({
  truncate: Object.freeze({ enabled: true, maxChars: 40_000, maxLines: 2_000, mode: DEFAULT_TRUNCATE_MODE }),
  hook: Object.freeze({ enabled: true, excludeTools: Object.freeze([]) }),
  contextMode: Object.freeze({
    enabled: false,
    serverName: 'context-mode',
    replaceTriggerBytes: 4096,
    errorPreviewChars: 300,
    readDenyBytes: 16_384,
  }),
  contextStore: Object.freeze({
    enabled: false,
    minChars: 4096,
    previewChars: 500,
    maxInlineTokens: 1200,
    excludeTools: Object.freeze(['context_retrieve', 'context_restore']),
  }),
})

function intOr(value: unknown, fallback: number, min: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? Math.floor(value) : fallback
}

export function readToolOutputConfig(input: unknown): ToolOutputConfig {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const truncate = raw['truncate'] !== null && typeof raw['truncate'] === 'object' && !Array.isArray(raw['truncate']) ? (raw['truncate'] as Record<string, unknown>) : raw
  const mode = truncate['mode'] === 'head' || truncate['mode'] === 'tail' || truncate['mode'] === 'head-tail' ? truncate['mode'] : DEFAULT_TOOL_OUTPUT_CONFIG.truncate.mode
  const hook = raw['hook'] !== null && typeof raw['hook'] === 'object' && !Array.isArray(raw['hook']) ? (raw['hook'] as Record<string, unknown>) : {}
  const excludeTools = Array.isArray(hook['excludeTools'])
    ? hook['excludeTools'].filter((name): name is string => typeof name === 'string' && name.trim() !== '')
    : DEFAULT_TOOL_OUTPUT_CONFIG.hook.excludeTools
  const contextMode = raw['contextMode'] !== null && typeof raw['contextMode'] === 'object' && !Array.isArray(raw['contextMode'])
    ? (raw['contextMode'] as Record<string, unknown>)
    : {}
  const contextStore = raw['contextStore'] !== null && typeof raw['contextStore'] === 'object' && !Array.isArray(raw['contextStore'])
    ? (raw['contextStore'] as Record<string, unknown>)
    : {}
  const contextStoreExclude = Array.isArray(contextStore['excludeTools'])
    ? contextStore['excludeTools'].filter((name): name is string => typeof name === 'string' && name.trim() !== '')
    : DEFAULT_TOOL_OUTPUT_CONFIG.contextStore.excludeTools
  return {
    truncate: {
      enabled: typeof truncate['enabled'] === 'boolean' ? (truncate['enabled'] as boolean) : DEFAULT_TOOL_OUTPUT_CONFIG.truncate.enabled,
      maxChars: intOr(truncate['maxChars'], DEFAULT_TOOL_OUTPUT_CONFIG.truncate.maxChars, 1),
      maxLines: intOr(truncate['maxLines'], DEFAULT_TOOL_OUTPUT_CONFIG.truncate.maxLines, 1),
      mode,
    },
    hook: {
      enabled: typeof hook['enabled'] === 'boolean' ? (hook['enabled'] as boolean) : DEFAULT_TOOL_OUTPUT_CONFIG.hook.enabled,
      excludeTools,
    },
    contextMode: {
      enabled: typeof contextMode['enabled'] === 'boolean' ? (contextMode['enabled'] as boolean) : DEFAULT_TOOL_OUTPUT_CONFIG.contextMode.enabled,
      serverName:
        typeof contextMode['serverName'] === 'string' && contextMode['serverName'].trim() !== ''
          ? contextMode['serverName']
          : DEFAULT_TOOL_OUTPUT_CONFIG.contextMode.serverName,
      replaceTriggerBytes: intOr(contextMode['replaceTriggerBytes'], DEFAULT_TOOL_OUTPUT_CONFIG.contextMode.replaceTriggerBytes, 1),
      errorPreviewChars: intOr(contextMode['errorPreviewChars'], DEFAULT_TOOL_OUTPUT_CONFIG.contextMode.errorPreviewChars, 0),
      readDenyBytes: Math.min(1_048_576, intOr(contextMode['readDenyBytes'], DEFAULT_TOOL_OUTPUT_CONFIG.contextMode.readDenyBytes, 1024)),
    },
    contextStore: {
      enabled: typeof contextStore['enabled'] === 'boolean' ? (contextStore['enabled'] as boolean) : DEFAULT_TOOL_OUTPUT_CONFIG.contextStore.enabled,
      minChars: intOr(contextStore['minChars'], DEFAULT_TOOL_OUTPUT_CONFIG.contextStore.minChars, 1),
      previewChars: intOr(contextStore['previewChars'], DEFAULT_TOOL_OUTPUT_CONFIG.contextStore.previewChars, 0),
      maxInlineTokens: intOr(contextStore['maxInlineTokens'], DEFAULT_TOOL_OUTPUT_CONFIG.contextStore.maxInlineTokens, 1),
      excludeTools: contextStoreExclude,
    },
  }
}

export interface ToolOutputService {
  readonly version: string
  readonly pipeline: ToolOutputPipeline
  readonly config: ToolOutputConfig
  registerInterceptor(interceptor: ToolOutputInterceptor): () => void
  /** Apply the interceptor pipeline to one tool output. */
  process(input: { readonly toolName: string; readonly text: string; readonly meta?: Readonly<Record<string, unknown>> }): Promise<{ readonly text: string; readonly changed: boolean; readonly errors: readonly { readonly interceptorId: string; readonly message: string }[] }>
  /** Record a tools/result observation (error counters only; never changes content). */
  observeResult(input: { readonly isError?: boolean; readonly meta?: Readonly<Record<string, unknown>> }): void
  status(): {
    readonly version: string
    readonly config: ToolOutputConfig
    readonly interceptors: readonly { readonly id: string; readonly order: number }[]
    readonly stats: ToolOutputStats
  }
  /** Per-session counters; null when that session has no processed output yet. */
  sessionStats(sessionId: string): ToolOutputStats | null
}

export interface CreateToolOutputServiceOptions {
  readonly config?: unknown
  readonly pipeline?: ToolOutputPipeline
  /** Shared framework pipeline; when absent the M1 contextStore path is skipped. */
  readonly contextPipeline?: ContextPipeline
}

export function createToolOutputService(options: CreateToolOutputServiceOptions = {}): ToolOutputService {
  const config = readToolOutputConfig(options.config)
  const pipeline = options.pipeline ?? new ToolOutputPipeline()
  const contextPipeline = options.contextPipeline
  const stats = { processed: 0, changed: 0, errors: 0, savedChars: 0, results: 0, errorResults: 0 }
  const bySession = new Map<string, ToolOutputStats>()
  if (config.truncate.enabled) {
    pipeline.register({
      id: 'truncate',
      order: 100,
      intercept(input): ToolOutputResult | undefined {
        const result = truncateOutput(input.text, {
          maxChars: config.truncate.maxChars,
          maxLines: config.truncate.maxLines,
          mode: config.truncate.mode,
        })
        return result.truncated ? { text: result.text, changed: true } : undefined
      },
    })
  }
  return {
    version: TOOL_OUTPUT_VERSION,
    pipeline,
    config,
    registerInterceptor: (interceptor) => pipeline.register(interceptor),
    process: async (input) => {
      let text = input.text
      let contextChanged = false
      if (
        config.contextStore.enabled
        && contextPipeline !== undefined
        && !config.contextStore.excludeTools.includes(input.toolName)
        && input.text.length >= config.contextStore.minChars
      ) {
        try {
          const sessionId = sessionIdOfMeta(input.meta)
          const callId = input.meta !== undefined && typeof input.meta['callId'] === 'string' ? input.meta['callId'] : undefined
          const item: ContextItem = {
            id: `tool:${sessionId === '' ? 'unknown' : sessionId}:${callId ?? randomUUID()}`,
            source: 'tool',
            kind: 'tool-output',
            content: input.text,
            tokens: estimateTokens(input.text),
            priority: 50,
            scope: sessionId === '' ? '*' : sessionId,
            recoverable: true,
            provenance: [input.toolName],
            metadata: {
              toolName: input.toolName,
              ...(callId !== undefined ? { callId } : {}),
              isError: input.meta !== undefined && input.meta['isError'] === true,
            },
          }
          const contextResult = await contextPipeline.run({
            stage: 'tool-output',
            item,
            settings: {
              minChars: config.contextStore.minChars,
              previewChars: config.contextStore.previewChars,
            },
            budget: { limitTokens: config.contextStore.maxInlineTokens },
          })
          if (contextResult.changed && contextResult.items[0] !== undefined) {
            text = contextResult.items[0].content
            contextChanged = true
          }
        } catch {
          /* the old truncate/Context Mode path remains the fallback */
        }
      }
      const result = await pipeline.apply({ ...input, text })
      const changed = contextChanged || result.changed
      stats.processed += 1
      if (changed) stats.changed += 1
      stats.errors += result.errors.length
      if (result.text.length < input.text.length) stats.savedChars += input.text.length - result.text.length
      const sessionId = sessionIdOfMeta(input.meta)
      if (sessionId !== '') {
        const current = bySession.get(sessionId) ?? { processed: 0, changed: 0, errors: 0, savedChars: 0, results: 0, errorResults: 0 }
        const next = {
          processed: current.processed + 1,
          changed: current.changed + (changed ? 1 : 0),
          errors: current.errors + result.errors.length,
          savedChars: current.savedChars + Math.max(0, input.text.length - result.text.length),
          results: current.results,
          errorResults: current.errorResults,
        }
        bySession.set(sessionId, next)
        if (bySession.size > 100) {
          const oldest = bySession.keys().next().value
          if (oldest !== undefined) bySession.delete(oldest)
        }
      }
      return { ...result, changed }
    },
    observeResult: (input) => {
      const isError = input.isError === true
      stats.results += 1
      if (isError) stats.errorResults += 1
      const sessionId = sessionIdOfMeta(input.meta)
      if (sessionId === '') return
      const current = bySession.get(sessionId) ?? { processed: 0, changed: 0, errors: 0, savedChars: 0, results: 0, errorResults: 0 }
      const next = {
        ...current,
        results: current.results + 1,
        errorResults: current.errorResults + (isError ? 1 : 0),
      }
      bySession.set(sessionId, next)
      if (bySession.size > 100) {
        const oldest = bySession.keys().next().value
        if (oldest !== undefined) bySession.delete(oldest)
      }
    },
    status: () => ({
      version: TOOL_OUTPUT_VERSION,
      config,
      interceptors: pipeline.list().map((interceptor) => ({ id: interceptor.id, order: interceptor.order })),
      stats: { ...stats },
    }),
    sessionStats: (sessionId: string): ToolOutputStats | null => {
      const value = bySession.get(sessionId)
      return value === undefined ? null : { ...value }
    },
  }
}

function sessionIdOfMeta(meta: Readonly<Record<string, unknown>> | undefined): string {
  if (meta === undefined || meta === null) return ''
  const agent = meta['agent']
  if (agent === null || typeof agent !== 'object' || Array.isArray(agent)) return ''
  const record = agent as Record<string, unknown>
  if (typeof record['id'] === 'string' && record['id'] !== '') return record['id']
  const session = record['session']
  if (session !== null && typeof session === 'object' && !Array.isArray(session)) {
    const id = (session as Record<string, unknown>)['id']
    if (typeof id === 'string') return id
  }
  return ''
}
