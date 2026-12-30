import { spawn } from 'node:child_process'
import {
  contextModeDistribution,
  contextModeLaunch,
  type ContextModeImplementation,
} from '@morning-start/dsh-context-core'
import { contextModeDefaultImplementation } from '../provider/context-mode-native.js'

export function contextModeHookArgs(implementation?: ContextModeImplementation): readonly string[] {
  const resolved = implementation ?? contextModeDefaultImplementation()
  const distribution = contextModeDistribution(process.platform, process.arch, resolved)
  return contextModeLaunch(distribution, 'hook', process.env).args
}

/** Hook arguments for the resolved default implementation. */
export const CONTEXT_MODE_HOOK_ARGS: readonly string[] = contextModeHookArgs()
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
  /** Selected context-mode provider implementation; absent means the default. */
  readonly implementation?: ContextModeImplementation
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

/**
 * Run one Context Mode-compatible hook. Failures are advisory and yield '' so a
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
      const distribution = contextModeDistribution(
        process.platform,
        process.arch,
        input.implementation ?? contextModeDefaultImplementation(),
      )
      const hookLaunch = contextModeLaunch(distribution, 'hook', process.env)
      const useShell = process.platform === 'win32'
        && (distribution.launch === 'node' || /\.(cmd|bat)$/i.test(hookLaunch.command))
      child = spawn(hookLaunch.command, [...hookLaunch.args], {
        cwd: input.cwd,
        stdio,
        windowsHide: true,
        shell: useShell,
      })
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
