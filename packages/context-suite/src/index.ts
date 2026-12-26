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
  readonly options?: { readonly name?: unknown; readonly disabled?: unknown }
  readonly fiber?: unknown
}

interface LoaderLike {
  entries?(): Iterable<LoaderEntryLike>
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

/** The read-only status endpoint: GET /context-suite/api. Everything else is 405. */
export function createSuiteStatusHandler(service: ContextSuiteService, ctx: DshPluginContext) {
  return (req: HttpRequestLike, res: HttpResponseLike): void => {
    const method = String(req.method ?? 'GET').toUpperCase()
    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: { code: 'suite/method-not-allowed', message: 'GET only' } })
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
