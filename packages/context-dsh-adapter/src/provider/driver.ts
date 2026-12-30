import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import {
  buildDirectLaunch,
  type ProviderDirectTool,
  type ProviderDriver,
  type ProviderPack,
  type ProviderRuntimeContext,
  type ProviderStartResult,
} from '@morning-start/dsh-context-provider'
import { getService, type DshPluginContext } from '../context.js'

/**
 * Host adapter for providers that declare an MCP server and/or skills.
 *
 * - MCP: `mcpClientHost` owns validation, tool registration and disposal.
 * - Skills: each `skills` entry is either a SKILL.md-bearing directory/file
 *   (loaded and registered with the host `skills` registry) or the name of a
 *   skill already present in that registry.
 *
 * Both halves are reference-counted by the provider lifecycle: a failed start
 * disposes whatever was already acquired, and `stop` releases both.
 */

interface McpServerInstanceLike {
  readonly ready?: Promise<unknown>
  dispose?(): Promise<unknown> | unknown
}

interface McpClientHostLike {
  validate?(input: unknown, path: readonly string[]): unknown
  mount?(config: unknown): McpServerInstanceLike | undefined | null
}

interface SkillSummaryLike {
  readonly name: string
}

interface SkillRegistrationLike {
  readonly name: string
  readonly description: string
  readonly content: string
  readonly source: string
  readonly path?: string
  readonly whenToUse?: string
  readonly provider?: string
  readonly resourceBase?: { readonly kind: 'directory'; readonly path: string }
}

interface SkillsServiceLike {
  register?(skill: SkillRegistrationLike): () => void
  list?(): Promise<readonly SkillSummaryLike[]> | readonly SkillSummaryLike[]
}

interface ToolsRegistryLike {
  register?(tool: unknown): unknown
}

export interface ProviderDriverOptions {
  readonly ctx: DshPluginContext
  readonly debug?: boolean
  /** Optional per-provider direct runtime override (stored settings value). */
  readonly directOf?: (providerId: string) => unknown
}

interface McpHandle {
  readonly kind: 'mcp'
  readonly serverName: string
  readonly instance: McpServerInstanceLike
}

interface ProviderHandle {
  readonly kind: 'provider'
  readonly mcp?: McpHandle
  readonly directToolDisposers: readonly (() => void)[]
  readonly directToolNames: readonly string[]
  readonly skillDisposers: readonly (() => void)[]
  readonly skillNames: readonly string[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Manifest → `mcpClientHost.validate()` input. Only defined fields are included. */
export function mcpInputOf(pack: ProviderPack, serverName: string = pack.manifest.id): Record<string, unknown> {
  const mcp = pack.manifest.mcp
  if (mcp === undefined) throw new Error(`provider ${pack.manifest.id} declares no mcp server`)
  const input: Record<string, unknown> = {
    serverName,
    transport: mcp.transport,
  }
  if (mcp.transport === 'stdio') {
    if (mcp.command !== undefined) input['command'] = mcp.command
    if (mcp.args !== undefined) input['args'] = [...mcp.args]
    if (mcp.env !== undefined) input['env'] = { ...mcp.env }
    if (mcp.cwd !== undefined) input['cwd'] = mcp.cwd
  } else {
    if (mcp.url !== undefined) input['url'] = mcp.url
    if (mcp.headers !== undefined) input['headers'] = { ...mcp.headers }
  }
  if (mcp.toolLoading !== undefined) input['toolLoading'] = mcp.toolLoading
  if (mcp.toolCallTimeoutMs !== undefined) input['toolCallTimeoutMs'] = mcp.toolCallTimeoutMs
  if (mcp.startupTimeoutMs !== undefined) input['startupTimeoutMs'] = mcp.startupTimeoutMs
  if (mcp.closeTimeoutMs !== undefined) input['closeTimeoutMs'] = mcp.closeTimeoutMs
  if (mcp.expandTemplates !== undefined) input['expandTemplates'] = mcp.expandTemplates
  if (mcp.failOnStartupError !== undefined) input['failOnStartupError'] = mcp.failOnStartupError
  if (mcp.maxInstructionBytes !== undefined) input['maxInstructionBytes'] = mcp.maxInstructionBytes
  if (mcp.reconnect !== undefined) input['reconnect'] = { ...mcp.reconnect }
  if (mcp.catalogDescriptionMaxLength !== undefined) input['catalogDescriptionMaxLength'] = mcp.catalogDescriptionMaxLength
  return input
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return trimmed.slice(1, -1)
  }
  return trimmed
}

/** Minimal YAML frontmatter parser: scalar fields plus `|`/`>` blocks. */
export function parseSkillMarkdown(source: string): { fields: Record<string, string>; body: string } {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return { fields: {}, body: source.trim() }
  let end = -1
  for (let i = 1; i < lines.length; i += 1) {
    if ((lines[i] ?? '').trim() === '---') {
      end = i
      break
    }
  }
  if (end < 0) return { fields: {}, body: source.trim() }
  const fields: Record<string, string> = {}
  let blockKey: string | undefined
  let blockStyle: '|' | '>' | undefined
  let blockLines: string[] = []
  const flush = (): void => {
    if (blockKey !== undefined && blockStyle !== undefined) {
      const text = blockLines.join('\n').trim()
      fields[blockKey] = blockStyle === '|' ? text : text.replace(/\s+/g, ' ')
    }
    blockKey = undefined
    blockStyle = undefined
    blockLines = []
  }
  for (let i = 1; i < end; i += 1) {
    const line = lines[i] ?? ''
    if (blockStyle !== undefined) {
      if (/^\s/.test(line) || line.trim() === '') {
        blockLines.push(line.replace(/^\s{1,4}/, ''))
        continue
      }
      flush()
    }
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (match === null) continue
    const key = match[1] ?? ''
    const raw = (match[2] ?? '').trim()
    if (raw === '|' || raw === '>' || raw === '|-' || raw === '>-') {
      blockKey = key
      blockStyle = raw.startsWith('|') ? '|' : '>'
      blockLines = []
    } else {
      fields[key] = unquote(raw)
    }
  }
  flush()
  return { fields, body: lines.slice(end + 1).join('\n').trim() }
}

interface SkillFileTarget {
  readonly kind: 'file'
  readonly file: string
  readonly directory: string
}

interface SkillNameTarget {
  readonly kind: 'name'
  readonly name: string
}

const SKILL_TOOL_PLACEHOLDER = /\{\{tool:([A-Za-z0-9_.-]+)\}\}/g

export interface SkillRegistrationOptions {
  readonly namePrefix?: string
  readonly skillNote?: string
  readonly serverName?: string
}

function renderSkillContent(body: string, serverName: string, skillNote?: string): string {
  const rendered = body
    .replaceAll('{{server}}', serverName)
    .replace(SKILL_TOOL_PLACEHOLDER, (_match, rawToolName: string) => `mcp__${serverName}__${rawToolName}`)
  if (skillNote === undefined || skillNote.trim() === '') return rendered
  return `${skillNote.replaceAll('{{server}}', serverName)}\n\n${rendered}`
}

function resolveSkillTarget(entry: string, cwd: string): SkillFileTarget | SkillNameTarget {
  const candidate = isAbsolute(entry) ? entry : resolve(cwd, entry)
  if (existsSync(candidate)) {
    const stat = statSync(candidate)
    if (stat.isDirectory()) {
      const skillFile = join(candidate, 'SKILL.md')
      if (!existsSync(skillFile)) throw new Error(`skill directory has no SKILL.md: ${candidate}`)
      return { kind: 'file', file: skillFile, directory: candidate }
    }
    if (stat.isFile()) return { kind: 'file', file: candidate, directory: dirname(candidate) }
    throw new Error(`skill path is not a file or directory: ${candidate}`)
  }
  if (entry.includes('/') || entry.includes('\\') || isAbsolute(entry) || extname(entry).toLowerCase() === '.md') {
    throw new Error(`skill path not found: ${candidate}`)
  }
  return { kind: 'name', name: entry }
}

export function skillRegistrationFromFile(
  target: SkillFileTarget,
  providerId: string,
  options: SkillRegistrationOptions = {},
): SkillRegistrationLike {
  const source = readFileSync(target.file, 'utf8')
  const { fields, body } = parseSkillMarkdown(source)
  const defaultName = basename(target.file).toLowerCase() === 'skill.md'
    ? basename(target.directory)
    : basename(target.file, extname(target.file))
  const name = `${options.namePrefix ?? ''}${(fields['name'] ?? defaultName).trim()}`
  const description = (fields['description'] ?? '').trim()
  if (name === '') throw new Error(`skill file has no name: ${target.file}`)
  if (description === '') throw new Error(`skill "${name}" requires a description in frontmatter`)
  if (body === '') throw new Error(`skill "${name}" has empty content`)
  const whenToUse = (fields['when_to_use'] ?? fields['whenToUse'] ?? '').trim()
  const serverName = options.serverName ?? providerId
  return {
    name,
    description,
    content: renderSkillContent(body, serverName, options.skillNote),
    source: 'custom',
    path: target.file,
    ...(whenToUse !== '' ? { whenToUse } : {}),
    provider: providerId,
    resourceBase: { kind: 'directory', path: target.directory },
  }
}

function disposeAll(disposers: readonly (() => void)[]): void {
  for (let index = disposers.length - 1; index >= 0; index -= 1) {
    try {
      const dispose = disposers[index]
      if (dispose !== undefined) dispose()
    } catch {
      /* cleanup must not mask the original start error */
    }
  }
}

export async function registerDeclaredSkills(
  pack: ProviderPack,
  skills: SkillsServiceLike,
  disposers: (() => void)[],
  debug: boolean,
  serverName?: string,
): Promise<readonly string[]> {
  const entries = pack.manifest.skills ?? []
  const names: string[] = []
  const registered = new Set<string>()
  let existingNames: Set<string> | undefined
  const cwd = process.cwd()
  const registrationOptions: SkillRegistrationOptions = {
    ...(pack.manifest.skillPrefix === undefined ? {} : { namePrefix: pack.manifest.skillPrefix }),
    ...(pack.manifest.skillNote === undefined ? {} : { skillNote: pack.manifest.skillNote }),
    ...(serverName === undefined ? {} : { serverName }),
  }
  for (const raw of entries) {
    const entry = raw.trim()
    if (entry === '') continue
    const target = resolveSkillTarget(entry, cwd)
    if (target.kind === 'name') {
      if (existingNames === undefined) {
        if (typeof skills.list !== 'function') throw new Error('skills service cannot list existing skills')
        existingNames = new Set((await skills.list()).map((skill) => skill.name))
      }
      if (!existingNames.has(target.name)) throw new Error(`skill not found: ${target.name}`)
      if (!names.includes(target.name)) names.push(target.name)
      if (debug) console.error(`[dsh-context-provider] skill ${target.name} already available`)
      continue
    }
    const registration = skillRegistrationFromFile(target, pack.manifest.id, registrationOptions)
    if (registered.has(registration.name)) throw new Error(`duplicate skill name "${registration.name}" in provider ${pack.manifest.id}`)
    if (typeof skills.register !== 'function') throw new Error('skills service cannot register skills')
    let dispose: () => void
    try {
      dispose = skills.register(registration)
    } catch (error) {
      throw new Error(`skill "${registration.name}" rejected: ${errorMessage(error)}`)
    }
    disposers.push(dispose)
    registered.add(registration.name)
    if (!names.includes(registration.name)) names.push(registration.name)
    if (debug) console.error(`[dsh-context-provider] registered skill ${registration.name} from ${registration.path ?? target.file}`)
  }
  return names
}

async function startMcp(
  pack: ProviderPack,
  options: ProviderDriverOptions,
  context: ProviderRuntimeContext,
): Promise<{ readonly ok: true; readonly handle: McpHandle } | { readonly ok: false; readonly reason: string; readonly message?: string }> {
  const manifest = pack.manifest
  const host = getService<McpClientHostLike>(options.ctx, 'mcpClientHost')
  if (host === undefined || typeof host.mount !== 'function') {
    return { ok: false, reason: 'mcp-client-host-unavailable', message: 'the host does not expose mcpClientHost' }
  }
  const input = mcpInputOf(pack, context.serverName)
  if (manifest.mcp?.transport === 'stdio') {
    if ((context.scope === 'project' || context.scope === 'session')
      && typeof context.projectRoot === 'string' && context.projectRoot !== '') {
      input['cwd'] = context.projectRoot
    }
    if (context.scope === 'session') {
      const runtimeEnv: Record<string, string> = {}
      if (typeof context.projectRoot === 'string' && context.projectRoot !== '') runtimeEnv['CLAUDE_PROJECT_DIR'] = context.projectRoot
      if (typeof context.sessionId === 'string' && context.sessionId !== '') runtimeEnv['CLAUDE_CODE_SESSION_ID'] = context.sessionId
      if (Object.keys(runtimeEnv).length > 0) {
        const declaredEnv = isObject(input['env']) ? input['env'] as Record<string, string> : {}
        input['env'] = { ...declaredEnv, ...runtimeEnv }
      }
    }
  }
  let config: unknown = input
  if (options.directOf !== undefined) {
    try {
      const launch = buildDirectLaunch(manifest, options.directOf(manifest.id))
      if (launch !== null) {
        config = { ...(config as Record<string, unknown>), command: launch.command, args: launch.args }
      }
    } catch (error) {
      return { ok: false, reason: 'direct-runtime-failed', message: errorMessage(error) }
    }
  }
  try {
    if (typeof host.validate === 'function') {
      config = host.validate(config, ['context-provider', manifest.id, 'mcp'])
    }
  } catch (error) {
    return { ok: false, reason: 'invalid-mcp-config', message: errorMessage(error) }
  }
  let instance: McpServerInstanceLike | undefined | null
  try {
    instance = host.mount(config)
  } catch (error) {
    return { ok: false, reason: 'mcp-mount-failed', message: errorMessage(error) }
  }
  if (instance === undefined || instance === null) {
    return { ok: false, reason: 'mcp-mount-failed', message: 'mcpClientHost.mount returned no instance' }
  }
  try {
    if (instance.ready !== undefined) await instance.ready
  } catch (error) {
    try {
      await instance.dispose?.()
    } catch {
      /* the original start error is more useful */
    }
    return { ok: false, reason: 'mcp-start-failed', message: errorMessage(error) }
  }
  if (options.debug === true) {
    try {
      console.error(`[dsh-context-provider] mounted ${manifest.id} for scope=${context.scope}`)
    } catch {
      /* ignore */
    }
  }
  return { ok: true, handle: { kind: 'mcp', serverName: manifest.id, instance } }
}

async function disposeMcp(handle: McpHandle | undefined): Promise<void> {
  if (handle === undefined) return
  const instance = handle.instance
  if (isObject(instance) && typeof instance['dispose'] === 'function') {
    await (instance['dispose'] as () => Promise<unknown> | unknown)()
  }
}

export function createProviderDriver(options: ProviderDriverOptions): ProviderDriver {
  return {
    async start(pack: ProviderPack, context: ProviderRuntimeContext): Promise<ProviderStartResult> {
      const manifest = pack.manifest
      const hasSkills = Array.isArray(manifest.skills) && manifest.skills.length > 0
      const hasDirectTools = pack.directTools !== undefined
      if (manifest.mcp === undefined && !hasSkills && !hasDirectTools) {
        return { ok: false, reason: 'provider-has-no-runtime', message: 'provider declares neither mcp, skills nor direct tools' }
      }

      const disposers: (() => void)[] = []
      let skillNames: readonly string[] = []
      if (hasSkills && context.skipSkills !== true) {
        const skills = (context.skills !== undefined ? context.skills : getService<SkillsServiceLike>(options.ctx, 'skills')) as SkillsServiceLike | undefined
        if (skills === undefined || typeof skills.register !== 'function') {
          return { ok: false, reason: 'skills-service-unavailable', message: 'the host does not expose the skills registry' }
        }
        try {
          skillNames = await registerDeclaredSkills(pack, skills, disposers, options.debug === true, context.serverName)
        } catch (error) {
          disposeAll(disposers)
          return { ok: false, reason: 'skill-register-failed', message: errorMessage(error) }
        }
      }

      const toolDisposers: (() => void)[] = []
      const toolNames: string[] = []
      if (pack.directTools !== undefined) {
        let definitions: readonly ProviderDirectTool[]
        try {
          const configured = pack.directTools
          definitions = typeof configured === 'function'
            ? configured({
                ctx: options.ctx,
                manifest,
                scope: context.scope,
                ...(context.sessionId !== undefined ? { sessionId: context.sessionId } : {}),
                ...(context.projectRoot !== undefined ? { projectRoot: context.projectRoot } : {}),
              })
            : configured
          if (!Array.isArray(definitions)) throw new Error('directTools must be an array or return an array')
        } catch (error) {
          disposeAll(disposers)
          return { ok: false, reason: 'direct-tool-failed', message: errorMessage(error) }
        }
        if (definitions.length > 0) {
          const registry = getService<ToolsRegistryLike>(options.ctx, 'tools')
          if (registry === undefined || typeof registry.register !== 'function') {
            disposeAll(disposers)
            return { ok: false, reason: 'tools-service-unavailable', message: 'the host does not expose the tools registry' }
          }
          const denied = new Set(manifest.tools?.deny ?? [])
          for (const tool of definitions) {
            if (denied.has(tool.name)) continue
            let dispose: unknown
            try {
              dispose = registry.register(tool)
            } catch (error) {
              disposeAll(toolDisposers)
              disposeAll(disposers)
              return { ok: false, reason: 'tool-register-failed', message: errorMessage(error) }
            }
            if (typeof dispose === 'function') toolDisposers.push(dispose as () => void)
            toolNames.push(tool.name)
            if (options.debug === true) {
              try {
                console.error(`[dsh-context-provider] registered direct tool ${tool.name} for scope=${context.scope}`)
              } catch {
                /* ignore */
              }
            }
          }
        }
      }

      let mcpHandle: McpHandle | undefined
      if (manifest.mcp !== undefined) {
        const mounted = await startMcp(pack, options, context)
        if (!mounted.ok) {
          disposeAll(toolDisposers)
          disposeAll(disposers)
          return mounted
        }
        mcpHandle = mounted.handle
      }

      const handle: ProviderHandle = {
        kind: 'provider',
        ...(mcpHandle !== undefined ? { mcp: mcpHandle } : {}),
        directToolDisposers: toolDisposers,
        directToolNames: toolNames,
        skillDisposers: disposers,
        skillNames,
      }
      return { ok: true, handle }
    },

    async stop(pack: ProviderPack, handle: unknown): Promise<void> {
      void pack
      if (!isObject(handle)) return
      if (handle['kind'] === 'mcp') {
        const legacy = handle as unknown as McpHandle
        await disposeMcp(legacy)
        return
      }
      if (handle['kind'] !== 'provider') return
      const directToolDisposers = handle['directToolDisposers']
      if (Array.isArray(directToolDisposers)) {
        for (let index = directToolDisposers.length - 1; index >= 0; index -= 1) {
          const dispose = directToolDisposers[index]
          if (typeof dispose === 'function') {
            try {
              dispose()
            } catch {
              /* keep releasing the remaining direct tool registrations */
            }
          }
        }
      }
      const disposers = handle['skillDisposers']
      if (Array.isArray(disposers)) {
        for (let index = disposers.length - 1; index >= 0; index -= 1) {
          const dispose = disposers[index]
          if (typeof dispose === 'function') {
            try {
              dispose()
            } catch {
              /* keep releasing the remaining skill registrations */
            }
          }
        }
      }
      const mcp = handle['mcp']
      if (isObject(mcp)) await disposeMcp(mcp as unknown as McpHandle)
    },
  }
}
