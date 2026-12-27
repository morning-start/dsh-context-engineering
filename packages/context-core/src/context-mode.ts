/**
 * Distribution selection for the built-in `context-mode` provider.
 *
 * context-moon is a MoonBit-native drop-in replacement for Context Mode, but
 * its published 0.1.0 artifact only carries a Windows x64 binary. Keep the
 * upstream Node implementation on every other platform so the suite does not
 * trade a cross-platform provider for a platform-specific one.
 */

export const CONTEXT_MOON_VERSION = '0.1.0'
export const CONTEXT_MODE_UPSTREAM_VERSION = '2.2.24'

export interface ContextModeDistribution {
  readonly implementation: 'context-moon' | 'context-mode'
  readonly packageName: 'context-moon' | 'context-mode'
  readonly packageSpec: string
  readonly version: string
  readonly entry: string
  readonly minNodeVersion: string
  readonly title: string
}

const CONTEXT_MOON: ContextModeDistribution = Object.freeze({
  implementation: 'context-moon',
  packageName: 'context-moon',
  packageSpec: `context-moon@${CONTEXT_MOON_VERSION}`,
  version: CONTEXT_MOON_VERSION,
  entry: 'bin/context-mode.js',
  minNodeVersion: '18.0.0',
  title: 'Context Moon',
})

const CONTEXT_MODE_UPSTREAM: ContextModeDistribution = Object.freeze({
  implementation: 'context-mode',
  packageName: 'context-mode',
  packageSpec: `context-mode@${CONTEXT_MODE_UPSTREAM_VERSION}`,
  version: CONTEXT_MODE_UPSTREAM_VERSION,
  entry: 'cli.mjs',
  minNodeVersion: '24.15.0',
  title: 'Context Mode',
})

/** Use the native replacement where it is published, upstream everywhere else. */
export function contextModeDistribution(platform: string, arch: string): ContextModeDistribution {
  return platform === 'win32' && arch === 'x64' ? CONTEXT_MOON : CONTEXT_MODE_UPSTREAM
}
