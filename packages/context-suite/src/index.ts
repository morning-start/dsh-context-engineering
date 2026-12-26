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
}
