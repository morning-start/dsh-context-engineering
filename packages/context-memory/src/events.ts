import type { ConversationMessage } from '@morning-start/dsh-context-memory-sdk'
import { sessionIdOf } from '@morning-start/dsh-context-core'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function messageTextOf(message: unknown): string {
  if (!isObject(message)) return ''
  const content = message['content']
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (typeof part === 'string') return part
      if (!isObject(part)) return ''
      if (typeof part['text'] === 'string') return part['text']
      if (part['type'] === 'tool-call' && part['arguments'] !== undefined) return toolArgumentsText(part['arguments'])
      return ''
    })
    .filter((text) => text !== '')
    .join('\n')
}

function toolArgumentsText(argumentsValue: unknown): string {
  const raw = typeof argumentsValue === 'string' ? argumentsValue : JSON.stringify(argumentsValue ?? '')
  let command = ''
  try {
    const parsed = JSON.parse(raw) as unknown
    if (isObject(parsed) && typeof parsed['command'] === 'string') command = parsed['command']
  } catch {
    /* not JSON: keep the raw arguments */
  }
  return command !== '' && command !== raw ? `${raw} ${command}` : raw
}

function messageOfAssistantEvent(data: Record<string, unknown> | null): unknown {
  if (data === null) return null
  const message = isObject(data['message']) ? data['message'] : null
  if (message === null) return null
  const content = message['content']
  if (Array.isArray(content) && content.length === 0) return null
  return message
}

function isDigestEvent(raw: Record<string, unknown>, data: Record<string, unknown> | null): boolean {
  if (data === null) return false
  const source = isObject(data['source']) ? data['source'] : null
  const message = isObject(data['message']) ? data['message'] : null
  const messageSource = message !== null && isObject(message['source']) ? message['source'] : null
  return source?.['form'] === 'digest' || messageSource?.['form'] === 'digest'
}

/** Events of the live session carried by a host payload ({ agent: { session } }). */
export function sessionEventsOf(payload: unknown): readonly unknown[] {
  const agent = isObject(payload) ? payload['agent'] : undefined
  const session = isObject(agent) ? agent['session'] : undefined
  if (!isObject(session) || typeof session['snapshotEvents'] !== 'function') return []
  try {
    const events = (session['snapshotEvents'] as () => unknown)()
    return Array.isArray(events) ? events : []
  } catch {
    return []
  }
}

export function sessionIdOfPayload(payload: unknown): string {
  return sessionIdOf(payload)
}

/**
 * Real user messages from session events. Host-injected user/message events
 * (runtime-context, skill catalog, our own recalls) have a source.kind other
 * than "user" and are skipped.
 */
export function userMessagesFromEvents(events: readonly unknown[]): readonly ConversationMessage[] {
  const out: ConversationMessage[] = []
  for (const raw of Array.isArray(events) ? events : []) {
    if (!isObject(raw) || raw['type'] !== 'user/message') continue
    const seq = raw['seq']
    if (typeof seq !== 'number' || !Number.isInteger(seq)) continue
    const data = isObject(raw['data']) ? raw['data'] : null
    if (data === null || data['role'] !== 'user') continue
    const source = isObject(data['source']) ? data['source'] : null
    const kind = source !== null ? source['kind'] : undefined
    if (kind !== undefined && kind !== null && kind !== 'user') continue
    const text = messageTextOf(data).trim()
    if (text === '') continue
    out.push({ seq, role: 'user', text })
  }
  return out
}

/**
 * Conversation messages for automatic extraction: real user messages plus
 * assistant conclusions and tool call/results. Host-injected user/message
 * events and digest messages are skipped. Tool-call arguments remain evidence
 * text so the model can quote commands/versions from the assistant message.
 */
export function conversationMessagesFromEvents(events: readonly unknown[]): readonly ConversationMessage[] {
  const out: ConversationMessage[] = []
  for (const raw of Array.isArray(events) ? events : []) {
    if (!isObject(raw)) continue
    const type = raw['type']
    const seq = raw['seq']
    if (typeof seq !== 'number' || !Number.isInteger(seq)) continue
    const data = isObject(raw['data']) ? raw['data'] : null
    if (isDigestEvent(raw, data)) continue

    if (type === 'user/message') {
      if (data === null || data['role'] !== 'user') continue
      const source = isObject(data['source']) ? data['source'] : null
      const kind = source !== null ? source['kind'] : undefined
      if (kind !== undefined && kind !== null && kind !== 'user') continue
      const text = messageTextOf(data).trim()
      if (text !== '') out.push({ seq, role: 'user', text })
      continue
    }

    if (type === 'assistant/message' || type === 'agent/message') {
      const message = messageOfAssistantEvent(data)
      if (message === null) continue
      const role = isObject(message) && typeof message['role'] === 'string' ? message['role'] : 'assistant'
      const text = messageTextOf(message).trim()
      if (text !== '') out.push({ seq, role, text })
      continue
    }

    if (type === 'tool/result') {
      if (data === null) continue
      const message = isObject(data['message']) ? data['message'] : null
      if (message === null) continue
      const role = typeof message['role'] === 'string' ? message['role'] : 'tool'
      const text = messageTextOf(message).trim()
      if (text !== '') out.push({ seq, role, text })
      continue
    }

    if (type === 'tool/call') {
      if (data === null || data['arguments'] === undefined) continue
      const text = toolArgumentsText(data['arguments']).trim()
      if (text !== '') out.push({ seq, role: 'tool', text })
    }
  }
  return out
}
