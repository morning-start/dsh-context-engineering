import type { ToolOutputService } from './service.js'

/**
 * DSH 的 `tools/post-execute` waterfall：
 *   (exec, result, next) => Promise<decision>
 * `next()` 返回下游决策；`kind: 'accept'` 时我们可以替换 `decision.content`，
 * 非文本块（图片等）原样保留，文本块合成为一段经过管线处理的文本。
 */

export interface ToolOutputHookExec {
  readonly name?: string
  readonly callId?: string
  readonly [key: string]: unknown
}

export interface ToolOutputHookOptions {
  readonly service: ToolOutputService
  readonly excludeTools?: readonly string[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 把 content 里的文本块拼成一段文本；没有任何文本块时返回 undefined。 */
export function textContentOf(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const parts: string[] = []
  let sawText = false
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block)
      sawText = true
    } else if (isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string') {
      parts.push(block['text'])
      sawText = true
    }
  }
  return sawText ? parts.join('\n') : undefined
}

/** 用一段文本替换所有文本块：首块位置放处理后文本，非文本块保持原样。 */
export function replaceTextContent(content: readonly unknown[], text: string): readonly unknown[] {
  const out: unknown[] = []
  let inserted = false
  for (const block of content) {
    const isText = typeof block === 'string' || (isObject(block) && block['type'] === 'text')
    if (isText) {
      if (!inserted) {
        out.push({ type: 'text', text })
        inserted = true
      }
      continue
    }
    out.push(block)
  }
  if (!inserted) out.push({ type: 'text', text })
  return out
}

/**
 * Create the `tools/post-execute` handler. It only rewrites accepted results:
 * non-accept decisions are returned untouched, excluded tool names are skipped,
 * and a pipeline that reports `changed: false` leaves the decision alone.
 */
export function createToolPostExecuteHook(options: ToolOutputHookOptions) {
  const excluded = new Set(options.excludeTools ?? [])
  return async (exec: ToolOutputHookExec, result: unknown, next: () => unknown): Promise<unknown> => {
    const decision = await next()
    if (!isObject(decision) || decision['kind'] !== 'accept') return decision
    const name = isObject(exec) && typeof exec['name'] === 'string' ? exec['name'] : ''
    if (name === '' || excluded.has(name)) return decision
    const decisionContent = Array.isArray(decision['content']) ? (decision['content'] as unknown[]) : undefined
    const resultContent = isObject(result) && Array.isArray(result['content']) ? (result['content'] as unknown[]) : undefined
    const content = decisionContent ?? resultContent
    const text = textContentOf(content)
    if (content === undefined || text === undefined || text === '') return decision
    const callId = isObject(exec) && typeof exec['callId'] === 'string' ? exec['callId'] : undefined
    const isError = isObject(result) && result['isError'] === true
    const agent = isObject(exec) ? exec['agent'] : undefined
    const signal = isObject(exec) ? exec['signal'] : undefined
    const processed = await options.service.process({
      toolName: name,
      text,
      meta: {
        isError,
        ...(callId !== undefined ? { callId } : {}),
        ...(agent !== undefined ? { agent } : {}),
        ...(signal !== undefined ? { signal } : {}),
      },
    })
    if (!processed.changed) return decision
    return { ...decision, content: replaceTextContent(content, processed.text) }
  }
}
