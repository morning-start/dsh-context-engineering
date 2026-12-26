import { ToolOutputPipeline, type ToolOutputInterceptor, type ToolOutputResult } from './pipeline.js'
import { DEFAULT_TRUNCATE_MODE, truncateOutput, type TruncateMode } from './truncate.js'

export const CONTEXT_TOOL_OUTPUT_SERVICE = 'contextToolOutput'
export const TOOL_OUTPUT_VERSION = '0.1.0'

export interface ToolOutputConfig {
  readonly truncate: {
    readonly enabled: boolean
    readonly maxChars: number
    readonly maxLines: number
    readonly mode: TruncateMode
  }
}

export const DEFAULT_TOOL_OUTPUT_CONFIG: ToolOutputConfig = Object.freeze({
  truncate: Object.freeze({ enabled: true, maxChars: 40_000, maxLines: 2_000, mode: DEFAULT_TRUNCATE_MODE }),
})

function intOr(value: unknown, fallback: number, min: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? Math.floor(value) : fallback
}

export function readToolOutputConfig(input: unknown): ToolOutputConfig {
  const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const truncate = raw['truncate'] !== null && typeof raw['truncate'] === 'object' && !Array.isArray(raw['truncate']) ? (raw['truncate'] as Record<string, unknown>) : raw
  const mode = truncate['mode'] === 'head' || truncate['mode'] === 'tail' || truncate['mode'] === 'head-tail' ? truncate['mode'] : DEFAULT_TOOL_OUTPUT_CONFIG.truncate.mode
  return {
    truncate: {
      enabled: typeof truncate['enabled'] === 'boolean' ? (truncate['enabled'] as boolean) : DEFAULT_TOOL_OUTPUT_CONFIG.truncate.enabled,
      maxChars: intOr(truncate['maxChars'], DEFAULT_TOOL_OUTPUT_CONFIG.truncate.maxChars, 1),
      maxLines: intOr(truncate['maxLines'], DEFAULT_TOOL_OUTPUT_CONFIG.truncate.maxLines, 1),
      mode,
    },
  }
}

export interface ToolOutputService {
  readonly version: string
  readonly pipeline: ToolOutputPipeline
  readonly config: ToolOutputConfig
  registerInterceptor(interceptor: ToolOutputInterceptor): () => void
  process(input: { readonly toolName: string; readonly text: string; readonly meta?: Readonly<Record<string, unknown>> }): Promise<{ readonly text: string; readonly changed: boolean; readonly errors: readonly { readonly interceptorId: string; readonly message: string }[] }>
  status(): { readonly version: string; readonly config: ToolOutputConfig; readonly interceptors: readonly { readonly id: string; readonly order: number }[] }
}

export interface CreateToolOutputServiceOptions {
  readonly config?: unknown
  readonly pipeline?: ToolOutputPipeline
}

export function createToolOutputService(options: CreateToolOutputServiceOptions = {}): ToolOutputService {
  const config = readToolOutputConfig(options.config)
  const pipeline = options.pipeline ?? new ToolOutputPipeline()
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
    process: (input) => pipeline.apply(input),
    status: () => ({
      version: TOOL_OUTPUT_VERSION,
      config,
      interceptors: pipeline.list().map((interceptor) => ({ id: interceptor.id, order: interceptor.order })),
    }),
  }
}
