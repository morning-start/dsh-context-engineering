import type { ProviderInstance } from './lifecycle.js'

export interface AgentToolDenyInput {
  readonly agentId: string
  readonly allTools: readonly { readonly name?: string }[]
  readonly instances: readonly ProviderInstance[]
  /** Manifest tools.deny (raw tool names) for a provider id. */
  readonly denyOf: (providerId: string) => readonly string[]
}

/**
 * Per-agent visibility for session-scoped providers: hide every other session's
 * MCP tools and apply the own instance's manifest tools.deny.
 */
export function computeAgentToolDeny(input: AgentToolDenyInput): string[] {
  const allInstances = input.instances.filter((instance) => instance.scope === 'session' && instance.state === 'ready')
  const ownInstances = allInstances.filter((instance) => instance.sessionId === input.agentId)
  const ownServerNames = new Set(ownInstances.map((instance) => instance.serverName ?? instance.id))
  const deny = new Set<string>()
  for (const instance of allInstances) {
    const serverName = instance.serverName ?? instance.id
    if (ownServerNames.has(serverName)) continue
    const prefix = `mcp__${serverName}__`
    for (const tool of input.allTools) {
      if (typeof tool.name === 'string' && tool.name.startsWith(prefix)) deny.add(tool.name)
    }
  }
  for (const instance of ownInstances) {
    const serverName = instance.serverName ?? instance.id
    for (const raw of input.denyOf(instance.id)) deny.add(`mcp__${serverName}__${raw}`)
  }
  return [...deny].sort()
}
