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
  lifecycle: {
    stage: 'stable',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: '基础确定性窗口折叠；适合作为低依赖基线。',
  },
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
 * read event objects and checked source.kind; the bundle SDK only carries
 * seq/role/text, so `role === 'user'` is the real-user signal and injected
 * messages are expected to have another role (or be filtered by the host).
 */
export const userConstraintFirstAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'user-constraint-first',
  version: 1,
  title: 'User-constraint-first',
  description: 'Keeps the newest verbatim user constraints within a token budget and folds the rest of the window. Deterministic and offline.',
  lifecycle: {
    stage: 'deprecated',
    since: '0.1.0',
    replacedBy: 'goal-failure-constraint',
    removeAfter: null,
    note: '只保留用户约束的能力已被 GFC 覆盖；需要纯用户原话时可继续手动选择。',
  },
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
 * graph failure edges; the bundle SDK carries only messages, so a message with
 * an error-like line is the failure candidate and the newest user messages are
 * kept as fallback context. Quotes remain verbatim prefixes.
 */
export const failureFirstExtractiveAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'failure-first-extractive',
  version: 1,
  title: 'Failure-first extractive',
  description: 'Keeps error-like lines first and recent user messages second, then folds the rest. Deterministic and offline.',
  lifecycle: {
    stage: 'deprecated',
    since: '0.1.0',
    replacedBy: 'goal-failure-constraint',
    removeAfter: null,
    note: '失败优先与最近用户消息已并入 GFC；需要单独保留失败线索时可继续手动选择。',
  },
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
 * Port of forge's tool-output-compact (TOC). The bundle SDK carries messages, so
 * tool-role messages are the candidates and their normalized text supplies the
 * literal selected lines. Non-tool messages are folded when this algorithm runs.
 */
export const toolOutputCompactAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'tool-output-compact',
  version: 1,
  title: 'Tool-output compact',
  description: 'Extracts a few literal key lines (failure, exit, summary, head, tail) from long tool-role messages. Best for tool-heavy windows.',
  lifecycle: {
    stage: 'recommended',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: '保留长工具输出的关键行；与 OM 分工：OM 只保留最近几条。',
  },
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
  lifecycle: {
    stage: 'recommended',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: '工具输出刷屏的长会话；旧输出可以掩码时使用。',
  },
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
  lifecycle: {
    stage: 'deprecated',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: '暂无分层摘要替代；保留目标与最近决定时仍可手动选用，日常优先 GFC。',
  },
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
  lifecycle: {
    stage: 'recommended',
    since: '0.1.0',
    default: true,
    replacedBy: null,
    removeAfter: null,
    note: '日常默认：目标 + 失败 + 最近用户约束，零模型。',
  },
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
 * summary family. The bundle engine owns replacement, so this algorithm only
 * produces a digest and replaces the whole incoming window. A missing model or
 * a model failure falls back to a deterministic transcript digest.
 */
export const modelSummaryAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'model-summary',
  version: 1,
  title: 'Model summary',
  description: 'Asks the host model for a structured summary of the window, with a deterministic transcript fallback.',
  lifecycle: {
    stage: 'stable',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: '需要模型概括时使用；模型不可用会回退到确定性摘要。',
  },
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

const SHS_SCHEMA = {
  fields: {
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each verbatim anchor.' },
    recentUserMessages: { type: 'number' as const, default: 2, min: 0, max: 10, description: 'Recent user messages kept besides the initial goal.' },
    maxInputChars: { type: 'number' as const, default: 6000, min: 500, max: 50000, description: 'Maximum transcript characters sent to the model.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for the structured handoff.' },
    modelItems: { type: 'boolean' as const, default: true, description: 'Let the model add summary items when a model is available.' },
  },
}

const SHS_HARD_RE = /(必须|务必|不要|不能|不许|禁止|只能|一定要|永远|绝不|千万|别改|别动|别删|别写|别用|never|must|do not|don't|shall not|always|only)/i
const SHS_ROLES: readonly string[] = ['goal', 'user', 'constraint', 'failure', 'decision', 'unverified']
const SHS_ROLE_RANK: Readonly<Record<string, number>> = { goal: 0, user: 1, constraint: 2, failure: 3, decision: 4, unverified: 5 }

interface ShsItem {
  readonly seq: number
  readonly role: string
  readonly text: string
  readonly reason: string
  readonly quoted: boolean
}

function shsKey(item: ShsItem): string {
  return `${item.seq}\u0000${item.role}\u0000${item.text}`
}

function shsFailureLine(text: string, maxChars: number): string {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !FFE_BOILERPLATE_RE.test(line) && !/^\+?\s*~+$/.test(line))
  const hit = lines.find((line) => FFE_ERROR_LINE_RE.test(line))
  return hit ? clipChars(normalizeQuoteText(hit), maxChars).trim() : ''
}

function shsAnchorText(text: string, maxChars: number): string {
  return quoteLineOf(text, maxChars).trim()
}

function shsDeterministicAnchors(input: {
  readonly messages: readonly CompressionRequest['messages'][number][]
  readonly quoteChars: number
  readonly recentUsers: number
}): ShsItem[] {
  const { messages, quoteChars, recentUsers } = input
  const anchors: ShsItem[] = []
  const add = (item: ShsItem): void => {
    if (!Number.isInteger(item.seq) || item.text === '') return
    const key = shsKey(item)
    if (anchors.some((existing) => shsKey(existing) === key)) return
    anchors.push(item)
  }
  const users = messages.filter((message) => message.role === 'user')
  const first = users[0]
  if (first !== undefined) {
    add({ seq: first.seq, role: 'goal', reason: 'initial-goal', text: shsAnchorText(first.text, quoteChars), quoted: true })
  }
  let constraintCount = 0
  for (const message of users) {
    if (constraintCount >= 6) break
    for (const line of String(message.text ?? '').split(/\r?\n/)) {
      const normalized = normalizeQuoteText(line)
      if (normalized === '' || !SHS_HARD_RE.test(normalized)) continue
      add({
        seq: message.seq,
        role: 'constraint',
        reason: 'user-constraint',
        text: clipChars(normalized, quoteChars).trim(),
        quoted: true,
      })
      constraintCount += 1
      if (constraintCount >= 6) break
    }
  }
  const recent = recentUsers <= 0 ? [] : users.slice(-recentUsers).filter((message) => message.seq !== first?.seq)
  for (const message of recent) {
    add({
      seq: message.seq,
      role: 'user',
      reason: 'recent-user',
      text: shsAnchorText(message.text, quoteChars),
      quoted: true,
    })
  }
  for (const message of messages) {
    if (!isToolMessage(message)) continue
    const text = shsFailureLine(message.text, quoteChars)
    if (text !== '') add({ seq: message.seq, role: 'failure', reason: 'failure', text, quoted: true })
  }
  const assistants = messages.filter((message) => message.role === 'assistant')
  for (const message of assistants.slice(-2)) {
    add({
      seq: message.seq,
      role: 'decision',
      reason: 'recent-decision',
      text: shsAnchorText(message.text, quoteChars),
      quoted: true,
    })
  }
  return anchors
}

function shsBuildCorpus(input: {
  readonly messages: readonly CompressionRequest['messages'][number][]
  readonly maxInputChars: number
  readonly recentUsers: number
}): string {
  const { messages, maxInputChars, recentUsers } = input
  const entries: { seq: number; kind: string; text: string; large: boolean }[] = []
  const seen = new Set<number>()
  const cap = Math.max(200, Math.floor(maxInputChars / 4))
  const add = (message: CompressionRequest['messages'][number]): void => {
    if (!Number.isInteger(message.seq) || seen.has(message.seq)) return
    const text = normalizeQuoteText(message.text)
    if (text === '') return
    seen.add(message.seq)
    const kind = message.role === 'user' ? 'user' : message.role === 'assistant' ? 'assistant' : isToolMessage(message) ? 'tool' : message.role
    entries.push({ seq: message.seq, kind, text: clipChars(text, cap), large: text.length > cap })
  }
  const users = messages.filter((message) => message.role === 'user')
  if (users[0] !== undefined) add(users[0])
  for (const message of users.slice(-Math.max(1, recentUsers))) add(message)
  for (const message of messages) {
    if (isToolMessage(message) && FFE_ERROR_LINE_RE.test(normalizeQuoteText(message.text))) add(message)
  }
  for (const message of messages.filter((message) => message.role === 'assistant').slice(-6)) add(message)
  for (const message of [...messages].reverse()) {
    if (entries.reduce((sum, entry) => sum + entry.text.length + 30, 0) >= maxInputChars) break
    add(message)
  }
  entries.sort((a, b) => a.seq - b.seq)
  const lines: string[] = []
  let used = 0
  for (const entry of entries) {
    const line = `[seq ${entry.seq} | ${entry.kind}${entry.large ? ' | truncated' : ''}] ${entry.text}`
    if (used + line.length > maxInputChars) continue
    used += line.length + 1
    lines.push(line)
  }
  return lines.join('\n')
}

function shsParseModelItems(text: string): unknown[] | null {
  const raw = String(text ?? '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  if (raw === '') return null
  const attempt = (value: string): unknown[] | null => {
    try {
      const parsed: unknown = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed
      if (parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>)['items'])) {
        return (parsed as Record<string, unknown>)['items'] as unknown[]
      }
      return null
    } catch {
      return null
    }
  }
  const direct = attempt(raw)
  if (direct !== null) return direct
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  return start >= 0 && end > start ? attempt(raw.slice(start, end + 1)) : null
}

function shsNormalizeModelItems(
  rawItems: readonly unknown[],
  messages: readonly CompressionRequest['messages'][number][],
  quoteChars: number,
): ShsItem[] {
  const bySeq = new Map<number, CompressionRequest['messages'][number]>()
  for (const message of messages) bySeq.set(message.seq, message)
  const out: ShsItem[] = []
  const seen = new Set<string>()
  for (const candidate of rawItems) {
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue
    const item = candidate as Record<string, unknown>
    const seq = Number(item['seq'])
    if (!Number.isInteger(seq) || !bySeq.has(seq)) continue
    const role = typeof item['role'] === 'string' && SHS_ROLES.includes(item['role']) ? item['role'] : null
    if (role === null) continue
    const text = clipChars(normalizeQuoteText(String(item['text'] ?? '')), quoteChars).trim()
    if (text === '') continue
    const source = bySeq.get(seq)
    const eventText = normalizeQuoteText(source ? source.text : '')
    const verbatim = eventText.includes(text)
    const quoted = item['quoted'] === false ? false : verbatim
    const reason = typeof item['reason'] === 'string' && item['reason'].trim() !== '' ? item['reason'].trim().slice(0, 80) : 'model-summary'
    const normalized: ShsItem = { seq, role, text, reason, quoted }
    const key = shsKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(normalized)
  }
  return out
}

function shsRenderItems(items: readonly ShsItem[]): string {
  return items.map((item) => `[seq ${item.seq} · ${item.role}] ${item.text}`).join('\n')
}

/**
 * Message-level adaptation of forge's structured-handoff (SHS). Engineering's SDK
 * carries only seq/role/text and a single model port, so event types are
 * mapped to user / assistant / tool messages. HS supersedes it now that the
 * per-session hierarchy tree and reinjection are migrated.
 */
export const structuredHandoffAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'structured-handoff',
  version: 1,
  title: 'Structured handoff',
  description: 'Keeps verbatim goal, user constraints, failures and recent decisions as anchors; an optional model adds summary items. Falls back to anchors only.',
  lifecycle: {
    stage: 'deprecated',
    since: '0.1.0',
    replacedBy: 'hierarchical-summary',
    removeAfter: null,
    note: '分层摘要（HS）已迁移并取代 SHS；需要纯交接摘要、不加摘要树时仍可手动选择。',
  },
  deterministic: false,
  usesModel: true,
  settings: SHS_SCHEMA,
  async run(request: CompressionRequest, ports?: CompressionPorts): Promise<CompressionResult> {
    const settings = normalizeSettings(SHS_SCHEMA, request.settings)
    const quoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const recentUsers = Number(settings['recentUserMessages'] ?? 2)
    const maxInputChars = Number(settings['maxInputChars'] ?? 6000)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const anchors = shsDeterministicAnchors({ messages, quoteChars, recentUsers })
    let modelItems: ShsItem[] = []
    let modelUsed = false
    let modelError: string | undefined
    if (settings['modelItems'] !== false && ports?.model !== undefined) {
      const corpus = shsBuildCorpus({ messages, maxInputChars, recentUsers })
      if (corpus !== '') {
        try {
          const raw = await ports.model.complete({
            system: [
              '你是一个长任务交接摘要器。把给你的会话消息压缩成一份结构化交接摘要，供后续模型继续工作。',
              '只输出一个 JSON 数组，不要解释、不要 markdown 代码块。数组元素形状：',
              '{"seq": <整数，必须是给定消息里的 seq>, "role": "goal|user|constraint|failure|decision|unverified", "text": "<内容>", "quoted": <true|false>, "reason": "<简短原因>"}',
              '必须保留：最初目标、仍然有效的硬约束、失败尝试、已确认的决定、下一步或未决问题。',
              '用户原话、报错原文、路径、命令、版本号等精确事实：quoted=true，text 必须逐字来自该 seq 的消息文本；不确定就改成 quoted=false 的概括句。',
              '概括句要用简短中文写，不要编造消息里没有的事实；每条仍要写它依据的真实 seq。不要重复同一内容，总共不超过 12 条。',
            ].join('\n'),
            user: `会话消息（每行以 [seq …] 开头）：\n${corpus}`,
            maxTokens: Math.max(200, Math.min(1200, budgetTokens * 2)),
          })
          const parsed = shsParseModelItems(String(raw ?? ''))
          if (parsed !== null) {
            modelItems = shsNormalizeModelItems(parsed, messages, quoteChars)
            modelUsed = true
          } else {
            modelError = 'model-output-not-json'
          }
        } catch (caught) {
          modelError = caught instanceof Error ? caught.message : String(caught)
        }
      }
    }

    const candidates = [...anchors, ...modelItems]
      .filter((item) => SHS_ROLES.includes(item.role))
      .sort((a, b) => (SHS_ROLE_RANK[a.role] ?? 9) - (SHS_ROLE_RANK[b.role] ?? 9) || a.seq - b.seq)
    const kept: ShsItem[] = []
    const droppedFailures: number[] = []
    const droppedUsers: number[] = []
    const seen = new Set<string>()
    for (const item of candidates) {
      const key = shsKey(item)
      if (seen.has(key)) continue
      const normalized: ShsItem = { ...item, text: String(item.text), reason: String(item.reason), quoted: item.quoted === true }
      const next = [...kept, normalized]
      if (estimateTokens(shsRenderItems(next)) > budgetTokens) {
        if (normalized.role === 'failure') droppedFailures.push(normalized.seq)
        else if (normalized.role === 'user') droppedUsers.push(normalized.seq)
        continue
      }
      seen.add(key)
      kept.push(normalized)
    }
    kept.sort((a, b) => (SHS_ROLE_RANK[a.role] ?? 9) - (SHS_ROLE_RANK[b.role] ?? 9) || a.seq - b.seq)
    const dropped = {
      failures: [...new Set(droppedFailures)].sort((a, b) => a - b),
      users: [...new Set(droppedUsers)].sort((a, b) => a - b),
      count: droppedFailures.length + droppedUsers.length,
    }
    const meta = {
      foldedCount: messages.length,
      anchorCandidates: anchors.length,
      modelItems: modelUsed ? modelItems.length : 0,
      modelUsed,
      fallback: !modelUsed,
      ...(modelError !== undefined ? { modelError } : {}),
      kept: kept.length,
      dropped,
      items: kept,
      tokensEstimate: estimateTokens(shsRenderItems(kept)),
    }
    if (kept.length === 0) {
      return { digest: '', replacedSeqs: [], keptSeqs: [], meta }
    }
    const digest = [
      `[context-compression · structured-handoff] kept ${kept.length} item(s); ${modelUsed ? 'model items included' : 'anchors only'}; dropped ${dropped.count}. Use the history if a detail is missing.`,
      shsRenderItems(kept),
    ].join('\n')
    return {
      digest,
      replacedSeqs: messages.map((message) => message.seq),
      meta,
    }
  },
})

const RC_SCHEMA = {
  fields: {
    keepRecentToolEvents: { type: 'number' as const, default: 2, min: 0, max: 12, description: 'Keep key lines from the newest N tool messages.' },
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each anchor or tool line.' },
    maxLinesPerRecentEvent: { type: 'number' as const, default: 3, min: 1, max: 10, description: 'Maximum selected lines per recent tool message.' },
    maxBookmarks: { type: 'number' as const, default: 16, min: 0, max: 64, description: 'Maximum recoverable bookmarks kept in the digest.' },
    recentUserMessages: { type: 'number' as const, default: 2, min: 0, max: 10, description: 'Recent user messages kept besides the initial goal.' },
    recentDecisions: { type: 'number' as const, default: 2, min: 0, max: 6, description: 'Recent assistant messages kept as readable decisions.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for anchors, recent tool lines and bookmarks.' },
  },
}

interface RcItem {
  readonly seq: number
  readonly role: string
  readonly reason: string
  readonly text: string
  readonly quoted: true
}

interface RcBookmark {
  readonly id: string
  readonly seq: number
  readonly kind: string
}

function rcToolPointerKind(text: string): string {
  const s = String(text ?? '').toLowerCase()
  if (/\b(test|pytest|vitest|jest|npm test|pnpm test|yarn test|build|tsc|compile)\b/.test(s)) return 't'
  if (/\b(grep|rg|search|find|glob|ls|dir)\b/.test(s)) return 's'
  if (/\b(read|cat|open|head|tail|sed|show|file)\b/.test(s)) return 'r'
  if (/\b(edit|write|patch|apply|replace|create|delete|rm|mv)\b/.test(s)) return 'e'
  return 'x'
}

function rcPointerKind(message: CompressionRequest['messages'][number]): string {
  if (message.role === 'user') return 'u'
  if (message.role === 'assistant') return 'a'
  if (isToolMessage(message)) return rcToolPointerKind(message.text)
  return 'x'
}

function rcBookmarkForMessage(message: CompressionRequest['messages'][number]): RcBookmark | null {
  if (!Number.isInteger(message.seq)) return null
  const kind = rcPointerKind(message)
  return { id: `p${message.seq}.${kind}`, seq: message.seq, kind }
}

function rcDedupeBookmarks(candidates: readonly RcBookmark[]): RcBookmark[] {
  const seen = new Set<number>()
  const out: RcBookmark[] = []
  for (const candidate of candidates) {
    if (!Number.isInteger(candidate.seq) || seen.has(candidate.seq)) continue
    seen.add(candidate.seq)
    out.push(candidate)
  }
  return out
}

function rcRenderItems(items: readonly RcItem[]): string {
  return items.map((item) => `[seq ${item.seq} · ${item.role}] ${item.text}`).join('\n')
}

function rcRenderBookmarksLine(bookmarks: readonly RcBookmark[]): string {
  return bookmarks.length > 0 ? `[bookmarks] ${bookmarks.map((bookmark) => `${bookmark.id}=${bookmark.seq}`).join(' ')}` : ''
}

function rcBookmarksWithinBudget(input: {
  readonly kept: readonly RcItem[]
  readonly candidates: readonly RcBookmark[]
  readonly budgetTokens: number
  readonly maxBookmarks: number
}): RcBookmark[] {
  const base = rcRenderItems(input.kept)
  const out: RcBookmark[] = []
  for (const candidate of rcDedupeBookmarks(input.candidates)) {
    if (out.length >= input.maxBookmarks) break
    const next = [...out, candidate]
    const text = [base, rcRenderBookmarksLine(next)].filter(Boolean).join('\n')
    if (estimateTokens(text) <= input.budgetTokens) out.push(candidate)
  }
  return out.sort((a, b) => a.seq - b.seq)
}

/**
 * Message-level adaption of forge's recoverable-cascade (Context Bookmarking
 * style). Old tool messages and older assistant reasoning are represented by
 * `p<seq>.<kind>` bookmarks that point into the session's original seq space;
 * the service persists the bookmarked source text so `context_restore` can
 * return it. This algorithm itself is deterministic and never calls a model.
 */
export const recoverableCascadeAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'recoverable-cascade',
  version: 1,
  title: 'Recoverable cascade',
  description: 'Masks old tool observations into typed bookmarks, keeps key lines from recent tools and recent decisions, and folds the rest under a token budget.',
  lifecycle: {
    stage: 'experimental',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: 'Context Bookmarking 风格实验：旧观察换成可恢复指针，原文由 context_restore 取回。',
  },
  deterministic: true,
  usesModel: false,
  settings: RC_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    const settings = normalizeSettings(RC_SCHEMA, request.settings)
    const quoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const keepRecentTools = Number(settings['keepRecentToolEvents'] ?? 2)
    const maxLines = Number(settings['maxLinesPerRecentEvent'] ?? 3)
    const maxBookmarks = Number(settings['maxBookmarks'] ?? 16)
    const recentUsersCount = Number(settings['recentUserMessages'] ?? 2)
    const recentDecisionsCount = Number(settings['recentDecisions'] ?? 2)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }

    const users = messages.filter((message) => message.role === 'user')
    const assistants = messages.filter((message) => message.role === 'assistant')
    const tools = messages.filter(isToolMessage)
    const recentTools = keepRecentTools <= 0 ? [] : tools.slice(-keepRecentTools)
    const recentToolSeqs = new Set(recentTools.map((message) => message.seq))
    const oldTools = tools.filter((message) => !recentToolSeqs.has(message.seq))
    const goal = users[0]
    const recentUsers = recentUsersCount <= 0
      ? []
      : users.filter((message) => message.seq !== goal?.seq).slice(-recentUsersCount)
    const recentDecisions = recentDecisionsCount <= 0 ? [] : assistants.slice(-recentDecisionsCount)
    const olderAssistants = recentDecisions.length === 0
      ? assistants
      : assistants.filter((message) => !recentDecisions.some((keep) => keep.seq === message.seq))

    const candidates: RcItem[] = []
    const candidateSeen = new Set<string>()
    const addCandidate = (item: RcItem): void => {
      if (!Number.isInteger(item.seq) || item.text === '') return
      const key = `${item.seq}\u0000${item.role}\u0000${item.text}`
      if (candidateSeen.has(key)) return
      candidateSeen.add(key)
      candidates.push(item)
    }
    if (goal !== undefined) {
      addCandidate({
        seq: goal.seq,
        role: 'goal',
        reason: 'initial-goal',
        text: clipChars(normalizeQuoteText(goal.text), quoteChars),
        quoted: true,
      })
    }
    for (const message of [...tools].sort((a, b) => b.seq - a.seq)) {
      const text = shsFailureLine(message.text, quoteChars)
      if (text !== '') addCandidate({ seq: message.seq, role: 'failure', reason: 'failure-anchor', text, quoted: true })
      if (candidates.filter((item) => item.role === 'failure').length >= 8) break
    }
    let constraintCount = 0
    for (const message of users) {
      if (constraintCount >= 6) break
      for (const line of String(message.text ?? '').split(/\r?\n/)) {
        const normalized = normalizeQuoteText(line)
        if (normalized === '' || !SHS_HARD_RE.test(normalized)) continue
        addCandidate({
          seq: message.seq,
          role: 'constraint',
          reason: 'user-constraint',
          text: clipChars(normalized, quoteChars).trim(),
          quoted: true,
        })
        constraintCount += 1
        if (constraintCount >= 6) break
      }
    }
    for (const message of recentUsers) {
      const text = clipChars(normalizeQuoteText(message.text), quoteChars).trim()
      if (text !== '') addCandidate({ seq: message.seq, role: 'user', reason: 'recent-user', text, quoted: true })
    }
    for (const message of recentDecisions) {
      const text = quoteLineOf(message.text, quoteChars)
      if (text !== '') addCandidate({ seq: message.seq, role: 'decision', reason: 'recent-decision', text, quoted: true })
    }

    const kept: RcItem[] = []
    const droppedFailures: number[] = []
    const droppedUsers: number[] = []
    const droppedOther: number[] = []
    const tryAdd = (item: RcItem): void => {
      if (kept.some((existing) => existing.seq === item.seq && existing.role === item.role && existing.text === item.text)) return
      const next = [...kept, item]
      if (estimateTokens(rcRenderItems(next)) <= budgetTokens) kept.push(item)
      else if (item.role === 'failure') droppedFailures.push(item.seq)
      else if (item.role === 'user') droppedUsers.push(item.seq)
      else droppedOther.push(item.seq)
    }
    for (const item of candidates) tryAdd(item)
    for (const message of [...recentTools].sort((a, b) => b.seq - a.seq)) {
      for (const line of keyLinesForMessage(message, quoteChars, maxLines)) {
        tryAdd({ seq: line.seq, role: line.role, reason: line.reason, text: line.text, quoted: true })
      }
    }
    kept.sort((a, b) => a.seq - b.seq || a.reason.localeCompare(b.reason))

    const bookmarkCandidates = [
      ...oldTools.slice().sort((a, b) => b.seq - a.seq),
      ...recentTools.slice().sort((a, b) => b.seq - a.seq),
      ...olderAssistants.slice().sort((a, b) => b.seq - a.seq),
    ].map(rcBookmarkForMessage).filter((bookmark): bookmark is RcBookmark => bookmark !== null)
    const bookmarks = rcBookmarksWithinBudget({ kept, candidates: bookmarkCandidates, budgetTokens, maxBookmarks })

    const failureDrop = [...new Set([
      ...droppedFailures,
      ...tools.filter((message) => FFE_ERROR_LINE_RE.test(normalizeQuoteText(message.text))).map((message) => message.seq),
    ])]
      .filter((seq) => !kept.some((item) => item.seq === seq && item.role === 'failure'))
      .sort((a, b) => a - b)
    const userDrop = [...new Set([
      ...droppedUsers,
      ...(goal !== undefined ? [goal.seq] : []),
      ...recentUsers.map((message) => message.seq),
    ])]
      .filter((seq) => !kept.some((item) => item.seq === seq && (item.role === 'user' || item.role === 'goal')))
      .sort((a, b) => a - b)
    const observationDrop = bookmarks.map((bookmark) => bookmark.seq)
    const droppedCount = new Set([...failureDrop, ...userDrop, ...observationDrop]).size
    const tokensEstimate = estimateTokens([rcRenderItems(kept), rcRenderBookmarksLine(bookmarks)].filter(Boolean).join('\n'))
    const meta = {
      foldedCount: messages.length,
      items: kept,
      bookmarks,
      dropped: { failures: failureDrop, users: userDrop, observations: observationDrop, count: droppedCount },
      stats: {
        cascade: {
          stage0MaskedTools: oldTools.length,
          stage1FoldedAssistants: olderAssistants.length,
          stage2BudgetDropped: new Set([...droppedFailures, ...droppedUsers, ...droppedOther]).size,
        },
        toolCandidates: tools.length,
        assistantCandidates: assistants.length,
        bookmarks: bookmarks.length,
        kept: kept.length,
      },
      tokensEstimate,
    }
    if (kept.length === 0 && bookmarks.length === 0) {
      return { digest: '', replacedSeqs: [], keptSeqs: [], meta }
    }
    const digest = [
      `[context-compression · recoverable-cascade] kept ${kept.length} item(s); bookmarks ${bookmarks.length}; dropped ${droppedCount}. Use context_restore with a bookmark seq to recover the original message.`,
      rcRenderItems(kept),
      rcRenderBookmarksLine(bookmarks),
    ].filter((part) => part !== '').join('\n')
    return { digest, replacedSeqs: messages.map((message) => message.seq), meta }
  },
})

const SGC_SCHEMA = {
  fields: {
    keepRecentTurns: { type: 'number' as const, default: 2, min: 0, max: 20, description: 'Keep the newest N user turns active as objects.' },
    keepRecentToolObjects: { type: 'number' as const, default: 2, min: 0, max: 20, description: 'Keep key lines from the newest N tool objects.' },
    foldOldTurns: { type: 'boolean' as const, default: true, description: 'Fold older turns and put their assistant reasoning into bookmarks.' },
    maskOldTools: { type: 'boolean' as const, default: true, description: 'Mask tool objects older than the recent window as typed bookmarks.' },
    pruneDuplicates: { type: 'boolean' as const, default: true, description: 'Keep only the newest copy of tools with identical normalized text.' },
    keepSkillObjects: { type: 'number' as const, default: 1, min: 0, max: 4, description: 'Keep the newest N skill state objects; message contracts with no skill objects are unaffected.' },
    maxQuoteChars: { type: 'number' as const, default: 200, min: 20, max: 2000, description: 'Maximum characters kept from each anchor or tool line.' },
    maxLinesPerTool: { type: 'number' as const, default: 3, min: 1, max: 10, description: 'Maximum selected lines per kept tool object.' },
    maxBookmarks: { type: 'number' as const, default: 24, min: 0, max: 64, description: 'Maximum recoverable bookmarks kept in the digest.' },
    budgetTokens: { type: 'number' as const, default: 500, min: 40, max: 40000, description: 'Token budget for anchors, kept tool lines and bookmarks.' },
  },
}

interface SgcTurn {
  readonly id: string
  readonly startSeq: number
  readonly endSeq: number
  readonly userSeq: number | null
  readonly seqs: number[]
}

function sgcSnapshot(messages: readonly CompressionRequest['messages'][number][]): {
  readonly users: readonly CompressionRequest['messages'][number][]
  readonly assistants: readonly CompressionRequest['messages'][number][]
  readonly tools: readonly CompressionRequest['messages'][number][]
  readonly turns: readonly SgcTurn[]
  readonly duplicateSeqs: ReadonlySet<number>
} {
  const users = messages.filter((message) => message.role === 'user')
  const assistants = messages.filter((message) => message.role === 'assistant')
  const tools = messages.filter(isToolMessage)
  const turns: SgcTurn[] = []
  let current: { id: string; startSeq: number; endSeq: number; userSeq: number | null; seqs: number[] } | null = null
  for (const message of [...messages].filter((entry) => Number.isInteger(entry.seq)).sort((a, b) => a.seq - b.seq)) {
    if (current === null || message.role === 'user') {
      current = {
        id: `turn-${message.seq}`,
        startSeq: message.seq,
        endSeq: message.seq,
        userSeq: message.role === 'user' ? message.seq : null,
        seqs: [],
      }
      turns.push(current)
    }
    current.endSeq = message.seq
    current.seqs.push(message.seq)
  }
  const latestByText = new Map<string, CompressionRequest['messages'][number]>()
  for (const message of tools) latestByText.set(normalizeQuoteText(message.text), message)
  const duplicateSeqs = new Set<number>()
  for (const message of tools) {
    if (latestByText.get(normalizeQuoteText(message.text))?.seq !== message.seq) duplicateSeqs.add(message.seq)
  }
  return { users, assistants, tools, turns, duplicateSeqs }
}

interface SgcPlan {
  readonly turnAction: ReadonlyMap<string, 'keep' | 'fold'>
  readonly toolAction: ReadonlyMap<number, 'keep' | 'mask' | 'prune'>
}

function sgcPlan(
  snapshot: ReturnType<typeof sgcSnapshot>,
  settings: Readonly<Record<string, unknown>>,
): SgcPlan {
  const keepRecentTurns = Number(settings['keepRecentTurns'] ?? 2)
  const keepRecentTools = Number(settings['keepRecentToolObjects'] ?? 2)
  const foldOldTurns = settings['foldOldTurns'] !== false
  const maskOldTools = settings['maskOldTools'] !== false
  const pruneDuplicates = settings['pruneDuplicates'] !== false
  const recentTurns = keepRecentTurns <= 0 ? [] : snapshot.turns.slice(-keepRecentTurns)
  const recentTurnIds = new Set(recentTurns.map((turn) => turn.id))
  const recentToolSeqs = new Set((keepRecentTools <= 0 ? [] : snapshot.tools.slice(-keepRecentTools)).map((message) => message.seq))
  const turnAction = new Map<string, 'keep' | 'fold'>()
  for (const turn of snapshot.turns) turnAction.set(turn.id, recentTurnIds.has(turn.id) ? 'keep' : foldOldTurns ? 'fold' : 'keep')
  const toolAction = new Map<number, 'keep' | 'mask' | 'prune'>()
  for (const message of snapshot.tools) {
    let action: 'keep' | 'mask' | 'prune' = recentToolSeqs.has(message.seq) ? 'keep' : maskOldTools ? 'mask' : 'keep'
    if (pruneDuplicates && snapshot.duplicateSeqs.has(message.seq)) action = 'prune'
    toolAction.set(message.seq, action)
  }
  return { turnAction, toolAction }
}

/**
 * Message-level adaptation of forge's self-governing-context (rule planner).
 * Turns are delimited by user messages; tool messages are the tool objects.
 * The bundle message contract has no skill-state objects, so skills stay empty
 * even though keepSkillObjects remains part of the compatible settings schema.
 */
export const selfGoverningContextAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'self-governing-context',
  version: 1,
  title: 'Self-governing context',
  description: 'Treats user turns and tool spans as objects, then a deterministic planner folds old turns, masks old tools and prunes duplicate tool objects into recoverable bookmarks.',
  lifecycle: {
    stage: 'experimental',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: 'Self-GC 风格规则 planner；对象动作可统计，被折叠/掩码的原文由 context_restore 取回。',
  },
  deterministic: true,
  usesModel: false,
  settings: SGC_SCHEMA,
  run(request: CompressionRequest): CompressionResult {
    return runSgcWithPlan({ messages: request.messages, settings: request.settings })
  },
})

function runSgcWithPlan(input: {
  readonly messages: readonly CompressionRequest['messages'][number][]
  readonly settings?: Readonly<Record<string, unknown>> | undefined
  readonly plan?: SgcPlan
  readonly headerId?: string
}): CompressionResult {
    const settings = normalizeSettings(SGC_SCHEMA, input.settings)
    const quoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const maxLines = Number(settings['maxLinesPerTool'] ?? 3)
    const maxBookmarks = Number(settings['maxBookmarks'] ?? 24)
    const budgetTokens = Number(settings['budgetTokens'] ?? 500)
    const messages = [...input.messages].sort((a, b) => a.seq - b.seq)
    if (messages.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta: { foldedCount: 0 } }
    const snapshot = sgcSnapshot(messages)
    const { users, assistants, tools, turns } = snapshot
    const { turnAction, toolAction } = input.plan ?? sgcPlan(snapshot, settings)
    const recentTurns = turns.filter((turn) => turnAction.get(turn.id) === 'keep')
    const oldTurns = turns.filter((turn) => turnAction.get(turn.id) === 'fold')
    const oldTurnSeqs = new Set(oldTurns.flatMap((turn) => turn.seqs))
    const oldTools = tools.filter((message) => toolAction.get(message.seq) === 'mask')
    const duplicates = tools.filter((message) => toolAction.get(message.seq) === 'prune')
    const maskedTools = tools.filter((message) => {
      const action = toolAction.get(message.seq)
      return action === 'mask' || action === 'prune'
    })
    const keptToolObjects = tools.filter((message) => toolAction.get(message.seq) === 'keep')
    const foldedAssistants = assistants.filter((message) => oldTurnSeqs.has(message.seq))

    const candidates: RcItem[] = []
    const seen = new Set<string>()
    const add = (item: RcItem): void => {
      if (!Number.isInteger(item.seq) || item.text === '') return
      const key = `${item.seq}\u0000${item.role}\u0000${item.text}`
      if (seen.has(key)) return
      seen.add(key)
      candidates.push(item)
    }
    const goal = users[0]
    if (goal !== undefined) {
      add({ seq: goal.seq, role: 'goal', reason: 'initial-goal', text: clipChars(normalizeQuoteText(goal.text), quoteChars), quoted: true })
    }
    for (const message of users) {
      for (const line of String(message.text ?? '').split(/\r?\n/)) {
        const normalized = normalizeQuoteText(line)
        if (normalized === '' || !SHS_HARD_RE.test(normalized)) continue
        add({ seq: message.seq, role: 'constraint', reason: 'user-constraint', text: clipChars(normalized, quoteChars).trim(), quoted: true })
        if (candidates.filter((item) => item.role === 'constraint').length >= 6) break
      }
    }
    for (const message of [...tools].sort((a, b) => b.seq - a.seq)) {
      const text = shsFailureLine(message.text, quoteChars)
      if (text !== '') add({ seq: message.seq, role: 'failure', reason: 'object-failure', text, quoted: true })
      if (candidates.filter((item) => item.role === 'failure').length >= 8) break
    }
    for (const message of users.length > 1 ? users.slice(-2) : []) {
      if (message.seq === goal?.seq) continue
      add({ seq: message.seq, role: 'user', reason: 'recent-user', text: clipChars(normalizeQuoteText(message.text), quoteChars).trim(), quoted: true })
    }
    for (const message of assistants.slice(-2)) {
      const text = quoteLineOf(message.text, quoteChars)
      if (text !== '') add({ seq: message.seq, role: 'decision', reason: 'recent-decision', text, quoted: true })
    }

    const kept: RcItem[] = []
    const droppedFailures: number[] = []
    const droppedUsers: number[] = []
    const droppedOther: number[] = []
    const tryAdd = (item: RcItem): void => {
      if (kept.some((existing) => existing.seq === item.seq && existing.role === item.role && existing.text === item.text)) return
      const next = [...kept, item]
      if (estimateTokens(rcRenderItems(next)) <= budgetTokens) kept.push(item)
      else if (item.role === 'failure') droppedFailures.push(item.seq)
      else if (item.role === 'user') droppedUsers.push(item.seq)
      else droppedOther.push(item.seq)
    }
    for (const item of candidates) tryAdd(item)
    for (const message of [...keptToolObjects].sort((a, b) => b.seq - a.seq)) {
      for (const line of keyLinesForMessage(message, quoteChars, maxLines)) {
        tryAdd({ seq: line.seq, role: line.role, reason: line.reason, text: line.text, quoted: true })
      }
    }
    kept.sort((a, b) => a.seq - b.seq || a.reason.localeCompare(b.reason))

    const bookmarkCandidates = [
      ...maskedTools.slice().sort((a, b) => b.seq - a.seq),
      ...keptToolObjects.slice().sort((a, b) => b.seq - a.seq),
      ...foldedAssistants.slice().sort((a, b) => b.seq - a.seq),
    ].map(rcBookmarkForMessage).filter((bookmark): bookmark is RcBookmark => bookmark !== null)
    const bookmarks = rcBookmarksWithinBudget({
      kept,
      candidates: bookmarkCandidates,
      budgetTokens,
      maxBookmarks,
    })

    const failureDrop = [...new Set([
      ...droppedFailures,
      ...tools.filter((message) => FFE_ERROR_LINE_RE.test(normalizeQuoteText(message.text))).map((message) => message.seq),
    ])]
      .filter((seq) => !kept.some((item) => item.seq === seq && item.role === 'failure'))
      .sort((a, b) => a - b)
    const userDrop = [...new Set([...droppedUsers, ...(goal !== undefined ? [goal.seq] : [])])]
      .filter((seq) => !kept.some((item) => item.seq === seq && (item.role === 'user' || item.role === 'goal')))
      .sort((a, b) => a - b)
    const observationDrop = bookmarks.map((bookmark) => bookmark.seq)
    const droppedCount = new Set([...failureDrop, ...userDrop, ...observationDrop]).size
    const tokensEstimate = estimateTokens([rcRenderItems(kept), rcRenderBookmarksLine(bookmarks)].filter(Boolean).join('\n'))
    const stats = {
      objects: {
        turns: turns.length,
        toolSpans: tools.length,
        skillStates: 0,
        total: turns.length + tools.length,
      },
      actions: {
        keptTurns: recentTurns.length,
        foldedTurns: oldTurns.length,
        keptToolObjects: keptToolObjects.length,
        maskedTools: oldTools.length,
        prunedDuplicates: duplicates.length,
      },
      bookmarks: bookmarks.length,
      kept: kept.length,
    }
    const meta = {
      foldedCount: messages.length,
      items: kept,
      bookmarks,
      dropped: { failures: failureDrop, users: userDrop, observations: observationDrop, count: droppedCount },
      stats,
      tokensEstimate,
    }
    if (kept.length === 0 && bookmarks.length === 0) return { digest: '', replacedSeqs: [], keptSeqs: [], meta }
    const digest = [
      `[context-compression · ${input.headerId ?? 'self-governing-context'}] kept ${kept.length} item(s); bookmarks ${bookmarks.length}; objects ${stats.objects.total}; dropped ${droppedCount}. Use context_restore with a bookmark seq to recover the original message.`,
      rcRenderItems(kept),
      rcRenderBookmarksLine(bookmarks),
    ].filter((part) => part !== '').join('\n')
    return { digest, replacedSeqs: messages.map((message) => message.seq), meta }
}

const SGC_MODEL_SCHEMA = {
  fields: {
    ...SGC_SCHEMA.fields,
    useModelPlanner: { type: 'boolean' as const, default: true, description: 'Let the model propose object actions when a model is available; when false only the deterministic planner runs.' },
    maxPlanObjects: { type: 'number' as const, default: 24, min: 1, max: 80, description: 'Maximum newest objects sent to the model planner.' },
  },
}

interface SgcObjectRow {
  readonly id: string
  readonly kind: 'turn' | 'tool'
  readonly startSeq?: number
  readonly endSeq?: number
  readonly seq?: number
  readonly defaultAction: string
  readonly duplicate?: boolean
  readonly preview: string
}

function sgcPlanObjects(
  snapshot: ReturnType<typeof sgcSnapshot>,
  fallback: SgcPlan,
  maxObjects: number,
  quoteChars: number,
): SgcObjectRow[] {
  const turns: SgcObjectRow[] = snapshot.turns.map((turn) => {
    const user = snapshot.users.find((message) => message.seq === turn.userSeq)
    return {
      id: turn.id,
      kind: 'turn',
      startSeq: turn.startSeq,
      endSeq: turn.endSeq,
      defaultAction: fallback.turnAction.get(turn.id) ?? 'keep',
      preview: user === undefined ? '' : quoteLineOf(user.text, quoteChars),
    }
  })
  const tools: SgcObjectRow[] = snapshot.tools.map((message) => ({
    id: `tool-${message.seq}`,
    kind: 'tool',
    seq: message.seq,
    defaultAction: fallback.toolAction.get(message.seq) ?? 'keep',
    duplicate: snapshot.duplicateSeqs.has(message.seq),
    preview: clipChars(normalizeQuoteText(message.text), 180),
  }))
  return [...turns, ...tools]
    .sort((a, b) => Number(a.startSeq ?? a.seq ?? 0) - Number(b.startSeq ?? b.seq ?? 0))
    .slice(-Math.max(1, maxObjects))
}

function sgcModelSystemPrompt(): string {
  return [
    '你是上下文生命周期规划器。给定对象列表，为每个对象选择动作：',
    '- keep：保留在活跃上下文。',
    '- fold：只保留目标/约束/失败/决定等锚点，其余进入可恢复 sidecar。',
    '- mask：不在活跃上下文展开，保留 bookmark 以便 context_restore 取回。',
    '- prune：重复或噪声对象，保留 bookmark 但不进入活跃上下文。',
    '只输出 JSON：{"actions":[{"id":"...","action":"keep|fold|mask|prune","reason":"..."}]}。',
    'turn 只可用 keep/fold；tool 可用 keep/mask/prune。',
    '可以省略对象（省略即用 defaultAction）。不要编造 id，不要输出解释或 markdown 代码块。',
  ].join('\n')
}

function sgcParseModelPlan(text: string): unknown[] | null {
  const raw = String(text ?? '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  if (raw === '') return null
  const parse = (value: string): unknown | null => {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return null
    }
  }
  let parsed = parse(raw)
  if (parsed === null) {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    parsed = parse(raw.slice(start, end + 1))
  }
  if (Array.isArray(parsed)) return parsed
  if (parsed !== null && typeof parsed === 'object') {
    const actions = (parsed as Record<string, unknown>)['actions']
    if (Array.isArray(actions)) return actions
  }
  return null
}

function sgcApplyModelPlan(
  rawActions: readonly unknown[],
  snapshot: ReturnType<typeof sgcSnapshot>,
  base: SgcPlan,
): {
  readonly plan: SgcPlan
  readonly accepted: readonly { readonly id: string; readonly action: string }[]
  readonly ignored: number
  readonly protected: number
} {
  const allowed = {
    turn: new Set(['keep', 'fold']),
    tool: new Set(['keep', 'mask', 'prune']),
  }
  const turnIds = new Set(snapshot.turns.map((turn) => turn.id))
  const toolIds = new Map(snapshot.tools.map((message) => [`tool-${message.seq}`, message.seq]))
  const turnAction = new Map(base.turnAction)
  const toolAction = new Map(base.toolAction)
  const accepted: { id: string; action: string }[] = []
  let ignored = 0
  for (const candidate of rawActions) {
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
      ignored += 1
      continue
    }
    const row = candidate as Record<string, unknown>
    const id = String(row['id'] ?? '').trim()
    const action = String(row['action'] ?? '').trim().toLowerCase()
    if (id === '' || action === '') {
      ignored += 1
      continue
    }
    if (turnIds.has(id) && allowed.turn.has(action)) {
      turnAction.set(id, action as 'keep' | 'fold')
      accepted.push({ id, action })
    } else if (toolIds.has(id) && allowed.tool.has(action)) {
      toolAction.set(toolIds.get(id) as number, action as 'keep' | 'mask' | 'prune')
      accepted.push({ id, action })
    } else {
      ignored += 1
    }
  }
  let protectedCount = 0
  const protectTurn = (): void => {
    const latest = snapshot.turns.at(-1)?.id
    if (latest === undefined) return
    if (turnAction.get(latest) !== 'keep') {
      turnAction.set(latest, 'keep')
      protectedCount += 1
    }
  }
  const protectTool = (): void => {
    const latest = snapshot.tools.at(-1)?.seq
    if (latest === undefined) return
    if (toolAction.get(latest) !== 'keep') {
      toolAction.set(latest, 'keep')
      protectedCount += 1
    }
  }
  protectTurn()
  protectTool()
  if (![...turnAction.values()].some((action) => action === 'keep')) protectTurn()
  if (![...toolAction.values()].some((action) => action === 'keep')) protectTool()
  return { plan: { turnAction, toolAction }, accepted, ignored, protected: protectedCount }
}

export const selfGoverningContextModelAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'self-governing-context-model',
  version: 1,
  title: 'Self-governing context (model planner)',
  description: 'Lets an optional model choose keep/fold/mask/prune for turn and tool objects, validates the plan against real objects and protects the latest objects; falls back to the deterministic SGC planner.',
  lifecycle: {
    stage: 'experimental',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: 'Self-GC 的模型 planner 版本；模型只选对象动作，原文仍由 SGC 渲染与 context_restore 恢复，模型不可用时回退规则版。',
  },
  deterministic: false,
  usesModel: true,
  settings: SGC_MODEL_SCHEMA,
  async run(request: CompressionRequest, ports?: CompressionPorts): Promise<CompressionResult> {
    const settings = normalizeSettings(SGC_MODEL_SCHEMA, request.settings)
    const quoteChars = Number(settings['maxQuoteChars'] ?? 200)
    const maxObjects = Number(settings['maxPlanObjects'] ?? 24)
    const messages = [...request.messages].sort((a, b) => a.seq - b.seq)
    const snapshot = sgcSnapshot(messages)
    const basePlan = sgcPlan(snapshot, settings)
    const useModel = settings['useModelPlanner'] !== false && ports?.model !== undefined
    let plan = basePlan
    let planner: {
      mode: 'rules' | 'model'
      modelUsed: boolean
      fallback: boolean
      reason: string
      accepted: number
      ignored: number
      protected: number
      objectsTotal: number
      objectsSent: number
      actions: readonly { readonly id: string; readonly action: string }[]
      error?: string
    } = {
      mode: 'rules',
      modelUsed: false,
      fallback: true,
      reason: settings['useModelPlanner'] === false ? 'disabled' : 'no-model',
      accepted: 0,
      ignored: 0,
      protected: 0,
      objectsTotal: snapshot.turns.length + snapshot.tools.length,
      objectsSent: 0,
      actions: [],
    }
    if (useModel) {
      const objects = sgcPlanObjects(snapshot, basePlan, maxObjects, quoteChars)
      planner = { ...planner, mode: 'model', reason: 'requested', objectsSent: objects.length }
      try {
        const raw = await (ports as CompressionPorts).model!.complete({
          system: sgcModelSystemPrompt(),
          user: `对象列表（JSON）：\n${JSON.stringify({ objects }, null, 2)}`,
          maxTokens: 700,
        })
        const actions = sgcParseModelPlan(String(raw ?? ''))
        if (actions === null) {
          planner = { ...planner, reason: 'model-output-not-json' }
        } else {
          const applied = sgcApplyModelPlan(actions, snapshot, basePlan)
          if (applied.accepted.length === 0) {
            planner = { ...planner, reason: 'no-valid-actions', ignored: applied.ignored, protected: applied.protected }
          } else {
            plan = applied.plan
            planner = {
              ...planner,
              modelUsed: true,
              fallback: false,
              reason: 'applied',
              accepted: applied.accepted.length,
              ignored: applied.ignored,
              protected: applied.protected,
              actions: applied.accepted,
            }
          }
        }
      } catch (caught) {
        planner = { ...planner, reason: 'model-error', error: (caught instanceof Error ? caught.message : String(caught)).slice(0, 200) }
      }
    }
    const ruleSettings: Record<string, unknown> = {}
    for (const key of Object.keys(SGC_SCHEMA.fields)) {
      if (key in settings) ruleSettings[key] = settings[key]
    }
    const result = runSgcWithPlan({ messages, settings: ruleSettings, plan, headerId: 'self-governing-context-model' })
    const meta = (result.meta ?? {}) as Record<string, unknown>
    const stats = (meta['stats'] ?? {}) as Record<string, unknown>
    return { ...result, meta: { ...meta, stats: { ...stats, planner } } }
  },
})

export const HIERARCHY_TREE_STATE_KEY = 'hierarchical-summary:tree:v1'
const HS_MAX_LEVEL = 4
const HS_FANOUT = 3

const HS_SCHEMA = {
  fields: {
    ...SHS_SCHEMA.fields,
    summaryChars: { type: 'number' as const, default: 500, min: 80, max: 4000, description: 'Maximum characters kept in one upper-level summary node.' },
  },
}

interface HsTreeNode {
  readonly id: string
  readonly level: number
  readonly covers: { readonly startSeq: number; readonly endSeq: number }
  readonly text: string
  readonly children: readonly string[]
  readonly createdAt: number
}

function hsLoadTree(state: CompressionPorts['state'] | undefined, sessionId: string): HsTreeNode[] {
  try {
    const value = state?.load(sessionId, HIERARCHY_TREE_STATE_KEY)
    if (!Array.isArray(value)) return []
    const out: HsTreeNode[] = []
    for (const candidate of value) {
      if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue
      const node = candidate as Record<string, unknown>
      const covers = node['covers']
      if (typeof node['id'] !== 'string' || typeof node['level'] !== 'number') continue
      if (covers === null || typeof covers !== 'object' || Array.isArray(covers)) continue
      const startSeq = (covers as Record<string, unknown>)['startSeq']
      const endSeq = (covers as Record<string, unknown>)['endSeq']
      if (typeof startSeq !== 'number' || !Number.isInteger(startSeq) || typeof endSeq !== 'number' || !Number.isInteger(endSeq)) continue
      out.push({
        id: node['id'],
        level: Math.max(1, Math.min(HS_MAX_LEVEL, Math.floor(node['level']))),
        covers: { startSeq, endSeq },
        text: typeof node['text'] === 'string' ? node['text'] : '',
        children: Array.isArray(node['children']) ? node['children'].filter((child): child is string => typeof child === 'string') : [],
        createdAt: typeof node['createdAt'] === 'number' && Number.isFinite(node['createdAt']) ? node['createdAt'] : 0,
      })
    }
    return out
  } catch {
    return []
  }
}

function hsSaveTree(state: CompressionPorts['state'] | undefined, sessionId: string, tree: readonly HsTreeNode[]): void {
  try {
    state?.save(sessionId, HIERARCHY_TREE_STATE_KEY, tree)
  } catch {
    /* state save must never break compression */
  }
}

function hsCovers(messages: CompressionRequest['messages']): { startSeq: number; endSeq: number } | null {
  const seqs = messages.map((message) => message.seq).filter((seq) => Number.isInteger(seq))
  return seqs.length === 0 ? null : { startSeq: Math.min(...seqs), endSeq: Math.max(...seqs) }
}

function hsDigestText(meta: Readonly<Record<string, unknown>>, summaryChars: number): string {
  const raw = meta['items']
  if (!Array.isArray(raw)) return ''
  const lines: string[] = []
  for (const candidate of raw) {
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue
    const item = candidate as Record<string, unknown>
    const role = typeof item['role'] === 'string' ? item['role'] : '?'
    const text = typeof item['text'] === 'string' ? item['text'] : ''
    if (text !== '') lines.push(`[${role}] ${text}`)
  }
  return clipChars(lines.join('\n'), summaryChars)
}

function hsParseText(text: string): string {
  const raw = String(text ?? '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  if (raw === '') return ''
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'string') return parsed.trim()
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const value = (parsed as Record<string, unknown>)['text']
      if (typeof value === 'string') return value.trim()
    }
  } catch {
    /* not JSON: treat as plain text */
  }
  return raw
}

async function hsMergeNodes(
  nodes: readonly HsTreeNode[],
  options: { readonly model: CompressionPorts['model'] | undefined; readonly level: number; readonly summaryChars: number; readonly now: () => number },
): Promise<HsTreeNode> {
  const covers = {
    startSeq: Math.min(...nodes.map((node) => node.covers.startSeq)),
    endSeq: Math.max(...nodes.map((node) => node.covers.endSeq)),
  }
  const joined = nodes
    .map((node, index) => `${index + 1}. [level ${node.level} · covers ${node.covers.startSeq}-${node.covers.endSeq}] ${node.text}`)
    .join('\n')
  let text = ''
  if (options.model !== undefined) {
    try {
      const raw = await options.model.complete({
        system: [
          '你是一个对话摘要的层级合并器。把下面几段同一条会话的分层摘要合并成一段更短的上层摘要。',
          '只输出一个 JSON 对象：{"text": "<合并后的摘要>"}，不要解释、不要 markdown 代码块。',
          '保留阶段目标、约束、关键决定与未决问题；不要编造这些摘要里没有的新事实；使用中文。',
        ].join('\n'),
        user: `待合并的摘要：\n${joined}`,
        maxTokens: 320,
      })
      text = hsParseText(String(raw ?? ''))
    } catch {
      text = ''
    }
  }
  if (text === '') text = clipChars(joined, options.summaryChars)
  return {
    id: `h-l${options.level}-${covers.startSeq}-${covers.endSeq}`,
    level: options.level,
    covers,
    text: clipChars(text, options.summaryChars),
    children: nodes.map((node) => node.id),
    createdAt: options.now(),
  }
}

async function hsCollapseTree(
  tree: readonly HsTreeNode[],
  options: { readonly model: CompressionPorts['model'] | undefined; readonly summaryChars: number; readonly now: () => number },
): Promise<{ readonly tree: HsTreeNode[]; readonly changed: boolean }> {
  let next = [...tree]
  let changed = false
  for (let level = 1; level < HS_MAX_LEVEL; level += 1) {
    for (;;) {
      const atLevel = next.filter((node) => node.level === level)
      if (atLevel.length < HS_FANOUT) break
      const group = atLevel.slice(0, HS_FANOUT)
      const parent = await hsMergeNodes(group, { ...options, level: level + 1 })
      const ids = new Set(group.map((node) => node.id))
      next = [...next.filter((node) => !ids.has(node.id)), parent]
      changed = true
    }
  }
  return { tree: next, changed }
}

export const hierarchicalSummaryAlgorithm: CompressionAlgorithm = defineCompressionAlgorithm({
  id: 'hierarchical-summary',
  version: 1,
  title: 'Hierarchical summary',
  description: 'Builds a per-session summary tree on top of structured handoff: every compression adds a level-1 node, three nodes at a level merge into a parent, and upper-level nodes are re-injected into later steps.',
  lifecycle: {
    stage: 'recommended',
    since: '0.1.0',
    replacedBy: null,
    removeAfter: null,
    note: 'SHS 的超集：摘要树 + 分层重注入；长会话且有模型时使用，模型不可用则退化为确定性拼接。',
  },
  deterministic: false,
  usesModel: true,
  settings: HS_SCHEMA,
  async run(request: CompressionRequest, ports?: CompressionPorts): Promise<CompressionResult> {
    const settings = normalizeSettings(HS_SCHEMA, request.settings)
    const summaryChars = Number(settings['summaryChars'] ?? 500)
    const baseSettings: Record<string, unknown> = {}
    for (const key of Object.keys(SHS_SCHEMA.fields)) {
      if (key in settings) baseSettings[key] = settings[key]
    }
    const digest = await structuredHandoffAlgorithm.run({ ...request, settings: baseSettings }, ports)
    const state = ports?.state
    const now = ports?.now ?? (() => Date.now())
    let tree = hsLoadTree(state, request.sessionId)
    const covers = hsCovers(request.messages)
    if (covers !== null && digest.digest !== '') {
      const id = `h-l1-${covers.startSeq}-${covers.endSeq}`
      if (!tree.some((node) => node.id === id)) {
        const baseMeta = (digest.meta ?? {}) as Readonly<Record<string, unknown>>
        tree = [...tree, {
          id,
          level: 1,
          covers,
          text: hsDigestText(baseMeta, summaryChars),
          children: [],
          createdAt: now(),
        }]
        hsSaveTree(state, request.sessionId, tree)
      }
      try {
        const collapsed = await hsCollapseTree(tree, { model: ports?.model, summaryChars, now })
        tree = collapsed.tree
        if (collapsed.changed) hsSaveTree(state, request.sessionId, tree)
      } catch {
        /* tree collapse must not discard a valid digest */
      }
    }
    const baseMeta = (digest.meta ?? {}) as Record<string, unknown>
    return {
      ...digest,
      meta: {
        ...baseMeta,
        treeNodes: tree.length,
        treeTopLevels: [...new Set(tree.map((node) => node.level))].sort((a, b) => b - a),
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
  structuredHandoffAlgorithm,
  recoverableCascadeAlgorithm,
  selfGoverningContextAlgorithm,
  selfGoverningContextModelAlgorithm,
  hierarchicalSummaryAlgorithm,
])
