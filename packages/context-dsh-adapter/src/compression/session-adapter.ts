/**
 * Reading and rewriting the host session surface.
 *
 * The host's `agent/pre-step` decision only carries this step's newly claimed
 * messages; real history lives on `session.surface.nodes`. Replacing history
 * means appending a digest message with
 *   surfaceOp: { op: 'replace', startSeq, endSeq }
 * plus the shadowed seqs. This module ports the proven range selection from
 * context-forge: protect the system/developer head, protect the recent turns,
 * never cut between an assistant tool-call and its tool result, never fold a
 * digest that already is a fold boundary.
 */

import { randomUUID } from 'node:crypto'

export interface SessionEventLike {
  readonly type?: string
  readonly seq?: number
  readonly data?: unknown
}

export interface SessionLike {
  readonly id?: string
  readonly surface?: { readonly nodes?: readonly number[] }
  eventAt?(seq: number): SessionEventLike | null | undefined
  deriveEventMessage?(event: SessionEventLike): unknown
  append?(type: string, message: unknown, options: unknown): unknown
  snapshotEvents?(): readonly SessionEventLike[]
}

export interface SurfaceEntry {
  readonly seq: number
  readonly message: unknown
}

export interface ReplacementPlan {
  readonly ok: true
  readonly nodes: readonly number[]
  readonly entries: readonly SurfaceEntry[]
  readonly middleEntries: readonly SurfaceEntry[]
  readonly startSeq: number
  readonly endSeq: number
  readonly shadowedSeqs: readonly number[]
}

export type SurfacePlanResult = ReplacementPlan | { readonly ok: false; readonly reason: string }

const OWN_DIGEST_KINDS: readonly string[] = ['dsh-context-compression', 'dsh-context-forge', 'compress-memory-container']

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function messageText(message: unknown): string {
  if (!isObject(message)) return ''
  const content = message['content']
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (typeof part === 'string' ? part : isObject(part) && typeof part['text'] === 'string' ? part['text'] : ''))
    .filter((text) => text !== '')
    .join('\n')
}

export function messageRole(message: unknown): string {
  return isObject(message) && typeof message['role'] === 'string' ? message['role'] : 'user'
}

/** Our digest or an older context-forge digest, recognized so a fold boundary is never re-folded. */
export function isDigestMessage(message: unknown): boolean {
  if (!isObject(message)) return false
  const source = message['source']
  if (!isObject(source) || source['form'] !== 'digest') return false
  return typeof source['kind'] === 'string' && OWN_DIGEST_KINDS.includes(source['kind'])
}

function rawMessageOfEvent(event: SessionEventLike): unknown {
  const data = isObject(event.data) ? event.data : null
  switch (event.type) {
    case 'user/message':
      return data
    case 'system/message':
    case 'developer/message':
    case 'assistant/message': {
      const message = data !== null && isObject(data['message']) ? data['message'] : null
      if (message === null) return null
      const content = message['content']
      return Array.isArray(content) && content.length === 0 ? null : message
    }
    case 'tool/result':
      return data !== null && isObject(data['message']) ? data['message'] : null
    default:
      return null
  }
}

export function surfaceEntries(session: SessionLike): readonly SurfaceEntry[] | null {
  const nodes = session.surface?.nodes
  if (!Array.isArray(nodes) || nodes.length === 0 || typeof session.eventAt !== 'function') return null
  const out: SurfaceEntry[] = []
  for (const seq of nodes) {
    if (!Number.isInteger(seq)) return null
    let event: SessionEventLike | null | undefined
    try {
      event = session.eventAt(seq)
    } catch {
      return null
    }
    if (event === null || event === undefined || event.seq !== seq) return null
    let message: unknown
    try {
      message = typeof session.deriveEventMessage === 'function' ? session.deriveEventMessage(event) : undefined
    } catch {
      message = undefined
    }
    if (message === undefined || message === null) message = rawMessageOfEvent(event)
    if (message !== undefined && message !== null) out.push({ seq, message })
  }
  return out
}

/** Tool pairing balance at every cut: assistant tool-call +1, tool/result -1; a cut is safe only at 0. */
export function toolCutBalance(session: SessionLike, nodes: readonly number[]): boolean[] | null {
  if (!Array.isArray(nodes) || typeof session.eventAt !== 'function') return null
  const cuts = new Array<boolean>(nodes.length + 1).fill(false)
  cuts[0] = true
  let open = 0
  for (let index = 0; index < nodes.length; index += 1) {
    const seq = nodes[index]
    if (seq === undefined) return null
    let event: SessionEventLike | null | undefined
    try {
      event = session.eventAt(seq)
    } catch {
      return null
    }
    if (event === null || event === undefined) return null
    if (event.type === 'assistant/message') {
      const data = isObject(event.data) ? event.data : null
      const message = data !== null && isObject(data['message']) ? data['message'] : null
      const blocks = message !== null ? message['content'] : null
      if (Array.isArray(blocks)) open += blocks.filter((block) => isObject(block) && block['type'] === 'tool-call').length
    } else if (event.type === 'tool/result') {
      open -= 1
    }
    if (open < 0) return null
    cuts[index + 1] = open === 0
  }
  return cuts
}

function isUserTurnStart(message: unknown): boolean {
  if (!isObject(message) || message['role'] !== 'user') return false
  const source = message['source']
  if (!isObject(source)) return true
  const kind = source['kind']
  return kind === undefined || kind === null || kind === 'user'
}

function isToolMessage(message: unknown): boolean {
  if (!isObject(message)) return false
  if (message['role'] === 'tool' || message['role'] === 'toolResult' || message['role'] === 'tool-result') return true
  const content = message['content']
  return Array.isArray(content) && content.some((part) => isObject(part) && (part['type'] === 'tool-result' || part['type'] === 'tool_result'))
}

export interface SelectRangeOptions {
  readonly keepRecentTurns?: number
  readonly tailProtectMessages?: number
}

/** H / M / T split over derived messages. H = leading system/developer; T = recent real user turns. */
export function selectReplaceRange(
  messages: readonly unknown[],
  options: SelectRangeOptions = {},
): { readonly ok: boolean; readonly reason?: string; readonly headLen: number; readonly tailStart: number } {
  if (!Array.isArray(messages) || messages.length === 0) return { ok: false, reason: 'messages-invalid', headLen: 0, tailStart: 0 }
  let headLen = 0
  while (headLen < messages.length) {
    const role = isObject(messages[headLen]) ? messages[headLen]['role'] : undefined
    if (role !== 'system' && role !== 'developer') break
    headLen += 1
  }
  const userIdx: number[] = []
  messages.forEach((message, index) => {
    if (isUserTurnStart(message)) userIdx.push(index)
  })
  const keep = Math.max(0, Math.trunc(Number(options.keepRecentTurns ?? 2)))
  const tailProtect = Math.max(1, Math.trunc(Number(options.tailProtectMessages ?? 8)))
  let tailStart: number
  if (userIdx.length === 0) tailStart = Math.max(headLen, messages.length - tailProtect)
  else if (keep <= 0) tailStart = messages.length
  else if (userIdx.length <= keep) tailStart = userIdx[0] ?? messages.length
  else tailStart = userIdx[userIdx.length - keep] ?? messages.length
  if (tailStart < headLen) tailStart = headLen
  while (tailStart > headLen && isToolMessage(messages[tailStart])) tailStart -= 1
  if (tailStart - headLen <= 0) return { ok: false, reason: 'nothing-to-compress', headLen, tailStart }
  return { ok: true, headLen, tailStart }
}

/** Plan one safe replacement range on the current surface. Never throws. */
export function planSurfaceReplacement(session: SessionLike, options: SelectRangeOptions = {}): SurfacePlanResult {
  try {
    const entries = surfaceEntries(session)
    const rawNodes = session.surface?.nodes
    if (entries === null || !Array.isArray(rawNodes) || rawNodes.length === 0) return { ok: false, reason: 'no-surface' }
    const nodes = rawNodes.slice()
    const cuts = toolCutBalance(session, nodes)
    if (cuts === null) return { ok: false, reason: 'unbalanced-history' }
    const messages = entries.map((entry) => entry.message)
    const range = selectReplaceRange(messages, options)
    if (!range.ok) return { ok: false, reason: range.reason ?? 'nothing-to-compress' }
    const nodeIndex = new Map<number, number>()
    nodes.forEach((seq, index) => nodeIndex.set(seq, index))
    const entryNodeIndex = entries.map((entry) => nodeIndex.get(entry.seq))
    if (entryNodeIndex.some((index) => index === undefined)) return { ok: false, reason: 'surface-mismatch' }
    let start = range.headLen
    let end = range.tailStart - 1
    while (start <= end && isDigestMessage(entries[start]?.message)) start += 1
    if (start > end) return { ok: false, reason: 'nothing-to-compress' }
    while (start <= end && cuts[entryNodeIndex[start] as number] !== true) start += 1
    while (end >= start && cuts[(entryNodeIndex[end] as number) + 1] !== true) end -= 1
    if (start > end) return { ok: false, reason: 'no-balanced-range' }
    const startNodeIndex = entryNodeIndex[start] as number
    const endNodeIndex = entryNodeIndex[end] as number
    const firstSeq = nodes[startNodeIndex]
    const lastSeq = nodes[endNodeIndex]
    if (firstSeq === undefined || lastSeq === undefined) return { ok: false, reason: 'surface-mismatch' }
    if (startNodeIndex === 0) {
      let firstEvent: SessionEventLike | null | undefined
      try {
        firstEvent = session.eventAt?.(firstSeq)
      } catch {
        firstEvent = undefined
      }
      if (firstEvent?.type === 'system/message') return { ok: false, reason: 'protected-system-head' }
    }
    const shadowedSeqs = nodes.slice(startNodeIndex, endNodeIndex + 1)
    return {
      ok: true,
      nodes,
      entries,
      middleEntries: entries.slice(start, end + 1),
      startSeq: firstSeq,
      endSeq: lastSeq,
      shadowedSeqs,
    }
  } catch {
    return { ok: false, reason: 'surface-read-failed' }
  }
}

export function applySurfaceReplacement(session: SessionLike, digestText: string, plan: ReplacementPlan): void {
  if (typeof session.append !== 'function') throw new Error('session.append is unavailable')
  const message = {
    role: 'user',
    id: `digest-${randomUUID()}`,
    content: [{ type: 'text', text: digestText }],
    source: { kind: 'dsh-context-compression', form: 'digest' },
  }
  session.append('user/message', message, {
    surfaceOp: { op: 'replace', startSeq: plan.startSeq, endSeq: plan.endSeq },
    sourceEventSeqs: [...plan.shadowedSeqs],
  })
}
