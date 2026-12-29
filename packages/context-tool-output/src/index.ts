/**
 * @morning-start/dsh-context-tool-output
 *
 * Host-independent tool-output core: an ordered interceptor pipeline, a
 * deterministic truncation interceptor, the `contextToolOutput` service and the
 * `contextStore` strategy. It owns no DSH plugin context, host hooks or tools.
 *
 * The DSH row (`name`/`inject`/`apply`), `tools/post-execute` and
 * `tools/pre-execute` hooks, Context Mode interceptor/hooks, session hooks and
 * the session phase live in `@morning-start/dsh-context-dsh-adapter`.
 */
export * from './truncate.js'
export * from './pipeline.js'
export * from './service.js'
export * from './context-strategy.js'
