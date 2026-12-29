import { spawn } from 'node:child_process'
import {
  contextModeNativeCommand,
  type ContextMoonDistribution,
} from '@morning-start/dsh-context-core'
import type { ProviderDirectTool } from '@morning-start/dsh-context-provider'
import { sessionIdOf } from '../dsh-payload.js'

/**
 * Tools contributed directly by the context-moon provider.
 *
 * They are registered on DSH's tools registry (no per-session MCP process) and
 * named with the same `mcp__context-mode__ctx_*` names the bundle has always
 * exposed, so existing prompts, tool-output interception and visibility rules
 * keep working. Each call is a short local CLI call into context-moon's shared
 * daemon, with the DSH agent id as the session identity.
 */

const TOOL_PREFIX = 'mcp__context-mode__'
const TOOL_TIMEOUT_MS = 600_000

const NO_PARAMS = { type: 'object', properties: {}, required: [], additionalProperties: false } as const
const OUTPUT = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  render(_args: unknown, value: unknown): readonly { readonly type: 'text'; readonly text: string }[] {
    return [{ type: 'text', text: textOf(value) }]
  },
} as const

interface ToolSpec {
  readonly name: string
  readonly description: string
  readonly parameters: unknown
  readonly safe: boolean
}

const TOOL_SPECS: readonly ToolSpec[] = [
  {
    name: 'ctx_execute',
    description: 'Run a short program or shell command in the project directory and return its bounded output. Set intent when the output may be large so matching lines come back and the full output stays searchable.',
    parameters: {
      type: 'object',
      properties: {
        language: { type: 'string', description: 'shell, powershell, javascript, typescript, python, or a program on PATH.' },
        code: { type: 'string', description: 'Code or script to run.' },
        file: { type: 'string', description: 'Optional local file path exposed as CTX_FILE.' },
        intent: { type: 'string', description: 'What you need from the output.' },
        timeoutMs: { type: 'integer', description: 'Timeout in milliseconds (default and maximum 600000).' },
        background: { type: 'boolean', description: 'Start in the background and return a pid.' },
        summary: { type: 'boolean', description: 'Include exit status and a code echo.' },
      },
      required: ['language', 'code'],
      additionalProperties: false,
    },
    safe: false,
  },
  {
    name: 'ctx_batch',
    description: 'Run several shell commands, index their combined output, and answer several search queries over it in one call.',
    parameters: {
      type: 'object',
      properties: {
        commands: { type: 'array', items: { type: 'string' }, description: 'Shell commands to run in order.' },
        queries: { type: 'array', items: { type: 'string' }, description: 'Queries to answer over the combined output.' },
      },
      required: ['commands', 'queries'],
      additionalProperties: false,
    },
    safe: false,
  },
  {
    name: 'ctx_index',
    description: 'Index text, a file path, or a named source into the shared Context Mode database so it can be searched later.',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Text content to index.' },
        path: { type: 'string', description: 'Local file path to index.' },
        source: { type: 'string', description: 'Optional source label.' },
      },
      required: [],
      additionalProperties: false,
    },
    safe: false,
  },
  {
    name: 'ctx_search',
    description: 'Search indexed content in the current session, worktree, or project scope.',
    parameters: {
      type: 'object',
      properties: {
        queries: { type: 'array', items: { type: 'string' }, description: 'List of query strings.' },
        scope: { type: 'string', enum: ['session', 'worktree', 'project'], description: 'Search scope (default: worktree).' },
        source: { type: 'string', description: 'Only search this source label.' },
        offset: { type: 'number', description: 'Skip this many hits (relevance) or lines (source).' },
        sort: { type: 'string', enum: ['relevance', 'timeline'], description: 'Result order (default: relevance).' },
        after: { type: 'number', description: 'Millisecond timestamp cursor for sort=timeline.' },
      },
      required: ['queries'],
      additionalProperties: false,
    },
    safe: true,
  },
  {
    name: 'ctx_resume',
    description: 'Return a compact summary of the current session, or the full event at a given sequence number.',
    parameters: {
      type: 'object',
      properties: {
        seq: { type: 'number', description: 'Optional event sequence to read in full.' },
      },
      required: [],
      additionalProperties: false,
    },
    safe: true,
  },
  {
    name: 'ctx_stats',
    description: 'Report bytes kept out of the context window and row counts for this session and project.',
    parameters: NO_PARAMS,
    safe: true,
  },
  {
    name: 'ctx_doctor',
    description: 'Run read-only diagnostics for the shared context database (schema, integrity, FTS5, tables).',
    parameters: NO_PARAMS,
    safe: true,
  },
  {
    name: 'ctx_upgrade',
    description: 'Upgrade or uninstall the context-moon host installation. mode defaults to upgrade; confirmDelete also removes project data when uninstalling.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['upgrade', 'uninstall'], description: 'Upgrade (default) or uninstall.' },
        confirmDelete: { type: 'boolean', description: 'With mode uninstall, also delete stored project data.' },
      },
      required: [],
      additionalProperties: false,
    },
    safe: false,
  },
  {
    name: 'ctx_purge',
    description: 'Delete stored context data for the current session, a source label, or the whole project. This is destructive.',
    parameters: {
      type: 'object',
      properties: {
        session: { type: 'boolean', description: 'True to purge the current session.' },
        source: { type: 'string', description: 'Source label to purge.' },
        project: { type: 'boolean', description: 'True to purge the whole project.' },
      },
      required: [],
      additionalProperties: false,
    },
    safe: false,
  },
]

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value: unknown): string {
  return isObject(value) && typeof value['text'] === 'string' ? value['text'] : ''
}

function cwdOfExec(exec: unknown): string | undefined {
  if (!isObject(exec)) return undefined
  if (typeof exec['cwd'] === 'string' && exec['cwd'] !== '') return exec['cwd']
  const agent = isObject(exec['agent']) ? exec['agent'] : undefined
  if (agent === undefined) return undefined
  if (typeof agent['cwd'] === 'string' && agent['cwd'] !== '') return agent['cwd']
  const session = isObject(agent['session']) ? agent['session'] : undefined
  if (session === undefined) return undefined
  if (typeof session['cwd'] === 'string' && session['cwd'] !== '') return session['cwd']
  if (typeof session['workingDirectory'] === 'string' && session['workingDirectory'] !== '') return session['workingDirectory']
  return undefined
}

interface WorkingDirectoryService {
  ensure?(agent: unknown, signal?: unknown): Promise<unknown> | unknown
}

async function resolveCwd(ctx: unknown, exec: unknown, agent: unknown): Promise<string> {
  const service = isObject(ctx) && typeof ctx['get'] === 'function'
    ? (ctx['get'] as (name: string) => unknown)('workingDirectory')
    : undefined
  const workingDirectory = isObject(service) ? service as WorkingDirectoryService : undefined
  if (workingDirectory !== undefined && typeof workingDirectory.ensure === 'function') {
    try {
      const cwd = await workingDirectory.ensure(agent, isObject(exec) ? exec['signal'] : undefined)
      if (typeof cwd === 'string' && cwd !== '') return cwd
    } catch {
      /* fall through to the agent/session fields */
    }
  }
  return cwdOfExec(exec) ?? process.cwd()
}

function runToolCli(
  command: string,
  toolName: string,
  input: unknown,
  options: { readonly cwd: string; readonly sessionId: string; readonly signal?: unknown },
): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const payload = JSON.stringify(input !== null && typeof input === 'object' ? input : {})
    const args = [
      'tool',
      '--agent',
      'dsh',
      '--name',
      toolName,
      '--session',
      options.sessionId,
      '--cwd',
      options.cwd,
    ]
    if (options.cwd === '') {
      resolve({ text: 'context-mode: DSH working directory is unavailable', isError: true })
      return
    }
    let child
    try {
      const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)
      child = spawn(command, args, {
        cwd: options.cwd,
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: useShell,
      })
    } catch (error) {
      resolve({ text: error instanceof Error ? error.message : String(error), isError: true })
      return
    }

    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (value: Record<string, unknown>): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      resolve(value)
    }
    const signal = isObject(options) && options.signal !== undefined && typeof (options.signal as AbortSignal).addEventListener === 'function'
      ? options.signal as AbortSignal
      : undefined
    const onAbort = (): void => {
      try { child.kill() } catch { /* ignore */ }
      finish({ text: 'context-mode: tool call aborted', isError: true })
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* ignore */ }
      finish({ text: 'context-mode: tool call timed out', isError: true })
    }, TOOL_TIMEOUT_MS)
    timer.unref?.()
    if (signal?.aborted === true) {
      onAbort()
      return
    }
    signal?.addEventListener?.('abort', onAbort, { once: true })
    child.stdout?.on('data', (chunk: unknown) => { stdout += String(chunk) })
    child.stderr?.on('data', (chunk: unknown) => { stderr += String(chunk) })
    child.on('error', (error: unknown) => {
      finish({ text: error instanceof Error ? error.message : String(error), isError: true })
    })
    child.on('close', (code: number | null) => {
      let parsed: unknown
      try { parsed = JSON.parse(stdout.trim()) } catch { parsed = undefined }
      if (isObject(parsed)) {
        if (code === 0) finish(parsed)
        else finish({
          ...parsed,
          ...(parsed['isError'] === undefined ? { isError: true } : {}),
        })
        return
      }
      const detail = stderr.trim() || stdout.trim()
      finish({
        text: detail !== '' ? detail : `context-moon tool bridge failed (exit ${String(code ?? '?')})`,
        isError: true,
      })
    })
    try { child.stdin?.end(payload) } catch { finish({ text: 'context-mode: could not send tool input', isError: true }) }
  })
}

function makeTool(ctx: unknown, distribution: ContextMoonDistribution, spec: ToolSpec): ProviderDirectTool {
  return {
    name: `${TOOL_PREFIX}${spec.name}`,
    description: spec.description,
    parameters: spec.parameters,
    output: OUTPUT,
    isConcurrencySafe: () => spec.safe,
    execute: async (args: unknown, exec: unknown) => {
      const agent = isObject(exec) ? exec['agent'] : undefined
      if (agent === undefined || agent === null) {
        throw new Error('context-mode: DSH session is unavailable; ctx tools require an Agent context')
      }
      const sessionId = sessionIdOf({ agent })
      if (sessionId === '') throw new Error('context-mode: DSH session id is unavailable')
      const cwd = await resolveCwd(ctx, exec, agent)
      const command = contextModeNativeCommand(distribution, process.env)
      const result = await runToolCli(command, spec.name, args, {
        cwd,
        sessionId,
        ...(isObject(exec) && exec['signal'] !== undefined ? { signal: exec['signal'] } : {}),
      })
      if (result['isError'] === true) {
        throw new Error(typeof result['text'] === 'string' && result['text'] !== '' ? result['text'] : 'context-mode tool failed')
      }
      return { text: typeof result['text'] === 'string' ? result['text'] : '' }
    },
  }
}

export function createContextMoonDirectTools(
  ctx: unknown,
  distribution: ContextMoonDistribution,
): readonly ProviderDirectTool[] {
  return TOOL_SPECS.map((spec) => makeTool(ctx, distribution, spec))
}
