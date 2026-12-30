/**
 * @morning-start/dsh-context-memory
 *
 * Host-independent memory core: claim store, memory algorithms and registry,
 * context strategies, reconcile, persistence, HTTP adapters, the `memory:recall`
 * phase and the service it backs. The DSH row entry (service wiring, tools,
 * turn-stopping extraction and claims persistence paths) lives in
 * `@morning-start/dsh-context-dsh-adapter`.
 */
export * from './store.js'
export * from './algorithms.js'
export * from './context-strategy.js'
export * from './registry.js'
export * from './reconcile.js'
export * from './consolidate.js'
export * from './http-adapters.js'
export * from './persistence.js'
export * from './memory-auto.js'
export * from './service.js'
export * from './validity.js'

export {
  ACTIVE_CLAIM_STATES,
  CLAIM_KINDS,
  CLAIM_STATE_TRANSITIONS,
  CLAIM_STATES,
  adjudicateClaims,
  canTransitionClaimState,
  invalidateClaim,
  isClaimVisible,
  isWorkspaceScopeAncestor,
  supersedeClaim,
  transitionClaimState,
  workspaceScopeKey,
  type Claim,
  type ConversationMessage,
} from '@morning-start/dsh-context-memory-sdk'
