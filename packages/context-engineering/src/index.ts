/**
 * @morning-start/dsh-context-engineering — the one install entry of the bundle.
 *
 * It mounts the internal rows through cordis.patch.yml and provides the
 * `contextEngineering` service: unified status over the rows and detection of
 * plugins that own the same writers. It carries no compression or memory
 * algorithm itself.
 */
import {
  detectCompetingPlugins,
  normalizeContextModeImplementation,
  CONTEXT_CORE_SERVICE,
  type CompetingPluginHit,
  type ContextCore,
  type WriterClaim,
} from '@morning-start/dsh-context-core'
import {
  BUILTIN_PROVIDER_IDS,
  BUILTIN_PROVIDER_PACKS,
  contextModeImplementationOptions,
  contextModeProviderPack,
  getService,
  modelRoleConfigError,
  normalizeModelRoleConfig,
  provideService,
  type DshPluginContext,
} from '@morning-start/dsh-context-dsh-adapter'
import {
  CONTEXT_COMPRESSION_SERVICE,
  readCompressionPolicy,
  validateCompressionPolicyInput,
} from '@morning-start/dsh-context-compression'
import { CONTEXT_MEMORY_SERVICE, createMemoryHttpPorts, resolveMemoryAutoPolicy } from '@morning-start/dsh-context-memory'
import {
  CONTEXT_PROVIDER_SERVICE,
  normalizeDirectOverride,
  probeDirectRuntime,
  type ProviderPack,
} from '@morning-start/dsh-context-provider'
import { CONTEXT_TOOL_OUTPUT_SERVICE } from '@morning-start/dsh-context-tool-output'

export const name = 'dsh-context-engineering'
export const inject: readonly string[] = ['contextCore']

export const CONTEXT_ENGINEERING_SERVICE = 'contextEngineering'
export const ENGINEERING_VERSION = '0.1.0'
export const ENGINEERING_API_PATH = '/context-engineering/api'
export const ENGINEERING_DETAIL_PATH = '/context-engineering/detail'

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

export interface EngineeringServiceState {
  readonly id: string
  readonly service: string
  readonly required: boolean
  readonly present: boolean
  readonly version: string | null
}

export interface EngineeringStatus {
  readonly version: string
  readonly ok: boolean
  readonly services: readonly EngineeringServiceState[]
  readonly missing: readonly string[]
  readonly writers: readonly WriterClaim[]
  readonly conflicts: readonly CompetingPluginHit[]
}

export interface ContextEngineeringService {
  readonly version: string
  services(): readonly EngineeringServiceState[]
  conflicts(activePluginIds: readonly string[]): readonly CompetingPluginHit[]
  status(activePluginIds?: readonly string[]): EngineeringStatus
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

interface EngineeringSettingPatch {
  readonly rowId: string
  readonly rowName: string
  readonly normalize?: (config: ConfigObject) => void
  readonly validate?: (config: ConfigObject) => string | undefined
  readonly apply: (config: ConfigObject, value: boolean) => void
}

interface EngineeringConfigPatch {
  readonly rowId: string
  readonly rowName: string
  readonly min: number
  readonly max: number
  readonly integer?: boolean
  readonly normalize?: (config: ConfigObject) => void
  readonly validate?: (config: ConfigObject) => string | undefined
  readonly apply: (config: ConfigObject, value: number) => void
}

interface EngineeringStringPatch {
  readonly rowId: string
  readonly rowName: string
  readonly normalize?: (config: ConfigObject) => void
  readonly validate?: (config: ConfigObject) => string | undefined
  readonly apply: (config: ConfigObject, value: string) => void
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

function normalizeCompressionPolicyConfig(config: ConfigObject): void {
  const policy = isPlainObject(config['policy']) ? { ...config['policy'] } : {}
  config['policy'] = { ...readCompressionPolicy(policy) }
}

function compressionPolicyConfigError(config: ConfigObject): string | undefined {
  const issue = validateCompressionPolicyInput(config['policy'])[0]
  return issue === undefined ? undefined : `${issue.path}: ${issue.message}`
}

function normalizeModelConfig(config: ConfigObject): void {
  config['model'] = { ...normalizeModelRoleConfig(config['model']) }
}

function modelConfigError(config: ConfigObject): string | undefined {
  return modelRoleConfigError(config['model'])
}

function modelNumberPatch(
  rowId: string,
  rowName: string,
  field: 'maxTokens' | 'temperature',
  min: number,
  max: number,
  integer: boolean,
): EngineeringConfigPatch {
  return {
    rowId,
    rowName,
    min,
    max,
    integer,
    normalize: normalizeModelConfig,
    validate: modelConfigError,
    apply: (config, value) => {
      section(config, 'model')[field] = value
    },
  }
}

function modelStringPatch(
  rowId: string,
  rowName: string,
  field: 'mode' | 'provider' | 'model',
): EngineeringStringPatch {
  return {
    rowId,
    rowName,
    normalize: normalizeModelConfig,
    validate: modelConfigError,
    apply: (config, value) => {
      section(config, 'model')[field] = value
    },
  }
}

function normalizeMemoryAutoConfig(config: ConfigObject): void {
  const policy = resolveMemoryAutoPolicy(config['memoryAuto'], config['extractOnTurnEnd'] !== false)
  config['memoryAuto'] = {
    enabled: policy.enabled,
    afterTurns: policy.afterTurns,
    afterSteps: policy.afterSteps,
    afterCompressions: policy.afterCompressions,
    afterMinutes: policy.afterMinutes,
    onSessionEnd: policy.onSessionEnd,
    onAgentCall: policy.onAgentCall,
  }
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

function memoryAutoView(config: ConfigObject): ConfigObject {
  const policy = resolveMemoryAutoPolicy(config['memoryAuto'], config['extractOnTurnEnd'] !== false)
  return {
    enabled: policy.enabled,
    afterTurns: policy.afterTurns,
    afterSteps: policy.afterSteps,
    afterCompressions: policy.afterCompressions,
    afterMinutes: policy.afterMinutes,
    onSessionEnd: policy.onSessionEnd,
    onAgentCall: policy.onAgentCall,
    batchLimit: boundedInteger(config['memoryAutoBatchLimit'], 12, 1, 200),
    batchWindow: boundedInteger(config['memoryAutoBatchMessages'], 40, 1, 200),
  }
}

function memoryAutoEnabledSettingPatch(): EngineeringSettingPatch {
  return {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    normalize: normalizeMemoryAutoConfig,
    apply: (config, value) => {
      config['extractOnTurnEnd'] = value
      section(config, 'memoryAuto')['enabled'] = value
    },
  }
}

function memoryAutoBooleanSettingPatch(field: 'onSessionEnd' | 'onAgentCall'): EngineeringSettingPatch {
  return {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    normalize: normalizeMemoryAutoConfig,
    apply: (config, value) => {
      section(config, 'memoryAuto')[field] = value
    },
  }
}

function memoryAutoThresholdPatch(field: 'afterTurns' | 'afterSteps' | 'afterCompressions' | 'afterMinutes', max: number): EngineeringConfigPatch {
  return {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 0,
    max,
    integer: true,
    normalize: normalizeMemoryAutoConfig,
    apply: (config, value) => {
      section(config, 'memoryAuto')[field] = value
    },
  }
}

function memoryAutoBatchPatch(key: 'memoryAutoBatchLimit' | 'memoryAutoBatchMessages', min: number, max: number): EngineeringConfigPatch {
  return {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min,
    max,
    integer: true,
    apply: (config, value) => {
      config[key] = value
    },
  }
}

function applySettingPatch(current: unknown, patch: EngineeringSettingPatch, value: boolean): ConfigObject {
  const merged = configObject(current)
  patch.normalize?.(merged)
  patch.apply(merged, value)
  return merged
}

function applyNumberPatch(current: unknown, patch: EngineeringConfigPatch, value: number): ConfigObject {
  const merged = configObject(current)
  patch.normalize?.(merged)
  patch.apply(merged, value)
  return merged
}

function applyStringPatch(current: unknown, patch: EngineeringStringPatch, value: string): ConfigObject {
  const merged = configObject(current)
  patch.normalize?.(merged)
  patch.apply(merged, value)
  return merged
}

/**
 * Whitelisted live switches. Each one writes the same shape the corresponding
 * row already reads, then asks the host Loader to persist + reload that row.
 * No arbitrary file paths or keys are accepted.
 */
const SETTING_PATCHES: Readonly<Record<string, EngineeringSettingPatch>> = Object.freeze({
  'compression.auto': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    normalize: normalizeCompressionPolicyConfig,
    apply: (config, value) => {
      section(config, 'policy')['enabled'] = value
    },
  },
  'memory.recall': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'recall')['enabled'] = value
    },
  },
  'memory.extract': {
    ...memoryAutoEnabledSettingPatch(),
  },
  'memoryAuto.enabled': memoryAutoEnabledSettingPatch(),
  'memoryAuto.onSessionEnd': memoryAutoBooleanSettingPatch('onSessionEnd'),
  'memoryAuto.onAgentCall': memoryAutoBooleanSettingPatch('onAgentCall'),
  'toolOutput.hook': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    apply: (config, value) => {
      section(config, 'hook')['enabled'] = value
    },
  },
  'toolOutput.contextStore': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    apply: (config, value) => {
      section(config, 'contextStore')['enabled'] = value
    },
  },
})

/** Whitelisted numeric row settings; values are range-checked before editRow. */
const CONFIG_PATCHES: Readonly<Record<string, EngineeringConfigPatch>> = Object.freeze({
  'compression.triggerRatio': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0.05,
    max: 0.95,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['triggerRatio'] = value
    },
  },
  'compression.targetRatio': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0.05,
    max: 0.95,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['targetRatio'] = value
    },
  },
  'compression.retainRatio': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0.02,
    max: 0.95,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['retainRatio'] = value
    },
  },
  'compression.yieldRatio': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0.05,
    max: 1,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['yieldRatio'] = value
    },
  },
  'compression.cooldownMs': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0,
    max: 86_400_000,
    integer: true,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['cooldownMs'] = value
    },
  },
  'compression.ceilingRatio': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0.05,
    max: 1,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['ceilingRatio'] = value
    },
  },
  'compression.growthFloorTokens': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0,
    max: 10_000_000,
    integer: true,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['growthFloorTokens'] = value
    },
  },
  'compression.growthFloorRatio': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0,
    max: 1,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['growthFloorRatio'] = value
    },
  },
  'compression.minStepsBetween': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    min: 0,
    max: 1000,
    integer: true,
    normalize: normalizeCompressionPolicyConfig,
    validate: compressionPolicyConfigError,
    apply: (config, value) => {
      section(config, 'policy')['minStepsBetween'] = value
    },
  },
  'model.compression.maxTokens': modelNumberPatch(
    'dsh-context-compression',
    '@morning-start/dsh-context-engineering/compression',
    'maxTokens',
    1,
    1_000_000,
    true,
  ),
  'model.compression.temperature': modelNumberPatch(
    'dsh-context-compression',
    '@morning-start/dsh-context-engineering/compression',
    'temperature',
    0,
    2,
    false,
  ),
  'model.memory.maxTokens': modelNumberPatch(
    'dsh-context-memory',
    '@morning-start/dsh-context-engineering/memory',
    'maxTokens',
    1,
    1_000_000,
    true,
  ),
  'model.memory.temperature': modelNumberPatch(
    'dsh-context-memory',
    '@morning-start/dsh-context-engineering/memory',
    'temperature',
    0,
    2,
    false,
  ),
  'memoryAuto.afterTurns': memoryAutoThresholdPatch('afterTurns', 10_000),
  'memoryAuto.afterSteps': memoryAutoThresholdPatch('afterSteps', 1_000_000),
  'memoryAuto.afterCompressions': memoryAutoThresholdPatch('afterCompressions', 100_000),
  'memoryAuto.afterMinutes': memoryAutoThresholdPatch('afterMinutes', 525_600),
  'memoryAuto.batchLimit': memoryAutoBatchPatch('memoryAutoBatchLimit', 1, 200),
  'memoryAuto.batchWindow': memoryAutoBatchPatch('memoryAutoBatchMessages', 1, 200),
  'memory.recallLimit': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 1,
    max: 50,
    integer: true,
    apply: (config, value) => {
      section(config, 'recall')['limit'] = value
    },
  },
  'memory.recallBudgetTokens': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 1,
    max: 100_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'recall')['budgetTokens'] = value
    },
  },
  'memory.recallPriority': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: -10_000,
    max: 10_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'recall')['priority'] = value
    },
  },
  'memory.reconcileUpdateSimilarity': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 0,
    max: 1,
    apply: (config, value) => {
      section(config, 'reconcile')['updateSimilarity'] = value
    },
  },
  'memory.reconcileRelatedSimilarity': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 0,
    max: 1,
    apply: (config, value) => {
      section(config, 'reconcile')['relatedSimilarity'] = value
    },
  },
  'memory.reconcileMaxRelated': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 0,
    max: 20,
    integer: true,
    apply: (config, value) => {
      section(config, 'reconcile')['maxRelated'] = value
    },
  },
  'memory.embeddingTimeoutMs': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 1000,
    max: 600_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'embedding')['timeoutMs'] = value
    },
  },
  'memory.rerankTimeoutMs': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    min: 1000,
    max: 600_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'rerank')['timeoutMs'] = value
    },
  },
  'toolOutput.maxChars': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 1,
    max: 1_000_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'truncate')['maxChars'] = value
    },
  },
  'toolOutput.maxLines': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 1,
    max: 100_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'truncate')['maxLines'] = value
    },
  },
  'toolOutput.contextReplaceTriggerBytes': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 1,
    max: 10_000_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'contextMode')['replaceTriggerBytes'] = value
    },
  },
  'toolOutput.contextErrorPreviewChars': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 0,
    max: 100_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'contextMode')['errorPreviewChars'] = value
    },
  },
  'toolOutput.contextReadDenyBytes': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 1024,
    max: 1_048_576,
    integer: true,
    apply: (config, value) => {
      section(config, 'contextMode')['readDenyBytes'] = value
    },
  },
  'toolOutput.contextStoreMinChars': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 1,
    max: 1_000_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'contextStore')['minChars'] = value
    },
  },
  'toolOutput.contextStorePreviewChars': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 0,
    max: 100_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'contextStore')['previewChars'] = value
    },
  },
  'toolOutput.contextStoreMaxInlineTokens': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    min: 1,
    max: 100_000,
    integer: true,
    apply: (config, value) => {
      section(config, 'contextStore')['maxInlineTokens'] = value
    },
  },
  'provider.idleMs': {
    rowId: 'dsh-context-provider',
    rowName: '@morning-start/dsh-context-engineering/provider',
    min: 0,
    max: 86_400_000,
    integer: true,
    apply: (config, value) => {
      config['idleMs'] = value
    },
  },
})

const STRING_PATCHES: Readonly<Record<string, EngineeringStringPatch>> = Object.freeze({
  'compression.algorithmId': {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    normalize: normalizeCompressionPolicyConfig,
    apply: (config, value) => {
      config['algorithmId'] = value
    },
  },
  'model.compression.mode': modelStringPatch(
    'dsh-context-compression',
    '@morning-start/dsh-context-engineering/compression',
    'mode',
  ),
  'model.compression.provider': modelStringPatch(
    'dsh-context-compression',
    '@morning-start/dsh-context-engineering/compression',
    'provider',
  ),
  'model.compression.model': modelStringPatch(
    'dsh-context-compression',
    '@morning-start/dsh-context-engineering/compression',
    'model',
  ),
  'model.memory.mode': modelStringPatch(
    'dsh-context-memory',
    '@morning-start/dsh-context-engineering/memory',
    'mode',
  ),
  'model.memory.provider': modelStringPatch(
    'dsh-context-memory',
    '@morning-start/dsh-context-engineering/memory',
    'provider',
  ),
  'model.memory.model': modelStringPatch(
    'dsh-context-memory',
    '@morning-start/dsh-context-engineering/memory',
    'model',
  ),
  'memory.scopeKey': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      config['scopeKey'] = value
    },
  },
  'memory.recallerId': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      config['recallerId'] = value
    },
  },
  'memory.extractorId': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      config['extractorId'] = value
    },
  },
  'memory.embeddingUrl': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'embedding')['url'] = value
    },
  },
  'memory.embeddingModel': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'embedding')['model'] = value
    },
  },
  'memory.embeddingApiKeyEnv': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'embedding')['apiKeyEnv'] = value
    },
  },
  'memory.rerankUrl': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'rerank')['url'] = value
    },
  },
  'memory.rerankModel': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'rerank')['model'] = value
    },
  },
  'memory.rerankApiKeyEnv': {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    apply: (config, value) => {
      section(config, 'rerank')['apiKeyEnv'] = value
    },
  },
  'toolOutput.truncateMode': {
    rowId: 'dsh-context-tool-output',
    rowName: '@morning-start/dsh-context-engineering/tool-output',
    apply: (config, value) => {
      section(config, 'truncate')['mode'] = value
    },
  },
  'core.strategyPackages': {
    rowId: 'dsh-context-core',
    rowName: '@morning-start/dsh-context-engineering/core',
    apply: (config, value) => {
      config['strategyPackages'] = value
        .split(/[\n,]/)
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '')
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
  sendJson(res, 503, { ok: false, error: { code: 'engineering/loader-unavailable', message: 'host loader is unavailable' } })
}

type AlgorithmSettingKind = 'compression' | 'recaller' | 'extractor' | 'strategy'

interface AlgorithmSettingTarget {
  readonly rowId: string
  readonly rowName: string
  readonly configKey: 'algorithmSettingsById' | 'recallerSettingsById' | 'extractorSettingsById' | 'strategySettingsById'
}

const ALGORITHM_SETTING_TARGETS: Readonly<Record<AlgorithmSettingKind, AlgorithmSettingTarget>> = Object.freeze({
  compression: {
    rowId: 'dsh-context-compression',
    rowName: '@morning-start/dsh-context-engineering/compression',
    configKey: 'algorithmSettingsById',
  },
  recaller: {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    configKey: 'recallerSettingsById',
  },
  extractor: {
    rowId: 'dsh-context-memory',
    rowName: '@morning-start/dsh-context-engineering/memory',
    configKey: 'extractorSettingsById',
  },
  strategy: {
    rowId: 'dsh-context-core',
    rowName: '@morning-start/dsh-context-engineering/core',
    configKey: 'strategySettingsById',
  },
})

function algorithmDescriptorOf(details: Record<string, unknown>, kind: AlgorithmSettingKind, id: string): Record<string, unknown> | undefined {
  if (kind === 'strategy') {
    const strategies = details['strategies']
    return Array.isArray(strategies) ? strategies.map(recordOf).find((entry) => entry['id'] === id) : undefined
  }
  const compression = recordOf(details['compression'])
  const memory = recordOf(details['memory'])
  const memoryAlgorithms = recordOf(memory['algorithms'])
  const list = kind === 'compression'
    ? compression['algorithms']
    : kind === 'recaller' ? memoryAlgorithms['recallers'] : memoryAlgorithms['extractors']
  if (!Array.isArray(list)) return undefined
  const found = list.map(recordOf).find((entry) => entry['id'] === id)
  return found
}

function algorithmFieldSchemaOf(descriptor: Record<string, unknown>, field: string): Record<string, unknown> | undefined {
  const settings = recordOf(descriptor['settings'])
  const fields = recordOf(settings['fields'])
  if (!Object.prototype.hasOwnProperty.call(fields, field)) return undefined
  return recordOf(fields[field])
}

function parseAlgorithmSettingValue(field: Record<string, unknown>, raw: string): { ok: true; value: string | number | boolean } | { ok: false; message: string } {
  const type = field['type']
  if (type === 'number') {
    if (raw.trim() === '') return { ok: false, message: 'value must be a finite number' }
    const value = Number(raw)
    if (!Number.isFinite(value)) return { ok: false, message: 'value must be a finite number' }
    const min = typeof field['min'] === 'number' ? field['min'] : undefined
    const max = typeof field['max'] === 'number' ? field['max'] : undefined
    if (min !== undefined && value < min) return { ok: false, message: `value must be >= ${min}` }
    if (max !== undefined && value > max) return { ok: false, message: `value must be <= ${max}` }
    return { ok: true, value }
  }
  if (type === 'boolean') {
    if (raw !== 'true' && raw !== 'false') return { ok: false, message: 'value must be true or false' }
    return { ok: true, value: raw === 'true' }
  }
  if (type === 'string') {
    if (Array.isArray(field['enum']) && !field['enum'].includes(raw)) {
      return { ok: false, message: `value must be one of ${field['enum'].map(String).join('|')}` }
    }
    return { ok: true, value: raw }
  }
  return { ok: false, message: 'unsupported setting type' }
}

async function handleWriteRequest(
  res: HttpResponseLike,
  url: URL,
  subpath: string,
  service: ContextEngineeringService,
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
      sendJson(res, 400, { ok: false, error: { code: 'engineering/unknown-setting', message: `unknown setting: ${setting}` } })
      return
    }
    const rawValue = url.searchParams.get('value')
    if (rawValue !== 'true' && rawValue !== 'false') {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be true or false' } })
      return
    }
    const value = rawValue === 'true'
    const entry = findRowEntry(loader, patch.rowId, patch.rowName)
    if (entry === undefined || entry.options === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: `row not found: ${patch.rowId}` } })
      return
    }
    const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
    if (editor === undefined || typeof editor.editRow !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
      return
    }
    const proposedSetting = applySettingPatch(entry.options.config, patch, value)
    const settingError = patch.validate?.(proposedSetting)
    if (settingError !== undefined) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: settingError } })
      return
    }
    await editor.editRow(entry, (current) => {
      return applySettingPatch(current, patch, value)
    })
    sendJson(res, 200, { ok: true, setting, value, rowId: patch.rowId })
    return
  }

  if (subpath === '/config') {
    const setting = url.searchParams.get('setting') ?? ''
    const numberPatch = CONFIG_PATCHES[setting]
    if (numberPatch === undefined) {
      const textPatch = STRING_PATCHES[setting]
      if (textPatch === undefined) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/unknown-config', message: `unknown configuration: ${setting}` } })
        return
      }
      const rawText = url.searchParams.get('value')
      const value = rawText !== null ? rawText.trim() : ''
      const kebab = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
      if (setting === 'core.strategyPackages') {
        if (value.length > 4000) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be at most 4000 characters' } })
          return
        }
      } else if (setting.startsWith('model.') && setting.endsWith('.mode')) {
        if (value !== 'follow' && value !== 'fixed') {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'model mode must be follow or fixed' } })
          return
        }
      } else if (setting.startsWith('model.') && (setting.endsWith('.provider') || setting.endsWith('.model'))) {
        if (value.length > 200 || /\s/.test(value)) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'model field must be at most 200 characters without whitespace' } })
          return
        }
      } else if (setting === 'memory.scopeKey') {
        if (value === '' || value.length > 160 || /\s/.test(value)) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be a non-empty scope key without spaces' } })
          return
        }
      } else if (setting === 'memory.recallerId' || setting === 'memory.extractorId') {
        if (value !== '' && (value.length > 80 || !kebab.test(value))) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be empty or a kebab-case algorithm id' } })
          return
        }
      } else if (setting.startsWith('memory.') && setting.endsWith('Url')) {
        if (value !== '' && (value.length > 500 || !/^https?:\/\//i.test(value) || /\s/.test(value))) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be empty or an http(s) URL without spaces' } })
          return
        }
      } else if (setting.startsWith('memory.') && setting.endsWith('Model')) {
        if (value !== '' && (value.length > 160 || /\s/.test(value))) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be empty or a model name without spaces' } })
          return
        }
      } else if (setting.startsWith('memory.') && setting.endsWith('ApiKeyEnv')) {
        if (value !== '' && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be empty or an environment variable name' } })
          return
        }
      } else if (value === '' || value.length > 80 || !kebab.test(value)) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be a kebab-case algorithm id' } })
        return
      }
      if (setting === 'compression.algorithmId') {
        const details = collectDetails(ctx)
        const compression = recordOf(details['compression'])
        const algorithms = Array.isArray(compression['algorithms']) ? compression['algorithms'] : []
        const allowed = algorithms.map((entry) => recordOf(entry)['id']).filter((id): id is string => typeof id === 'string')
        if (allowed.length > 0 && !allowed.includes(value)) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: `unknown compression algorithm: ${value}` } })
          return
        }
      }
      if (setting === 'memory.recallerId' && value !== '') {
        const details = collectDetails(ctx)
        const memory = recordOf(details['memory'])
        const algorithms = recordOf(memory['algorithms'])
        const recallers = Array.isArray(algorithms['recallers']) ? algorithms['recallers'] : []
        const allowed = recallers.map((entry) => recordOf(entry)['id']).filter((id): id is string => typeof id === 'string')
        if (allowed.length > 0 && !allowed.includes(value)) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: `unknown memory recaller: ${value}` } })
          return
        }
      }
      if (setting === 'memory.extractorId' && value !== '') {
        const details = collectDetails(ctx)
        const memory = recordOf(details['memory'])
        const algorithms = recordOf(memory['algorithms'])
        const extractors = Array.isArray(algorithms['extractors']) ? algorithms['extractors'] : []
        const allowed = extractors.map((entry) => recordOf(entry)['id']).filter((id): id is string => typeof id === 'string')
        if (allowed.length > 0 && !allowed.includes(value)) {
          sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: `unknown memory extractor: ${value}` } })
          return
        }
      }
      if (setting === 'toolOutput.truncateMode' && value !== 'head' && value !== 'tail' && value !== 'head-tail') {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'value must be head, tail or head-tail' } })
        return
      }
      const textEntry = findRowEntry(loader, textPatch.rowId, textPatch.rowName)
      if (textEntry === undefined || textEntry.options === undefined) {
        sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: `row not found: ${textPatch.rowId}` } })
        return
      }
      const textEditor = getService<ConfigEditorLike>(ctx, 'configEditor')
      if (textEditor === undefined || typeof textEditor.editRow !== 'function') {
        sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
        return
      }
      const proposedText = applyStringPatch(textEntry.options.config, textPatch, value)
      const textError = textPatch.validate?.(proposedText)
      if (textError !== undefined) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: textError } })
        return
      }
      await textEditor.editRow(textEntry, (current) => {
        return applyStringPatch(current, textPatch, value)
      })
      sendJson(res, 200, { ok: true, setting, value, rowId: textPatch.rowId })
      return
    }
    const patch = numberPatch
    const rawValue = url.searchParams.get('value')
    const value = rawValue !== null && rawValue.trim() !== '' ? Number(rawValue) : NaN
    if (!Number.isFinite(value) || value < patch.min || value > patch.max || (patch.integer === true && !Number.isInteger(value))) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: `value must be ${patch.integer === true ? 'an integer' : 'a number'} between ${patch.min} and ${patch.max}` } })
      return
    }
    const entry = findRowEntry(loader, patch.rowId, patch.rowName)
    if (entry === undefined || entry.options === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: `row not found: ${patch.rowId}` } })
      return
    }
    const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
    if (editor === undefined || typeof editor.editRow !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
      return
    }
    const proposedNumber = applyNumberPatch(entry.options.config, patch, value)
    const numberError = patch.validate?.(proposedNumber)
    if (numberError !== undefined) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: numberError } })
      return
    }
    await editor.editRow(entry, (current) => {
      return applyNumberPatch(current, patch, value)
    })
    sendJson(res, 200, { ok: true, setting, value, rowId: patch.rowId })
    return
  }

  if (subpath === '/algorithm-setting') {
    const kindRaw = url.searchParams.get('kind') ?? ''
    if (!Object.prototype.hasOwnProperty.call(ALGORITHM_SETTING_TARGETS, kindRaw)) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/unknown-algorithm-kind', message: `unknown algorithm kind: ${kindRaw}` } })
      return
    }
    const kind = kindRaw as AlgorithmSettingKind
    const target = ALGORITHM_SETTING_TARGETS[kind]
    const id = url.searchParams.get('id') ?? ''
    if (id === '' || id.length > 80) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/missing-algorithm-id', message: 'id is required' } })
      return
    }
    const reset = url.searchParams.get('reset') === 'true'
    const details = collectDetails(ctx)
    const descriptor = algorithmDescriptorOf(details, kind, id)
    if (descriptor === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/unknown-algorithm', message: `unknown ${kind} algorithm: ${id}` } })
      return
    }
    let update: { field: string; value: string | number | boolean } | null = null
    let fieldSchema: Record<string, unknown> | undefined
    if (!reset) {
      const field = url.searchParams.get('field') ?? ''
      if (field === '' || field.length > 80) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/missing-algorithm-field', message: 'field is required' } })
        return
      }
      fieldSchema = algorithmFieldSchemaOf(descriptor, field)
      if (fieldSchema === undefined) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/unknown-algorithm-field', message: `algorithm ${id} has no setting: ${field}` } })
        return
      }
      const rawValue = url.searchParams.get('value')
      if (rawValue === null) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/missing-algorithm-value', message: 'value is required' } })
        return
      }
      const parsed = parseAlgorithmSettingValue(fieldSchema, rawValue)
      if (!parsed.ok) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: `${field}: ${parsed.message}` } })
        return
      }
      update = { field, value: parsed.value }
    }
    const entry = findRowEntry(loader, target.rowId, target.rowName)
    if (entry === undefined || entry.options === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: `row not found: ${target.rowId}` } })
      return
    }
    const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
    if (editor === undefined || typeof editor.editRow !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
      return
    }
    await editor.editRow(entry, (current) => {
      const merged = configObject(current)
      const group = recordOf(merged[target.configKey])
      const next: Record<string, unknown> = { ...group }
      if (update === null) {
        delete next[id]
      } else {
        const updated: Record<string, unknown> = { ...recordOf(next[id]) }
        if (fieldSchema !== undefined && update.value === fieldSchema['default']) delete updated[update.field]
        else updated[update.field] = update.value
        if (Object.keys(updated).length === 0) delete next[id]
        else next[id] = updated
      }
      merged[target.configKey] = next
      return merged
    })
    sendJson(res, 200, {
      ok: true,
      kind,
      id,
      rowId: target.rowId,
      ...(update === null ? { reset: true } : { field: update.field, value: update.value }),
    })
    return
  }

  if (subpath === '/conflicts/disable') {
    const plugin = url.searchParams.get('plugin') ?? ''
    if (plugin === '') {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/missing-plugin', message: 'plugin is required' } })
      return
    }
    const active = readActivePluginIds(ctx)
    const hit = service.status(active).conflicts.find((entry) => entry.active === plugin)
    if (hit === undefined) {
      sendJson(res, 409, { ok: false, error: { code: 'engineering/not-a-conflict', message: `${plugin} is not an active conflicting plugin` } })
      return
    }
    const manager = getService<PluginManagerLike>(ctx, 'pluginManager')
    if (manager === undefined || typeof manager.listPlugins !== 'function' || typeof manager.setPluginEnabled !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'engineering/plugin-manager-unavailable', message: 'host plugin manager is unavailable' } })
      return
    }
    const plugins = await manager.listPlugins()
    const info = plugins.find((item) => item.moduleName === plugin && item.enabled === true && item.readOnlyReason === undefined)
    if (info === undefined || typeof info.entryId !== 'string') {
      sendJson(res, 409, { ok: false, error: { code: 'engineering/plugin-row-not-found', message: `${plugin} has no writable enabled plugin row` } })
      return
    }
    const result = await manager.setPluginEnabled(info.entryId, false)
    const application = isPlainObject(result) && typeof result['application'] === 'string' ? result['application'] : 'applied'
    if (application === 'failed' || application === 'overridden') {
      sendJson(res, 409, { ok: false, error: { code: 'engineering/disable-not-applied', message: `${plugin} could not be disabled (${application})` } })
      return
    }
    sendJson(res, 200, { ok: true, plugin, application })
    return
  }

  if (subpath === '/providers/toggle') {
    const id = url.searchParams.get('id') ?? ''
    if (!BUILTIN_PROVIDER_IDS.includes(id)) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/unknown-provider', message: `unknown built-in provider: ${id}` } })
      return
    }
    const rawEnabled = url.searchParams.get('enabled')
    if (rawEnabled !== 'true' && rawEnabled !== 'false') {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-value', message: 'enabled must be true or false' } })
      return
    }
    const enabled = rawEnabled === 'true'
    const entry = findRowEntry(loader, 'dsh-context-provider', '@morning-start/dsh-context-engineering/provider')
    if (entry === undefined || entry.options === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: 'row not found: dsh-context-provider' } })
      return
    }
    const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
    if (editor === undefined || typeof editor.editRow !== 'function') {
      sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
      return
    }
    await editor.editRow(entry, (current) => {
      const merged = configObject(current)
      const existing = Array.isArray(merged['providers']) ? merged['providers'] : []
      const ids = existing.map(providerEntryId)
      const hasId = ids.includes(id)
      if (enabled) {
        merged['providers'] = hasId ? existing : [...existing, id]
      } else {
        merged['providers'] = existing.filter((_, index) => ids[index] !== id)
      }
      return merged
    })
    sendJson(res, 200, { ok: true, id, enabled, rowId: 'dsh-context-provider' })
    return
  }

  sendJson(res, 404, { ok: false, error: { code: 'engineering/not-found', message: 'unknown API path' } })
}

function providerEntryId(entry: unknown): string | null {
  if (typeof entry === 'string') return entry
  if (!isPlainObject(entry)) return null
  const manifest = isPlainObject(entry['manifest']) ? entry['manifest'] : entry
  return typeof manifest['id'] === 'string' ? manifest['id'] : null
}

/**
 * Built-in providers are opt-in. The catalog lets the sidebar show what can
 * be enabled without exposing the raw row config or any credentials.
 */
export function buildProviderCatalog(providerStatus: unknown): readonly Record<string, unknown>[] {
  const status = recordOf(providerStatus)
  const configured = Array.isArray(status['providers']) ? status['providers'] : []
  const directOverrides = recordOf(status['direct'])
  const overrideOf = (id: string): Record<string, unknown> | null => {
    const value = recordOf(directOverrides[id])
    return Object.keys(value).length > 0 ? value : null
  }
  const byId = new Map<string, Record<string, unknown>>()
  for (const item of configured) {
    const record = recordOf(item)
    if (typeof record['id'] === 'string') byId.set(record['id'], record)
  }
  const catalog: Record<string, unknown>[] = []
  const seen = new Set<string>()
  const contextModeImplementation = normalizeContextModeImplementation(status['contextModeImplementation'])
  const implementationOptions = Array.isArray(status['contextModeImplementationOptions'])
    ? status['contextModeImplementationOptions'].filter((value): value is string => value === 'context-mode' || value === 'context-moon')
    : [...contextModeImplementationOptions()]
  for (const basePack of BUILTIN_PROVIDER_PACKS) {
    const pack = basePack.manifest.id === 'context-mode'
      ? contextModeProviderPack(contextModeImplementation)
      : basePack
    const manifest = pack.manifest
    const current = byId.get(manifest.id)
    seen.add(manifest.id)
    catalog.push({
      id: manifest.id,
      title: manifest.title,
      description: typeof manifest.description === 'string' ? manifest.description : '',
      scope: manifest.scope,
      version: typeof manifest.version === 'string' ? manifest.version : null,
      hasMcp: manifest.mcp !== undefined,
      skillCount: Array.isArray(manifest.skills) ? manifest.skills.length : 0,
      enabled: current !== undefined,
      state: current !== undefined && typeof current['state'] === 'string' ? current['state'] : 'disabled',
      lastError: current !== undefined && typeof current['lastError'] === 'string' ? current['lastError'] : null,
      canToggle: true,
      direct: manifest.direct ?? null,
      directOverride: overrideOf(manifest.id),
      ...(manifest.id === 'context-mode'
        ? { implementation: contextModeImplementation, implementationOptions }
        : {}),
    })
  }
  for (const [id, current] of byId) {
    if (seen.has(id)) continue
    catalog.push({
      id,
      title: typeof current['title'] === 'string' && current['title'] !== '' ? current['title'] : id,
      description: '',
      scope: typeof current['scope'] === 'string' ? current['scope'] : '',
      version: null,
      hasMcp: current['hasMcp'] === true,
      skillCount: typeof current['skillCount'] === 'number' ? current['skillCount'] : 0,
      enabled: true,
      state: typeof current['state'] === 'string' ? current['state'] : 'unknown',
      lastError: typeof current['lastError'] === 'string' ? current['lastError'] : null,
      canToggle: false,
      direct: current['direct'] ?? null,
      directOverride: overrideOf(id),
    })
  }
  return catalog
}

export function createContextEngineeringService(getContext: () => DshPluginContext): ContextEngineeringService {
  const readServices = (): readonly EngineeringServiceState[] =>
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

  const service: ContextEngineeringService = {
    version: ENGINEERING_VERSION,
    services: readServices,
    conflicts: (activePluginIds) => detectCompetingPlugins(activePluginIds),
    status(activePluginIds = []) {
      const services = readServices()
      const missing = services.filter((entry) => entry.required && !entry.present).map((entry) => entry.service)
      const core = getService<ContextCore>(getContext(), CONTEXT_CORE_SERVICE)
      return {
        version: ENGINEERING_VERSION,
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
  const service = createContextEngineeringService(() => ctx)
  provideService(ctx, CONTEXT_ENGINEERING_SERVICE, service)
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

function sendHtml(res: HttpResponseLike, status: number, body: string): void {
  try {
    res.statusCode = status
    res.setHeader?.('content-type', 'text/html; charset=utf-8')
    res.setHeader?.('cache-control', 'no-store')
    res.end?.(body)
  } catch {
    /* the response may already be closed */
  }
}

const ENGINEERING_DETAIL_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>上下文工程 详情</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--dsw-alias-bg-base, #f7f8fa);
    color: var(--dsw-alias-label-primary, #1f2328);
    font-family: var(--dsw-font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    font-size: 14px;
    line-height: 1.55;
  }
  .page { max-width: 1040px; margin: 0 auto; padding: 28px 20px 48px; }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  .eyebrow { font-size: 12px; color: var(--dsw-alias-label-tertiary, #8a8f98); margin-bottom: 4px; }
  h1 { margin: 0; font-size: 22px; line-height: 1.3; }
  .subtitle { margin-top: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary, #666); word-break: break-word; }
  .actions { display: flex; gap: 8px; flex-shrink: 0; }
  .button {
    min-height: 32px;
    padding: 5px 12px;
    border: 1px solid var(--dsw-alias-border-l2, #d5d5d5);
    border-radius: var(--dsw-radius-md, 8px);
    background: var(--dsw-alias-bg-layer-1, transparent);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .button:disabled { opacity: 0.55; cursor: default; }
  .status { margin: 14px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary, #666); }
  .error {
    margin-top: 12px;
    padding: 10px 12px;
    border: 1px solid var(--dsw-alias-state-error-primary, #c0392b);
    border-radius: var(--dsw-radius-md, 10px);
    color: var(--dsw-alias-state-error-primary, #c0392b);
    background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #c0392b) 8%, transparent);
  }
  .error[hidden] { display: none; }
  .card {
    margin-top: 14px;
    padding: 16px 18px;
    border: 1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d5d5d5));
    border-radius: var(--dsw-radius-md, 12px);
    background: var(--dsw-alias-settings-card-fill, #fff);
  }
  h2 { margin: 0 0 10px; font-size: 14px; font-weight: 600; }
  .kv { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .kv th { width: 34%; padding: 6px 12px 6px 0; text-align: left; vertical-align: top; font-weight: 400; color: var(--dsw-alias-label-secondary, #666); word-break: break-word; }
  .kv td { padding: 6px 0; vertical-align: top; word-break: break-word; }
  details { min-width: 0; }
  summary { cursor: pointer; color: var(--dsw-alias-label-secondary, #666); font-size: 12px; }
  pre {
    margin: 6px 0 0;
    padding: 10px;
    border-radius: 8px;
    background: var(--dsw-alias-bg-layer-1, rgba(127,127,127,0.08));
    font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
    font-size: 11px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 360px;
    overflow: auto;
  }
  .muted { color: var(--dsw-alias-label-secondary, #777); }
  @media (max-width: 560px) {
    .page { padding: 18px 14px 36px; }
    .kv th { width: 40%; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="head">
    <div>
      <div class="eyebrow">上下文工程 · 独立详情</div>
      <h1 id="title">上下文工程 详情</h1>
      <div id="subtitle" class="subtitle"></div>
    </div>
    <div class="actions">
      <button id="refresh" class="button" type="button">刷新</button>
      <button id="back" class="button" type="button">返回</button>
    </div>
  </header>
  <div id="status" class="status">读取中…</div>
  <div id="error" class="error" hidden></div>
  <section class="card">
    <h2>运行详情</h2>
    <div id="summary"></div>
  </section>
  <section class="card">
    <h2>原始状态</h2>
    <pre id="raw"></pre>
  </section>
</main>
<script>
(function () {
  var params = new URLSearchParams(window.location.search);
  var view = params.get('view') === 'session' ? 'session' : 'overview';
  var capability = params.get('capability') || '';
  var sessionId = params.get('sessionId') || '';
  var names = { usage: '上下文用量', compression: '压缩', memory: '记忆', provider: 'Provider', toolOutput: '工具输出', system: '系统' };
  var el = function (id) { return document.getElementById(id); };
  var errorBox = el('error');
  var refreshing = false;
  function label() { return names[capability] || capability || '未指定能力'; }
  function setError(message) {
    errorBox.hidden = !message;
    errorBox.textContent = message || '';
  }
  function valueText(value) {
    if (value === null || value === undefined) return '无';
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (Array.isArray(value)) return value.length + ' 项';
    if (typeof value === 'object') return '对象';
    return String(value);
  }
  function valueNode(value) {
    if (value === null || typeof value !== 'object') {
      var span = document.createElement('span');
      span.textContent = valueText(value);
      return span;
    }
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    summary.textContent = Array.isArray(value) ? (value.length + ' 项') : '展开';
    var pre = document.createElement('pre');
    pre.textContent = JSON.stringify(value, null, 2);
    details.appendChild(summary);
    details.appendChild(pre);
    return details;
  }
  function renderPayload(payload) {
    var host = el('summary');
    host.textContent = '';
    if (payload === null || payload === undefined) {
      var empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = '该能力当前不可用。';
      host.appendChild(empty);
      return;
    }
    if (typeof payload !== 'object' || Array.isArray(payload)) {
      host.appendChild(valueNode(payload));
      return;
    }
    var table = document.createElement('table');
    table.className = 'kv';
    Object.keys(payload).forEach(function (key) {
      var row = document.createElement('tr');
      var th = document.createElement('th');
      th.textContent = key;
      var td = document.createElement('td');
      td.appendChild(valueNode(payload[key]));
      row.appendChild(th);
      row.appendChild(td);
      table.appendChild(row);
    });
    host.appendChild(table);
  }
  async function load() {
    if (refreshing) return;
    refreshing = true;
    el('refresh').disabled = true;
    setError('');
    el('status').textContent = '读取中…';
    try {
      if (view === 'session' && sessionId === '') throw new Error('缺少 sessionId 参数');
      var url = view === 'session'
        ? '/context-engineering/api/session?sessionId=' + encodeURIComponent(sessionId)
        : '/context-engineering/api/overview';
      var response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      var data = await response.json();
      var payload;
      if (view === 'session') {
        payload = data[capability];
      } else if (capability === 'system') {
        payload = { services: data.services, conflicts: data.conflicts, missing: data.missing, features: data.features };
      } else {
        payload = data.details ? data.details[capability] : null;
      }
      document.title = '上下文工程 · ' + label();
      el('title').textContent = label();
      el('subtitle').textContent = view === 'session' ? '会话 ' + sessionId : '设置总览';
      renderPayload(payload);
      el('raw').textContent = JSON.stringify(payload === undefined ? null : payload, null, 2);
      el('status').textContent = '更新于 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
    } catch (failure) {
      setError('读取失败：' + (failure && failure.message ? failure.message : String(failure)));
      el('status').textContent = '读取失败';
    } finally {
      refreshing = false;
      el('refresh').disabled = false;
    }
  }
  el('refresh').addEventListener('click', function () { load(); });
  el('back').addEventListener('click', function () {
    if (window.history.length > 1) window.history.back();
    else window.location.href = '/';
  });
  load();
})();
</script>
</body>
</html>`

function createEngineeringDetailPageHandler(): (req: HttpRequestLike, res: HttpResponseLike) => void {
  return (req, res) => {
    if (req.method !== undefined && req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405
      res.setHeader?.('allow', 'GET, HEAD')
      res.end?.()
      return
    }
    sendHtml(res, 200, ENGINEERING_DETAIL_HTML)
  }
}

/** Recent strategy-pipeline traces, global (a trace carries no session id). */
function recentTracesOf(core: ContextCore | undefined): readonly Record<string, unknown>[] {
  if (core === undefined || typeof core.context?.traces !== 'function') return []
  return core.context.traces({ limit: 10 }).map((trace) => ({
    at: trace.at,
    stage: trace.stage,
    decision: trace.decision,
    inputTokens: trace.inputTokens,
    outputTokens: trace.outputTokens,
    budgetTokens: trace.budgetTokens,
    strategyIds: [...trace.strategyIds],
    errors: trace.events
      .filter((event) => event.type === 'strategy-error' || event.type === 'budget-reject')
      .map((event) => (typeof event.message === 'string' && event.message !== '' ? event.message : event.type))
      .slice(0, 5),
  }))
}

/** Optional per-service detail. A missing row contributes null, never an error. */
function collectDetails(ctx: DshPluginContext): Record<string, unknown> {
  const core = getService<ContextCore>(ctx, CONTEXT_CORE_SERVICE)
  const loader = getService<LoaderLike>(ctx, 'loader')
  const providerEntry = loader !== undefined ? findRowEntry(loader, 'dsh-context-provider', '@morning-start/dsh-context-engineering/provider') : undefined
  const providerConfig = configObject(providerEntry?.options?.config)
  const compressionEntry = loader !== undefined ? findRowEntry(loader, 'dsh-context-compression', '@morning-start/dsh-context-engineering/compression') : undefined
  const memoryEntry = loader !== undefined ? findRowEntry(loader, 'dsh-context-memory', '@morning-start/dsh-context-engineering/memory') : undefined
  const readStatus = (name: string): unknown => {
    const target = getService<{ status?: () => unknown }>(ctx, name)
    try {
      return target !== undefined && typeof target.status === 'function' ? target.status() : null
    } catch {
      return null
    }
  }
  const providerStatus = readStatus(CONTEXT_PROVIDER_SERVICE)
  const provider = providerStatus === null || providerStatus === undefined
    ? null
    : {
        ...recordOf(providerStatus),
        contextModeImplementation: normalizeContextModeImplementation(providerConfig['contextModeImplementation']),
        contextModeImplementationOptions: [...contextModeImplementationOptions()],
      }
  return {
    phases: core !== undefined ? core.listPhases().map((phase) => ({ id: phase.id, order: phase.order })) : [],
    strategyPackages: core !== undefined ? [...core.config.strategyPackages] : [],
    budgetConfig: core !== undefined
      ? {
          injectionBudgetTokens: core.config.injectionBudgetTokens,
          injectionQuotas: { ...core.config.injectionQuotas },
        }
      : null,
    traces: recentTracesOf(core),
    strategies: core !== undefined && typeof core.context?.listStrategies === 'function'
      ? core.context.listStrategies().map((strategy) => ({
          id: strategy.id,
          version: strategy.version,
          stage: strategy.stage,
          title: strategy.title,
          description: strategy.description ?? '',
          deterministic: strategy.deterministic,
          usesModel: strategy.usesModel,
          ...(strategy.order !== undefined ? { order: strategy.order } : {}),
          settings: strategy.settings ?? { fields: {} },
          settingsValues: core.config.strategySettingsById?.[strategy.id] ?? {},
        }))
      : [],
    compression: readStatus(CONTEXT_COMPRESSION_SERVICE),
    memory: readStatus(CONTEXT_MEMORY_SERVICE),
    model: {
      compression: normalizeModelRoleConfig(configObject(compressionEntry?.options?.config)['model']),
      memory: normalizeModelRoleConfig(configObject(memoryEntry?.options?.config)['model']),
    },
    memoryAuto: memoryEntry === undefined ? null : memoryAutoView(configObject(memoryEntry.options?.config)),
    provider,
    toolOutput: readStatus(CONTEXT_TOOL_OUTPUT_SERVICE),
  }
}

function recordOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export type EngineeringFeatureId = 'compression.auto' | 'memory.recall' | 'memory.extract' | 'toolOutput.hook' | 'toolOutput.contextStore'

export interface EngineeringFeatureSnapshot {
  readonly id: EngineeringFeatureId
  readonly enabled: boolean
  readonly available: boolean
}

/** Derived feature switches shared by the settings page and the other UI surfaces. */
export function deriveEngineeringFeatures(details: Record<string, unknown>): readonly EngineeringFeatureSnapshot[] {
  const compression = details['compression']
  const memory = details['memory']
  const toolOutput = details['toolOutput']
  const compressionPolicy = recordOf(recordOf(compression)['policy'])
  const memoryConfig = recordOf(recordOf(memory)['config'])
  const memoryAuto = recordOf(details['memoryAuto'])
  const toolConfig = recordOf(recordOf(toolOutput)['config'])
  const memoryExtractEnabled = typeof memoryAuto['enabled'] === 'boolean'
    ? memoryAuto['enabled']
    : memoryConfig['extractOnTurnEnd'] !== false
  return [
    { id: 'compression.auto', enabled: recordOf(compression)['policy'] !== null && compressionPolicy['enabled'] === true, available: compression !== null && compression !== undefined },
    { id: 'memory.recall', enabled: memoryConfig['recallEnabled'] === true, available: memory !== null && memory !== undefined },
    { id: 'memory.extract', enabled: memoryExtractEnabled, available: memory !== null && memory !== undefined },
    { id: 'toolOutput.hook', enabled: recordOf(toolConfig['hook'])['enabled'] === true, available: toolOutput !== null && toolOutput !== undefined },
    { id: 'toolOutput.contextStore', enabled: recordOf(toolConfig['contextStore'])['enabled'] === true, available: toolOutput !== null && toolOutput !== undefined },
  ]
}

/** Unified global snapshot. Legacy `/api` stays available; new UI reads this shape. */
export function buildEngineeringOverview(service: ContextEngineeringService, ctx: DshPluginContext): Record<string, unknown> {
  const activePlugins = readActivePluginIds(ctx)
  const status = service.status(activePlugins)
  const details = collectDetails(ctx)
  if (details['provider'] !== null && details['provider'] !== undefined) {
    details['provider'] = { ...recordOf(details['provider']), catalog: buildProviderCatalog(details['provider']) }
  }
  return {
    ...status,
    activePlugins,
    details,
    features: deriveEngineeringFeatures(details),
    generatedAt: new Date().toISOString(),
  }
}

interface MemorySnapshotSource {
  readonly config?: { readonly defaultScopeKey?: unknown }
  listClaims?(filter?: Record<string, unknown>): readonly unknown[]
  sessionActivity?(sessionId: string): { readonly lastRecall?: unknown; readonly lastExtract?: unknown }
}

/**
 * Unified session read model. Fields the current services cannot attribute to a
 * session are returned as null or explicitly marked global instead of being
 * silently guessed from global counters.
 */
export function buildEngineeringSessionSnapshot(ctx: DshPluginContext, sessionId: string): Record<string, unknown> {
  const details = collectDetails(ctx)
  const core = getService<ContextCore>(ctx, CONTEXT_CORE_SERVICE)
  const usageRecord = core !== undefined && typeof core.lastUsage === 'function' ? core.lastUsage(sessionId) : null
  const budgetRecord = core !== undefined && typeof core.lastBudget === 'function' ? core.lastBudget(sessionId) : null
  const compression = recordOf(details['compression'])
  const compressionService = getService<{ autoState?(sessionId: string): unknown }>(ctx, CONTEXT_COMPRESSION_SERVICE)
  const memory = recordOf(details['memory'])
  const provider = recordOf(details['provider'])
  const toolOutput = recordOf(details['toolOutput'])
  const rawRuns = Array.isArray(compression['runs']) ? compression['runs'] : []
  const runs = rawRuns
    .map((raw) => recordOf(raw))
    .filter((run) => run['sessionId'] === sessionId)
    .map((run) => {
      const result = recordOf(run['result'])
      return {
        at: typeof run['at'] === 'number' ? run['at'] : null,
        manual: run['manual'] === true,
        ok: result['ok'] === true,
        reason: typeof result['reason'] === 'string' ? result['reason'] : null,
        algorithm: typeof result['algorithm'] === 'string' ? result['algorithm'] : null,
        removedTokens: typeof result['removedTokens'] === 'number' ? result['removedTokens'] : null,
        digestTokens: typeof result['digestTokens'] === 'number' ? result['digestTokens'] : null,
        pressureBefore: typeof result['pressureBefore'] === 'number' ? result['pressureBefore'] : null,
        pressureAfter: typeof result['pressureAfter'] === 'number' ? result['pressureAfter'] : null,
        targetMet: typeof result['targetMet'] === 'boolean' ? result['targetMet'] : null,
        tailTokens: typeof result['tailTokens'] === 'number' ? result['tailTokens'] : null,
      }
    })
    .slice(-5)
    .reverse()

  const memoryService = getService<MemorySnapshotSource>(ctx, CONTEXT_MEMORY_SERVICE)
  const memoryConfig = recordOf(memory['config'])
  const scopeKey = typeof memoryConfig['defaultScopeKey'] === 'string' && memoryConfig['defaultScopeKey'] !== ''
    ? memoryConfig['defaultScopeKey']
    : typeof memoryService?.config?.defaultScopeKey === 'string' && memoryService.config.defaultScopeKey !== ''
      ? memoryService.config.defaultScopeKey
      : '*'
  let claimCount: number | null = null
  if (typeof memoryService?.listClaims === 'function') {
    try {
      claimCount = memoryService.listClaims().filter((claim) => {
        const record = recordOf(claim)
        return record['scopeKey'] === scopeKey || record['scopeKey'] === '*'
      }).length
    } catch {
      claimCount = null
    }
  }
  const memoryActivity = typeof memoryService?.sessionActivity === 'function' ? memoryService.sessionActivity(sessionId) : null

  const providerService = getService<{ sessionProviders?(sessionId: string): readonly unknown[] }>(ctx, CONTEXT_PROVIDER_SERVICE)
  const touchedProviders = typeof providerService?.sessionProviders === 'function' ? providerService.sessionProviders(sessionId) : []
  const providerRows = touchedProviders.length > 0 ? touchedProviders : Array.isArray(provider['providers']) ? provider['providers'] : []
  const toolOutputService = getService<{ sessionStats?(sessionId: string): unknown }>(ctx, CONTEXT_TOOL_OUTPUT_SERVICE)
  const sessionToolStats = typeof toolOutputService?.sessionStats === 'function' ? toolOutputService.sessionStats(sessionId) : null
  const toolConfig = recordOf(toolOutput['config'])
  const interceptors = Array.isArray(toolOutput['interceptors']) ? toolOutput['interceptors'] : []
  const memoryAlgorithms = recordOf(memory['algorithms'])
  const memoryAlgorithmCount = Array.isArray(memory['algorithms'])
    ? memory['algorithms'].length
    : (Array.isArray(memoryAlgorithms['extractors']) ? memoryAlgorithms['extractors'].length : 0) +
      (Array.isArray(memoryAlgorithms['recallers']) ? memoryAlgorithms['recallers'].length : 0)
  return {
    ok: true,
    sessionId,
    generatedAt: new Date().toISOString(),
    usage: usageRecord !== null && usageRecord !== undefined ? usageRecord.usage : null,
    usageAt: usageRecord !== null && usageRecord !== undefined ? usageRecord.at : null,
    usageUnavailable: usageRecord === null || usageRecord === undefined,
    budget: budgetRecord !== null && budgetRecord !== undefined ? budgetRecord.budget : null,
    budgetAt: budgetRecord !== null && budgetRecord !== undefined ? budgetRecord.at : null,
    pipeline: {
      global: true,
      traces: recentTracesOf(core),
    },
    compression: {
      available: details['compression'] !== null && details['compression'] !== undefined,
      algorithmId: typeof compression['algorithmId'] === 'string'
        ? compression['algorithmId']
        : Array.isArray(compression['algorithms']) && compression['algorithms'].length > 0
          ? recordOf(compression['algorithms'][0])['id'] ?? null
          : null,
      runs,
      autoState: typeof compressionService?.autoState === 'function'
        ? compressionService.autoState(sessionId) ?? null
        : null,
    },
    memory: {
      available: details['memory'] !== null && details['memory'] !== undefined,
      scopeKey,
      claimCount,
      algorithmCount: memoryAlgorithmCount,
      config: memoryConfig,
      lastRecall: memoryActivity?.lastRecall ?? null,
      lastExtract: memoryActivity?.lastExtract ?? null,
    },
    provider: {
      available: details['provider'] !== null && details['provider'] !== undefined,
      providers: providerRows,
      sessionScoped: touchedProviders.length > 0,
    },
    toolOutput: {
      available: details['toolOutput'] !== null && details['toolOutput'] !== undefined,
      hookEnabled: recordOf(toolConfig['hook'])['enabled'] === true,
      contextModeEnabled: recordOf(toolConfig['contextMode'])['enabled'] === true,
      interceptors,
      stats: sessionToolStats !== null && sessionToolStats !== undefined ? sessionToolStats : toolOutput['stats'] ?? null,
      sessionScoped: sessionToolStats !== null && sessionToolStats !== undefined,
    },
  }
}

/**
 * GET  /context-engineering/api                      read-only status (legacy shape)
 * GET  /context-engineering/api/overview             unified global snapshot
 * GET  /context-engineering/api/session?sessionId=   unified session snapshot
 * POST /context-engineering/api/settings            whitelisted row config switch
 * POST /context-engineering/api/config               whitelisted numeric row config
 * POST /context-engineering/api/algorithm-setting   save/reset one per-algorithm setting override
 * POST /context-engineering/api/providers/toggle     enable/disable a built-in provider
 * POST /context-engineering/api/conflicts/disable   disable one active competing plugin
 */
export function createEngineeringStatusHandler(service: ContextEngineeringService, ctx: DshPluginContext) {
  return (req: HttpRequestLike, res: HttpResponseLike): void | Promise<void> => {
    const method = String(req.method ?? 'GET').toUpperCase()
    const rawUrl = typeof req.url === 'string' ? req.url : ENGINEERING_API_PATH
    let url: URL
    try {
      url = new URL(rawUrl, 'http://localhost')
    } catch {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-url', message: 'invalid request URL' } })
      return
    }
    const pathname = url.pathname
    const subpath = pathname === ENGINEERING_API_PATH ? '' : pathname.startsWith(`${ENGINEERING_API_PATH}/`) ? pathname.slice(ENGINEERING_API_PATH.length) : undefined
    if (subpath === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/not-found', message: 'unknown API path' } })
      return
    }

  if (method === 'POST' && (subpath === '/settings' || subpath === '/config' || subpath === '/algorithm-setting' || subpath === '/conflicts/disable' || subpath === '/providers/toggle')) {
      return handleWriteRequest(res, url, subpath, service, ctx).catch((error) => {
        sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/providers/direct') {
    return handleProviderDirectRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/providers/implementation') {
    return handleProviderImplementationRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/memory-adapters/test') {
    return handleMemoryAdapterTestRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/providers/bootstrap/retry') {
    return handleProviderBootstrapRetryRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/providers/bootstrap/cancel') {
    return handleProviderBootstrapCancelRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/providers/bootstrap/install') {
    return handleProviderBootstrapInstallRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }
  if (method === 'POST' && subpath === '/providers/bootstrap/consent') {
    return handleProviderBootstrapConsentRequest(res, url, ctx).catch((error) => {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/write-failed', message: error instanceof Error ? error.message : String(error) } })
    })
  }

    if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: { code: 'engineering/method-not-allowed', message: 'GET only' } })
      return
    }
    if (subpath === '/overview') {
      try {
        sendJson(res, 200, buildEngineeringOverview(service, ctx))
      } catch (error) {
        sendJson(res, 500, { ok: false, error: { code: 'engineering/internal', message: error instanceof Error ? error.message : String(error) } })
      }
      return
    }
    if (subpath === '/session') {
      const sessionId = typeof url.searchParams.get('sessionId') === 'string' ? url.searchParams.get('sessionId')?.trim() ?? '' : ''
      if (sessionId === '') {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/session-id-required', message: 'sessionId query parameter is required' } })
        return
      }
      try {
        sendJson(res, 200, buildEngineeringSessionSnapshot(ctx, sessionId))
      } catch (error) {
        sendJson(res, 500, { ok: false, error: { code: 'engineering/internal', message: error instanceof Error ? error.message : String(error) } })
      }
      return
    }
    if (subpath !== '' && subpath !== '/') {
      sendJson(res, 404, { ok: false, error: { code: 'engineering/not-found', message: 'unknown API path' } })
      return
    }
    try {
      const activePlugins = readActivePluginIds(ctx)
      const status = service.status(activePlugins)
      const details = collectDetails(ctx)
      sendJson(res, 200, { ...status, activePlugins, details, features: deriveEngineeringFeatures(details) })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: { code: 'engineering/internal', message: error instanceof Error ? error.message : String(error) } })
    }
  }
}

async function handleProviderDirectRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const providerId = (url.searchParams.get('providerId') ?? '').trim()
  const providerService = getService<{ readonly registry?: { get?(id: string): ProviderPack | undefined } }>(ctx, CONTEXT_PROVIDER_SERVICE)
  const pack = providerId === ''
    ? undefined
    : providerService?.registry?.get?.(providerId) ?? BUILTIN_PROVIDER_PACKS.find((entry) => entry.manifest.id === providerId)
  if (pack === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/provider-not-found', message: `provider not found: ${providerId}` } })
    return
  }
  if (pack.manifest.direct === undefined) {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/direct-unsupported', message: '该 Provider 不支持直连运行时' } })
    return
  }
  const runtime = url.searchParams.get('runtime') ?? 'auto'
  let normalized: ReturnType<typeof normalizeDirectOverride>
  try {
    normalized = normalizeDirectOverride(pack.manifest, runtime === 'auto'
      ? { runtime: 'auto' }
      : {
          runtime,
          executable: url.searchParams.get('executable') ?? '',
          entry: url.searchParams.get('entry') ?? '',
        })
  } catch (error) {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-direct', message: error instanceof Error ? error.message : String(error) } })
    return
  }
  let probe: ReturnType<typeof probeDirectRuntime> | null = null
  if (normalized.runtime !== 'auto') {
    probe = probeDirectRuntime(pack.manifest, normalized)
    if (!probe.ok) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/direct-probe-failed', message: probe.message }, probe })
      return
    }
  }
  const loader = getService<LoaderLike>(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/loader-unavailable', message: 'host loader is unavailable' } })
    return
  }
  const entry = findRowEntry(loader, 'dsh-context-provider', '@morning-start/dsh-context-engineering/provider')
  if (entry === undefined || entry.options === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: 'row not found: dsh-context-provider' } })
    return
  }
  const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
  if (editor === undefined || typeof editor.editRow !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
    return
  }
  const stopActiveProvider = async (): Promise<void> => {
    const live = getService<{ stopProvider?(id: string): Promise<boolean> }>(ctx, CONTEXT_PROVIDER_SERVICE)
    try { await live?.stopProvider?.(providerId) } catch { /* restart is best-effort; next pre-step can retry */ }
  }
  await stopActiveProvider()
  await editor.editRow(entry, (current) => {
    const merged = configObject(current)
    const direct = configObject(merged['direct'])
    if (normalized.runtime === 'auto') delete direct[providerId]
    else direct[providerId] = normalized
    merged['direct'] = direct
    return merged
  })
  await stopActiveProvider()
  sendJson(res, 200, { ok: true, providerId, direct: normalized, ...(probe !== null ? { probe } : {}) })
}

async function handleProviderImplementationRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const providerId = (url.searchParams.get('providerId') ?? '').trim()
  if (providerId !== 'context-mode') {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/implementation-unsupported', message: '只有 context-mode provider 支持选择实现' } })
    return
  }
  const rawValue = url.searchParams.get('value') ?? ''
  if (rawValue !== 'context-mode' && rawValue !== 'context-moon') {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-implementation', message: 'value must be context-mode or context-moon' } })
    return
  }
  if (rawValue === 'context-moon' && !contextModeImplementationOptions().includes('context-moon')) {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/implementation-unavailable', message: 'context-moon 当前只支持 Windows x64 与 Linux x64' } })
    return
  }
  const loader = getService<LoaderLike>(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') {
    loaderUnavailable(res)
    return
  }
  const entry = findRowEntry(loader, 'dsh-context-provider', '@morning-start/dsh-context-engineering/provider')
  if (entry === undefined || entry.options === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: 'row not found: dsh-context-provider' } })
    return
  }
  const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
  if (editor === undefined || typeof editor.editRow !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
    return
  }
  const stopActiveProvider = async (): Promise<void> => {
    const live = getService<{ stopProvider?(id: string): Promise<boolean> }>(ctx, CONTEXT_PROVIDER_SERVICE)
    try { await live?.stopProvider?.(providerId) } catch { /* restart is best-effort; next pre-step can retry */ }
  }
  await stopActiveProvider()
  await editor.editRow(entry, (current) => {
    const merged = configObject(current)
    if (rawValue === 'context-mode') delete merged['contextModeImplementation']
    else merged['contextModeImplementation'] = rawValue
    return merged
  })
  await stopActiveProvider()
  sendJson(res, 200, { ok: true, providerId, implementation: rawValue })
}

async function handleMemoryAdapterTestRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const kind = (url.searchParams.get('kind') ?? '').trim()
  if (kind !== 'embedding' && kind !== 'rerank') {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-adapter-kind', message: 'kind must be embedding or rerank' } })
    return
  }
  const loader = getService<LoaderLike>(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/loader-unavailable', message: 'host loader is unavailable' } })
    return
  }
  const entry = findRowEntry(loader, 'dsh-context-memory', '@morning-start/dsh-context-engineering/memory')
  if (entry === undefined || entry.options === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: 'row not found: dsh-context-memory' } })
    return
  }
  const raw = configObject(entry.options.config)
  const ports = createMemoryHttpPorts({ config: raw })
  try {
    if (kind === 'embedding') {
      if (ports.embedding === undefined) {
        sendJson(res, 400, { ok: false, error: { code: 'engineering/adapter-not-configured', message: 'embedding endpoint is not configured' } })
        return
      }
      const result = await ports.embedding.embed(['context-engineering connection test'], { purpose: 'recall' })
      const vectors = Array.isArray(result) ? result : []
      if (vectors.length === 0) throw new Error('empty embedding response')
      const dimension = Array.isArray(vectors[0]) ? vectors[0].length : 0
      sendJson(res, 200, { ok: true, kind, message: `Embedding OK (${vectors.length} vector, ${dimension} dims)`, vectors: vectors.length, dimension })
      return
    }
    if (ports.rerank === undefined) {
      sendJson(res, 400, { ok: false, error: { code: 'engineering/adapter-not-configured', message: 'rerank endpoint is not configured' } })
      return
    }
    const result = await ports.rerank.rerank({
      query: 'context-engineering connection test',
      documents: ['pnpm tests', 'unrelated note'],
      topK: 2,
    })
    const results = result !== null && typeof result === 'object' && Array.isArray((result as Record<string, unknown>)['results'])
      ? (result as Record<string, unknown>)['results'] as unknown[]
      : []
    if (results.length === 0) throw new Error('empty rerank response')
    sendJson(res, 200, { ok: true, kind, message: `Rerank OK (${results.length} results)`, results: results.length })
  } catch (error) {
    sendJson(res, 502, { ok: false, error: { code: 'engineering/adapter-test-failed', message: error instanceof Error ? error.message : String(error) } })
  }
}

async function handleProviderBootstrapRetryRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const providerId = (url.searchParams.get('providerId') ?? '').trim()
  const root = (url.searchParams.get('root') ?? '').trim()
  if (providerId === '' || root === '') {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-request', message: 'providerId and root are required' } })
    return
  }
  const providerService = getService<{ retryBootstrap?(providerId: string, root: string): Promise<unknown> }>(ctx, CONTEXT_PROVIDER_SERVICE)
  if (providerService === undefined || typeof providerService.retryBootstrap !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/provider-service-unavailable', message: 'contextProvider bootstrap is unavailable' } })
    return
  }
  const progress = await providerService.retryBootstrap(providerId, root)
  if (progress === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/bootstrap-unsupported', message: `bootstrap is not available for ${providerId}` } })
    return
  }
  sendJson(res, 200, { ok: true, progress })
}

async function handleProviderBootstrapCancelRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const providerId = (url.searchParams.get('providerId') ?? '').trim()
  const root = (url.searchParams.get('root') ?? '').trim()
  if (providerId === '' || root === '') {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-request', message: 'providerId and root are required' } })
    return
  }
  const providerService = getService<{ cancelBootstrap?(providerId: string, root: string): boolean }>(ctx, CONTEXT_PROVIDER_SERVICE)
  if (providerService === undefined || typeof providerService.cancelBootstrap !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/provider-service-unavailable', message: 'contextProvider bootstrap is unavailable' } })
    return
  }
  sendJson(res, 200, { ok: true, providerId, root, cancelled: providerService.cancelBootstrap(providerId, root) })
}

async function handleProviderBootstrapInstallRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const providerId = (url.searchParams.get('providerId') ?? '').trim()
  const root = (url.searchParams.get('root') ?? '').trim()
  if (providerId === '' || root === '') {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-request', message: 'providerId and root are required' } })
    return
  }
  const providerService = getService<{ installBootstrap?(providerId: string, root: string): Promise<unknown> }>(ctx, CONTEXT_PROVIDER_SERVICE)
  if (providerService === undefined || typeof providerService.installBootstrap !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/provider-service-unavailable', message: 'contextProvider bootstrap is unavailable' } })
    return
  }
  const progress = await providerService.installBootstrap(providerId, root)
  if (progress === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/bootstrap-unsupported', message: `bootstrap install is not available for ${providerId}` } })
    return
  }
  sendJson(res, 200, { ok: true, progress })
}

async function handleProviderBootstrapConsentRequest(res: HttpResponseLike, url: URL, ctx: DshPluginContext): Promise<void> {
  const providerId = (url.searchParams.get('providerId') ?? '').trim()
  const rawValue = url.searchParams.get('value')
  if (providerId === '' || (rawValue !== 'true' && rawValue !== 'false')) {
    sendJson(res, 400, { ok: false, error: { code: 'engineering/invalid-request', message: 'providerId and value=true|false are required' } })
    return
  }
  const loader = getService<LoaderLike>(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/loader-unavailable', message: 'host loader is unavailable' } })
    return
  }
  const entry = findRowEntry(loader, 'dsh-context-provider', '@morning-start/dsh-context-engineering/provider')
  if (entry === undefined || entry.options === undefined) {
    sendJson(res, 404, { ok: false, error: { code: 'engineering/row-not-found', message: 'row not found: dsh-context-provider' } })
    return
  }
  const editor = getService<ConfigEditorLike>(ctx, 'configEditor')
  if (editor === undefined || typeof editor.editRow !== 'function') {
    sendJson(res, 503, { ok: false, error: { code: 'engineering/config-editor-unavailable', message: 'host config editor is unavailable' } })
    return
  }
  const consent = rawValue === 'true'
  await editor.editRow(entry, (current) => {
    const merged = configObject(current)
    const map = configObject(merged['installConsent'])
    if (consent) map[providerId] = true
    else delete map[providerId]
    merged['installConsent'] = map
    return merged
  })
  sendJson(res, 200, { ok: true, providerId, consent })
}

function registerStatusRoute(ctx: DshPluginContext, service: ContextEngineeringService): void {
  const mount = (webCtx: DshPluginContext): void => {
    const webServer = getService<WebServerLike>(webCtx, 'webServer') ?? getService<WebServerLike>(ctx, 'webServer')
    if (webServer === undefined || typeof webServer.register !== 'function') return
    const register = (): void => {
      if (typeof webServer.register !== 'function') return
      webServer.register({
        kind: 'prefix',
        path: ENGINEERING_API_PATH,
        auth: 'required',
        handler: createEngineeringStatusHandler(service, ctx),
      })
      webServer.register({
        kind: 'exact',
        path: ENGINEERING_DETAIL_PATH,
        auth: 'required',
        handler: createEngineeringDetailPageHandler(),
      })
    }
    try {
      if (typeof webCtx.effect === 'function') webCtx.effect(register, 'context-engineering: api route')
      else register()
    } catch (error) {
      try {
        ctx.logger?.warn?.(`[dsh-context-engineering] could not register ${ENGINEERING_API_PATH}: ${error instanceof Error ? error.message : String(error)}`)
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
        ctx.logger?.warn?.(`[dsh-context-engineering] could not wait for webServer: ${error instanceof Error ? error.message : String(error)}`)
      } catch {
        /* ignore */
      }
    }
  } else {
    mount(ctx)
  }
}
