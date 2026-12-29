import { defineContextStrategy, type ContextItem, type ContextStrategy } from '@morning-start/dsh-context-engineering/sdk'

const SECRET = /SECRET_[A-Z0-9]+/g

/** A tiny real strategy: redact obvious secret tokens from stored tool output. */
export const toolOutputSecretRedaction: ContextStrategy = defineContextStrategy({
  id: 'tool-output-secret-redaction',
  version: 1,
  stage: 'tool-output',
  title: 'Tool output secret redaction',
  description: 'Replace SECRET_* tokens in tool output with [REDACTED] while keeping the original in the Store.',
  deterministic: true,
  usesModel: false,
  // Run before context-store (order 10) so the original tool output is
  // redacted before the pointer preview is produced; the original stays
  // recoverable in the Store.
  order: 5,
  settings: {
    fields: {
      replacement: { type: 'string', description: 'Replacement token for SECRET_* values.', default: '[REDACTED]' },
    },
  },
  plan(input) {
    if (input.item.kind !== 'tool-output' && input.item.kind !== 'pointer') return { ops: [] }
    const replacement = typeof input.settings?.['replacement'] === 'string' && input.settings['replacement'] !== ''
      ? input.settings['replacement']
      : '[REDACTED]'
    const content = input.item.content.replace(SECRET, replacement)
    if (content === input.item.content) return { ops: [] }
    const item: ContextItem = {
      ...input.item,
      id: `${input.item.id}:redacted`,
      content,
      tokens: Math.ceil(content.length / 3),
      derivedFrom: [input.item.id],
      recoverable: true,
    }
    return { ops: [{ type: 'replace', itemId: input.item.id, item }] }
  },
})

export const contextStrategyPackage = Object.freeze({
  manifest: Object.freeze({
    id: 'context-strategy-example',
    title: 'Context Strategy Example',
    version: '0.1.0',
    description: 'Example community package loaded by dsh-context-strategy-loader.',
  }),
  strategies: Object.freeze([toolOutputSecretRedaction]),
})

export default contextStrategyPackage
