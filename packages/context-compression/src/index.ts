/**
 * @morning-start/dsh-context-compression
 *
 * Host-independent compression domain: algorithms, engine, policy, registry,
 * bookmarks, per-session algorithm state, the digest strategy and config.
 * The DSH row (`dsh-context-compression`), the `contextCompression` service,
 * host tools and session-surface replacement live in
 * `@morning-start/dsh-context-dsh-adapter`.
 */
export * from './registry.js'
export * from './policy.js'
export * from './auto-state.js'
export * from './algorithms.js'
export * from './bookmarks.js'
export * from './engine.js'
export * from './context-strategy.js'
export * from './config.js'
export * from './state.js'

// Adapter code consumes these contract types through this package so it does
// not need a direct dependency on the domain/SDK packages.
export type {
  CompressionAlgorithm,
  CompressionPorts,
  CompressionRequest,
  CompressionResult,
  UsageSnapshot,
} from '@morning-start/dsh-context-compression-sdk'
export type { ContextItem, ContextRunResult } from '@morning-start/dsh-context-sdk'
