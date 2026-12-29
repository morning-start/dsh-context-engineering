/**
 * @morning-start/dsh-context-tool-output
 *
 * Row 5 of the Context Engineering bundle (optional). Provides the
 * `contextToolOutput` service: an ordered interceptor pipeline plus a
 * deterministic truncation interceptor. It owns its own control-plane surface
 * and never writes session history or the claim store.
 *
 * Registers a `tools/post-execute` waterfall: accepted results pass through the
 * pipeline, text blocks are replaced when changed and non-text blocks are kept.
 * The hook can be disabled, or tool names excluded, through `hook` config.
 */
import { randomUUID } from 'node:crypto'
import { errorMessage, getService, makeInjection, provideService, sessionIdOf, type ContextCore, type DshPluginContext } from '@morning-start/dsh-context-core'
import { createContextModeIndexInterceptor, type ToolExecutorLike } from './context-mode.js'
import { createReadDenyHook, createToolPostExecuteHook, textContentOf } from './hook.js'
import { runContextModeHook } from './context-mode-hooks.js'
import { createContextModeSessionHooks } from './session-hooks.js'
import { createToolOutputService, CONTEXT_TOOL_OUTPUT_SERVICE } from './service.js'
import {
  createToolOutputContextStrategy,
  TOOL_OUTPUT_CONTEXT_STAGE,
  TOOL_OUTPUT_CONTEXT_STRATEGY_ID,
} from './context-strategy.js'

export * from './context-mode.js'
export * from './context-mode-hooks.js'
export * from './session-hooks.js'
export * from './hook.js'
export * from './truncate.js'
export * from './pipeline.js'
export * from './service.js'
export * from './context-strategy.js'

export const name = 'dsh-context-tool-output'
export const inject: readonly string[] = ['contextCore']

function warn(ctx: DshPluginContext, message: string): void {
  try {
    ctx.logger?.warn?.(`[dsh-context-tool-output] ${message}`)
  } catch {
    /* ignore */
  }
}

export function apply(ctx: DshPluginContext, config?: unknown): void {
  try {
    const core = getService<ContextCore>(ctx, 'contextCore')
    const service = createToolOutputService({
      ...(config !== undefined ? { config } : {}),
      ...(core?.context !== undefined ? { contextPipeline: core.context } : {}),
    })
    provideService(ctx, CONTEXT_TOOL_OUTPUT_SERVICE, service)
    if (core !== undefined && service.config.contextStore.enabled) {
      const registerStrategy = (): (() => void) => {
        if (core.context.listStrategies(TOOL_OUTPUT_CONTEXT_STAGE).some((strategy) => strategy.id === TOOL_OUTPUT_CONTEXT_STRATEGY_ID)) {
          return () => undefined
        }
        return core.context.registerStrategy(createToolOutputContextStrategy({
          minChars: service.config.contextStore.minChars,
          previewChars: service.config.contextStore.previewChars,
        }))
      }
      if (typeof ctx.effect === 'function') {
        ctx.effect(registerStrategy, 'context-tool-output: context store strategy')
      } else {
        registerStrategy()
      }
    }
    const contextMode = service.config.contextMode
    if (contextMode.enabled) {
      let contextModeTools: ToolExecutorLike | undefined
      const mount = (toolsCtx: DshPluginContext): void => {
        const tools = getService<ToolExecutorLike>(toolsCtx, 'tools') ?? getService<ToolExecutorLike>(ctx, 'tools')
        if (tools === undefined || typeof tools.execute !== 'function') {
          warn(ctx, 'contextMode.enabled is true but the host tools service is unavailable; large outputs will only be truncated')
          return
        }
        contextModeTools = tools
        try {
          service.registerInterceptor(
            createContextModeIndexInterceptor({
              tools,
              serverName: contextMode.serverName,
              replaceTriggerBytes: contextMode.replaceTriggerBytes,
              errorPreviewChars: contextMode.errorPreviewChars,
            }),
          )
        } catch (error) {
          warn(ctx, `could not register Context Mode interceptor: ${errorMessage(error)}`)
        }
      }
      // `tools` may not be active yet while this row mounts; wait for it instead of silently skipping.
      if (typeof ctx.inject === 'function') {
        try {
          ctx.inject(['tools'], (toolsCtx) => mount(toolsCtx))
        } catch (error) {
          warn(ctx, `could not wait for the tools service: ${errorMessage(error)}`)
        }
      } else {
        mount(ctx)
      }
      const sessionHooks = createContextModeSessionHooks({
        runHook: async (input) => {
          if (input.cwd === undefined) return ''
          return runContextModeHook({
            cwd: input.cwd,
            sessionId: input.sessionId,
            event: input.event,
            fields: input.fields ?? {},
            serverName: contextMode.serverName,
            implementation: contextModeImplementationOf(ctx),
          })
        },
        callTool: async (call) => {
          if (contextModeTools === undefined || call.agent === undefined) return ''
          return callContextModeTool(contextModeTools, call.agent, contextMode.serverName, call.toolName, call.arguments)
        },
      })
      if (typeof ctx.on === 'function') {
        const registerSessionEvents = (): (() => void) => {
          const disposers: (() => void)[] = []
          const inbox = ctx.on?.('agent/inbox/claimed', (payload: unknown) => {
            const agent = agentOf(payload)
            const message = isObject(payload) && isObject(payload['message']) ? payload['message'] : undefined
            if (message === undefined || !isObject(message['source']) || message['source']['kind'] !== 'user') return
            const prompt = messageText(message).trim()
            if (prompt === '') return
            sessionHooks.onPrompt(sessionIdOf(payload), prompt, cwdOfAgent(agent))
          })
          if (typeof inbox === 'function') disposers.push(inbox as () => void)
          const sessionEvent = ctx.on?.('session/event', (session: unknown, event: unknown) => {
            if (!isObject(event) || event['type'] !== 'compaction/end') return
            const sessionId = typeof session === 'string'
              ? session
              : isObject(session) && typeof session['id'] === 'string' ? session['id'] : ''
            sessionHooks.onCompaction(sessionId, cwdOfSession(session))
          })
          if (typeof sessionEvent === 'function') disposers.push(sessionEvent as () => void)
          const resultEvent = ctx.on?.('tools/result', (exec: unknown, result: unknown) => {
            const agent = agentOf(exec)
            service.observeResult({
              isError: isObject(result) && result['isError'] === true,
              ...(agent !== undefined ? { meta: { agent } } : {}),
            })
          })
          if (typeof resultEvent === 'function') disposers.push(resultEvent as () => void)
          return () => { for (const dispose of disposers) dispose() }
        }
        if (typeof ctx.effect === 'function') {
          ctx.effect(registerSessionEvents, 'context-tool-output: context-mode session hooks')
        } else {
          registerSessionEvents()
        }
      }
      if (core !== undefined && typeof core.registerPhase === 'function') {
        const registerSessionPhase = (): (() => void) => core.registerPhase({
          id: 'context-tool-output:context-mode-session',
          order: 40,
          async run(context) {
            const agent = agentOf(context.payload)
            const cwd = cwdOfAgent(agent)
            const messages = await sessionHooks.messagesFor(context.sessionId, {
              ...(cwd !== undefined ? { cwd } : {}),
              ...(agent !== undefined ? { agent } : {}),
            })
            if (messages.length === 0) return {}
            return {
              injections: [makeInjection({
                slot: 'context-mode:session',
                id: `context-mode-session-${randomUUID()}`,
                kind: 'dsh-context-tool-output',
                form: 'context-mode-session',
                priority: 15,
                text: messages.join('\n\n'),
              })],
            }
          },
        })
        if (typeof ctx.effect === 'function') {
          ctx.effect(registerSessionPhase, 'context-tool-output: context-mode session phase')
        } else {
          registerSessionPhase()
        }
      }
    }
    if (service.config.hook.enabled && typeof ctx.on === 'function') {
      const handler = createToolPostExecuteHook({ service, excludeTools: service.config.hook.excludeTools })
      const register = (): unknown => ctx.on?.('tools/post-execute', handler)
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          const dispose = register()
          return () => {
            if (typeof dispose === 'function') dispose()
          }
        }, 'context-tool-output: post-execute hook')
      } else {
        register()
      }
    }
    if (service.config.contextMode.enabled && typeof ctx.on === 'function') {
      const readHandler = createReadDenyHook({
        serverName: service.config.contextMode.serverName,
        readDenyBytes: service.config.contextMode.readDenyBytes,
      })
      const registerRead = (): unknown => ctx.on?.('tools/pre-execute', readHandler)
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          const dispose = registerRead()
          return () => {
            if (typeof dispose === 'function') dispose()
          }
        }, 'context-tool-output: pre-execute read deny')
      } else {
        registerRead()
      }
    }
  } catch (error) {
    try {
      ctx.logger?.error?.(`[dsh-context-tool-output] failed to activate: ${errorMessage(error)}`)
    } catch {
      /* ignore */
    }
  }
}

let hookToolSequence = 0

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function agentOf(value: unknown): unknown {
  return isObject(value) && value['agent'] !== undefined ? value['agent'] : undefined
}

/**
 * The provider registry is the source of truth for which context-mode
 * implementation the user selected. A direct-tools pack means context-moon;
 * anything else keeps the upstream hook runner.
 */
function contextModeImplementationOf(ctx: DshPluginContext): 'context-mode' | 'context-moon' {
  const provider = getService<{ readonly registry?: { get?(id: string): unknown } }>(ctx, 'contextProvider')
  const pack = provider?.registry?.get?.('context-mode')
  return isObject(pack) && pack['directTools'] !== undefined ? 'context-moon' : 'context-mode'
}

function cwdOfAgent(agent: unknown): string | undefined {
  if (!isObject(agent)) return undefined
  if (typeof agent['cwd'] === 'string' && agent['cwd'] !== '') return agent['cwd']
  if (isObject(agent['session'])) return cwdOfSession(agent['session'])
  return undefined
}

function cwdOfSession(session: unknown): string | undefined {
  if (!isObject(session)) return undefined
  if (typeof session['cwd'] === 'string' && session['cwd'] !== '') return session['cwd']
  if (typeof session['workingDirectory'] === 'string' && session['workingDirectory'] !== '') return session['workingDirectory']
  return undefined
}

function messageText(message: Record<string, unknown>): string {
  const content = message['content']
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (typeof part === 'string' ? part : isObject(part) && typeof part['text'] === 'string' ? part['text'] : ''))
    .filter((text) => text !== '')
    .join('\n')
}

async function callContextModeTool(
  tools: ToolExecutorLike,
  agent: unknown,
  serverName: string,
  toolName: string,
  args: Readonly<Record<string, unknown>>,
): Promise<string> {
  let batch: unknown
  try {
    batch = await tools.execute({
      calls: [{
        type: 'tool-call',
        id: `context-engineering-sessionhook-${++hookToolSequence}`,
        name: `mcp__${serverName}__${toolName}`,
        arguments: JSON.stringify(args),
      }],
      agent,
    })
  } catch {
    return ''
  }
  const results = isObject(batch) && Array.isArray(batch['results']) ? batch['results'] : []
  const first = results[0]
  const outcome = isObject(first) && isObject(first['result']) && ('isError' in first['result'] || 'content' in first['result'])
    ? first['result']
    : first
  if (!isObject(outcome) || outcome['isError'] === true || outcome['error'] !== undefined) return ''
  return textContentOf(outcome['content']) ?? ''
}
