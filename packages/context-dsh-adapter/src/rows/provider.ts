/**
 * Row 4 of the Context Engineering bundle. DSH host entry for the
 * host-independent provider control plane: it provides the `contextProvider`
 * service (registry + lazy lifecycle) and never writes session history or the
 * claim store.
 *
 * Providers are opt-in: list built-in ids or inline manifests in `providers`.
 * MCP servers are mounted through the host's `mcpClientHost` service and
 * `skills` entries are registered through the host skills registry; both are
 * released when the provider stops. Start happens at activation and is retried
 * on `agent/created` / `agent/pre-step` (bounded wait), then idle-swept.
 */
import { readConfigObject } from '@morning-start/dsh-context-core'
import {
  computeAgentToolDeny,
  CONTEXT_PROVIDER_SERVICE,
  createProviderBootstrap,
  createProviderService,
  defineProviderPack,
  normalizeProjectRoot,
  readProviderServiceConfig,
  resolveBootstrapRoot,
  type ProviderManifest,
  type ProviderPack,
  type ProviderToolsApiLike,
} from '@morning-start/dsh-context-provider'
import { getService, type DshPluginContext } from '../context.js'
import { sessionIdOf } from '../dsh-payload.js'
import { BUILTIN_PROVIDER_IDS, findBuiltinProviderPack } from '../provider/builtins.js'
import { resolveContextModeImplementation } from '../provider/context-mode-native.js'
import { createProviderDriver, registerDeclaredSkills } from '../provider/driver.js'

export * from '@morning-start/dsh-context-provider'
export * from '../provider/builtins.js'
export * from '../provider/context-mode-native.js'
export * from '../provider/context-moon-tools.js'
export * from '../provider/driver.js'

export const name = 'dsh-context-provider'
// The provider summary reads the tools service and scopes per-agent tool
// restrictions. Declaring it here lets Cordis resolve those accesses; without
// it newer host builds reject `scope.ctx.tools` at runtime.
export const inject: readonly string[] = ['tools']

const DEFAULT_START_TIMEOUT_MS = 15_000

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function warn(ctx: DshPluginContext, message: string): void {
  try {
    ctx.logger?.warn?.(`[dsh-context-provider] ${message}`)
  } catch {
    /* ignore */
  }
}

function debugLog(enabled: boolean, message: string): void {
  if (!enabled) return
  try {
    console.error(`[dsh-context-provider] ${message}`)
  } catch {
    /* ignore */
  }
}

function provide(ctx: DshPluginContext, name: string, value: unknown): boolean {
  if (typeof ctx.provide !== 'function') return false
  try {
    ctx.provide(name, value)
    return true
  } catch (error) {
    warn(ctx, `could not provide ${name}: ${describeError(error)}`)
    return false
  }
}

function positiveInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cwdOfAgent(agent: unknown): string | undefined {
  if (!isObject(agent)) return undefined
  if (typeof agent['cwd'] === 'string' && agent['cwd'] !== '') return agent['cwd']
  const session = isObject(agent['session']) ? agent['session'] : undefined
  if (session === undefined) return undefined
  if (typeof session['cwd'] === 'string' && session['cwd'] !== '') return session['cwd']
  if (typeof session['workingDirectory'] === 'string' && session['workingDirectory'] !== '') return session['workingDirectory']
  return undefined
}

function collectProviderPacks(raw: Record<string, unknown>): { packs: ProviderPack[]; warnings: string[] } {
  const list = raw['providers']
  if (list === undefined) return { packs: [], warnings: [] }
  if (!Array.isArray(list)) return { packs: [], warnings: ['providers must be an array of ids or manifests'] }
  const packs: ProviderPack[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  const contextModeImplementation = resolveContextModeImplementation(raw['contextModeImplementation'])
  for (const entry of list) {
    let pack: ProviderPack
    try {
      if (typeof entry === 'string') {
        const found = findBuiltinProviderPack(entry, contextModeImplementation)
        if (found === undefined) {
          warnings.push(`unknown built-in provider "${entry}" (known: ${BUILTIN_PROVIDER_IDS.join(', ')})`)
          continue
        }
        pack = found
      } else if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
        const record = entry as Record<string, unknown>
        pack = record['manifest'] !== undefined
          ? defineProviderPack(record as unknown as ProviderPack)
          : defineProviderPack({ manifest: record as unknown as ProviderManifest })
      } else {
        warnings.push('provider entry must be a built-in id or a manifest object')
        continue
      }
    } catch (error) {
      warnings.push(`invalid provider entry: ${describeError(error)}`)
      continue
    }
    if (seen.has(pack.manifest.id)) {
      warnings.push(`duplicate provider id "${pack.manifest.id}"`)
      continue
    }
    seen.add(pack.manifest.id)
    packs.push(pack)
  }
  return { packs, warnings }
}

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const raw = readConfigObject(config)
    const installConsent = isObject(raw['installConsent']) ? raw['installConsent'] : {}
    const { packs, warnings } = collectProviderPacks(raw)
    const debug = raw['debug'] === true
    for (const message of warnings) {
      warn(ctx, message)
      debugLog(debug, message)
    }
    const direct = readProviderServiceConfig(config).direct
    const tools = getService<ProviderToolsApiLike>(ctx, 'tools')
    const driver = createProviderDriver({
      ctx,
      ...(debug ? { debug: true } : {}),
      directOf: (id) => direct[id],
    })
    const bootstrap = createProviderBootstrap()
    const service = createProviderService({
      config,
      driver,
      ...(tools !== undefined ? { tools } : {}),
      bootstrap,
    })
    if (!provide(ctx, CONTEXT_PROVIDER_SERVICE, service)) return
    const scopeModule = import('@deepseek-ai/dsh-scope')
      .then((module) => module.createScope)
      .catch(() => undefined)
    interface AgentBinding {
      readonly agent: unknown
      readonly scope: { readonly ctx: { readonly tools?: ProviderToolsApiLike; readonly skills?: unknown }; dispose?(): Promise<void> | void }
      restrictDispose: (() => void) | undefined
      denyKey: string
      readonly scopedSkills: Map<string, { readonly root: string | undefined; readonly disposers: (() => void)[] }>
    }
    const agentBindings = new Map<string, AgentBinding>()
    const agentIdOf = (agent: unknown): string => isObject(agent) && typeof agent['id'] === 'string' ? agent['id'] : ''
    const ensureAgentBinding = async (agent: unknown): Promise<AgentBinding | undefined> => {
      const agentId = agentIdOf(agent)
      if (agentId === '') return undefined
      const existing = agentBindings.get(agentId)
      if (existing !== undefined) return existing
      const createScope = await scopeModule
      if (createScope === undefined) return undefined
      try {
        const scope = createScope(ctx, agent)
        const binding: AgentBinding = {
          agent,
          scope: scope as AgentBinding['scope'],
          restrictDispose: undefined,
          denyKey: '',
          scopedSkills: new Map(),
        }
        agentBindings.set(agentId, binding)
        return binding
      } catch {
        return undefined
      }
    }
    const refreshAgentBinding = (agentId: string, agent: unknown, binding: AgentBinding): void => {
      const api = binding.scope.ctx.tools
      if (api === undefined || typeof api.restrict !== 'function') return
      const allTools = tools?.getAll?.(agent) ?? []
      const agentProjectRoot = cwdOfAgent(agent)
      const denyList = computeAgentToolDeny({
        agentId,
        allTools,
        instances: service.lifecycle.instancesSnapshot(),
        ...(agentProjectRoot !== undefined ? { agentProjectRoot } : {}),
        denyOf: (providerId) => service.registry.get(providerId)?.manifest.tools?.deny ?? [],
      })
      const key = denyList.join('\n')
      if (key === binding.denyKey) return
      try { binding.restrictDispose?.() } catch { /* ignore */ }
      binding.restrictDispose = undefined
      binding.denyKey = key
      if (denyList.length === 0) return
      try {
        binding.restrictDispose = api.restrict({ deny: denyList })
      } catch {
        /* scope restriction failure must not fail provider startup */
      }
    }
    const refreshAllAgentRestrictions = (): void => {
      for (const [agentId, binding] of agentBindings) refreshAgentBinding(agentId, binding.agent, binding)
    }
    const releaseAgentBinding = async (agentId: string): Promise<void> => {
      const binding = agentBindings.get(agentId)
      if (binding === undefined) return
      agentBindings.delete(agentId)
      try { binding.restrictDispose?.() } catch { /* ignore */ }
      for (const entry of binding.scopedSkills.values()) {
        for (let index = entry.disposers.length - 1; index >= 0; index -= 1) {
          try { entry.disposers[index]?.() } catch { /* keep releasing scoped skills */ }
        }
      }
      binding.scopedSkills.clear()
      try { await binding.scope.dispose?.() } catch { /* ignore */ }
    }
    for (const pack of packs) {
      try {
        service.registerProvider(pack)
      } catch (error) {
        warn(ctx, `could not register ${pack.manifest.id}: ${describeError(error)}`)
      }
    }
    if (typeof ctx.on === 'function') {
      try {
        ctx.on('agent/created', (payload: unknown) => {
          const agent = isObject(payload) && isObject(payload['agent']) ? payload['agent'] : undefined
          void ensureAgentBinding(agent).then(() => refreshAllAgentRestrictions())
        })
        ctx.on('agent/disposed', (payload: unknown) => {
          const agent = isObject(payload) && isObject(payload['agent']) ? payload['agent'] : undefined
          const sessionId = typeof agent?.['id'] === 'string'
            ? agent['id']
            : isObject(agent?.['session']) && typeof agent['session']['id'] === 'string'
              ? agent['session']['id']
              : ''
          if (sessionId !== '') {
            void service.stopSession(sessionId)
              .then(async () => {
                await releaseAgentBinding(sessionId)
                refreshAllAgentRestrictions()
              })
              .catch(() => undefined)
          }
        })
      } catch (error) {
        warn(ctx, `could not register agent/disposed cleanup: ${describeError(error)}`)
      }
    }
    if (packs.length === 0) return

    const autoStart = raw['autoStart'] !== false
    if (autoStart && typeof ctx.on === 'function') {
      const startTimeoutMs = positiveInt(raw['startTimeoutMs'], DEFAULT_START_TIMEOUT_MS)
      try {
        ctx.on('agent/pre-step', async (payload: unknown, next: () => unknown) => {
          // agent/pre-step is a waterfall: we must always call next() and return
          // its decision, otherwise the step loses its decision (undefined).
          const decision = await next()
          try {
            if (decision === null || typeof decision !== 'object' || (decision as { kind?: unknown }).kind !== 'enter') {
              return decision
            }
            const sessionId = sessionIdOf(payload)
            const agent = isObject(payload) && isObject(payload['agent']) ? payload['agent'] : undefined
            const projectRoot = cwdOfAgent(agent)
            const agentBinding = agent !== undefined ? await ensureAgentBinding(agent) : undefined
            const tasks: ReturnType<typeof service.startProvider>[] = []
            for (const pack of service.registry.list()) {
              const bootstrapId = pack.manifest.bootstrap
              const providerRoot = bootstrapId !== undefined && projectRoot !== undefined
                ? resolveBootstrapRoot(bootstrapId, projectRoot)
                : projectRoot
              if (bootstrapId !== undefined && providerRoot !== undefined) {
                const progress = bootstrap.get(bootstrapId, providerRoot)
                if (progress?.state !== 'ready') {
                  void bootstrap.ensure(bootstrapId, providerRoot)
                    .then((next) => {
                      if (next?.state === 'needs-install' && next.install !== undefined && installConsent[bootstrapId] === true) {
                        return bootstrap.install(bootstrapId, providerRoot)
                      }
                      return next
                    })
                    .catch(() => undefined)
                  if (bootstrap.isGated(bootstrapId)) continue
                }
              }
              const scopedSkills = agentBinding?.scope.ctx.skills
              const useScopedSkills = (pack.manifest.scope === 'project' || pack.manifest.scope === 'global')
                && scopedSkills !== undefined
                && Array.isArray(pack.manifest.skills) && pack.manifest.skills.length > 0
              tasks.push(service.startProvider(pack.manifest.id, {
                scope: pack.manifest.scope,
                ...(sessionId !== '' ? { sessionId } : {}),
                ...(providerRoot !== undefined ? { projectRoot: providerRoot } : {}),
                ...(pack.manifest.scope === 'session' && agentBinding?.scope.ctx.skills !== undefined ? { skills: agentBinding.scope.ctx.skills } : {}),
                ...(useScopedSkills ? { skipSkills: true } : {}),
              }))
            }
            let timer: ReturnType<typeof setTimeout> | undefined
            try {
              await Promise.race([
                Promise.allSettled(tasks),
                new Promise<void>((resolve) => {
                  timer = setTimeout(resolve, startTimeoutMs)
                  timer.unref?.()
                }),
              ])
            } finally {
              if (timer !== undefined) clearTimeout(timer)
            }
            if (agentBinding !== undefined) {
              const scopedSkills = agentBinding.scope.ctx.skills
              if (scopedSkills !== undefined && typeof (scopedSkills as { register?: unknown }).register === 'function') {
                for (const pack of service.registry.list()) {
                  if ((pack.manifest.scope !== 'project' && pack.manifest.scope !== 'global') || !Array.isArray(pack.manifest.skills) || pack.manifest.skills.length === 0) continue
                  if (service.lifecycle.stateOf(pack.manifest.id) !== 'ready') continue
                  const bootstrapId = pack.manifest.bootstrap
                  const providerRoot = pack.manifest.scope === 'project'
                    ? (bootstrapId !== undefined && projectRoot !== undefined ? resolveBootstrapRoot(bootstrapId, projectRoot) : projectRoot)
                    : undefined
                  const existing = agentBinding.scopedSkills.get(pack.manifest.id)
                  if (existing !== undefined && existing.root === providerRoot) continue
                  if (existing !== undefined) {
                    for (let index = existing.disposers.length - 1; index >= 0; index -= 1) {
                      try { existing.disposers[index]?.() } catch { /* ignore */ }
                    }
                    agentBinding.scopedSkills.delete(pack.manifest.id)
                  }
                  const disposers: (() => void)[] = []
                  try {
                    const running = service.lifecycle.snapshot().find((instance) => instance.id === pack.manifest.id
                      && instance.state === 'ready'
                      && (pack.manifest.scope !== 'project'
                        || (providerRoot !== undefined && instance.projectRoot !== undefined
                          && normalizeProjectRoot(instance.projectRoot) === normalizeProjectRoot(providerRoot))))
                    await registerDeclaredSkills(
                      pack,
                      scopedSkills as Parameters<typeof registerDeclaredSkills>[1],
                      disposers,
                      debug,
                      running?.serverName ?? pack.manifest.id,
                    )
                    agentBinding.scopedSkills.set(pack.manifest.id, { root: providerRoot, disposers })
                  } catch (error) {
                    for (let index = disposers.length - 1; index >= 0; index -= 1) {
                      try { disposers[index]?.() } catch { /* ignore */ }
                    }
                    warn(ctx, `could not register agent-scoped skills for ${pack.manifest.id}: ${describeError(error)}`)
                  }
                }
              }
            }
            refreshAllAgentRestrictions()
            if (debug) {
              for (const provider of service.status().providers) {
                debugLog(true, `pre-step ${provider.id}: state=${provider.state} error=${provider.lastError ?? 'none'}`)
              }
            }
          } catch (error) {
            warn(ctx, `pre-step provider start failed: ${describeError(error)}`)
            debugLog(debug, `pre-step provider start failed: ${describeError(error)}`)
          }
          return decision
        })
      } catch (error) {
        warn(ctx, `could not register agent/pre-step: ${describeError(error)}`)
      }
    }

    const idleMs = readProviderServiceConfig(raw).idleMs
    const interval = positiveInt(raw['sweepIntervalMs'], Math.min(60_000, Math.max(1_000, Math.floor(idleMs / 2) || 30_000)))
    const timer = setInterval(() => {
      void service.idleSweep().then(() => refreshAllAgentRestrictions()).catch(() => undefined)
    }, interval)
    timer.unref?.()
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => {
        clearInterval(timer)
        void service.stopAll().catch(() => undefined)
      }, 'context-provider: lifecycle')
    }
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-provider] failed to activate: ${describeError(error)}`)
    } catch {
      /* ignore */
    }
  }
}
