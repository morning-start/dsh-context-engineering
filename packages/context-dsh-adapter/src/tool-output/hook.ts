import type { ToolOutputService } from '@morning-start/dsh-context-tool-output'
import { statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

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

export interface ToolReadDenyHookOptions {
  readonly serverName?: string
  readonly readDenyBytes?: number
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cwdOf(exec: Record<string, unknown>): string | undefined {
  if (typeof exec['cwd'] === 'string' && exec['cwd'] !== '') return exec['cwd']
  const agent = isObject(exec['agent']) ? exec['agent'] : undefined
  if (agent === undefined) return undefined
  if (typeof agent['cwd'] === 'string' && agent['cwd'] !== '') return agent['cwd']
  const session = isObject(agent['session']) ? agent['session'] : undefined
  if (session !== undefined) {
    if (typeof session['cwd'] === 'string' && session['cwd'] !== '') return session['cwd']
    if (typeof session['workingDirectory'] === 'string' && session['workingDirectory'] !== '') return session['workingDirectory']
  }
  return undefined
}

function readDenyReason(serverName: string, path: string, size: number): string {
  const execTool = `mcp__${serverName}__ctx_execute`
  const code = [
    "const fs = require('node:fs');",
    "const lines = fs.readFileSync(process.env.CTX_FILE, 'utf8').split('\\n');",
    "console.log(lines.slice(0, 200).join('\\n'));",
  ].join(' ')
  const example = JSON.stringify({
    language: 'javascript',
    code,
    file: path,
    intent: 'inspect the relevant part of this file',
  })
  return `context-mode: "${path}" is ${size} bytes; reading it whole would put all of it in the conversation. Use a ranged read (offset/limit), or call ${execTool} with ${example} and adjust the printed range/intent.`
}

/** `tools/pre-execute`: deny a whole large `read` and point at ctx_execute / ranged reads. */
export function createReadDenyHook(options: ToolReadDenyHookOptions = {}) {
  const serverName = options.serverName !== undefined && options.serverName.trim() !== '' ? options.serverName : 'context-mode'
  const limit = options.readDenyBytes !== undefined && Number.isFinite(options.readDenyBytes) && options.readDenyBytes > 0 ? Math.floor(options.readDenyBytes) : 16_384
  return async (exec: unknown, next: () => unknown): Promise<unknown> => {
    const decision = await next()
    if (!isObject(decision) || decision['kind'] !== 'allow') return decision
    if (!isObject(exec) || exec['name'] !== 'read' || !isObject(exec['agent'])) return decision
    let args: unknown = exec['arguments']
    if (typeof args === 'string') {
      try { args = JSON.parse(args) as unknown } catch { return decision }
    }
    if (!isObject(args) || args['offset'] !== undefined || args['limit'] !== undefined) return decision
    const path = args['file_path']
    if (typeof path !== 'string' || path === '') return decision
    const cwd = cwdOf(exec)
    if (!isAbsolute(path) && cwd === undefined) return decision
    const absolute = isAbsolute(path) ? path : resolve(cwd as string, path)
    try {
      const stat = statSync(absolute)
      if (!stat.isFile() || stat.size <= limit) return decision
      return { kind: 'deny', reason: readDenyReason(serverName, path, stat.size) }
    } catch {
      return decision
    }
  }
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
