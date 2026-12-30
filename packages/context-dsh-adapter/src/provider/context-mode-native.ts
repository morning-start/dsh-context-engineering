import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import {
  contextModeDistribution,
  contextModeImplementationSupported,
  contextModeNativeCommand,
  selectContextModeImplementation,
  type ContextModeImplementation,
} from '@morning-start/dsh-context-core'

type Env = Readonly<Record<string, string | undefined>>

function envPathOf(env: Env): string {
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === 'path' && typeof value === 'string') return value
  }
  return ''
}

function commandIsAvailable(command: string, platform: string, env: Env): boolean {
  if (command === '') return false
  if (isAbsolute(command) || command.includes('/') || command.includes('\\')) return existsSync(command)
  const names = platform === 'win32' && !/\.(exe|cmd|bat|com)$/i.test(command)
    ? [command, `${command}.exe`]
    : [command]
  const separator = platform === 'win32' ? ';' : ':'
  return envPathOf(env).split(separator)
    .map((entry) => entry.trim().replace(/^["']|["']$/g, ''))
    .filter((entry) => entry !== '')
    .some((entry) => names.some((name) => existsSync(join(entry, name))))
}

/**
 * Whether the native context-moon binary is present. Availability is checked
 * before making it the default: a missing binary must not make the provider
 * expose 9 ctx_* tools that can only fail to spawn.
 */
export function contextModeNativeAvailable(
  platform: string = process.platform,
  arch: string = process.arch,
  env: Env = process.env,
): boolean {
  if (!contextModeImplementationSupported(platform, arch)) return false
  const distribution = contextModeDistribution(platform, arch, 'context-moon')
  if (distribution.implementation !== 'context-moon') return false
  return commandIsAvailable(contextModeNativeCommand(distribution, env), platform, env)
}

/** Preferred implementation when no explicit choice is configured. */
export function contextModeDefaultImplementation(
  platform: string = process.platform,
  arch: string = process.arch,
  env: Env = process.env,
): ContextModeImplementation {
  return selectContextModeImplementation(undefined, platform, arch, contextModeNativeAvailable(platform, arch, env))
}

/** Explicit selection wins; absent/unknown values follow the availability default. */
export function resolveContextModeImplementation(
  value: unknown,
  platform: string = process.platform,
  arch: string = process.arch,
  env: Env = process.env,
): ContextModeImplementation {
  return selectContextModeImplementation(value, platform, arch, contextModeNativeAvailable(platform, arch, env))
}
