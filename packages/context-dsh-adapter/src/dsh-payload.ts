import type { PreStepInput, UsageSnapshot } from '@morning-start/dsh-context-core'

/** Structural reads of a DSH pre-step payload and decision. Host names stay here. */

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

/** Session id from the agent payload: `agent.id`, else `agent.session.id`. */
export function sessionIdOf(payload: unknown): string {
  if (!isObject(payload)) return ''
  const agent = isObject(payload['agent']) ? payload['agent'] : null
  if (agent === null) return ''
  if (typeof agent['id'] === 'string' && agent['id'] !== '') return agent['id']
  const session = isObject(agent['session']) ? agent['session'] : null
  if (session !== null && typeof session['id'] === 'string') return session['id']
  return ''
}

export function agentSessionOf(payload: unknown): unknown {
  if (!isObject(payload)) return undefined
  const agent = isObject(payload['agent']) ? payload['agent'] : null
  return agent === null ? undefined : agent['session']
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

/** Highest integer `seq` in a session snapshot, or -1 when no event carries one. */
export function maxEventSeqOf(events: readonly unknown[]): number {
  let max = -1
  for (const raw of Array.isArray(events) ? events : []) {
    if (!isObject(raw)) continue
    const seq = raw['seq']
    if (typeof seq === 'number' && Number.isInteger(seq) && seq > max) max = seq
  }
  return max
}

/**
 * Real user messages from session events. Host-injected user/message events
 * (runtime-context, skill catalog, our own recalls) have a source.kind other
 * than "user" and are skipped.
 */
export function userMessagesFromEvents(events: readonly unknown[]): readonly { seq: number; role: string; text: string }[] {
  const out: { seq: number; role: string; text: string }[] = []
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
export function conversationMessagesFromEvents(events: readonly unknown[]): readonly { seq: number; role: string; text: string }[] {
  const out: { seq: number; role: string; text: string }[] = []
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

/** Seq-addressed live-session evidence used by the memory recall phase. */
export function evidenceBySeqOf(payload: unknown): ReadonlyMap<number, string> {
  return new Map(
    conversationMessagesFromEvents(sessionEventsOf(payload)).map((message) => [message.seq, message.text]),
  )
}

/** The claimed messages available before this pre-step's decision. */
export function dshPayloadClaimedMessagesOf(payload: unknown): readonly unknown[] | null {
  if (!isObject(payload)) return null
  return Array.isArray(payload['messages']) ? payload['messages'] : null
}

/** Messages of a DSH `enter` decision, or null when this step has no decision to enter. */
export function dshDecisionMessagesOf(decision: unknown): readonly unknown[] | null {
  if (!isObject(decision) || decision['kind'] !== 'enter' || !Array.isArray(decision['messages'])) return null
  return decision['messages']
}

export interface ReadDshPreStepOptions {
  readonly readUsage?: (payload: unknown) => UsageSnapshot | null
  readonly usage?: UsageSnapshot | null
  readonly evidenceBySeq?: ReadonlyMap<number, string>
  /** Host-resolved workspace/tenant scope for this session step. */
  readonly scopeKey?: string
}

/**
 * Decode DSH `agent/pre-step` payload and decision into the host-independent
 * input the core pipeline consumes. Returns null when the host step is not an
 * entering step or has no session identity.
 */
export function readDshPreStep(
  payload: unknown,
  decision: unknown,
  options: ReadDshPreStepOptions = {},
): PreStepInput | null {
  const decisionMessages = dshDecisionMessagesOf(decision)
  if (decisionMessages === null) return null
  const sessionId = sessionIdOf(payload)
  if (sessionId === '') return null
  const claimed = dshPayloadClaimedMessagesOf(payload)
  const session = agentSessionOf(payload)
  let usage: UsageSnapshot | null = options.usage ?? null
  if (options.usage === undefined && options.readUsage !== undefined) {
    try {
      usage = options.readUsage(payload) ?? null
    } catch {
      usage = null
    }
  }
  const evidenceBySeq = options.evidenceBySeq ?? evidenceBySeqOf(payload)
  return {
    sessionId,
    ...(session !== undefined ? { session } : {}),
    payload,
    claimed,
    decisionMessages,
    usage,
    ...(options.scopeKey !== undefined && options.scopeKey !== '' ? { scopeKey: options.scopeKey } : {}),
    evidenceBySeq,
  }
}

/** Merge the core's injection result back into a DSH enter decision. */
export function withDshDecisionMessages(decision: unknown, messages: readonly unknown[], changed: boolean): unknown {
  if (!changed || !isObject(decision)) return decision
  return { ...decision, messages }
}
