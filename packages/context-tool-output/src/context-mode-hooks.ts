import { spawn } from 'node:child_process'
import { contextModeDistribution } from '@morning-start/dsh-context-core'

const contextMode = contextModeDistribution(process.platform, process.arch)

/** Pinned command for one hook call; matches the provider distribution. */
export const CONTEXT_MODE_HOOK_ARGS = ['--yes', contextMode.packageSpec, 'hook', '--agent', 'claude-code'] as const
const WINDOWS_HOOK_COMMAND = `npx.cmd --yes ${contextMode.packageSpec} hook --agent claude-code`
const FOREIGN_PREFIX = /mcp__plugin_context-mode_context-mode__|mcp__context-mode__|mcp_context-mode_/g

export function rewriteToolPrefix(text: string, serverName: string): string {
  if (text === '' || serverName === '') return text
  return text.replace(FOREIGN_PREFIX, `mcp__${serverName}__`)
}

/** Pull `additionalContext` out of an upstream hook answer; plain text is tolerated. */
export function extractAdditionalContext(stdout: string): string {
  const raw = String(stdout ?? '').trim()
  if (raw === '') return ''
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return raw }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return ''
  const record = parsed as Record<string, unknown>
  const specific = record['hookSpecificOutput']
  if (specific !== null && typeof specific === 'object' && !Array.isArray(specific)) {
    const context = (specific as Record<string, unknown>)['additionalContext']
    if (typeof context === 'string') return context
  }
  return typeof record['additionalContext'] === 'string' ? record['additionalContext'] : ''
}

export interface ContextModeHookInput {
  readonly cwd: string
  readonly sessionId?: string
  readonly event: string
  readonly fields?: Readonly<Record<string, unknown>>
  readonly serverName: string
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

/**
 * Run one upstream Context Mode hook. Failures are advisory and yield '' so a
 * model turn is never blocked by the hook process.
 */
export function runContextModeHook(input: ContextModeHookInput): Promise<string> {
  return new Promise((resolve) => {
    if (typeof input.cwd !== 'string' || input.cwd === '') { resolve(''); return }
    if (input.signal?.aborted === true) { resolve(''); return }
    const payload = JSON.stringify({
      session_id: input.sessionId ?? '',
      cwd: input.cwd,
      hook_event_name: input.event,
      ...(input.fields ?? {}),
    })
    let child
    try {
      const stdio: ['pipe', 'pipe', 'ignore'] = ['pipe', 'pipe', 'ignore']
      child = process.platform === 'win32'
        ? spawn(WINDOWS_HOOK_COMMAND, { cwd: input.cwd, stdio, windowsHide: true, shell: true })
        : spawn('npx', [...CONTEXT_MODE_HOOK_ARGS], { cwd: input.cwd, stdio, windowsHide: true })
    } catch { resolve(''); return }

    let stdout = ''
    let settled = false
    const finish = (value: string): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      input.signal?.removeEventListener?.('abort', onAbort)
      resolve(value)
    }
    const onAbort = (): void => { try { child.kill() } catch { /* ignore */ } finish('') }
    const timer = setTimeout(() => { try { child.kill() } catch { /* ignore */ } finish('') }, input.timeoutMs ?? 15_000)
    timer.unref?.()
    input.signal?.addEventListener?.('abort', onAbort, { once: true })
    child.stdout?.on('data', (chunk: unknown) => { stdout += String(chunk) })
    child.on('error', () => finish(''))
    child.on('close', () => finish(rewriteToolPrefix(extractAdditionalContext(stdout), input.serverName)))
    try { child.stdin?.end(payload) } catch { finish('') }
  })
}
