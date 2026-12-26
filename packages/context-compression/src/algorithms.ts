import {
  defineCompressionAlgorithm,
  normalizeSettings,
  type CompressionAlgorithm,
  type CompressionPorts,
  type CompressionRequest,
  type CompressionResult,
} from '@morning-start/dsh-context-compression-sdk'
import { estimateTokens } from '@morning-start/dsh-context-core'

const SCHEMA = {
  fields: {
    keepRecent: { type: 'number' as const, default: 4, min: 0, max: 100, description: 'How many recent messages stay verbatim.' },
    perMessageChars: { type: 'number' as const, default: 160, min: 20, max: 2000, description: 'Maximum characters kept from each folded message.' },
    maxDigestChars: { type: 'number' as const, default: 2000, min: 100, max: 20000, description: 'Maximum characters in the digest.' },
  },
}

function trimText(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length <= maxChars ? normalized : `${normalized.slice(0, Math.max(0, maxChars - 1))}…`
}

/**
 * Built-in deterministic algorithm: fold the oldest messages into a bullet
 * digest, keep the newest `keepRecent` messages verbatim. When a target size is
 * supplied, fold further (oldest first) until the remaining history fits.
 */
export const windowDigestAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'window-digest',
  version: 1,
  title: 'Window digest',
  description: 'Folds the oldest messages into a deterministic bullet digest and keeps the most recent messages verbatim.',
  deterministic: true,
  usesModel: false,
  settings: SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(SCHEMA, request.settings)
    const keepRecent = Number(settings['keepRecent'] ?? 4)
    const perMessageChars = Number(settings['perMessageChars'] ?? 160)
    const maxDigestChars = Number(settings['maxDigestChars'] ?? 2000)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const tokensOf = (text: string): number => estimateTokens(text)
    const totalTokens = messages.reduce((sum, message) => sum + tokensOf(message.text), 0)
    let cut = Math.max(0, messages.length - Math.floor(keepRecent))
    if (request.targetTokens !== undefined) {
      // Keep at least the last message; fold additional oldest messages while the remainder is over target.
      while (cut < messages.length - 1) {
        const remaining = messages.slice(cut).reduce((sum, message) => sum + tokensOf(message.text), 0)
        if (remaining <= request.targetTokens) break
        cut += 1
      }
    }
    const folded = messages.slice(0, cut)
    const kept = messages.slice(cut)
    if (folded.length === 0) {
      return { digest: '', replacedSeqs: [], keptSeqs: kept.map((message) => message.seq), meta: { foldedCount: 0 } }
    }
    const lines = [
      `[context-compression · window-digest] ${folded.length} earlier message(s) folded (seqs ${folded[0]?.seq ?? 0}..${folded[folded.length - 1]?.seq ?? 0}). Use the history if a detail is missing.`,
    ]
    for (const message of folded) lines.push(`- #${message.seq} [${message.role}] ${trimText(message.text, perMessageChars)}`)
    let digest = lines.join('\n')
    if (digest.length > maxDigestChars) digest = `${digest.slice(0, Math.max(0, maxDigestChars - 1))}…`
    return {
      digest,
      replacedSeqs: folded.map((message) => message.seq),
      keptSeqs: kept.map((message) => message.seq),
      meta: {
        foldedCount: folded.length,
        keptCount: kept.length,
        inputTokensEstimate: totalTokens,
        digestTokensEstimate: estimateTokens(digest),
      },
    }
  },
})

const UCF_SCHEMA = {
  fields: {
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each user message prefix.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for the quoted user constraints.' },
  },
}

function clipChars(text: string, maxChars: number): string {
  const chars = [...text]
  return chars.length <= maxChars ? text : chars.slice(0, Math.max(1, maxChars)).join('')
}

function normalizeQuoteText(text: string): string {
  return text
    .replace(/\u001B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Port of forge's user-constraint-first (UCF) compressor. The legacy algorithm
 * read event objects and checked source.kind; the suite SDK only carries
 * seq/role/text, so `role === 'user'` is the real-user signal and injected
 * messages are expected to have another role (or be filtered by the host).
 */
export const userConstraintFirstAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'user-constraint-first',
  version: 1,
  title: 'User-constraint-first',
  description: 'Keeps the newest verbatim user constraints within a token budget and folds the rest of the window. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: UCF_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(UCF_SCHEMA, request.settings)
    const maxQuoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const users = messages
      .filter((message) => message.role === 'user')
      .map((message) => ({ seq: message.seq, text: clipChars(normalizeQuoteText(message.text), maxQuoteChars) }))
      .filter((item) => item.text !== '')
    const render = (items: readonly { seq: number; text: string }[]): string => items.map((item) => `[seq ${item.seq} · user] ${item.text}`).join('\n')
    const kept: { seq: number; text: string }[] = []
    const droppedUsers: number[] = []
    for (const item of [...users].reverse()) {
      const next = [...kept, item].sort((a, b) => a.seq - b.seq)
      if (estimateTokens(render(next)) <= budgetTokens) kept.push(item)
      else droppedUsers.push(item.seq)
    }
    kept.sort((a, b) => a.seq - b.seq)
    droppedUsers.sort((a, b) => a - b)
    if (kept.length === 0) {
      return { digest: '', replacedSeqs: [], meta: { userCandidates: users.length, kept: 0 } }
    }
    const digest = [
      `[context-compression · user-constraint-first] kept ${kept.length} user constraint(s); dropped ${droppedUsers.length} user message(s). Use the history if a detail is missing.`,
      render(kept),
    ].join('\n')
    return {
      digest,
      replacedSeqs: messages.map((message) => message.seq),
      meta: {
        userCandidates: users.length,
        kept: kept.length,
        droppedUsers,
        foldedCount: messages.length,
      },
    }
  },
})

const MODEL_SUMMARY_SCHEMA = {
  fields: {
    maxChars: { type: 'number' as const, default: 2000, min: 80, max: 20000, description: 'Maximum characters in the model summary.' },
    maxInputChars: { type: 'number' as const, default: 6000, min: 500, max: 100000, description: 'Maximum transcript characters sent to the model.' },
    useModel: { type: 'boolean' as const, default: true, description: 'Call the model; when false or unavailable, keep a deterministic transcript digest.' },
  },
}

const FFE_SCHEMA = {
  fields: {
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each quoted line.' },
    recentUserMessages: { type: 'number' as const, default: 2, min: 0, max: 10, description: 'Number of recent user messages to keep as fallback context.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for the quoted lines.' },
  },
}

const FFE_ERROR_LINE_RE = /(error|cannot|can't|could not|failed|failure|not found|no such|denied|refused|invalid|unexpected|traceback|timeout|timed out|already exists|missing|错误|失败|异常)/i
const FFE_BOILERPLATE_RE = /^\+?\s*(CategoryInfo|FullyQualifiedErrorId|~+)/

function quoteLineOf(text: string, maxChars: number): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !FFE_BOILERPLATE_RE.test(line) && !/^\+?\s*~+$/.test(line))
  const chosen = lines.find((line) => FFE_ERROR_LINE_RE.test(line)) ?? normalizeQuoteText(text)
  return clipChars(chosen, maxChars)
}

/**
 * Port of forge's failure-first-extractive (FFE). The legacy algorithm read
 * graph failure edges; the suite SDK carries only messages, so a message with
 * an error-like line is the failure candidate and the newest user messages are
 * kept as fallback context. Quotes remain verbatim prefixes.
 */
export const failureFirstExtractiveAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'failure-first-extractive',
  version: 1,
  title: 'Failure-first extractive',
  description: 'Keeps error-like lines first and recent user messages second, then folds the rest. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: FFE_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(FFE_SCHEMA, request.settings)
    const maxQuoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const recentUserMessages = Number(settings['recentUserMessages'] ?? 2)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const failures: { seq: number; role: 'failure'; reason: string; text: string }[] = []
    for (const message of messages) {
      const normalized = normalizeQuoteText(message.text)
      if (normalized === '') continue
      const lines = message.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      if (!lines.some((line) => FFE_ERROR_LINE_RE.test(line))) continue
      const text = quoteLineOf(message.text, maxQuoteChars)
      if (text !== '') failures.push({ seq: message.seq, role: 'failure', reason: 'failure-line', text })
    }
    const users = (recentUserMessages <= 0 ? [] : messages.filter((message) => message.role === 'user').slice(-recentUserMessages))
      .map((message) => ({ seq: message.seq, role: 'user' as const, reason: 'recent-user', text: quoteLineOf(message.text, maxQuoteChars) }))
      .filter((item) => item.text !== '')
    const render = (items: readonly { seq: number; role: string; text: string }[]): string =>
      items.map((item) => `[seq ${item.seq} · ${item.role}] ${item.text}`).join('\n')
    const kept: { seq: number; role: 'failure' | 'user'; reason: string; text: string }[] = []
    const droppedFailures: number[] = []
    const droppedUsers: number[] = []
    const tryAdd = (item: { seq: number; role: 'failure' | 'user'; reason: string; text: string }, dropped: number[]): void => {
      const next = [...kept, item].sort((a, b) => a.seq - b.seq)
      if (estimateTokens(render(next)) <= budgetTokens) kept.push(item)
      else dropped.push(item.seq)
    }
    for (const item of [...failures].reverse()) tryAdd(item, droppedFailures)
    for (const item of [...users].reverse()) tryAdd(item, droppedUsers)
    kept.sort((a, b) => a.seq - b.seq)
    if (kept.length === 0) {
      return { digest: '', replacedSeqs: [], meta: { failureCandidates: failures.length, userCandidates: users.length, kept: 0 } }
    }
    const digest = [
      `[context-compression · failure-first-extractive] kept ${kept.filter((item) => item.role === 'failure').length} failure line(s) and ${kept.filter((item) => item.role === 'user').length} user message(s); dropped ${droppedFailures.length + droppedUsers.length}. Use the history if a detail is missing.`,
      render(kept),
    ].join('\n')
    return {
      digest,
      replacedSeqs: messages.map((message) => message.seq),
      meta: {
        failureCandidates: failures.length,
        userCandidates: users.length,
        kept: kept.length,
        droppedFailures,
        droppedUsers,
        foldedCount: messages.length,
      },
    }
  },
})

const TOOL_ROLES = new Set(['tool', 'toolResult', 'tool-result', 'tool_result'])
const TOOL_BOILERPLATE_RE = /^\+?\s*(CategoryInfo|FullyQualifiedErrorId|~+)/
const TOOL_EXIT_RE = /\[?exit code\s*[:=]?\s*\d+\]?/i
const TOOL_SUMMARY_RE = /(\bpassed\b|\bfailed\b|\btests?\b|\bpassing\b|\bfailing\b|suites?|total|通过|失败|测试|错误数|warning)/i
const TOOL_ERROR_RE = /(error|cannot|can't|could not|failed|failure|not found|no such|denied|refused|invalid|unexpected|traceback|timeout|timed out|already exists|missing|exception|错误|失败|异常)/i

function isToolMessage(message: CompressionRequest['messages'][number]): boolean {
  return TOOL_ROLES.has(message.role)
}

interface KeyLine {
  seq: number
  role: 'failure' | 'tool'
  reason: string
  text: string
}

function keyLinesForMessage(message: CompressionRequest['messages'][number], quoteChars: number, maxLines: number): KeyLine[] {
  const raw = String(message.text ?? '')
  const lines = raw
    .split(/\r?\n/)
    .map((line) => normalizeQuoteText(line))
    .filter((line) => line !== '' && !TOOL_BOILERPLATE_RE.test(line) && !/^\+?\s*~+$/.test(line))
  if (lines.length === 0) return []
  const picked: KeyLine[] = []
  const seen = new Set<string>()
  const add = (line: string | undefined, reason: string, role: 'failure' | 'tool'): void => {
    if (line === undefined || picked.length >= maxLines) return
    const text = clipChars(line, quoteChars).trim()
    if (text === '' || seen.has(text)) return
    seen.add(text)
    picked.push({ seq: message.seq, role, reason, text })
  }
  const errorLine = lines.find((line) => TOOL_ERROR_RE.test(line))
  add(errorLine, 'tool-error', 'failure')
  const exitLine = lines.find((line) => TOOL_EXIT_RE.test(line))
  add(exitLine, 'tool-exit', 'tool')
  const summaryLine = lines.find((line) => TOOL_SUMMARY_RE.test(line) && line !== errorLine && line !== exitLine)
  add(summaryLine, 'tool-summary', 'tool')
  add(lines[0], 'tool-head', 'tool')
  add(lines[lines.length - 1], 'tool-tail', 'tool')
  return picked
}

function renderKeyLines(items: readonly KeyLine[]): string {
  return items.map((item) => `[seq ${item.seq} · ${item.role}] ${item.text}`).join('\n')
}

const TOC_SCHEMA = {
  fields: {
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each selected line.' },
    minEventChars: { type: 'number' as const, default: 120, min: 0, max: 10000, description: 'Only tool outputs at least this long are candidates.' },
    maxLinesPerEvent: { type: 'number' as const, default: 4, min: 1, max: 10, description: 'Maximum selected lines per tool output.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for selected tool-output lines.' },
  },
}

/**
 * Port of forge's tool-output-compact (TOC). The suite SDK carries messages, so
 * tool-role messages are the candidates and their normalized text supplies the
 * literal selected lines. Non-tool messages are folded when this algorithm runs.
 */
export const toolOutputCompactAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'tool-output-compact',
  version: 1,
  title: 'Tool-output compact',
  description: 'Extracts a few literal key lines (failure, exit, summary, head, tail) from long tool-role messages. Best for tool-heavy windows.',
  deterministic: true,
  usesModel: false,
  settings: TOC_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(TOC_SCHEMA, request.settings)
    const quoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const minEventChars = Number(settings['minEventChars'] ?? 120)
    const maxLines = Number(settings['maxLinesPerEvent'] ?? 4)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    const toolMessages = messages.filter(isToolMessage)
    const perEvent: { seq: number; lines: KeyLine[] }[] = []
    for (const message of toolMessages) {
      if (normalizeQuoteText(message.text).length < minEventChars) continue
      const lines = keyLinesForMessage(message, quoteChars, maxLines)
      if (lines.length > 0) perEvent.push({ seq: message.seq, lines })
    }
    const failures: KeyLine[] = []
    const others: KeyLine[] = []
    for (const entry of [...perEvent].sort((a, b) => b.seq - a.seq)) {
      for (const line of entry.lines) (line.role === 'failure' ? failures : others).push(line)
    }
    const kept: KeyLine[] = []
    const droppedFailures: number[] = []
    const droppedOthers: number[] = []
    const tryAdd = (item: KeyLine, dropped: number[]): void => {
      const next = [...kept, item].sort((a, b) => a.seq - b.seq || a.reason.localeCompare(b.reason))
      if (estimateTokens(renderKeyLines(next)) <= budgetTokens) kept.push(item)
      else dropped.push(item.seq)
    }
    for (const item of failures) tryAdd(item, droppedFailures)
    for (const item of others) tryAdd(item, droppedOthers)
    if (kept.length === 0) {
      return { digest: '', replacedSeqs: [], meta: { eventsScanned: toolMessages.length, eventsKept: 0, kept: 0 } }
    }
    kept.sort((a, b) => a.seq - b.seq || a.reason.localeCompare(b.reason))
    const digest = [
      `[context-compression · tool-output-compact] kept ${kept.length} line(s) from ${new Set(kept.map((item) => item.seq)).size} tool output(s); dropped ${droppedFailures.length + droppedOthers.length} line(s).`,
      renderKeyLines(kept),
    ].join('\n')
    return {
      digest,
      replacedSeqs: messages.map((message) => message.seq),
      meta: {
        eventsScanned: toolMessages.length,
        eventsKept: new Set(kept.map((item) => item.seq)).size,
        kept: kept.length,
        droppedFailures,
        droppedNonFailure: droppedOthers.length,
      },
    }
  },
})

const OM_SCHEMA = {
  fields: {
    keepRecentToolEvents: { type: 'number' as const, default: 2, min: 0, max: 20, description: 'Keep key lines from the newest N tool messages.' },
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters per selected line.' },
    maxLinesPerRecentEvent: { type: 'number' as const, default: 3, min: 1, max: 10, description: 'Maximum lines per recent tool message.' },
    minEventChars: { type: 'number' as const, default: 80, min: 0, max: 10000, description: 'Only tool messages at least this long are candidates.' },
    preserveOldFailures: { type: 'boolean' as const, default: false, description: 'Keep one failure anchor from masked older tool output.' },
    maxOldFailureAnchors: { type: 'number' as const, default: 4, min: 0, max: 20, description: 'Maximum old failure anchors when preserveOldFailures is on.' },
    dedupeRepeated: { type: 'boolean' as const, default: false, description: 'Keep only the newest copy of identical tool output.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for anchors and recent tool lines.' },
  },
}

/**
 * Port of forge's observation-masking (OM). Tool-role messages older than the
 * newest N are masked; the initial goal, latest user message, latest assistant
 * conclusion and optionally old failure anchors are retained.
 */
export const observationMaskingAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'observation-masking',
  version: 2,
  title: 'Observation masking',
  description: 'Masks older tool outputs and keeps anchors plus key lines from the newest tool outputs. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: OM_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(OM_SCHEMA, request.settings)
    const keepRecent = Number(settings['keepRecentToolEvents'] ?? 2)
    const quoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const maxLines = Number(settings['maxLinesPerRecentEvent'] ?? 3)
    const minEventChars = Number(settings['minEventChars'] ?? 80)
    const preserveOldFailures = settings['preserveOldFailures'] === true
    const maxOldFailureAnchors = Number(settings['maxOldFailureAnchors'] ?? 4)
    const dedupeRepeated = settings['dedupeRepeated'] === true
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], meta: { kept: 0 } }
    const toolAll = messages
      .filter(isToolMessage)
      .filter((message) => normalizeQuoteText(message.text).length >= minEventChars)
      .sort((a, b) => a.seq - b.seq)
    let toolEvents = toolAll
    let duplicateSeqs: number[] = []
    if (dedupeRepeated) {
      const latestByText = new Map<string, CompressionRequest['messages'][number]>()
      for (const message of toolAll) latestByText.set(normalizeQuoteText(message.text), message)
      const keep = new Set([...latestByText.values()].map((message) => message.seq))
      toolEvents = toolAll.filter((message) => keep.has(message.seq))
      duplicateSeqs = toolAll.filter((message) => !keep.has(message.seq)).map((message) => message.seq)
    }
    const recent = keepRecent <= 0 ? [] : toolEvents.slice(-keepRecent)
    const recentSeq = new Set(recent.map((message) => message.seq))
    const masked = toolEvents.filter((message) => !recentSeq.has(message.seq))
    const maskedFailures = masked
      .filter((message) => TOOL_ERROR_RE.test(normalizeQuoteText(message.text)))
      .map((message) => message.seq)
    const oldFailureItems: KeyLine[] = []
    if (preserveOldFailures && maxOldFailureAnchors > 0) {
      for (const message of [...masked]
        .filter((candidate) => TOOL_ERROR_RE.test(normalizeQuoteText(candidate.text)))
        .sort((a, b) => b.seq - a.seq)
        .slice(0, maxOldFailureAnchors)) {
        const line = keyLinesForMessage(message, quoteChars, 1)[0]
        if (line !== undefined) oldFailureItems.push({ ...line, role: 'failure', reason: 'old-failure' })
      }
    }
    const users = messages.filter((message) => message.role === 'user')
    const assistants = messages.filter((message) => message.role === 'assistant')
    const anchors: KeyLine[] = []
    const firstUser = users[0]
    if (firstUser !== undefined) {
      const text = quoteLineOf(firstUser.text, quoteChars)
      if (text !== '') anchors.push({ seq: firstUser.seq, role: 'tool', reason: 'initial-goal', text })
    }
    const lastUser = users.length > 1 ? users[users.length - 1] : undefined
    if (lastUser !== undefined) {
      const text = quoteLineOf(lastUser.text, quoteChars)
      if (text !== '') anchors.push({ seq: lastUser.seq, role: 'tool', reason: 'recent-user', text })
    }
    const lastAssistant = assistants.length > 0 ? assistants[assistants.length - 1] : undefined
    if (lastAssistant !== undefined) {
      const text = quoteLineOf(lastAssistant.text, quoteChars)
      if (text !== '') anchors.push({ seq: lastAssistant.seq, role: 'tool', reason: 'recent-decision', text })
    }
    anchors.push(...oldFailureItems)
    const toolItems: KeyLine[] = []
    for (const message of [...recent].sort((a, b) => b.seq - a.seq)) {
      for (const line of keyLinesForMessage(message, quoteChars, maxLines)) toolItems.push(line)
    }
    toolItems.sort((a, b) => (a.role === 'failure' ? 0 : 1) - (b.role === 'failure' ? 0 : 1) || b.seq - a.seq)
    const kept: KeyLine[] = []
    const droppedFailures: number[] = []
    const droppedUsers: number[] = []
    const tryAdd = (item: KeyLine): void => {
      const next = [...kept, item]
      if (estimateTokens(renderKeyLines(next)) <= budgetTokens) kept.push(item)
      else if (item.reason === 'recent-user') droppedUsers.push(item.seq)
      else droppedFailures.push(item.seq)
    }
    for (const item of anchors) tryAdd(item)
    for (const item of toolItems) tryAdd(item)
    kept.sort((a, b) => a.seq - b.seq || a.reason.localeCompare(b.reason))
    if (kept.length === 0) {
      return { digest: '', replacedSeqs: [], meta: { toolCandidates: toolAll.length, recentToolEvents: recent.length, maskedToolEvents: masked.length, kept: 0 } }
    }
    const keptFailureSeqs = new Set(kept.filter((item) => item.role === 'failure').map((item) => item.seq))
    const droppedFailuresOut = [...new Set([...maskedFailures, ...droppedFailures])].filter((seq) => !keptFailureSeqs.has(seq)).sort((a, b) => a - b)
    const droppedUsersOut = [...new Set(droppedUsers)].sort((a, b) => a - b)
    const droppedDuplicates = [...new Set(duplicateSeqs)].sort((a, b) => a - b)
    return {
      digest: [
        `[context-compression · observation-masking] kept ${kept.length} item(s); masked ${masked.length} old tool output(s), dropped ${droppedFailuresOut.length} failure anchor(s) and ${droppedUsersOut.length} user anchor(s).`,
        renderKeyLines(kept),
      ].join('\n'),
      replacedSeqs: messages.map((message) => message.seq),
      meta: {
        toolCandidates: toolAll.length,
        uniqueToolCandidates: toolEvents.length,
        recentToolEvents: recent.length,
        maskedToolEvents: masked.length,
        oldFailureAnchors: oldFailureItems.length,
        duplicatesRemoved: droppedDuplicates.length,
        kept: kept.length,
        droppedFailures: droppedFailuresOut,
        droppedUsers: droppedUsersOut,
        droppedDuplicates,
      },
    }
  },
})

const GRD_SCHEMA = {
  fields: {
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each quote.' },
    recentAssistantMessages: { type: 'number' as const, default: 2, min: 0, max: 10, description: 'Number of recent assistant messages kept as decisions.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for the goal and decisions.' },
  },
}

/**
 * Port of forge's goal-and-recent-decisions (GRD): the earliest user goal and
 * the latest assistant decisions, both as verbatim normalized prefixes.
 */
export const goalRecentDecisionsAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'goal-and-recent-decisions',
  version: 1,
  title: 'Goal and recent decisions',
  description: 'Keeps the initial user goal and the most recent assistant decisions as verbatim prefixes. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: GRD_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(GRD_SCHEMA, request.settings)
    const maxQuoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const recentAssistantMessages = Number(settings['recentAssistantMessages'] ?? 2)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], meta: { kept: 0 } }
    const users = messages.filter((message) => message.role === 'user')
    const assistants = messages.filter((message) => message.role === 'assistant')
    const goalMessage = users[0]
    const items: { seq: number; role: 'user' | 'decision'; reason: string; text: string }[] = []
    if (goalMessage !== undefined) {
      const text = clipChars(normalizeQuoteText(goalMessage.text), maxQuoteChars)
      if (text !== '') items.push({ seq: goalMessage.seq, role: 'user', reason: 'initial-goal', text })
    }
    const decisions = (recentAssistantMessages <= 0 ? [] : assistants.slice(-recentAssistantMessages))
      .map((message) => ({ seq: message.seq, role: 'decision' as const, reason: 'recent-assistant', text: clipChars(normalizeQuoteText(message.text), maxQuoteChars) }))
      .filter((item) => item.text !== '')
    const render = (list: readonly { seq: number; role: string; text: string }[]): string =>
      list.map((item) => `[seq ${item.seq} · ${item.role}] ${item.text}`).join('\n')
    const kept: { seq: number; role: 'user' | 'decision'; reason: string; text: string }[] = []
    const droppedUsers: number[] = []
    const droppedDecisions: number[] = []
    const tryAdd = (item: { seq: number; role: 'user' | 'decision'; reason: string; text: string }, dropped: number[]): void => {
      if (kept.some((existing) => existing.seq === item.seq)) return
      const next = [...kept, item].sort((a, b) => a.seq - b.seq)
      if (estimateTokens(render(next)) <= budgetTokens) kept.push(item)
      else dropped.push(item.seq)
    }
    const goal = items.find((item) => item.reason === 'initial-goal')
    if (goal !== undefined) tryAdd(goal, droppedUsers)
    for (const item of [...decisions].reverse()) tryAdd(item, droppedDecisions)
    if (kept.length === 0) return { digest: '', replacedSeqs: [], meta: { goal: false, assistantCandidates: assistants.length, kept: 0 } }
    kept.sort((a, b) => a.seq - b.seq)
    return {
      digest: [
        `[context-compression · goal-and-recent-decisions] kept ${kept.length} item(s); dropped ${droppedUsers.length + droppedDecisions.length}.`,
        render(kept),
      ].join('\n'),
      replacedSeqs: messages.map((message) => message.seq),
      meta: { goal: goal !== undefined, assistantCandidates: assistants.length, kept: kept.length, droppedUsers, droppedDecisions },
    }
  },
})

const GFC_SCHEMA = {
  fields: {
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each quote.' },
    recentUserMessages: { type: 'number' as const, default: 2, min: 0, max: 10, description: 'Recent user messages kept besides the initial goal.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for goal, failure lines and recent user messages.' },
  },
}

/**
 * Port of forge's goal-failure-constraint (GFC). The legacy graph failure
 * edges are adapted to error-like message lines; goal and recent user
 * messages remain verbatim prefixes.
 */
export const goalFailureConstraintAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'goal-failure-constraint',
  version: 1,
  title: 'Goal, failure and constraint',
  description: 'Keeps the initial user goal, error-like failure lines and recent user messages. Deterministic and offline.',
  deterministic: true,
  usesModel: false,
  settings: GFC_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(GFC_SCHEMA, request.settings)
    const maxQuoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const recentUserMessages = Number(settings['recentUserMessages'] ?? 2)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], meta: { kept: 0 } }
    const users = messages.filter((message) => message.role === 'user')
    const goalMessage = users[0]
    const goalText = goalMessage !== undefined ? clipChars(normalizeQuoteText(goalMessage.text), maxQuoteChars) : ''
    const failures: { seq: number; role: 'failure'; reason: string; text: string }[] = []
    for (const message of messages) {
      if (goalMessage !== undefined && message.seq === goalMessage.seq) continue
      const lines = message.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      if (!lines.some((line) => FFE_ERROR_LINE_RE.test(line))) continue
      const text = quoteLineOf(message.text, maxQuoteChars)
      if (text !== '') failures.push({ seq: message.seq, role: 'failure', reason: 'failure-line', text })
    }
    const recentUsers = (recentUserMessages <= 0 ? [] : users.filter((message) => goalMessage === undefined || message.seq !== goalMessage.seq).slice(-recentUserMessages))
      .map((message) => ({ seq: message.seq, role: 'user' as const, reason: 'recent-user', text: clipChars(normalizeQuoteText(message.text), maxQuoteChars) }))
      .filter((item) => item.text !== '')
    const render = (list: readonly { seq: number; role: string; text: string }[]): string =>
      list.map((item) => `[seq ${item.seq} · ${item.role}] ${item.text}`).join('\n')
    const kept: { seq: number; role: 'user' | 'failure'; reason: string; text: string }[] = []
    const droppedFailures: number[] = []
    const droppedUsers: number[] = []
    const tryAdd = (item: { seq: number; role: 'user' | 'failure'; reason: string; text: string }, dropped: number[]): void => {
      if (kept.some((existing) => existing.seq === item.seq)) return
      const next = [...kept, item].sort((a, b) => a.seq - b.seq)
      if (estimateTokens(render(next)) <= budgetTokens) kept.push(item)
      else dropped.push(item.seq)
    }
    if (goalMessage !== undefined && goalText !== '') tryAdd({ seq: goalMessage.seq, role: 'user', reason: 'initial-goal', text: goalText }, droppedUsers)
    for (const item of [...failures].reverse()) tryAdd(item, droppedFailures)
    for (const item of [...recentUsers].reverse()) tryAdd(item, droppedUsers)
    if (kept.length === 0) return { digest: '', replacedSeqs: [], meta: { goal: false, failureCandidates: failures.length, kept: 0 } }
    kept.sort((a, b) => a.seq - b.seq)
    return {
      digest: [
        `[context-compression · goal-failure-constraint] kept ${kept.length} item(s); dropped ${droppedFailures.length + droppedUsers.length}.`,
        render(kept),
      ].join('\n'),
      replacedSeqs: messages.map((message) => message.seq),
      meta: {
        goal: goalMessage !== undefined && goalText !== '',
        failureCandidates: failures.length,
        userCandidates: users.length,
        kept: kept.length,
        droppedFailures,
        droppedUsers,
      },
    }
  },
})

function transcriptOf(messages: CompressionRequest['messages'], maxChars: number): string {
  const lines = messages.map((message) => `[seq ${message.seq} · ${message.role}] ${clipChars(normalizeQuoteText(message.text), 800)}`)
  const joined = lines.join('\n')
  return joined.length <= maxChars ? joined : joined.slice(0, maxChars)
}

/**
 * Model-based compression sample adapted from forge's structured/hierarchical
 * summary family. The suite engine owns replacement, so this algorithm only
 * produces a digest and replaces the whole incoming window. A missing model or
 * a model failure falls back to a deterministic transcript digest.
 */
export const modelSummaryAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'model-summary',
  version: 1,
  title: 'Model summary',
  description: 'Asks the host model for a structured summary of the window, with a deterministic transcript fallback.',
  deterministic: false,
  usesModel: true,
  settings: MODEL_SUMMARY_SCHEMA,
  async run(request: CompressionRequest, ports?: CompressionPorts): Promise<CompressionResult> {
    const settings = normalizeSettings(MODEL_SUMMARY_SCHEMA, request.settings)
    const maxChars = Number(settings['maxChars'] ?? 2000)
    const maxInputChars = Number(settings['maxInputChars'] ?? 6000)
    const useModel = settings['useModel'] !== false
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const transcript = transcriptOf(messages, maxInputChars)
    let summary = ''
    let error: string | undefined
    if (useModel && ports?.model !== undefined) {
      try {
        const raw = await ports.model.complete({
          system: [
            '你是会话上下文压缩器。把对话记录压缩成给后续模型看的中文摘要。',
            '必须保留：阶段目标、用户约束与偏好、关键决定、已失败的尝试及原因、未决问题、重要路径/命令/版本。',
            '不要编造记录中没有的事实，不要逐条复述，只输出摘要正文，不要 markdown 代码块。',
          ].join('\n'),
          user: `对话记录（每行以 [seq N · role] 开头）：\n${transcript}`,
          maxTokens: 600,
        })
        summary = String(raw ?? '').replace(/^```(?:markdown|text)?\s*/i, '').replace(/```\s*$/i, '').trim()
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught)
      }
    }
    const usedModel = summary !== ''
    if (!usedModel) summary = transcript
    summary = clipChars(summary, maxChars)
    const digest = [
      `[context-compression · model-summary] ${messages.length} message(s) summarized${usedModel ? ' by model' : ' by deterministic fallback'}. Use the history if a detail is missing.`,
      summary,
    ].join('\n')
    return {
      digest,
      replacedSeqs: messages.map((message) => message.seq),
      meta: {
        foldedCount: messages.length,
        usedModel,
        fallback: !usedModel,
        ...(error !== undefined ? { error } : {}),
      },
    }
  },
})

export const BUILTIN_COMPRESSION_ALGORITHMS: readonly CompressionAlgorithm[] = Object.freeze([
  windowDigestAlgorithm,
  userConstraintFirstAlgorithm,
  failureFirstExtractiveAlgorithm,
  toolOutputCompactAlgorithm,
  observationMaskingAlgorithm,
  goalRecentDecisionsAlgorithm,
  goalFailureConstraintAlgorithm,
  modelSummaryAlgorithm,
])
