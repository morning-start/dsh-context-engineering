import { getService, type DshPluginContext } from '@morning-start/dsh-context-core'
import type { ProviderPack } from '@morning-start/dsh-context-provider-sdk'
import type { ProviderDriver, ProviderRuntimeContext, ProviderStartResult } from './lifecycle.js'

/**
 * Host adapter for providers that declare an MCP server. The host service
 * `mcpClientHost` owns validation, tool registration and disposal; this driver
 * only maps a provider manifest into a server config and holds the instance
 * until the provider lifecycle stops it. Skills-only providers are not wired
 * to a host driver yet and fail with an explicit reason instead of pretending
 * to be ready.
 */

interface McpServerInstanceLike {
  readonly ready?: Promise<unknown>
  dispose?(): Promise<unknown> | unknown
}

interface McpClientHostLike {
  validate?(input: unknown, path: readonly string[]): unknown
  mount?(config: unknown): McpServerInstanceLike | undefined | null
}

export interface ProviderDriverOptions {
  readonly ctx: DshPluginContext
  readonly debug?: boolean
}

interface McpHandle {
  readonly kind: 'mcp'
  readonly serverName: string
  readonly instance: McpServerInstanceLike
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Manifest → `mcpClientHost.validate()` input. Only defined fields are included. */
export function mcpInputOf(pack: ProviderPack): Record<string, unknown> {
  const mcp = pack.manifest.mcp
  if (mcp === undefined) throw new Error(`provider ${pack.manifest.id} declares no mcp server`)
  const input: Record<string, unknown> = {
    serverName: pack.manifest.id,
    transport: mcp.transport,
  }
  if (mcp.transport === 'stdio') {
    if (mcp.command !== undefined) input['command'] = mcp.command
    if (mcp.args !== undefined) input['args'] = [...mcp.args]
    if (mcp.env !== undefined) input['env'] = { ...mcp.env }
  } else {
    if (mcp.url !== undefined) input['url'] = mcp.url
    if (mcp.headers !== undefined) input['headers'] = { ...mcp.headers }
  }
  if (mcp.toolLoading !== undefined) input['toolLoading'] = mcp.toolLoading
  return input
}

export function createProviderDriver(options: ProviderDriverOptions): ProviderDriver {
  return {
    async start(pack: ProviderPack, context: ProviderRuntimeContext): Promise<ProviderStartResult> {
      const manifest = pack.manifest
      if (manifest.mcp === undefined) {
        if (manifest.skills !== undefined && manifest.skills.length > 0) {
          return {
            ok: false,
            reason: 'skills-driver-unavailable',
            message: 'skills-only providers are not wired to a host driver yet',
          }
        }
        return { ok: false, reason: 'provider-has-no-runtime', message: 'provider declares neither mcp nor skills' }
      }
      const host = getService<McpClientHostLike>(options.ctx, 'mcpClientHost')
      if (host === undefined || typeof host.mount !== 'function') {
        return { ok: false, reason: 'mcp-client-host-unavailable', message: 'the host does not expose mcpClientHost' }
      }
      let config: unknown = mcpInputOf(pack)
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
      const handle: McpHandle = { kind: 'mcp', serverName: manifest.id, instance }
      return { ok: true, handle }
    },

    async stop(pack: ProviderPack, handle: unknown): Promise<void> {
      void pack
      if (!isObject(handle) || handle['kind'] !== 'mcp') return
      const instance = handle['instance']
      if (isObject(instance) && typeof instance['dispose'] === 'function') {
        await (instance['dispose'] as () => Promise<unknown> | unknown)()
      }
    },
  }
}
