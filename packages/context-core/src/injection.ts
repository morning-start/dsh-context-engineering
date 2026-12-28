import { estimateTokens } from './tokens.js'

export const INJECTION_PLACEMENTS = ['append', 'prepend', 'after-claimed'] as const
export type InjectionPlacement = (typeof INJECTION_PLACEMENTS)[number]

export const INJECTION_ROLES = ['user', 'assistant', 'system'] as const
export type InjectionRole = (typeof INJECTION_ROLES)[number]

export const DEFAULT_INJECTION_PLACEMENT: InjectionPlacement = 'append'
export const MAX_INJECTION_TEXT = 200_000

export interface InjectionSourceMeta {
  readonly kind: string
  readonly form?: string
  readonly [key: string]: unknown
}

export interface InjectionTextPart {
  readonly type: 'text'
  readonly text: string
}

/** The host message shape an injection carries. */
export interface InjectionMessage {
  readonly role: InjectionRole
  readonly id?: string
  readonly content: readonly InjectionTextPart[]
  readonly source: InjectionSourceMeta
}

/**
 * A normalized pre-step injection. `slot` is the dedupe key within one step,
 * `priority` is an integer and larger values are kept first.
 */
export interface Injection {
  readonly slot: string
  readonly priority: number
  readonly placement: InjectionPlacement
  readonly tokens: number
  readonly message: InjectionMessage
}

/** The author-facing shape; `makeInjection` turns it into an `Injection`. */
export interface InjectionContribution {
  readonly slot: string
  readonly kind: string
  readonly form?: string
  readonly text: string
  readonly role?: InjectionRole
  readonly id?: string
  readonly priority?: number
  readonly tokens?: number
  readonly placement?: InjectionPlacement
  readonly source?: Readonly<Record<string, unknown>>
}

export interface InjectionIssue {
  readonly path: string
  readonly message: string
}

export interface InjectionValidation {
  readonly ok: boolean
  readonly errors: readonly InjectionIssue[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isInjectionLike(value: unknown): value is Injection {
  return isObject(value) && isObject(value['message'])
}

function messageTextOf(message: unknown): string {
  if (!isObject(message)) return ''
  const content = Array.isArray(message['content']) ? message['content'] : []
  return content
    .filter((part): part is { type: string; text: string } => isObject(part) && part['type'] === 'text' && typeof part['text'] === 'string')
    .map((part) => part.text)
    .join('\n')
}

export function validateInjection(value: unknown): InjectionValidation {
  if (!isObject(value)) return { ok: false, errors: [{ path: '', message: 'injection must be an object' }] }
  const errors: InjectionIssue[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, message })
  }
  const slot = value['slot']
  if (typeof slot !== 'string' || slot.trim() === '' || slot.length > 160) bad('slot', 'slot must be a non-empty string (<=160 chars)')
  if (typeof value['priority'] !== 'number' || !Number.isInteger(value['priority'])) bad('priority', 'priority must be an integer')
  if (typeof value['tokens'] !== 'number' || !Number.isInteger(value['tokens']) || value['tokens'] < 0) bad('tokens', 'tokens must be a non-negative integer')
  if (typeof value['placement'] !== 'string' || !(INJECTION_PLACEMENTS as readonly string[]).includes(value['placement'])) bad('placement', `placement must be one of ${INJECTION_PLACEMENTS.join('|')}`)
  const message = value['message']
  if (!isObject(message)) {
    bad('message', 'message must be an object')
  } else {
    if (typeof message['role'] !== 'string' || !(INJECTION_ROLES as readonly string[]).includes(message['role'])) bad('message.role', `message.role must be one of ${INJECTION_ROLES.join('|')}`)
    if (message['id'] !== undefined && (typeof message['id'] !== 'string' || message['id'].trim() === '')) bad('message.id', 'message.id must be a non-empty string when present')
    const content = message['content']
    if (!Array.isArray(content) || content.length === 0) {
      bad('message.content', 'message.content must be a non-empty array of text parts')
    } else {
      content.forEach((part, index) => {
        if (!isObject(part) || part['type'] !== 'text' || typeof part['text'] !== 'string' || part['text'].trim() === '') {
          bad(`message.content[${index}]`, "message.content[i] must be { type: 'text', text: <non-empty string> }")
        }
      })
      if (messageTextOf(message).length > MAX_INJECTION_TEXT) bad('message.content', `injection text too long (>${MAX_INJECTION_TEXT} chars)`)
    }
    const source = message['source']
    if (!isObject(source)) {
      bad('message.source', 'message.source must be an object')
    } else {
      if (typeof source['kind'] !== 'string' || source['kind'].trim() === '') bad('message.source.kind', 'message.source.kind must be a non-empty string')
      if (source['form'] !== undefined && (typeof source['form'] !== 'string' || source['form'].trim() === '')) bad('message.source.form', 'message.source.form must be a non-empty string when present')
    }
  }
  return { ok: errors.length === 0, errors }
}

/** Build a normalized, frozen `Injection`. Throws Error('injection/invalid') on bad input. */
export function makeInjection(input: InjectionContribution): Injection {
  const contribution = isObject(input) ? input : ({} as InjectionContribution)
  const text = typeof contribution.text === 'string' ? contribution.text : ''
  const source: InjectionSourceMeta = {
    ...(isObject(contribution.source) ? contribution.source : {}),
    kind: typeof contribution.kind === 'string' && contribution.kind.trim() !== '' ? contribution.kind : '',
    ...(contribution.form !== undefined ? { form: contribution.form } : {}),
  }
  const message: InjectionMessage = {
    role: contribution.role ?? 'user',
    ...(contribution.id !== undefined ? { id: contribution.id } : {}),
    content: [{ type: 'text', text }],
    source,
  }
  const injection: Injection = {
    slot: contribution.slot,
    priority: Number.isInteger(contribution.priority) ? (contribution.priority as number) : 0,
    placement: contribution.placement ?? DEFAULT_INJECTION_PLACEMENT,
    tokens: Number.isInteger(contribution.tokens) ? (contribution.tokens as number) : estimateTokens(text),
    message,
  }
  const check = validateInjection(injection)
  if (!check.ok) {
    const first = check.errors[0]
    throw new Error(`injection/invalid: ${first?.path || '<root>'} — ${first?.message ?? 'invalid'}`)
  }
  return Object.freeze({
    ...injection,
    message: Object.freeze({
      ...injection.message,
      content: Object.freeze(injection.message.content.map((part) => Object.freeze({ ...part }))),
      source: Object.freeze(injection.message.source),
    }),
  })
}

export interface MergeInjectionsOptions {
  /** null / undefined = unlimited. */
  readonly budgetTokens?: number | null
  /** Per-source token quotas keyed by injection category; absent = unlimited. */
  readonly quotas?: Readonly<Record<string, number>>
}

export type MergeDropReason = 'duplicate-slot' | 'budget' | 'quota' | 'invalid'

/**
 * The budget category of an injection, derived from `source.kind`:
 * `dsh-context-memory` -> `memory`, `dsh-context-compression` -> `compression`,
 * `dsh-context-tool-output` -> `tool-output`. Other kinds are used verbatim.
 */
export function injectionCategoryOf(sourceKind: unknown): string {
  const kind = typeof sourceKind === 'string' ? sourceKind : ''
  if (kind === '') return 'unknown'
  const prefix = 'dsh-context-'
  return kind.startsWith(prefix) && kind.length > prefix.length ? kind.slice(prefix.length) : kind
}

function normalizedQuotas(input: Readonly<Record<string, number>> | undefined): Record<string, number> {
  const quotas: Record<string, number> = {}
  if (input === undefined || input === null || typeof input !== 'object') return quotas
  for (const [category, value] of Object.entries(input)) {
    if (category === '' || typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue
    quotas[category] = Math.floor(value)
  }
  return quotas
}

export interface MergedInjections {
  readonly ok: boolean
  readonly injections: readonly Injection[]
  readonly dropped: readonly { readonly slot: string; readonly reason: MergeDropReason }[]
  readonly tokensEstimate: number
  readonly errors: readonly InjectionIssue[]
}

/**
 * Single-step merge: priority descending (stable) -> slot dedupe (first wins) ->
 * shared budget. A whole injection is dropped on budget overflow; it is never cut.
 */
export function mergeInjections(inputs: readonly unknown[], options: MergeInjectionsOptions = {}): MergedInjections {
  const errors: InjectionIssue[] = []
  const dropped: { slot: string; reason: MergeDropReason }[] = []
  const normalized: { injection: Injection; index: number }[] = []
  const list = Array.isArray(inputs) ? inputs : []
  list.forEach((raw, index) => {
    if (isInjectionLike(raw)) {
      const check = validateInjection(raw)
      if (!check.ok) {
        for (const error of check.errors) errors.push({ path: `injections[${index}].${error.path}`.replace(/\.$/, ''), message: error.message })
        dropped.push({ slot: typeof (raw as { slot?: unknown }).slot === 'string' ? (raw as { slot: string }).slot : `#${index}`, reason: 'invalid' })
        return
      }
      normalized.push({ injection: raw, index })
      return
    }
    try {
      normalized.push({ injection: makeInjection(raw as InjectionContribution), index })
    } catch (error) {
      errors.push({ path: `injections[${index}]`, message: error instanceof Error ? error.message : String(error) })
      dropped.push({ slot: `#${index}`, reason: 'invalid' })
    }
  })
  normalized.sort((a, b) => b.injection.priority - a.injection.priority || a.index - b.index)
  const seen = new Set<string>()
  const kept: Injection[] = []
  let total = 0
  const budget = typeof options.budgetTokens === 'number' && Number.isFinite(options.budgetTokens) && options.budgetTokens >= 0 ? options.budgetTokens : null
  const quotas = normalizedQuotas(options.quotas)
  const byCategory: Record<string, number> = {}
  for (const { injection } of normalized) {
    if (seen.has(injection.slot)) {
      dropped.push({ slot: injection.slot, reason: 'duplicate-slot' })
      continue
    }
    seen.add(injection.slot)
    if (budget !== null && total + injection.tokens > budget) {
      dropped.push({ slot: injection.slot, reason: 'budget' })
      continue
    }
    const category = injectionCategoryOf(injection.message.source.kind)
    const quota = quotas[category]
    if (quota !== undefined && (byCategory[category] ?? 0) + injection.tokens > quota) {
      dropped.push({ slot: injection.slot, reason: 'quota' })
      continue
    }
    total += injection.tokens
    byCategory[category] = (byCategory[category] ?? 0) + injection.tokens
    kept.push(injection)
  }
  return { ok: errors.length === 0, injections: kept, dropped, tokensEstimate: total, errors }
}

/**
 * Insert injections into this step's newly claimed messages without mutating the
 * input array. `prepend` goes first, `after-claimed` right after the last
 * claimed message (or at the end), `append` at the end.
 * Returns the original array when there is nothing to insert.
 */
export function applyInjections(
  messages: readonly unknown[] | null | undefined,
  claimed: readonly unknown[] | null | undefined,
  injections: readonly unknown[],
): readonly unknown[] {
  const list = Array.isArray(injections) ? injections : []
  if (list.length === 0) return Array.isArray(messages) ? messages : []
  const base = Array.isArray(messages) ? messages.slice() : []
  const prepend: unknown[] = []
  const after: unknown[] = []
  const append: unknown[] = []
  for (const raw of list) {
    if (!isObject(raw) || !isObject(raw['message'])) continue
    const placement = raw['placement']
    if (placement === 'prepend') prepend.push(raw['message'])
    else if (placement === 'after-claimed') after.push(raw['message'])
    else append.push(raw['message'])
  }
  if (prepend.length === 0 && after.length === 0 && append.length === 0) return base
  let out: unknown[] = base
  if (after.length > 0) {
    const claimedSet = new Set(Array.isArray(claimed) ? claimed : [])
    let lastClaimed = -1
    for (let index = 0; index < out.length; index += 1) {
      if (claimedSet.has(out[index])) lastClaimed = index
    }
    const at = lastClaimed >= 0 ? lastClaimed + 1 : out.length
    out = [...out.slice(0, at), ...after, ...out.slice(at)]
  }
  if (prepend.length > 0) out = [...prepend, ...out]
  if (append.length > 0) out = [...out, ...append]
  return out
}

/**
 * The last real user text in a message list. Messages whose source kind starts
 * with "dsh-context-" are our own injections and are skipped.
 */
export function lastUserText(messages: readonly unknown[] | null | undefined): string {
  if (!Array.isArray(messages)) return ''
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!isObject(message) || message['role'] !== 'user') continue
    const source = isObject(message['source']) ? message['source'] : null
    if (source !== null && typeof source['kind'] === 'string' && source['kind'].startsWith('dsh-context-')) continue
    const text = messageTextOf(message).trim()
    if (text !== '') return text
  }
  return ''
}
