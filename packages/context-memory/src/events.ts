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
    .map((part) => (typeof part === 'string' ? part : isObject(part) && typeof part['text'] === 'string' ? part['text'] : ''))
    .filter((text) => text !== '')
    .join('\n')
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
