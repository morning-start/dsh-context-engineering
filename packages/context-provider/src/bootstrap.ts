import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, extname, isAbsolute, join } from 'node:path'
import { normalizeProjectRoot } from './lifecycle.js'

const IS_WINDOWS = process.platform === 'win32'
const MAX_OUTPUT = 16 * 1024

export type BootstrapState = 'idle' | 'running' | 'ready' | 'failed' | 'needs-install' | 'skipped'

export interface BootstrapProgress {
  readonly providerId: string
  readonly root: string
  readonly state: BootstrapState
  readonly step: string
  readonly message?: string
  readonly command?: string
  readonly log?: string
  readonly install?: { readonly command: string; readonly args: readonly string[] }
  readonly updatedAt: number
}

export interface BootstrapExecSpec {
  readonly command: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

export interface BootstrapExecResult {
  readonly ok: boolean
  readonly code: number
  readonly stdout: string
  readonly stderr: string
  readonly timedOut: boolean
  readonly aborted?: boolean
  readonly error?: string
}

export type BootstrapExec = (spec: BootstrapExecSpec) => Promise<BootstrapExecResult>

function envPath(env: Readonly<Record<string, string | undefined>>): string {
  return env['PATH'] ?? env['Path'] ?? env['path'] ?? ''
}

function isFile(path: string): boolean {
  try { return statSync(path).isFile() } catch { return false }
}

function ensureGitignoreEntry(root: string, entry: string): void {
  const path = join(root, '.gitignore')
  let text = ''
  try { text = readFileSync(path, 'utf8') } catch { text = '' }
  const lines = text.split(/\r?\n/)
  if (lines.some((line) => line.trim() === entry || line.trim() === `/${entry}`)) return
  const prefix = text === '' || text.endsWith('\n') ? text : `${text}\n`
  try {
    mkdirSync(root, { recursive: true })
    writeFileSync(path, `${prefix}${entry}\n`, 'utf8')
  } catch {
    /* best-effort gitignore; setup still validates real markers */
  }
}

/** Locate an executable on PATH without a shell. */
export function whichSync(command: string, env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
  if (command === '') return undefined
  if (isAbsolute(command) || command.includes('/') || command.includes('\\')) return isFile(command) ? command : undefined
  const exts = IS_WINDOWS
    ? ((env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean))
    : ['']
  const hasExt = extname(command) !== ''
  for (const dir of envPath(env).split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = join(dir, hasExt ? command : command + ext)
      if (isFile(candidate)) return candidate
    }
  }
  return undefined
}

function quoteWinArg(arg: string): string {
  if (arg === '') return '""'
  if (!/[\s"&|<>^()%!]/.test(arg)) return arg
  return `"${arg.replace(/"/g, '""')}"`
}

export function formatBootstrapCommand(command: string, args: readonly string[] = []): string {
  return [command, ...args].map((part) => {
    const text = String(part)
    return text === '' ? '""' : /[\s"'`$&|<>^()%;]/.test(text) ? `"${text.replace(/"/g, '\\"')}"` : text
  }).join(' ')
}

/** Prepend existing extra directories to a PATH string without duplicates. */
export function prependPathDirs(
  pathValue: string,
  dirs: readonly string[],
  exists: (path: string) => boolean = (path) => {
    try { return statSync(path).isDirectory() } catch { return false }
  },
): string {
  const existing = pathValue.split(delimiter).filter(Boolean)
  const seen = new Set(existing.map((entry) => IS_WINDOWS ? entry.toLowerCase() : entry))
  const additions: string[] = []
  for (const dir of dirs) {
    if (dir === '') continue
    const key = IS_WINDOWS ? dir.toLowerCase() : dir
    if (seen.has(key) || !exists(dir)) continue
    seen.add(key)
    additions.push(dir)
  }
  return [...additions, ...existing].join(delimiter)
}

/** uv installers update shell profiles; make their common bin dirs visible to this process. */
function refreshInstallPath(): void {
  const home = homedir()
  const dirs = [join(home, '.local', 'bin'), join(home, '.cargo', 'bin')]
  const current = envPath(process.env)
  const next = prependPathDirs(current, dirs)
  if (next === current) return
  process.env['PATH'] = next
  if (IS_WINDOWS && 'Path' in process.env) process.env['Path'] = next
}

/** Best-effort process-tree termination for bootstrap commands on timeout/cancel. */
function killBootstrapTree(child: ChildProcess): void {
  if (child.pid === undefined) return
  if (IS_WINDOWS) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
      killer.on('error', () => { try { child.kill() } catch { /* ignore */ } })
      return
    } catch {
      /* fall through to child.kill */
    }
  }
  try { child.kill('SIGKILL') } catch { /* ignore */ }
}

/** Fixed official uv installer command for the current platform. */
function uvInstallCommand(): { command: string; args: readonly string[] } {
  return IS_WINDOWS
    ? { command: 'powershell', args: ['-ExecutionPolicy', 'ByPass', '-c', 'irm https://astral.sh/uv/install.ps1 | iex'] }
    : { command: 'sh', args: ['-c', 'curl -LsSf https://astral.sh/uv/install.sh | sh'] }
}

/** Fixed-argv runner; .cmd/.bat on Windows goes through cmd.exe with explicit quoting. */
export function createBootstrapExec(defaultTimeoutMs = 180_000): BootstrapExec {
  return async (spec) => {
    const env = { ...process.env, ...(spec.env ?? {}) }
    const resolved = whichSync(spec.command, env)
    if (resolved === undefined) return { ok: false, code: -1, stdout: '', stderr: '', timedOut: false, error: `command not found: ${spec.command}` }
    const args = [...(spec.args ?? [])]
    let file = resolved
    let argv = args
    let verbatim = false
    if (IS_WINDOWS && /\.(cmd|bat)$/i.test(resolved)) {
      const line = [resolved, ...args].map(quoteWinArg).join(' ')
      file = env['ComSpec'] ?? env['COMSPEC'] ?? 'cmd.exe'
      argv = ['/d', '/s', '/c', `"${line}"`]
      verbatim = true
    }
    return await new Promise((resolvePromise) => {
      let child: ChildProcess
      try {
        child = spawn(file, argv, { cwd: spec.cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: verbatim })
      } catch (error) {
        resolvePromise({ ok: false, code: -1, stdout: '', stderr: '', timedOut: false, error: error instanceof Error ? error.message : String(error) })
        return
      }
      let stdout = ''
      let stderr = ''
      let settled = false
      let timedOut = false
      let aborted = false
      const cap = (text: string): string => text.length > MAX_OUTPUT ? text.slice(-MAX_OUTPUT) : text
      const finish = (result: BootstrapExecResult): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        spec.signal?.removeEventListener('abort', onAbort)
        resolvePromise({ ...result, stdout: cap(stdout), stderr: cap(stderr) })
      }
      const onAbort = (): void => {
        aborted = true
        killBootstrapTree(child)
      }
      if (spec.signal?.aborted === true) {
        aborted = true
        killBootstrapTree(child)
      } else {
        spec.signal?.addEventListener('abort', onAbort, { once: true })
      }
      child.stdout?.setEncoding?.('utf8')
      child.stderr?.setEncoding?.('utf8')
      child.stdout?.on('data', (chunk: unknown) => { stdout = cap(stdout + String(chunk)) })
      child.stderr?.on('data', (chunk: unknown) => { stderr = cap(stderr + String(chunk)) })
      child.on('error', (error) => finish({ ok: false, code: -1, stdout: '', stderr: '', timedOut, error: error.message }))
      child.on('close', (code, signal) => finish({
        ok: !timedOut && !aborted && signal === null && code === 0,
        code: typeof code === 'number' ? code : -1,
        stdout: '', stderr: '', timedOut, aborted,
        ...(timedOut ? { error: 'timed out' } : aborted ? { error: 'aborted' } : signal !== null && signal !== undefined ? { error: `terminated by signal ${signal}` } : {}),
      }))
      const timer = setTimeout(() => {
        timedOut = true
        killBootstrapTree(child)
      }, spec.timeoutMs ?? defaultTimeoutMs)
      timer.unref?.()
    })
  }
}

interface SetupContext {
  readonly providerId: string
  readonly root: string
  readonly exec: BootstrapExec
  readonly exists: (path: string) => boolean
  readonly signal: AbortSignal
}

interface SetupResult {
  readonly state: 'ready' | 'failed' | 'needs-install'
  readonly message?: string
  readonly command?: string
  readonly log?: string
  readonly install?: { readonly command: string; readonly args: readonly string[] }
}

interface BootstrapDefinition {
  readonly id: string
  readonly gated: boolean
  probe(root: string, exists: (path: string) => boolean): boolean
  setup(ctx: SetupContext): Promise<SetupResult>
}

function joinedLog(result: BootstrapExecResult): string {
  return [result.stdout, result.stderr].filter((text) => text.trim() !== '').join('\n').slice(-2000)
}

const DEFINITIONS: Readonly<Record<string, BootstrapDefinition>> = {
  codegraph: {
    id: 'codegraph',
    gated: true,
    probe: (root, exists) => exists(join(root, '.codegraph')),
    async setup({ root, exec, exists, signal }) {
      const marker = join(root, '.codegraph')
      const hadIndex = exists(marker)
      const args = hadIndex ? ['sync', root] : ['init', '-y', root]
      const commandLine = `codegraph ${hadIndex ? `sync ${root}` : `init -y ${root}`}`
      const result = await exec({ command: 'codegraph', args, cwd: root, timeoutMs: hadIndex ? 180_000 : 300_000, signal })
      const log = joinedLog(result)
      if (result.error?.startsWith('command not found') === true) {
        return {
          state: 'needs-install', command: 'npm install -g @colbymchenry/codegraph@1.6.7', message: 'CodeGraph CLI 不可用',
          install: { command: 'npm', args: ['install', '-g', '@colbymchenry/codegraph@1.6.7'] },
          ...(log !== '' ? { log } : {}),
        }
      }
      if (!result.ok) {
        if (hadIndex && exists(marker)) return { state: 'ready', message: 'CodeGraph 同步失败，继续使用已有索引。', ...(log !== '' ? { log } : {}) }
        return { state: 'failed', message: result.timedOut ? 'CodeGraph 初始化超时' : 'CodeGraph 初始化失败', command: commandLine, ...(log !== '' ? { log } : {}) }
      }
      if (!exists(marker)) return { state: 'failed', message: 'CodeGraph 命令结束但没有生成 .codegraph/', command: commandLine, ...(log !== '' ? { log } : {}) }
      return { state: 'ready', ...(log !== '' ? { log } : {}) }
    },
  },
  serena: {
    id: 'serena',
    gated: false,
    probe: (root, exists) => exists(join(root, '.serena', 'project.yml')),
    async setup({ root, exec, exists, signal }) {
      const marker = join(root, '.serena', 'project.yml')
      const commandLine = 'uvx --from serena-agent==2.1.0 --python 3.13 serena project index .'
      const result = await exec({
        command: 'uvx', args: ['--from', 'serena-agent==2.1.0', '--python', '3.13', 'serena', 'project', 'index', '.'], cwd: root, timeoutMs: 300_000, signal,
      })
      const log = joinedLog(result)
      if (result.error?.startsWith('command not found') === true) {
        const install = uvInstallCommand()
        return {
          state: 'needs-install', command: formatBootstrapCommand(install.command, install.args),
          message: 'uv/uvx 不可用', install, ...(log !== '' ? { log } : {}),
        }
      }
      if (exists(marker)) return { state: 'ready', ...(result.ok ? {} : { message: 'Serena 符号索引未完成，但项目配置已生成；MCP 仍可启动。' }), ...(log !== '' ? { log } : {}) }
      return { state: 'failed', message: 'Serena 命令结束但没有生成 .serena/project.yml', command: commandLine, ...(log !== '' ? { log } : {}) }
    },
  },
  'cocoindex-code': {
    id: 'cocoindex-code',
    gated: true,
    probe: (root, exists) => exists(join(root, '.cocoindex_code', 'settings.yml')) && exists(join(root, '.cocoindex_code', 'target_sqlite.db')),
    async setup({ root, exec, exists, signal }) {
      const settings = join(root, '.cocoindex_code', 'settings.yml')
      const database = join(root, '.cocoindex_code', 'target_sqlite.db')
      const env = { COCOINDEX_DISABLE_USAGE_TRACKING: '1' }
      const uvxArgs = ['--from', 'cocoindex-code[full]==0.2.45', 'ccc']
      const uvInstall = uvInstallCommand()
      const installHint = formatBootstrapCommand(uvInstall.command, uvInstall.args)
      if (!exists(settings)) {
        const init = await exec({ command: 'uvx', args: [...uvxArgs, 'init'], cwd: root, env, timeoutMs: 600_000, signal })
        const log = joinedLog(init)
        if (init.error?.startsWith('command not found') === true) return { state: 'needs-install', message: 'uv/uvx 不可用', command: installHint, install: uvInstall }
        if (!init.ok) return { state: 'failed', message: init.timedOut ? 'CocoIndex Code 初始化超时' : 'CocoIndex Code 初始化失败', command: 'uvx --from cocoindex-code[full]==0.2.45 ccc init', ...(log !== '' ? { log } : {}) }
        if (!exists(settings)) return { state: 'failed', message: 'CocoIndex Code 初始化结束但没有生成 .cocoindex_code/settings.yml', command: 'uvx --from cocoindex-code[full]==0.2.45 ccc init' }
      }
      ensureGitignoreEntry(root, '.cocoindex_code/')
      const index = await exec({ command: 'uvx', args: [...uvxArgs, 'index'], cwd: root, env, timeoutMs: 900_000, signal })
      const log = joinedLog(index)
      if (index.error?.startsWith('command not found') === true) return { state: 'needs-install', message: 'uv/uvx 不可用', command: installHint, install: uvInstall }
      if (!index.ok) {
        if (exists(database)) return { state: 'ready', message: 'CocoIndex Code 刷新失败，继续使用已有索引。', ...(log !== '' ? { log } : {}) }
        return { state: 'failed', message: index.timedOut ? 'CocoIndex Code 索引超时' : 'CocoIndex Code 索引失败', command: 'uvx --from cocoindex-code[full]==0.2.45 ccc index', ...(log !== '' ? { log } : {}) }
      }
      if (!exists(database)) return { state: 'failed', message: 'CocoIndex Code 索引结束但没有生成 .cocoindex_code/target_sqlite.db', command: 'uvx --from cocoindex-code[full]==0.2.45 ccc index', ...(log !== '' ? { log } : {}) }
      return { state: 'ready', ...(log !== '' ? { log } : {}) }
    },
  },
  sidegraph: {
    id: 'sidegraph',
    gated: true,
    probe: (root, exists) => exists(join(root, '.sidegraph')) && exists(join(root, 'graphify-out', 'graph.json')),
    async setup({ root, exec, exists, signal }) {
      const graph = join(root, 'graphify-out', 'graph.json')
      const sidegraph = join(root, '.sidegraph')
      let warning: string | undefined
      const update = await exec({ command: 'graphify', args: ['update', '.'], cwd: root, env: { GRAPHIFY_NO_AUTO_REFRESH: '1' }, timeoutMs: 600_000, signal })
      const updateLog = joinedLog(update)
      if (update.error?.startsWith('command not found') === true) {
        return {
          state: 'needs-install', message: '缺少 graphify（graphifyy）', command: 'uv tool install "graphifyy==0.9.90"',
          install: { command: 'uv', args: ['tool', 'install', 'graphifyy==0.9.90'] },
        }
      }
      if (!update.ok) {
        if (!exists(graph)) return { state: 'failed', message: update.timedOut ? 'graphify update 超时' : 'graphify update 失败', command: 'graphify update .', ...(updateLog !== '' ? { log: updateLog } : {}) }
        warning = 'graphify update 失败，继续使用已有代码图谱。'
      }
      ensureGitignoreEntry(root, 'graphify-out/')
      if (!exists(sidegraph)) {
        const init = await exec({
          command: 'uvx',
          args: ['--from', 'sidegraph==0.41.0', '--python', '3.13', 'sidegraph-init', '--no-hooks', '--no-settings'],
          cwd: root,
          timeoutMs: 300_000,
          signal,
        })
        const log = joinedLog(init)
        if (init.error?.startsWith('command not found') === true) {
          const install = uvInstallCommand()
          return { state: 'needs-install', message: 'uv/uvx 不可用', command: formatBootstrapCommand(install.command, install.args), install }
        }
        if (!init.ok) return { state: 'failed', message: init.timedOut ? 'sidegraph-init 超时' : 'sidegraph-init 失败', command: 'uvx --from sidegraph==0.41.0 --python 3.13 sidegraph-init --no-hooks --no-settings', ...(log !== '' ? { log } : {}) }
      }
      if (!exists(sidegraph) || !exists(graph)) return { state: 'failed', message: '没有找到 .sidegraph/ 或 graphify-out/graph.json，代码图谱尚未生成。' }
      return { state: 'ready', ...(warning !== undefined ? { message: warning } : {}), ...(updateLog !== '' ? { log: updateLog } : {}) }
    },
  },
}

export interface ProviderBootstrapOptions {
  readonly exec?: BootstrapExec
  readonly exists?: (path: string) => boolean
  readonly now?: () => number
  readonly readyTtlMs?: number
}

export interface ProviderBootstrap {
  ensure(providerId: string, root: string): Promise<BootstrapProgress | undefined>
  get(providerId: string, root: string): BootstrapProgress | undefined
  retry(providerId: string, root: string): Promise<BootstrapProgress | undefined>
  cancel(providerId: string, root: string): boolean
  install(providerId: string, root: string): Promise<BootstrapProgress | undefined>
  status(): readonly BootstrapProgress[]
  isReady(providerId: string, root: string): boolean
  isGated(providerId: string): boolean
}

/** Fixed-command, single-flight project bootstrap for supported providers. */
export function createProviderBootstrap(options: ProviderBootstrapOptions = {}): ProviderBootstrap {
  const exec = options.exec ?? createBootstrapExec()
  const exists = options.exists ?? ((path: string) => { try { return statSync(path).isDirectory() || statSync(path).isFile() } catch { return false } })
  const now = options.now ?? (() => Date.now())
  const readyTtlMs = typeof options.readyTtlMs === 'number' && Number.isFinite(options.readyTtlMs) && options.readyTtlMs >= 0 ? options.readyTtlMs : 10 * 60_000
  const records = new Map<string, BootstrapProgress>()
  const pending = new Map<string, Promise<BootstrapProgress | undefined>>()
  const controllers = new Map<string, AbortController>()
  const keyOf = (providerId: string, root: string): string => `${providerId}\u0000${normalizeProjectRoot(root)}`
  const get = (providerId: string, root: string): BootstrapProgress | undefined => records.get(keyOf(providerId, root))

  const service: ProviderBootstrap = {
    async ensure(providerId, root) {
      const definition = DEFINITIONS[providerId]
      if (definition === undefined || root === '') return undefined
      const normalized = normalizeProjectRoot(root)
      const key = keyOf(providerId, normalized)
      const inFlight = pending.get(key)
      if (inFlight !== undefined) return inFlight
      const existing = records.get(key)
      if (existing?.state === 'ready' && now() - existing.updatedAt < readyTtlMs) return existing
      const markerReady = definition.probe(normalized, exists)
      if (markerReady && existing?.state !== 'ready') {
        const ready: BootstrapProgress = { providerId, root: normalized, state: 'ready', step: '已就绪', updatedAt: now() }
        records.set(key, ready)
        return ready
      }
      const running: BootstrapProgress = { providerId, root: normalized, state: 'running', step: `正在初始化 ${providerId}…`, updatedAt: now() }
      records.set(key, running)
      const controller = new AbortController()
      controllers.set(key, controller)
      const task = (async (): Promise<BootstrapProgress> => {
        let progress: BootstrapProgress
        try {
          const result = await definition.setup({ providerId, root: normalized, exec, exists, signal: controller.signal })
          progress = controller.signal.aborted
            ? { providerId, root: normalized, state: 'skipped', step: '已取消', message: '初始化已取消', updatedAt: now() }
            : {
                providerId,
                root: normalized,
                state: result.state,
                step: result.state === 'ready' ? '已就绪' : result.state === 'needs-install' ? '需要安装依赖' : '初始化失败',
                ...(result.message !== undefined ? { message: result.message } : {}),
                ...(result.command !== undefined ? { command: result.command } : {}),
                ...(result.log !== undefined ? { log: result.log } : {}),
                ...(result.install !== undefined ? { install: result.install } : {}),
                updatedAt: now(),
              }
        } catch (error) {
          progress = controller.signal.aborted
            ? { providerId, root: normalized, state: 'skipped', step: '已取消', message: '初始化已取消', updatedAt: now() }
            : { providerId, root: normalized, state: 'failed', step: '初始化失败', message: error instanceof Error ? error.message : String(error), updatedAt: now() }
        }
        records.set(key, progress)
        return progress
      })()
      pending.set(key, task)
      try { return await task } finally { pending.delete(key); controllers.delete(key) }
    },
    async install(providerId, root) {
      if (DEFINITIONS[providerId] === undefined) return undefined
      const normalized = normalizeProjectRoot(root)
      const key = keyOf(providerId, normalized)
      const existing = records.get(key)
      if (existing?.state === 'running') return existing
      const install = existing?.install
      if (install === undefined) return existing
      const installing: BootstrapProgress = {
        providerId, root: normalized, state: 'running', step: `正在安装 ${providerId} 依赖…`, updatedAt: now(),
      }
      records.set(key, installing)
      const controller = new AbortController()
      controllers.set(key, controller)
      const result = await exec({ command: install.command, args: install.args, timeoutMs: 600_000, signal: controller.signal })
      const aborted = controller.signal.aborted
      controllers.delete(key)
      const log = joinedLog(result)
      if (aborted) {
        const skipped: BootstrapProgress = {
          providerId, root: normalized, state: 'skipped', step: '已取消', message: '依赖安装已取消', updatedAt: now(),
        }
        records.set(key, skipped)
        return skipped
      }
      if (!result.ok) {
        const failed: BootstrapProgress = {
          providerId, root: normalized, state: 'failed', step: '依赖安装失败',
          message: result.timedOut ? '依赖安装超时' : '依赖安装失败',
          command: formatBootstrapCommand(install.command, install.args),
          ...(log !== '' ? { log } : {}),
          updatedAt: now(),
        }
        records.set(key, failed)
        return failed
      }
      refreshInstallPath()
      return await service.ensure(providerId, normalized)
    },
    get,
    retry: (providerId, root) => {
      const key = keyOf(providerId, normalizeProjectRoot(root))
      if (!pending.has(key)) records.delete(key)
      return service.ensure(providerId, root)
    },
    cancel: (providerId, root) => {
      const key = keyOf(providerId, root)
      const controller = controllers.get(key)
      if (controller === undefined) return false
      controller.abort()
      return true
    },
    status: () => [...records.values()],
    isReady: (providerId, root) => get(providerId, root)?.state === 'ready',
    isGated: (providerId) => DEFINITIONS[providerId]?.gated === true,
  }
  return service
}
