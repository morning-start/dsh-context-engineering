/**
 * @morning-start/dsh-context-provider-sdk
 *
 * The contract for a context provider pack: what it declares and which
 * scope / transport combinations are legal. Discovery, lazy start, lifecycle
 * and built-in providers belong to the engine, not here.
 */

export const PROVIDER_SDK_VERSION = '0.1.0'

export class ContractError extends Error {
  readonly code: string
  readonly path: string

  constructor(code: string, message: string, path = '') {
    super(message)
    this.name = 'ContractError'
    this.code = code
    this.path = path
  }
}

export interface ContractIssue {
  readonly path: string
  readonly code: string
  readonly message: string
}

export interface ValidationResult {
  readonly ok: boolean
  readonly errors: readonly ContractIssue[]
  readonly warnings?: readonly string[]
}

export const ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export const PROVIDER_SCOPES = ['global', 'project', 'session', 'skills'] as const
export type ProviderScope = (typeof PROVIDER_SCOPES)[number]

export const MCP_TRANSPORTS = ['stdio', 'streamable-http'] as const
export type McpTransport = (typeof MCP_TRANSPORTS)[number]

export const TOOL_LOADING_MODES = ['eager', 'on-demand'] as const
export type ToolLoadingMode = (typeof TOOL_LOADING_MODES)[number]

export const DIRECT_RUNTIMES = ['python', 'node'] as const
export type ProviderDirectRuntime = (typeof DIRECT_RUNTIMES)[number]

export interface ProviderDirectSpec {
  readonly runtime: ProviderDirectRuntime
  readonly package?: string
  readonly version?: string
  readonly minVersion?: string
  readonly entry?: string
  readonly module?: string
  readonly call?: string
  readonly args: readonly string[]
}

export interface ProviderDirectOverride {
  readonly runtime: 'auto' | ProviderDirectRuntime
  readonly executable: string
  readonly entry: string
}

export interface ProviderToolsPolicy {
  readonly deny?: readonly string[]
}

/** Reconnect policy passed through to the host MCP client. */
export interface ProviderMcpReconnectPolicy {
  readonly enabled?: boolean
  readonly initialDelayMs?: number
  readonly maxDelayMs?: number
  readonly maxAttempts?: number
}

export interface ProviderMcpDeclaration {
  readonly transport: McpTransport
  /** stdio only: executable to launch. */
  readonly command?: string
  readonly args?: readonly string[]
  /** stdio only: working directory for the server process. */
  readonly cwd?: string
  /** streamable-http only: endpoint URL. */
  readonly url?: string
  readonly env?: Readonly<Record<string, string>>
  readonly headers?: Readonly<Record<string, string>>
  /** on-demand is preferred for providers with many tools. */
  readonly toolLoading?: ToolLoadingMode
  /** Host MCP client budgets and lifecycle options. */
  readonly toolCallTimeoutMs?: number
  readonly startupTimeoutMs?: number
  readonly closeTimeoutMs?: number
  readonly expandTemplates?: boolean
  readonly failOnStartupError?: boolean
  readonly maxInstructionBytes?: number
  readonly reconnect?: ProviderMcpReconnectPolicy
  readonly catalogDescriptionMaxLength?: number
}

export interface ProviderManifest {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly version?: string
  readonly scope: ProviderScope
  /** Declared here, never secret: credentials come from host/config env or headers. */
  readonly mcp?: ProviderMcpDeclaration
  /** Skill names (or skill directories) this provider contributes. */
  readonly skills?: readonly string[]
  /** Optional prefix prepended to each file skill's frontmatter name. */
  readonly skillPrefix?: string
  /**
   * Optional runtime note prepended to each file skill's body. Supports the
   * same `{{server}}` placeholder as the skill body.
   */
  readonly skillNote?: string
  /** Optional interpreter/package launcher descriptor (node or python). */
  readonly direct?: ProviderDirectSpec
  /** Tool names hidden while this provider is active. */
  readonly tools?: ProviderToolsPolicy
  /** Optional project bootstrap definition id (built-in: codegraph / serena). */
  readonly bootstrap?: string
  /** Version of the upstream package that the built-in manifest pins. */
  readonly upstreamVersion?: string
  /** Machine prerequisites checked before the provider may start. */
  readonly requires?: readonly string[]
  readonly permissions?: readonly string[]
}

/**
 * A model-facing tool contributed directly by a provider, without mounting an
 * MCP server. Direct tools are registered on the host tools registry while the
 * provider is active and removed when it stops.
 */
export interface ProviderDirectTool {
  readonly name: string
  readonly description: string
  readonly parameters: unknown
  readonly output?: unknown
  readonly isConcurrencySafe?: () => boolean
  execute(args: unknown, exec: unknown): Promise<unknown> | unknown
}

export interface ProviderDirectToolsContext {
  readonly ctx: unknown
  readonly manifest: ProviderManifest
  readonly scope: ProviderScope
  readonly sessionId?: string
  readonly projectRoot?: string
}

export type ProviderDirectTools =
  | readonly ProviderDirectTool[]
  | ((context: ProviderDirectToolsContext) => readonly ProviderDirectTool[])

export interface ProviderPack {
  readonly manifest: ProviderManifest
  /**
   * Host tools contributed by this pack. Only global providers may declare
   * them: a global provider starts once, so each tool is registered once.
   */
  readonly directTools?: ProviderDirectTools
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isObject(value) && Object.values(value).every((entry) => typeof entry === 'string')
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/** Scope and transport compatibility: hosted MCP is global-only. */
export function providerScopeSupportsTransport(scope: ProviderScope, transport: McpTransport): boolean {
  if (scope === 'skills') return false
  if (transport === 'streamable-http') return scope === 'global'
  return scope === 'global' || scope === 'project' || scope === 'session'
}

export function validateProviderManifest(input: unknown): ValidationResult {
  const errors: ContractIssue[] = []
  const warnings: string[] = []
  const bad = (path: string, message: string): void => {
    errors.push({ path, code: 'provider/invalid', message })
  }
  if (!isObject(input)) {
    return { ok: false, errors: [{ path: '', code: 'provider/invalid', message: 'provider manifest must be an object' }], warnings }
  }
  const x = input
  if (typeof x['id'] !== 'string' || !ID_PATTERN.test(x['id'])) bad('id', `id must be kebab-case (${String(ID_PATTERN)})`)
  if (typeof x['title'] !== 'string' || x['title'].trim() === '') bad('title', 'title must be a non-empty string')
  if (x['description'] !== undefined && typeof x['description'] !== 'string') bad('description', 'description must be a string when present')
  if (x['version'] !== undefined && (typeof x['version'] !== 'string' || x['version'].trim() === '')) bad('version', 'version must be a non-empty string when present')
  const scope = x['scope']
  if (typeof scope !== 'string' || !(PROVIDER_SCOPES as readonly string[]).includes(scope)) {
    bad('scope', `scope must be one of ${PROVIDER_SCOPES.join('|')}`)
  }
  const manifestScope = typeof scope === 'string' && (PROVIDER_SCOPES as readonly string[]).includes(scope) ? (scope as ProviderScope) : null

  const mcp = x['mcp']
  let hasUsableMcp = false
  if (mcp !== undefined) {
    if (!isObject(mcp)) {
      bad('mcp', 'mcp must be an object when present')
    } else {
      const transport = mcp['transport']
      const transportOk = typeof transport === 'string' && (MCP_TRANSPORTS as readonly string[]).includes(transport)
      if (!transportOk) bad('mcp.transport', `transport must be one of ${MCP_TRANSPORTS.join('|')}`)
      if (manifestScope === 'skills') bad('mcp', 'a skills-only provider must not declare mcp')
      if (transportOk && manifestScope !== null && !providerScopeSupportsTransport(manifestScope, transport as McpTransport)) {
        bad('mcp.transport', `${String(transport)} is not supported by scope ${manifestScope} (hosted MCP is global-only; project/session use stdio)`)
      }
      if (transport === 'stdio') {
        if (typeof mcp['command'] !== 'string' || mcp['command'].trim() === '') bad('mcp.command', 'stdio transport needs a non-empty command')
        if (mcp['url'] !== undefined) bad('mcp.url', 'stdio transport must not declare url')
        else if (typeof mcp['command'] === 'string' && mcp['command'].trim() !== '') hasUsableMcp = true
      } else if (transport === 'streamable-http') {
        if (typeof mcp['url'] !== 'string' || !/^https?:\/\//.test(mcp['url'])) bad('mcp.url', 'streamable-http transport needs an http(s) url')
        if (mcp['command'] !== undefined) bad('mcp.command', 'streamable-http transport must not declare command')
        else if (typeof mcp['url'] === 'string' && /^https?:\/\//.test(mcp['url'])) hasUsableMcp = true
      }
      if (mcp['args'] !== undefined && (!Array.isArray(mcp['args']) || mcp['args'].some((arg) => typeof arg !== 'string'))) bad('mcp.args', 'args must be an array of strings when present')
      if (mcp['env'] !== undefined && !isStringRecord(mcp['env'])) bad('mcp.env', 'env must be a string record when present')
      if (mcp['headers'] !== undefined && !isStringRecord(mcp['headers'])) bad('mcp.headers', 'headers must be a string record when present')
      if (mcp['toolLoading'] !== undefined && (typeof mcp['toolLoading'] !== 'string' || !(TOOL_LOADING_MODES as readonly string[]).includes(mcp['toolLoading']))) {
        bad('mcp.toolLoading', `toolLoading must be one of ${TOOL_LOADING_MODES.join('|')}`)
      }
      if (mcp['cwd'] !== undefined) {
        if (transport !== 'stdio') bad('mcp.cwd', 'cwd is only supported for stdio transport')
        else if (typeof mcp['cwd'] !== 'string' || mcp['cwd'].trim() === '') bad('mcp.cwd', 'cwd must be a non-empty string when present')
      }
      for (const key of ['toolCallTimeoutMs', 'startupTimeoutMs', 'closeTimeoutMs'] as const) {
        if (mcp[key] !== undefined && !isPositiveNumber(mcp[key])) bad(`mcp.${key}`, `${key} must be a positive number when present`)
      }
      if (mcp['expandTemplates'] !== undefined && typeof mcp['expandTemplates'] !== 'boolean') bad('mcp.expandTemplates', 'expandTemplates must be a boolean when present')
      if (mcp['failOnStartupError'] !== undefined && typeof mcp['failOnStartupError'] !== 'boolean') bad('mcp.failOnStartupError', 'failOnStartupError must be a boolean when present')
      if (mcp['maxInstructionBytes'] !== undefined && !isPositiveInteger(mcp['maxInstructionBytes'])) bad('mcp.maxInstructionBytes', 'maxInstructionBytes must be a positive integer when present')
      if (mcp['catalogDescriptionMaxLength'] !== undefined && !(isPositiveInteger(mcp['catalogDescriptionMaxLength']) && mcp['catalogDescriptionMaxLength'] >= 4)) {
        bad('mcp.catalogDescriptionMaxLength', 'catalogDescriptionMaxLength must be an integer >= 4 when present')
      }
      if (mcp['reconnect'] !== undefined) {
        if (!isObject(mcp['reconnect'])) {
          bad('mcp.reconnect', 'reconnect must be an object when present')
        } else {
          const reconnect = mcp['reconnect']
          if (reconnect['enabled'] !== undefined && typeof reconnect['enabled'] !== 'boolean') bad('mcp.reconnect.enabled', 'enabled must be a boolean when present')
          for (const key of ['initialDelayMs', 'maxDelayMs'] as const) {
            if (reconnect[key] !== undefined && !isPositiveNumber(reconnect[key])) bad(`mcp.reconnect.${key}`, `${key} must be a positive number when present`)
          }
          if (reconnect['maxAttempts'] !== undefined && !isPositiveInteger(reconnect['maxAttempts'])) bad('mcp.reconnect.maxAttempts', 'maxAttempts must be a positive integer when present')
        }
      }
      if (mcp['toolLoading'] === 'eager') warnings.push('toolLoading=eager keeps every tool loaded; on-demand is preferred for large tool sets')
    }
  }

  const skills = x['skills']
  let skillCount = 0
  if (skills !== undefined) {
    if (!Array.isArray(skills) || skills.some((skill) => typeof skill !== 'string' || skill.trim() === '')) bad('skills', 'skills must be an array of non-empty strings when present')
    else skillCount = skills.length
  }
  if (x['skillPrefix'] !== undefined && (typeof x['skillPrefix'] !== 'string' || x['skillPrefix'].trim() === '' || /\s/.test(x['skillPrefix']))) {
    bad('skillPrefix', 'skillPrefix must be a non-empty string without whitespace when present')
  }
  if (x['skillNote'] !== undefined && typeof x['skillNote'] !== 'string') {
    bad('skillNote', 'skillNote must be a string when present')
  }
  if (manifestScope === 'skills') {
    if (skillCount === 0) bad('skills', 'scope=skills needs at least one skill')
    if (mcp !== undefined) bad('mcp', 'a skills-only provider must not declare mcp')
  } else if (manifestScope !== null && !hasUsableMcp && skillCount === 0) {
    warnings.push('provider declares neither a usable mcp nor skills; it contributes nothing')
  }

  for (const key of ['requires', 'permissions'] as const) {
    const list = x[key]
    if (list !== undefined && (!Array.isArray(list) || list.some((entry) => typeof entry !== 'string' || entry.trim() === ''))) bad(key, `${key} must be an array of non-empty strings when present`)
  }
  return { ok: errors.length === 0, errors, warnings }
}

/** Validate, freeze, and return the manifest. Throws ContractError with the first problem. */
export function defineProviderManifest(input: ProviderManifest): ProviderManifest {
  const check = validateProviderManifest(input)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(first?.code ?? 'provider/invalid', `provider manifest invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
  }
  const mcp = input.mcp
  if (mcp !== undefined) {
    if (mcp.args !== undefined) Object.freeze(mcp.args)
    if (mcp.env !== undefined) Object.freeze(mcp.env)
    if (mcp.headers !== undefined) Object.freeze(mcp.headers)
    if (mcp.reconnect !== undefined) Object.freeze(mcp.reconnect)
    Object.freeze(mcp)
  }
  if (input.skills !== undefined) Object.freeze(input.skills)
  if (input.requires !== undefined) Object.freeze(input.requires)
  if (input.permissions !== undefined) Object.freeze(input.permissions)
  return Object.freeze({ ...input })
}

export function validateProviderPack(input: unknown): ValidationResult {
  if (!isObject(input)) return { ok: false, errors: [{ path: '', code: 'provider/invalid', message: 'provider pack must be an object' }] }
  if (!isObject(input['manifest'])) return { ok: false, errors: [{ path: 'manifest', code: 'provider/invalid', message: 'provider pack needs a manifest object' }] }
  const check = validateProviderManifest(input['manifest'])
  const errors = check.errors.map((issue) => ({ ...issue, path: issue.path === '' ? 'manifest' : `manifest.${issue.path}` }))
  const manifest = input['manifest']
  const directTools = input['directTools']
  const hasDirectTools = directTools !== undefined
  if (hasDirectTools) {
    const scope = manifest['scope']
    if (scope !== 'global') {
      errors.push({ path: 'directTools', code: 'provider/invalid', message: 'directTools requires manifest.scope "global"' })
    }
    if (typeof directTools !== 'function') {
      if (!Array.isArray(directTools)) {
        errors.push({ path: 'directTools', code: 'provider/invalid', message: 'directTools must be an array or a factory function' })
      } else {
        if (directTools.length === 0) {
          errors.push({ path: 'directTools', code: 'provider/invalid', message: 'directTools must contain at least one tool' })
        }
        const names = new Set<string>()
        directTools.forEach((tool, index) => {
          const path = `directTools[${index}]`
          if (!isObject(tool)) {
            errors.push({ path, code: 'provider/invalid', message: 'direct tool must be an object' })
            return
          }
          if (typeof tool['name'] !== 'string' || tool['name'].trim() === '') {
            errors.push({ path: `${path}.name`, code: 'provider/invalid', message: 'direct tool name must be a non-empty string' })
          } else if (names.has(tool['name'])) {
            errors.push({ path: `${path}.name`, code: 'provider/invalid', message: `duplicate direct tool name "${tool['name']}"` })
          } else {
            names.add(tool['name'])
          }
          if (typeof tool['description'] !== 'string' || tool['description'].trim() === '') {
            errors.push({ path: `${path}.description`, code: 'provider/invalid', message: 'direct tool description must be a non-empty string' })
          }
          if (!isObject(tool['parameters'])) {
            errors.push({ path: `${path}.parameters`, code: 'provider/invalid', message: 'direct tool parameters must be a JSON schema object' })
          }
          if (typeof tool['execute'] !== 'function') {
            errors.push({ path: `${path}.execute`, code: 'provider/invalid', message: 'direct tool execute must be a function' })
          }
          if (tool['isConcurrencySafe'] !== undefined && typeof tool['isConcurrencySafe'] !== 'function') {
            errors.push({ path: `${path}.isConcurrencySafe`, code: 'provider/invalid', message: 'direct tool isConcurrencySafe must be a function when present' })
          }
        })
      }
    }
  }
  const warnings = (check.warnings ?? []).filter((warning) =>
    !(hasDirectTools && warning.includes('neither a usable mcp nor skills')),
  )
  return {
    ok: errors.length === 0,
    errors,
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** Authoring helper: define and freeze a pack around a manifest. */
export function defineProviderPack(pack: ProviderPack): ProviderPack {
  const check = validateProviderPack(pack)
  if (!check.ok) {
    const first = check.errors[0]
    throw new ContractError(first?.code ?? 'provider/invalid', `provider pack invalid: ${first?.path ?? '<root>'} — ${first?.message ?? 'invalid'}`, first?.path ?? '')
  }
  const manifest = defineProviderManifest(pack.manifest)
  if (pack.directTools === undefined) return Object.freeze({ manifest })
  const directTools = typeof pack.directTools === 'function'
    ? pack.directTools
    : Object.freeze([...pack.directTools])
  return Object.freeze({ manifest, directTools })
}
