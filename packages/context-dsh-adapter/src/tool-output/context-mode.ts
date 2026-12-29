import type { ToolOutputInterceptor, ToolOutputResult } from '@morning-start/dsh-context-tool-output'

/**
 * Context Mode externalization interceptor.
 *
 * For outputs above `replaceTriggerBytes`, the full text is handed to the
 * already-mounted Context Mode MCP server (`mcp__<serverName>__ctx_index`) and
 * the tool result is replaced with a short pointer that tells the model which
 * `ctx_search` tool to use. The interceptor never touches context-mode's
 * database directly, and it skips tools from its own MCP server so indexing
 * calls never recurse.
 */

export const CONTEXT_MODE_INTERCEPTOR_ID = 'context-mode'
export const DEFAULT_CONTEXT_MODE_SERVER = 'context-mode'
export const DEFAULT_REPLACE_TRIGGER_BYTES = 4_096
export const DEFAULT_ERROR_PREVIEW_CHARS = 300

interface ToolCallLike {
  readonly type: 'tool-call'
  readonly id: string
  readonly name: string
  readonly arguments: string
}

export interface ToolExecutorLike {
  execute(input: { readonly calls: readonly ToolCallLike[]; readonly signal?: unknown; readonly agent?: unknown }): Promise<unknown>
}

export interface ContextModeInterceptorOptions {
  readonly tools: ToolExecutorLike
  readonly serverName?: string
  readonly replaceTriggerBytes?: number
  readonly errorPreviewChars?: number
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string' ? block['text'] : ''))
    .filter((text) => text !== '')
    .join('\n')
}

function unwrapCallResult(callResult: unknown): unknown {
  if (isObject(callResult) && isObject(callResult['result']) && ('isError' in callResult['result'] || 'content' in callResult['result'])) {
    return callResult['result']
  }
  return callResult
}

let internalSequence = 0

export function createContextModeIndexInterceptor(options: ContextModeInterceptorOptions): ToolOutputInterceptor {
  const serverName = options.serverName !== undefined && options.serverName.trim() !== '' ? options.serverName : DEFAULT_CONTEXT_MODE_SERVER
  const triggerBytes = options.replaceTriggerBytes !== undefined && options.replaceTriggerBytes > 0 ? Math.floor(options.replaceTriggerBytes) : DEFAULT_REPLACE_TRIGGER_BYTES
  const previewChars = options.errorPreviewChars !== undefined && options.errorPreviewChars >= 0 ? Math.floor(options.errorPreviewChars) : DEFAULT_ERROR_PREVIEW_CHARS
  const ownPrefix = `mcp__${serverName}__`
  const indexTool = `${ownPrefix}ctx_index`
  const searchTool = `${ownPrefix}ctx_search`

  return {
    id: CONTEXT_MODE_INTERCEPTOR_ID,
    order: 50,
    async intercept(input): Promise<ToolOutputResult | undefined> {
      if (input.toolName === '' || input.toolName.startsWith(ownPrefix)) return undefined
      const meta = isObject(input.meta) ? input.meta : {}
      const agent = meta['agent']
      if (agent === undefined || agent === null) return undefined
      const bytes = Buffer.byteLength(input.text, 'utf8')
      if (bytes <= triggerBytes) return undefined

      const isError = meta['isError'] === true
      const callId = typeof meta['callId'] === 'string' ? meta['callId'] : ''
      const source = `context-engineering:${input.toolName}:${callId}${isError ? ':error' : ''}`
      const signal = meta['signal']
      let batch: unknown
      try {
        batch = await options.tools.execute({
          calls: [
            {
              type: 'tool-call',
              id: `context-engineering-internal-${++internalSequence}`,
              name: indexTool,
              arguments: JSON.stringify({ content: input.text, source }),
            },
          ],
          ...(signal !== undefined ? { signal } : {}),
          agent,
        })
      } catch (error) {
        throw new Error(`ctx_index failed: ${errorMessage(error)}`)
      }
      const results = isObject(batch) && Array.isArray(batch['results']) ? (batch['results'] as unknown[]) : []
      const outcome = unwrapCallResult(results[0])
      if (!isObject(outcome)) throw new Error('ctx_index failed: no tool result')
      if (outcome['isError'] === true || outcome['error'] !== undefined) {
        const detail = textOfContent(outcome['content']) || (outcome['error'] !== undefined ? errorMessage(outcome['error']) : '')
        throw new Error(`ctx_index failed${detail !== '' ? `: ${detail}` : ''}`)
      }

      let pointer = isError
        ? `context-engineering: ${input.toolName} failed and its error output was ${bytes} bytes. The full error output was indexed as "${source}" instead of being added to the conversation. Use ${searchTool} with queries describing what you need; the full output remains in the local Context Mode index.`
        : `context-engineering: ${input.toolName} output was ${bytes} bytes. The full output was indexed as "${source}" instead of being added to the conversation. Use ${searchTool} with queries describing what you need to see the relevant parts; the full output remains in the local Context Mode index.`
      if (isError) {
        const preview = input.text.slice(0, previewChars)
        pointer += `\nFirst ${Math.min(input.text.length, previewChars)} characters:\n${preview}`
      }
      return { text: pointer, changed: true }
    },
  }
}
