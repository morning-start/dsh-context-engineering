/**
 * Public DSH adapter surface for third-party plugins and the bundle itself.
 * Core algorithms and state stay in host-independent packages; this entry only
 * carries DSH plugin context, host ports and DSH tool bindings.
 */
export * from './context.js'
export * from './dsh-payload.js'
export * from './model.js'
export * from './usage.js'
export { createContextRetrieveTool, createContextSearchTool } from './tools.js'
export {
  BUILTIN_PROVIDER_IDS,
  BUILTIN_PROVIDER_PACKS,
  contextModeImplementationOptions,
  contextModeProviderPack,
  findBuiltinProviderPack,
} from './provider/builtins.js'
export {
  contextModeDefaultImplementation,
  contextModeNativeAvailable,
  resolveContextModeImplementation,
} from './provider/context-mode-native.js'
export { errorMessage, positiveNumberOr, readConfigObject } from '@morning-start/dsh-context-core'
