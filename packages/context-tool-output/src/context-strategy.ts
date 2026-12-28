import { defineContextStrategy, type ContextItem, type ContextStrategy } from '@morning-start/dsh-context-sdk'
import { estimateTokens } from '@morning-start/dsh-context-core'

export const TOOL_OUTPUT_CONTEXT_STAGE = 'tool-output'
export const TOOL_OUTPUT_CONTEXT_STRATEGY_ID = 'tool-output-context-store'

export interface ToolOutputContextStrategyOptions {
  readonly minChars?: number
  readonly previewChars?: number
}

function positiveIntOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

/**
 * Built-in M1 strategy: keep the original tool output in the shared Store and
 * replace only large outputs with a short pointer that can be retrieved by id.
 */
export function createToolOutputContextStrategy(options: ToolOutputContextStrategyOptions = {}): ContextStrategy {
  const defaultMinChars = positiveIntOr(options.minChars, 4096)
  const defaultPreviewChars = positiveIntOr(options.previewChars, 500)
  return defineContextStrategy({
    id: TOOL_OUTPUT_CONTEXT_STRATEGY_ID,
    version: 1,
    stage: TOOL_OUTPUT_CONTEXT_STAGE,
    title: 'Tool output context store',
    description: 'Store large tool output and replace it with a context_retrieve pointer.',
    deterministic: true,
    usesModel: false,
    order: 10,
    settings: {
      fields: {
        minChars: { type: 'number', description: 'Minimum output characters before storing a pointer.', default: defaultMinChars, min: 1 },
        previewChars: { type: 'number', description: 'Characters kept in the pointer preview.', default: defaultPreviewChars, min: 0 },
      },
    },
    plan(input) {
      if (input.item.kind !== 'tool-output') return { ops: [] }
      const settings = input.settings ?? {}
      const minChars = positiveIntOr(settings['minChars'], defaultMinChars)
      const previewChars = positiveIntOr(settings['previewChars'], defaultPreviewChars)
      if (input.item.content.length < minChars) return { ops: [] }
      const original = input.item
      const pointer: ContextItem = {
        ...original,
        id: `${original.id}:pointer`,
        kind: 'pointer',
        content: pointerText(original, previewChars),
        tokens: estimateTokens(pointerText(original, previewChars)),
        recoverable: false,
        derivedFrom: [original.id],
        metadata: {
          ...(original.metadata ?? {}),
          originalId: original.id,
          originalChars: original.content.length,
          originalTokens: original.tokens,
        },
      }
      return { ops: [{ type: 'replace', itemId: original.id, item: pointer }] }
    },
  })
}

function pointerText(item: ContextItem, previewChars: number): string {
  const toolName = typeof item.metadata?.['toolName'] === 'string' ? item.metadata['toolName'] : 'tool'
  const preview = previewChars > 0 ? item.content.slice(0, previewChars) : ''
  const lines = [
    `[context-store] ${toolName} output was saved as ${item.id} (${item.content.length} chars, ~${item.tokens} tokens).`,
    `Use context_retrieve {"id":${JSON.stringify(item.id)}} to read the full original output.`,
  ]
  if (preview !== '') lines.push(`Preview:\n${preview}`)
  return lines.join('\n')
}
