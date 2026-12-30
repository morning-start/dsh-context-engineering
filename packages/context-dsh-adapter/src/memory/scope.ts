import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  resolveMemoryScopeKey,
  workspaceScopeKey,
  type MemoryService,
} from '@morning-start/dsh-context-memory'
import { getService, type DshPluginContext } from '../context.js'

/**
 * Host-only workspace scope resolution. The memory core stays independent of
 * DSH; this adapter reads the working directory service and session fields,
 * then hands the canonical directory to the SDK's stable scope-key builder.
 */

interface WorkingDirectoryService {
  get?(session: unknown): unknown
  ensure?(agent: unknown, signal?: unknown): Promise<unknown> | unknown
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function agentOf(container: unknown): Record<string, unknown> | undefined {
  if (!isObject(container)) return undefined
  if (isObject(container['agent'])) return container['agent']
  return container
}

function sessionOf(agent: unknown): Record<string, unknown> | undefined {
  if (!isObject(agent) || !isObject(agent['session'])) return undefined
  return agent['session']
}

function cwdFromAgent(agent: unknown): string | undefined {
  if (!isObject(agent)) return undefined
  const direct = nonEmpty(agent['cwd'])
  if (direct !== undefined) return direct
  const session = sessionOf(agent)
  if (session === undefined) return undefined
  const sessionCwd = nonEmpty(session['cwd']) ?? nonEmpty(session['workingDirectory'])
  if (sessionCwd !== undefined) return sessionCwd
  const header = isObject(session['header']) ? session['header'] : undefined
  return header !== undefined ? nonEmpty(header['cwd']) : undefined
}

function canonicalDirectory(cwd: string): string {
  const absolute = resolve(cwd)
  try {
    return realpathSync.native(absolute)
  } catch {
    return absolute
  }
}

function signalOf(container: unknown): unknown {
  return isObject(container) && container['signal'] !== undefined ? container['signal'] : undefined
}

/**
 * Resolve `w:<canonical path>` for a session-bearing payload or tool exec.
 * Prefer the host working-directory service, then fall back to session cwd
 * fields. Returns undefined when no directory can be trusted.
 */
export async function resolveWorkspaceScope(
  ctx: DshPluginContext | undefined,
  container: unknown,
  signal: unknown = signalOf(container),
): Promise<string | undefined> {
  const agent = agentOf(container)
  if (agent === undefined) return undefined
  const service = ctx !== undefined ? getService<WorkingDirectoryService>(ctx, 'workingDirectory') : undefined
  if (service !== undefined) {
    if (typeof service.ensure === 'function') {
      try {
        const cwd = nonEmpty(await service.ensure(agent, signal))
        if (cwd !== undefined) return workspaceScopeKey(canonicalDirectory(cwd))
      } catch {
        /* fall through to the service's read-only getter and session fields */
      }
    }
    if (typeof service.get === 'function') {
      try {
        const cwd = nonEmpty(service.get(sessionOf(agent) ?? agent))
        if (cwd !== undefined) return workspaceScopeKey(canonicalDirectory(cwd))
      } catch {
        /* fall through to session fields */
      }
    }
  }
  const cwd = cwdFromAgent(agent)
  return cwd === undefined ? undefined : workspaceScopeKey(canonicalDirectory(cwd))
}

/** Apply the explicit-scope override and wildcard fallback rules for host operations. */
export async function resolveHostMemoryScope(
  ctx: DshPluginContext | undefined,
  service: Pick<MemoryService, 'config'>,
  container: unknown,
  signal?: unknown,
): Promise<string> {
  const runtimeScope = await resolveWorkspaceScope(ctx, container, signal)
  return resolveMemoryScopeKey(service.config.defaultScopeKey, runtimeScope)
}
