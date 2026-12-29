/**
 * @morning-start/dsh-context-provider
 *
 * Host-independent provider control plane: registry, lazy lifecycle, service,
 * direct runtime resolution, bootstrap and agent tool visibility. The DSH host
 * wiring (driver, built-in catalog, context-moon direct tools and the plugin
 * row) lives in `@morning-start/dsh-context-dsh-adapter`.
 *
 * Providers are opt-in: list built-in ids or inline manifests in `providers`.
 * MCP servers are mounted through the host's `mcpClientHost` service and
 * `skills` entries are registered through the host skills registry; both are
 * released when the provider stops. This package only defines the ports and
 * the provider lifecycle; it never writes session history or claims.
 */
export * from './direct.js'
export * from './bootstrap.js'
export * from './roots.js'
export * from './registry.js'
export * from './lifecycle.js'
export * from './service.js'
export * from './tool-visibility.js'

// The provider contract stays in the SDK; re-export the declarations the host
// layer needs to build packs and drivers without importing the SDK directly.
export {
  defineProviderPack,
  type ProviderDirectSpec,
  type ProviderDirectTool,
  type ProviderDirectToolsContext,
  type ProviderManifest,
  type ProviderPack,
} from '@morning-start/dsh-context-provider-sdk'
