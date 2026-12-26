/**
 * @morning-start/dsh-context-suite — the one install entry of the suite.
 *
 * It mounts the internal rows through cordis.patch.yml and provides the
 * `contextSuite` service: unified status over the rows and detection of
 * plugins that own the same writers. It carries no compression or memory
 * algorithm itself.
 */
import {
  detectCompetingPlugins,
  getService,
  provideService,
  CONTEXT_CORE_SERVICE,
  type CompetingPluginHit,
  type ContextCore,
  type DshPluginContext,
  type WriterClaim,
} from '@morning-start/dsh-context-core'
import { CONTEXT_COMPRESSION_SERVICE } from '@morning-start/dsh-context-compression'
import { CONTEXT_MEMORY_SERVICE } from '@morning-start/dsh-context-memory'
import { CONTEXT_PROVIDER_SERVICE } from '@morning-start/dsh-context-provider'
import { CONTEXT_TOOL_OUTPUT_SERVICE } from '@morning-start/dsh-context-tool-output'

export const name = 'dsh-context-suite'
export const inject: readonly string[] = ['contextCore']

export const CONTEXT_SUITE_SERVICE = 'contextSuite'
export const SUITE_VERSION = '0.1.0'
export const SUITE_API_PATH = '/context-suite/api'

interface ServiceProbe {
  readonly id: string
  readonly serviceName: string
  readonly required: boolean
}

const SERVICE_PROBES: readonly ServiceProbe[] = Object.freeze([
  { id: 'core', serviceName: CONTEXT_CORE_SERVICE, required: true },
  { id: 'compression', serviceName: CONTEXT_COMPRESSION_SERVICE, required: false },
  { id: 'memory', serviceName: CONTEXT_MEMORY_SERVICE, required: false },
  { id: 'provider', serviceName: CONTEXT_PROVIDER_SERVICE, required: false },
  { id: 'tool-output', serviceName: CONTEXT_TOOL_OUTPUT_SERVICE, required: false },
])

export interface SuiteServiceState {
  readonly id: string
  readonly service: string
  readonly required: boolean
  readonly present: boolean
  readonly version: string | null
}

export interface SuiteStatus {
  readonly version: string
  readonly ok: boolean
  readonly services: readonly SuiteServiceState[]
  readonly missing: readonly string[]
  readonly writers: readonly WriterClaim[]
  readonly conflicts: readonly CompetingPluginHit[]
}

export interface ContextSuiteService {
  readonly version: string
  services(): readonly SuiteServiceState[]
  conflicts(activePluginIds: readonly string[]): readonly CompetingPluginHit[]
  status(activePluginIds?: readonly string[]): SuiteStatus
}

interface LoaderEntryLike {
  readonly options?: {
    readonly id?: unknown
    readonly name?: unknown
    readonly disabled?: unknown
    readonly config?: unknown
  }
  readonly fiber?: unknown
  readonly parent?: { readonly tree?: LoaderLike }
}

interface LoaderLike {
  entries?(): Iterable<LoaderEntryLike>
}

interface ConfigEditorLike {
  editRow?(entry: unknown, change: (current: ConfigObject, inherited: ConfigObject) => ConfigObject): Promise<unknown> | unknown
}

interface PluginInfoLike {
  readonly entryId?: unknown
  readonly moduleName?: unknown
  readonly enabled?: unknown
  readonly readOnlyReason?: unknown
}

interface PluginManagerLike {
  listPlugins?(): Promise<readonly PluginInfoLike[]> | readonly PluginInfoLike[]
  setPluginEnabled?(id: string, enabled: boolean): Promise<unknown> | unknown
}

/**
 * Active plugin specifiers from the host Loader. A row counts when it has a
 * live fiber and is not disabled; group rows without a name are ignored. The
 * loader is optional so status still works in tests and non-web hosts.
 */
export function readActivePluginIds(ctx: DshPluginContext): readonly string[] {
  const loader = getService<LoaderLike>(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') return []
  const ids = new Set<string>()
  try {
    for (const entry of loader.entries()) {
      if (entry === null || typeof entry !== 'object') continue
      const options = entry.options
      if (options === undefined || options === null || typeof options !== 'object') continue
      if (options.disabled === true) continue
      if (entry.fiber === undefined || entry.fiber === null) continue
      if (typeof options.name === 'string' && options.name.trim() !== '') ids.add(options.name)
    }
  } catch {
    /* a loader that is tearing down must not break the status endpoint */
  }
  return [...ids]
}

type ConfigObject = Record<string, unknown>

interface SuiteSettingPatch {
  readonly rowId: string
  readonly rowName: string
  readonly apply: (config: ConfigObject, value: boolean) => void
}

function isPlainObject(value: unknown): value is ConfigObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue)
  if (isPlainObject(value)) {
    const out: ConfigObject = {}
    for (const [key, nested] of Object.entries(value)) out[key] = cloneValue(nested)
    return out
  }
  return value
}

function configObject(value: unknown): ConfigObject {
  const clone = cloneValue(value)
  return isPlainObject(clone) ? clone : {}
}

function section(config: ConfigObject, key: string): ConfigObject {
  const existing = config[key]
  const next = isPlainObject(existing) ? { ...existing } : {}
  config[key] = next
  return next
}

/**
 * Whitelisted live switches. Each one writes the same shape the corresponding
 * row already reads, then asks the host Loader to persist + reload that row.
 * No arbitrary file paths or keys are accepted.
 */
const SETTING_PATCHES: Readonly<Record<string, SuiteSettingPatch>> = Object.freeze({
  'compression.auto': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-compression',
    apply: (config, value) => {
      section(config, 'policy')['enabled'] = value
    },
  },
  'memory.recall': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-memory',
    apply: (config, value) => {
      section(config, 'recall')['enabled'] = value
    },
  },
  'memory.extract': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-memory',
    apply: (config, value) => {
      config['extractOnTurnEnd'] = value
    },
  },
  'toolOutput.hook': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-tool-output',
    apply: (config, value) => {
      section(config, 'hook')['enabled'] = value
    },
  },
})

function findRowEntry(loader: LoaderLike, rowId: string, rowName: string): LoaderEntryLike | undefined {
  if (typeof loader.entries !== 'function') return undefined
  for (const entry of loader.entries()) {
    const options = entry.options
    if (options === undefined || options === null || typeof options !== 'object') continue
    if (options.id === rowId || options.name === rowName) return entry
  }
  return undefined
}

function loaderUnavailable(res: HttpResponseLike): void {
  sendJson(res, 503, { ok: false, error: { code: 'suite/loader-unavailable', message: 'host loader is unavailable' } })
}

async function handleWriteRequest(
  res: HttpResponseLike,
  url: URL,
  subpath: string,
  service: ContextSuiteService,
  ctx: DshPluginContext,
): Promise<void> {
  const loader = getService<LoaderLike>(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') {
    loaderUnavailable(res)
    return
  }
  if (subpath === '/settings') {
    const setting = url.searchParams.get('setting') ?? ''
    const patch = SETTING_PATCHES[setting]
    if (patch === undefined) {
      sendJson(res, 400, { ok: false, error: { code: 'suite/unknown-setting', message: `unknown setting: ${setting}` } })
      return
    }
    const rawValue = url.searchParams.get('value')
    if (rawValue !== 'true' && rawValue !== 'false') {
      sendJson(res, 400, { ok: false, error: { code: 'suite/invalid-value', message: 'value must be true or false' } })
      return
    }
    const value = rawValue === 'true'
    const entry = findRowEntry(loader, patch.rowId, patch.rowName)
    if (entry === undefined || entry.options === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'suite/row-not-found', message: `row not found: ${patch.rowId}` } })
      return
    }
    const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
    if (editor === undefined || typeof editor.editRow !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'suite/config-editor-unavailable', message: 'host config editor is unavailable' } })
      return
    }
    await editor.editRow(entry, (current) => {
      const merged = configObject(current)
      patch.apply(merged, value)
      return merged
    })
    sendJson(res, 200, { ok: true, setting, value, rowId: patch.rowId })
    return
  }

  if (subpath === '/conflicts/disable') {
    const plugin = url.searchParams.get('plugin') ?? ''
    if (plugin === '') {
      sendJson(res, 400, { ok: false, error: { code: 'suite/missing-plugin', message: 'plugin is required' } })
      return
    }
    const active = readActivePluginIds(ctx)
    const hit = service.status(active).conflicts.find((entry) => entry.active === plugin)
    if (hit === undefined) {
      sendJson(res, 409, { ok: false, error: { code: 'suite/not-a-conflict', message: `${plugin} is not an active conflicting plugin` } })
      return
    }
    const manager = getService<PluginManagerLike>(ctx, 'pluginManager')
    if (manager === undefined || typeof manager.listPlugins !== 'function' || typeof manager.setPluginEnabled !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'suite/plugin-manager-unavailable', message: 'host plugin manager is unavailable' } })
      return
    }
    const plugins = await manager.listPlugins()
    const info = plugins.find((item) => item.moduleName === plugin && item.enabled === true && item.readOnlyReason === undefined)
    if (info === undefined || typeof info.entryId !== 'string') {
      sendJson(res, 409, { ok: false, error: { code: 'suite/plugin-row-not-found', message: `${plugin} has no writable enabled plugin row` } })
      return
    }
    const result = await manager.setPluginEnabled(info.entryId, false)
    const application = isPlainObject(result) && typeof result['application'] === 'string' ? result['application'] : 'applied'
    if (application === 'failed' || application === 'overridden') {
      sendJson(res, 409, { ok: false, error: { code: 'suite/disable-not-applied', message: `${plugin} could not be disabled (${application})` } })
      return
    }
    sendJson(res, 200, { ok: true, plugin, application })
    return
  }

  sendJson(res, 404, { ok: false, error: { code: 'suite/not-found', message: 'unknown API path' } })
}

export function createContextSuiteService(getContext: () => DshPluginContext): ContextSuiteService {
  const readServices = (): readonly SuiteServiceState[] =>
    SERVICE_PROBES.map((probe) => {
      const service = getService<{ version?: unknown }>(getContext(), probe.serviceName)
      return {
        id: probe.id,
        service: probe.serviceName,
        required: probe.required,
        present: service !== undefined,
        version: service !== undefined && typeof service.version === 'string' ? service.version : null,
      }
    })

  const service: ContextSuiteService = {
    version: SUITE_VERSION,
    services: readServices,
    conflicts: (activePluginIds) => detectCompetingPlugins(activePluginIds),
    status(activePluginIds = []) {
      const services = readServices()
      const missing = services.filter((entry) => entry.required && !entry.present).map((entry) => entry.service)
      const core = getService<ContextCore>(getContext(), CONTEXT_CORE_SERVICE)
      return {
        version: SUITE_VERSION,
        ok: missing.length === 0,
        services,
        missing,
        writers: core?.writers.snapshot() ?? [],
        conflicts: detectCompetingPlugins(activePluginIds),
      }
    },
  }
  return service
}

export function apply(ctx: DshPluginContext): void {
  const service = createContextSuiteService(() => ctx)
  provideService(ctx, CONTEXT_SUITE_SERVICE, service)
  registerStatusRoute(ctx, service)
}

interface HttpRequestLike {
  readonly method?: string
  readonly url?: string
  readonly headers?: Readonly<Record<string, unknown>>
}

interface HttpResponseLike {
  statusCode?: number
  setHeader?(name: string, value: string): unknown
  end?(body?: string): unknown
}

interface WebServerLike {
  register?(route: unknown): unknown
}

function sendJson(res: HttpResponseLike, status: number, body: unknown): void {
  try {
    res.statusCode = status
    res.setHeader?.('content-type', 'application/json; charset=utf-8')
    res.setHeader?.('cache-control', 'no-store')
    res.end?.(JSON.stringify(body))
  } catch {
    /* the response may already be closed */
  }
}

/** Optional per-service detail. A missing row contributes null, never an error. */
function collectDetails(ctx: DshPluginContext): Record<string, unknown> {
  const core = getService<ContextCore>(ctx, CONTEXT_CORE_SERVICE)
  const readStatus = (name: string): unknown => {
    const target = getService<{ status?: () => unknown }>(ctx, name)
    try {
      return target !== undefined && typeof target.status === 'function' ? target.status() : null
    } catch {
      return null
    }
  }
  return {
    phases: core !== undefined ? core.listPhases().map((phase) => ({ id: phase.id, order: phase.order })) : [],
    compression: readStatus(CONTEXT_COMPRESSION_SERVICE),
    memory: readStatus(CONTEXT_MEMORY_SERVICE),
    provider: readStatus(CONTEXT_PROVIDER_SERVICE),
    toolOutput: readStatus(CONTEXT_TOOL_OUTPUT_SERVICE),
  }
}

/**
 * GET  /context-suite/api                      read-only status
 * POST /context-suite/api/settings            whitelisted row config switch
 * POST /context-suite/api/conflicts/disable   disable one active competing plugin
 */
export function createSuiteStatusHandler(service: ContextSuiteService, ctx: DshPluginContext) {
  return (req: HttpRequestLike, res: HttpResponseLike): void | Promise<void> => {
    const method = String(req.method ?? 'GET').toUpperCase()
    const rawUrl = typeof req.url === 'string' ? req.url : SUITE_API_PATH
    let url: URL
    try {
      url = new URL(rawUrl, 'http://localhost')
    } catch {
      sendJson(res, 400, { ok: false, error: { code: 'suite/invalid-url', message: 'invalid request URL' } })
      return
    }
    const pathname = url.pathname
    const subpath = pathname === SUITE_API_PATH ? '' : pathname.startsWith(`${SUITE_API_PATH}/`) ? pathname.slice(SUITE_API_PATH.length) : undefined
    if (subpath === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'suite/not-found', message: 'unknown API path' } })
      return
    }

    if (method === 'POST' && (subpath === '/settings' || subpath === '/conflicts/disable')) {
      return handleWriteRequest(res, url, subpath, service, ctx).catch((error) => {
        sendJson(res, 500, { ok: false, error: { code: 'suite/write-failed', message: error instanceof Error ? error.message : String(error) } })
      })
    }

    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: { code: 'suite/method-not-allowed', message: 'GET only' } })
      return
    }
    if (subpath !== '' && subpath !== '/') {
      sendJson(res, 404, { ok: false, error: { code: 'suite/not-found', message: 'unknown API path' } })
      return
    }
    try {
      const activePlugins = readActivePluginIds(ctx)
      const status = service.status(activePlugins)
      sendJson(res, 200, { ...status, activePlugins, details: collectDetails(ctx) })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: { code: 'suite/internal', message: error instanceof Error ? error.message : String(error) } })
    }
  }
}

function registerStatusRoute(ctx: DshPluginContext, service: ContextSuiteService): void {
  const mount = (webCtx: DshPluginContext): void => {
    const webServer = getService<WebServerLike>(webCtx, 'webServer') ?? getService<WebServerLike>(ctx, 'webServer')
    if (webServer === undefined || typeof webServer.register !== 'function') return
    const register = (): void => {
      if (typeof webServer.register !== 'function') return
      webServer.register({
        kind: 'prefix',
        path: SUITE_API_PATH,
        auth: 'required',
        handler: createSuiteStatusHandler(service, ctx),
      })
    }
    try {
      if (typeof webCtx.effect === 'function') webCtx.effect(register, 'context-suite: api route')
      else register()
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-suite] could not register ${SUITE_API_PATH}: ${error instanceof Error ? error.message : String(error)}`)
      } catch {
        /* ignore */
      }
    }
  }
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webServer'], (webCtx) => mount(webCtx))
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-suite] could not wait for webServer: ${error instanceof Error ? error.message : String(error)}`)
      } catch {
        /* ignore */
      }
    }
  } else {
    mount(ctx)
  }
}
