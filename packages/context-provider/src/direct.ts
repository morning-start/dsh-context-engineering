import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import {
  DIRECT_RUNTIMES,
  type ProviderDirectOverride,
  type ProviderDirectRuntime,
  type ProviderDirectSpec,
  type ProviderManifest,
} from '@morning-start/dsh-context-provider-sdk'

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/
const VERSION = /^\d+(\.\d+){0,2}$/
const AUTO: ProviderDirectOverride = Object.freeze({ runtime: 'auto', executable: '', entry: '' })

type ProviderLike = Pick<ProviderManifest, 'direct' | 'mcp' | 'upstreamVersion'>
type DirectOpts = {
  readonly platform?: NodeJS.Platform
  readonly env?: NodeJS.ProcessEnv
  readonly home?: string
  readonly cwd?: string
  readonly timeoutMs?: number
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isFile(path: string): boolean {
  try { return statSync(path).isFile() } catch { return false }
}

function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8')) as unknown } catch { return null }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Validate and normalize a manifest `direct` descriptor. */
export function validateDirectSpec(direct: unknown, id: string, mcp: ProviderManifest['mcp']): ProviderDirectSpec | undefined {
  if (direct === undefined) return undefined
  if (!isObject(direct)) throw new Error(`provider "${id}" direct must be an object`)
  if (mcp?.transport !== 'stdio') throw new Error(`provider "${id}" direct is only supported for stdio providers`)
  if (typeof direct['runtime'] !== 'string' || !(DIRECT_RUNTIMES as readonly string[]).includes(direct['runtime'])) {
    throw new Error(`provider "${id}" direct.runtime must be "python" or "node"`)
  }
  const runtime = direct['runtime'] as ProviderDirectRuntime
  if (!Array.isArray(direct['args']) || direct['args'].some((arg) => typeof arg !== 'string')) {
    throw new Error(`provider "${id}" direct.args must be an array of strings`)
  }
  const packageName = direct['package']
  if (packageName !== undefined && (typeof packageName !== 'string' || packageName.trim() === '')) {
    throw new Error(`provider "${id}" direct.package must be a non-empty string`)
  }
  const version = direct['version']
  if (version !== undefined && (typeof version !== 'string' || version.trim() === '')) {
    throw new Error(`provider "${id}" direct.version must be a non-empty string`)
  }
  const minVersion = direct['minVersion']
  if (minVersion !== undefined && (typeof minVersion !== 'string' || !VERSION.test(minVersion))) {
    throw new Error(`provider "${id}" direct.minVersion must be a numeric version like "24.15.0"`)
  }
  if (runtime === 'python') {
    if (typeof direct['module'] !== 'string' || !IDENTIFIER.test(direct['module'])) {
      throw new Error(`provider "${id}" direct.module must be a dotted Python module path`)
    }
    if (typeof direct['call'] !== 'string' || !IDENTIFIER.test(direct['call'])) {
      throw new Error(`provider "${id}" direct.call must be a Python callable name`)
    }
  } else {
    if (typeof packageName !== 'string' || packageName.trim() === '') {
      throw new Error(`provider "${id}" direct.package is required for the node runtime`)
    }
    if (typeof direct['entry'] !== 'string' || direct['entry'].trim() === '') {
      throw new Error(`provider "${id}" direct.entry must be a package-relative script path`)
    }
    const normalized = direct['entry'].replace(/\\/g, '/')
    if (isAbsolute(direct['entry']) || normalized.split('/').includes('..')) {
      throw new Error(`provider "${id}" direct.entry must stay inside the package`)
    }
  }
  return {
    runtime,
    ...(packageName === undefined ? {} : { package: packageName }),
    ...(version === undefined ? {} : { version }),
    ...(minVersion === undefined ? {} : { minVersion }),
    ...(runtime === 'python'
      ? { module: direct['module'] as string, call: direct['call'] as string }
      : { entry: direct['entry'] as string }),
    args: [...(direct['args'] as string[])],
  }
}

/** Read a stored override defensively; invalid/old values mean "auto". */
export function readDirectOverride(provider: ProviderLike | undefined, value: unknown): ProviderDirectOverride {
  const spec = provider?.direct
  if (spec === undefined || !isObject(value)) return { ...AUTO }
  if (value['runtime'] !== spec.runtime) return { ...AUTO }
  const executable = typeof value['executable'] === 'string' ? value['executable'] : ''
  if (executable.trim() === '') return { ...AUTO }
  return {
    runtime: spec.runtime,
    executable,
    entry: typeof value['entry'] === 'string' ? value['entry'] : '',
  }
}

/** Validate a Settings page write into the stored override shape. */
export function normalizeDirectOverride(provider: ProviderLike | undefined, value: unknown): ProviderDirectOverride {
  const spec = provider?.direct
  if (spec === undefined) throw new Error('该 Provider 不支持直连运行时')
  if (value === undefined || value === null) return { ...AUTO }
  if (!isObject(value)) throw new Error('直连运行时配置必须是对象')
  const runtime = value['runtime'] ?? 'auto'
  if (runtime === 'auto') return { ...AUTO }
  if (runtime !== spec.runtime) throw new Error(`该 Provider 的直连运行时必须是 ${spec.runtime}`)
  const executable = typeof value['executable'] === 'string' ? value['executable'].trim() : ''
  if (executable === '') throw new Error('请填写解释器可执行文件的路径')
  const entry = typeof value['entry'] === 'string' ? value['entry'].trim() : ''
  return { runtime: spec.runtime, executable, entry: spec.runtime === 'node' ? entry : '' }
}

function npmCacheDirs(input: { env: NodeJS.ProcessEnv; platform: NodeJS.Platform; home: string }): string[] {
  const dirs = new Set<string>()
  for (const key of ['npm_config_cache', 'NPM_CONFIG_CACHE']) {
    const value = input.env[key]
    if (typeof value === 'string' && value !== '') dirs.add(value)
  }
  if (input.platform === 'win32') {
    if (input.env['LOCALAPPDATA'] !== undefined) {
      dirs.add(join(input.env['LOCALAPPDATA'], 'npm-cache'))
      dirs.add(join(input.env['LOCALAPPDATA'], 'npm'))
    }
    if (input.env['APPDATA'] !== undefined) {
      dirs.add(join(input.env['APPDATA'], 'npm-cache'))
      dirs.add(join(input.env['APPDATA'], 'npm'))
    }
  }
  if (input.home !== '') dirs.add(join(input.home, '.npm'))
  return [...dirs]
}

function nodePackageRoots(executable: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string[] {
  const exeDir = dirname(executable)
  const roots = new Set<string>([
    join(exeDir, 'node_modules'),
    join(exeDir, '..', 'node_modules'),
    join(exeDir, '..', 'lib', 'node_modules'),
  ])
  if (platform === 'win32') {
    if (env['APPDATA'] !== undefined) roots.add(join(env['APPDATA'], 'npm', 'node_modules'))
    if (env['LOCALAPPDATA'] !== undefined) roots.add(join(env['LOCALAPPDATA'], 'npm', 'node_modules'))
  } else {
    roots.add('/usr/local/lib/node_modules')
    roots.add('/usr/lib/node_modules')
    if (home !== '') roots.add(join(home, '.npm-global', 'lib', 'node_modules'))
  }
  return [...roots]
}

function readPackage(pkgDir: string, packageName: string | undefined): { dir: string; name: string; version: string } | null {
  const manifest = readJson(join(pkgDir, 'package.json'))
  if (!isObject(manifest) || typeof manifest['name'] !== 'string') return null
  if (packageName !== undefined && manifest['name'] !== packageName) return null
  return { dir: pkgDir, name: manifest['name'], version: typeof manifest['version'] === 'string' ? manifest['version'] : '' }
}

export interface ResolvedNodeEntry {
  readonly entry: string
  readonly packageDir: string
  readonly packageVersion: string | null
  readonly versionMatch: boolean
}

/** Resolve the node entry script from an override or from package dirs/npm cache. */
export function resolveNodeEntry(provider: ProviderLike | undefined, override: ProviderDirectOverride, opts: DirectOpts = {}): ResolvedNodeEntry {
  const spec = provider?.direct
  if (spec === undefined || spec.runtime !== 'node') throw new Error('该 Provider 没有 Node 直连入口')
  const packageName = spec.package ?? ''
  const platform = opts.platform ?? process.platform
  const env = opts.env ?? process.env
  const home = opts.home ?? homedir()
  const cwd = opts.cwd ?? process.cwd()
  const versionMatchOf = (version: string): boolean => (spec.version === undefined ? true : version === spec.version)
  if (override.entry !== '') {
    const entry = isAbsolute(override.entry) ? override.entry : resolve(cwd, override.entry)
    if (!isFile(entry)) throw new Error(`找不到入口脚本：${entry}`)
    let dir = dirname(entry)
    let pkg: { dir: string; name: string; version: string } | null = null
    for (let depth = 0; depth < 12; depth += 1) {
      const found = readPackage(dir, packageName)
      if (found !== null) { pkg = found; break }
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
    return {
      entry,
      packageDir: pkg?.dir ?? dirname(entry),
      packageVersion: pkg?.version ?? null,
      versionMatch: spec.version === undefined ? true : (pkg !== null && pkg.version === spec.version),
    }
  }
  const packageSegments = packageName.split('/')
  const candidates = nodePackageRoots(override.executable, env, platform, home).map((root) => join(root, ...packageSegments))
  for (const cache of npmCacheDirs({ env, platform, home })) {
    const npx = join(cache, '_npx')
    let entries: string[] = []
    try {
      entries = readdirSync(npx, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
    } catch { entries = [] }
    for (const name of entries) candidates.push(join(npx, name, 'node_modules', ...packageSegments))
  }
  let fallback: ResolvedNodeEntry | null = null
  for (const pkgDir of candidates) {
    const pkg = readPackage(pkgDir, packageName)
    if (pkg === null) continue
    const entry = join(pkgDir, spec.entry ?? '')
    if (!isFile(entry)) continue
    const resolved: ResolvedNodeEntry = { entry, packageDir: pkgDir, packageVersion: pkg.version, versionMatch: versionMatchOf(pkg.version) }
    if (resolved.versionMatch) return resolved
    if (fallback === null) fallback = resolved
  }
  if (fallback !== null) return fallback
  throw new Error(`找不到 ${packageName} 的安装目录；请确认它已安装到所选 Node 的全局目录或 npm 缓存，或者在“入口脚本”里填写绝对路径`)
}

function pythonLaunchArgs(spec: ProviderDirectSpec): string[] {
  const code = `import sys; from ${spec.module ?? ''} import ${spec.call ?? ''} as _entry; sys.exit(_entry())`
  return ['-I', '-c', code, ...spec.args]
}

function versionAtLeast(actual: string, minimum: string): boolean {
  const parts = (value: string): number[] => String(value).replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0)
  const a = parts(actual)
  const m = parts(minimum)
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== m[index]) return (a[index] ?? 0) > (m[index] ?? 0)
  }
  return true
}

/** Build stdio command/args for an active override; null keeps the manifest command. */
export function buildDirectLaunch(provider: ProviderLike | undefined, value: unknown, opts: DirectOpts = {}): { command: string; args: string[] } | null {
  const spec = provider?.direct
  if (spec === undefined) return null
  const override = readDirectOverride(provider, value)
  if (override.runtime === 'auto') return null
  if (!isFile(override.executable)) throw new Error(`找不到解释器：${override.executable}`)
  if (spec.runtime === 'python') return { command: override.executable, args: pythonLaunchArgs(spec) }
  const resolved = resolveNodeEntry(provider, override, opts)
  return { command: override.executable, args: [resolved.entry, ...spec.args] }
}

function parseLastJsonLine(text: string): Record<string, unknown> | null {
  const lines = String(text ?? '').split(/\r?\n/)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim() ?? ''
    if (line === '') continue
    try {
      const value: unknown = JSON.parse(line)
      if (isObject(value)) return value
    } catch { /* keep scanning upward */ }
  }
  return null
}

function pythonProbeScript(spec: ProviderDirectSpec): string {
  const lines = [
    'import json, sys, importlib, importlib.metadata as md',
    'out = {"python": sys.version.split()[0], "importModule": None, "moduleError": None, "packageVersion": None, "packageError": None}',
    'try:',
    `    importlib.import_module(${JSON.stringify(spec.module ?? '')})`,
    '    out["importModule"] = "ok"',
    'except BaseException as error:',
    '    out["importModule"] = "failed"',
    '    out["moduleError"] = repr(error)[:300]',
  ]
  if (spec.package !== undefined) {
    lines.push(
      'try:',
      `    out["packageVersion"] = md.version(${JSON.stringify(spec.package)})`,
      'except BaseException as error:',
      '    out["packageError"] = repr(error)[:300]',
    )
  }
  lines.push('print(json.dumps(out))')
  return lines.join('\n')
}

function spawnProbe(executable: string, args: readonly string[], provider: ProviderLike, timeoutMs: number) {
  return spawnSync(executable, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    env: { ...process.env, ...(provider.mcp?.env ?? {}) },
  })
}

export type DirectProbeResult = { readonly ok: boolean; readonly message: string; readonly warnings: readonly string[] } & Readonly<Record<string, unknown>>

/** Check interpreter/package/entry usability without starting the MCP server. */
export function probeDirectRuntime(provider: ProviderLike | undefined, value: unknown, opts: DirectOpts = {}): DirectProbeResult {
  const spec = provider?.direct
  if (spec === undefined) return { ok: false, message: '该 Provider 不支持直连运行时', warnings: [] }
  let override: ProviderDirectOverride
  try { override = normalizeDirectOverride(provider, value) } catch (error) {
    return { ok: false, message: messageOf(error), warnings: [] }
  }
  if (override.runtime === 'auto') return { ok: false, message: '未选择直连运行时', warnings: [] }
  if (!isFile(override.executable)) {
    return { ok: false, message: `找不到解释器：${override.executable}`, runtime: override.runtime, executable: override.executable, warnings: [] }
  }
  const expectedVersion = spec.version ?? provider?.upstreamVersion ?? null
  const timeoutMs = opts.timeoutMs ?? 20_000
  const warnings: string[] = []

  if (spec.runtime === 'python') {
    const base = { runtime: 'python', executable: override.executable, module: spec.module, package: spec.package ?? null }
    const result = spawnProbe(override.executable, ['-I', '-c', pythonProbeScript(spec)], provider ?? {}, timeoutMs)
    if (result.error !== undefined) return { ok: false, message: `无法运行解释器：${messageOf(result.error)}`, ...base, warnings }
    const payload = parseLastJsonLine(String(result.stdout ?? ''))
    if (payload === null) {
      const detail = String(result.stderr || result.stdout || '').trim().slice(0, 300)
      return { ok: false, message: `检查失败（退出码 ${String(result.status ?? '?')}）${detail ? `：${detail}` : ''}`, ...base, warnings }
    }
    if (payload['importModule'] !== 'ok') {
      return {
        ok: false,
        message: `该 Python 环境无法导入 ${spec.module}: ${String(payload['moduleError'] || '未知错误')}（请确认已安装 ${spec.package ?? '对应依赖'}）`,
        ...base,
        runtimeVersion: payload['python'] ?? null,
        warnings,
      }
    }
    const packageVersion = typeof payload['packageVersion'] === 'string' ? payload['packageVersion'] : null
    if (payload['packageError']) warnings.push(`无法读取 ${spec.package ?? '依赖'} 的版本：${String(payload['packageError'])}`)
    let versionMatch = true
    if (expectedVersion !== null && packageVersion !== null) {
      versionMatch = packageVersion === expectedVersion
      if (!versionMatch) warnings.push(`依赖包版本 v${packageVersion} 与适配版本 v${expectedVersion} 不一致`)
    } else if (expectedVersion !== null && spec.package !== undefined) versionMatch = false
    const details = { ...base, runtimeVersion: payload['python'] ?? null, packageVersion, expectedVersion, versionMatch }
    if (spec.minVersion !== undefined && typeof payload['python'] === 'string' && !versionAtLeast(payload['python'], spec.minVersion)) {
      return { ok: false, ...details, warnings, message: `Python ${payload['python']} 低于该 Provider 要求的 v${spec.minVersion}` }
    }
    return {
      ok: true,
      ...details,
      warnings,
      message: `检查通过：Python ${String(payload['python'] ?? '?')} 可导入 ${spec.module}${packageVersion ? `，${spec.package} v${packageVersion}` : ''}`,
    }
  }

  const base = { runtime: 'node', executable: override.executable, package: spec.package, expectedVersion }
  const probe = spawnProbe(override.executable, ['-e', 'process.stdout.write(process.version)'], provider ?? {}, timeoutMs)
  if (probe.error !== undefined) return { ok: false, message: `无法运行 Node：${messageOf(probe.error)}`, ...base, warnings }
  const runtimeVersion = String(probe.stdout ?? '').trim()
  if (probe.status !== 0 || !/^v\d+\./.test(runtimeVersion)) {
    const detail = String(probe.stderr || probe.stdout || '').trim().slice(0, 300)
    return { ok: false, message: `该可执行文件不是可用的 Node${detail ? `：${detail}` : ''}`, ...base, warnings }
  }
  if (spec.minVersion !== undefined && !versionAtLeast(runtimeVersion, spec.minVersion)) {
    return { ok: false, message: `Node ${runtimeVersion} 低于该 Provider 要求的 v${spec.minVersion}`, ...base, runtimeVersion, warnings }
  }
  let resolved: ResolvedNodeEntry
  try { resolved = resolveNodeEntry(provider, override, opts) } catch (error) {
    return { ok: false, message: messageOf(error), ...base, runtimeVersion, warnings }
  }
  let versionMatch = true
  if (spec.version !== undefined && resolved.packageVersion !== null) {
    versionMatch = resolved.packageVersion === spec.version
    if (!versionMatch) warnings.push(`依赖包版本 v${resolved.packageVersion} 与适配版本 v${spec.version} 不一致`)
  } else if (spec.version !== undefined) versionMatch = false
  return {
    ok: true,
    ...base,
    entry: resolved.entry,
    packageVersion: resolved.packageVersion,
    versionMatch,
    runtimeVersion,
    warnings,
    message: `检查通过：Node ${runtimeVersion} 可运行 ${spec.package}${resolved.packageVersion ? ` v${resolved.packageVersion}` : ''}`,
  }
}
