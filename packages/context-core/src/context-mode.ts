/**
 * Distribution selection for the built-in `context-mode` provider.
 *
 * context-moon v0.1.0 ships native binaries through GitHub Releases for
 * Windows x64 and Linux x64 (glibc 2.34+). Other platforms stay on the
 * upstream Node implementation so the bundle does not become unavailable.
 */
export const CONTEXT_MOON_VERSION = '0.1.0'
export const CONTEXT_MODE_UPSTREAM_VERSION = '2.2.24'

export type ContextModeImplementation = 'context-mode' | 'context-moon'

export interface ContextMoonDistribution {
  readonly implementation: 'context-moon'
  readonly launch: 'native'
  readonly version: string
  readonly title: string
  /** Executable name on PATH for the current platform. */
  readonly command: string
}

export interface ContextModeUpstreamDistribution {
  readonly implementation: 'context-mode'
  readonly launch: 'node'
  readonly packageName: 'context-mode'
  readonly packageSpec: string
  readonly version: string
  readonly entry: string
  readonly minNodeVersion: string
  readonly title: string
}

export type ContextModeDistribution = ContextMoonDistribution | ContextModeUpstreamDistribution

export interface ContextModeLaunch {
  readonly command: string
  readonly args: readonly string[]
}

const CONTEXT_MODE_UPSTREAM: ContextModeUpstreamDistribution = Object.freeze({
  implementation: 'context-mode',
  launch: 'node',
  packageName: 'context-mode',
  packageSpec: `context-mode@${CONTEXT_MODE_UPSTREAM_VERSION}`,
  version: CONTEXT_MODE_UPSTREAM_VERSION,
  entry: 'cli.mjs',
  minNodeVersion: '24.15.0',
  title: 'Context Mode',
})

function contextMoon(platform: string): ContextMoonDistribution {
  return Object.freeze({
    implementation: 'context-moon',
    launch: 'native',
    version: CONTEXT_MOON_VERSION,
    title: 'Context Moon',
    command: platform === 'win32' ? 'context-moon.exe' : 'context-moon',
  })
}

export function contextModeImplementationSupported(platform: string, arch: string): boolean {
  return (platform === 'win32' || platform === 'linux') && arch === 'x64'
}

export function normalizeContextModeImplementation(value: unknown): ContextModeImplementation {
  return value === 'context-moon' ? 'context-moon' : 'context-mode'
}

/**
 * Resolve a configured implementation. Explicit values win; an absent or
 * unknown value chooses context-moon only when it is supported and the host
 * reports its native binary as available (otherwise upstream).
 */
export function selectContextModeImplementation(
  value: unknown,
  platform: string,
  arch: string,
  nativeAvailable: boolean,
): ContextModeImplementation {
  const supported = contextModeImplementationSupported(platform, arch)
  if (value === 'context-mode') return 'context-mode'
  if (value === 'context-moon') return supported ? 'context-moon' : 'context-mode'
  return supported && nativeAvailable ? 'context-moon' : 'context-mode'
}

/** Resolve the selected implementation; unsupported shells fall back upstream. */
export function contextModeDistribution(
  platform: string,
  arch: string,
  implementation: ContextModeImplementation = 'context-mode',
): ContextModeDistribution {
  return implementation === 'context-moon' && contextModeImplementationSupported(platform, arch)
    ? contextMoon(platform)
    : CONTEXT_MODE_UPSTREAM
}

/** Explicit binary override, matching context-moon's own `CONTEXT_MOON_BIN`. */
export function contextModeNativeCommand(
  distribution: ContextMoonDistribution,
  env: Readonly<Record<string, string | undefined>> = {},
): string {
  const override = env['CONTEXT_MOON_BIN']?.trim() ?? ''
  return override === '' ? distribution.command : override
}

/** Build the MCP server or hook launch, keeping provider and hook in lockstep. */
export function contextModeLaunch(
  distribution: ContextModeDistribution,
  kind: 'server' | 'hook',
  env: Readonly<Record<string, string | undefined>> = {},
): ContextModeLaunch {
  const args = [kind, '--agent', 'claude-code']
  if (distribution.implementation === 'context-moon') {
    return { command: contextModeNativeCommand(distribution, env), args }
  }
  return { command: 'npx', args: ['--yes', distribution.packageSpec, ...args] }
}
