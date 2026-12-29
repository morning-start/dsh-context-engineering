/**
 * Reading and rewriting the host session surface.
 *
 * The host's `agent/pre-step` decision only carries this step's newly claimed
 * messages; real history lives on `session.surface.nodes`. Replacing history
 * means appending a digest message with
 *   surfaceOp: { op: 'replace', startSeq, endSeq }
 * plus the shadowed seqs. The range keeps the system/developer head and a
 * token-budgeted recent tail, never cuts between an assistant tool-call and
 * its tool result, and never folds an existing digest or a host compaction
 * checkpoint.
 */

import { randomUUID } from 'node:crypto'
import { estimateTokens } from '@morning-start/dsh-context-core'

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

/** Native DSH compaction checkpoints are hard boundaries, not ordinary user messages. */
export function isHostCompactionMessage(message: unknown): boolean {
  if (!isObject(message)) return false
  const source = message['source']
  return isObject(source) && source['kind'] === 'compact-checkpoint'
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

/** Latest native compaction checkpoint currently visible on the session surface. */
export function latestHostCompactionSeq(session: SessionLike): number | null {
  const entries = surfaceEntries(session)
  if (entries === null) return null
  let latest: number | null = null
  for (const entry of entries) {
    if (isHostCompactionMessage(entry.message) && (latest === null || entry.seq > latest)) latest = entry.seq
  }
  return latest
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

function isToolMessage(message: unknown): boolean {
  if (!isObject(message)) return false
  if (message['role'] === 'tool' || message['role'] === 'toolResult' || message['role'] === 'tool-result') return true
  const content = message['content']
  return Array.isArray(content) && content.some((part) => isObject(part) && (part['type'] === 'tool-result' || part['type'] === 'tool_result'))
}

export interface SelectRangeOptions {
  /** Estimated tokens to keep at the end of the surface. */
  readonly tailTokens?: number
  /** Token estimator for one derived message; defaults to the shared text heuristic. */
  readonly tokenOfMessage?: (message: unknown) => number
}

/** H / M / T split over derived messages. H = leading system/developer; T = token-budgeted recent messages. */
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
  const tokenOf = options.tokenOfMessage ?? ((message: unknown) => estimateTokens(messageText(message)))
  const available = Number(options.tailTokens)
  const budget = Number.isFinite(available) && available > 0 ? Math.floor(available) : 0
  let tailStart = messages.length
  let retained = 0
  while (tailStart > headLen) {
    const candidate = tailStart - 1
    const tokens = Math.max(0, Number(tokenOf(messages[candidate])) || 0)
    if (tailStart < messages.length && retained + tokens > budget) break
    retained += tokens
    tailStart = candidate
  }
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
    let hostFloor = 0
    for (let index = 0; index < entries.length; index += 1) {
      if (isHostCompactionMessage(entries[index]?.message)) hostFloor = index + 1
    }
    const nodeIndex = new Map<number, number>()
    nodes.forEach((seq, index) => nodeIndex.set(seq, index))
    const entryNodeIndex = entries.map((entry) => nodeIndex.get(entry.seq))
    if (entryNodeIndex.some((index) => index === undefined)) return { ok: false, reason: 'surface-mismatch' }
    let start = Math.max(range.headLen, hostFloor)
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
