import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  CONSOLIDATION_ALGORITHM,
  MEMORY_OWNER,
  clusterConsolidatableClaims,
  createMemoryService,
  isConsolidationOutput,
  normalizeAutoConsolidatePolicy,
  planConsolidations,
} from '../dist/index.js'

const SCOPE = 'w:c:/work/consolidation-a'
const SCOPE_B = 'w:c:/work/consolidation-b'

function supports(seq, quote) {
  return [{ episode: 'session-a', seq, quote }]
}

function claim(id, text, kind = 'rule', scopeKey = SCOPE, seq = 1) {
  return {
    id,
    text,
    kind,
    state: 'observed',
    scopeKey,
    support: supports(seq, text),
  }
}

test('consolidation policy defaults off and invalid values fall back field by field', () => {
  assert.deepEqual(normalizeAutoConsolidatePolicy(undefined), {
    enabled: false,
    limit: 5,
    threshold: 0.45,
    maxClaims: 60,
  })
  assert.deepEqual(normalizeAutoConsolidatePolicy({
    enabled: true,
    limit: 0,
    threshold: 2,
    maxClaims: -1,
  }), {
    enabled: true,
    limit: 5,
    threshold: 0.45,
    maxClaims: 60,
  })
})

test('clusters stay within exact scope and kind, skip identical wording and derived outputs', () => {
  const first = claim('a1', 'Use pnpm for all project tests')
  const second = claim('a2', 'Always use pnpm for project tests', 'rule', SCOPE, 2)
  const otherKind = claim('a3', 'Always use pnpm for project tests', 'fact')
  const otherScope = claim('b1', 'Use pnpm for all project tests', 'rule', SCOPE_B)
  const duplicate = claim('dup', first.text)
  const derived = {
    ...claim('derived', 'Always use pnpm for project tests', 'rule', SCOPE, 3),
    _store: { consolidation: { algorithm: CONSOLIDATION_ALGORITHM, fromClaimIds: ['a1', 'a2'] } },
  }
  const clusters = clusterConsolidatableClaims(
    [first, second, otherKind, otherScope, duplicate, derived],
    { threshold: 0.4, maxClusters: 5 },
  )
  assert.equal(clusters.length, 1)
  assert.deepEqual(clusters[0].claims.map((entry) => entry.id), ['a1', 'a2'])
  assert.equal(isConsolidationOutput(derived), true)
  assert.equal(isConsolidationOutput(first), false)
})

test('consolidate creates a candidate, keeps supports and derived links, and is idempotent', async () => {
  const core = createContextCore()
  let calls = 0
  const model = {
    async complete() {
      calls += 1
      return '```json\n{"text":"Use pnpm consistently for project tests"}\n```'
    },
  }
  const service = createMemoryService({ core, ports: { model }, registerPhase: false })
  const sourceA = service.remember({
    text: 'Use pnpm for all project tests',
    kind: 'rule',
    scopeKey: SCOPE,
    support: supports(1, 'Use pnpm for all project tests'),
  })
  const sourceB = service.remember({
    text: 'Always use pnpm for project tests',
    kind: 'rule',
    scopeKey: SCOPE,
    support: supports(2, 'Always use pnpm for project tests'),
  })
  service.remember({
    text: 'Use pnpm for all project tests',
    kind: 'rule',
    scopeKey: SCOPE_B,
    support: supports(3, 'Use pnpm for all project tests'),
  })
  const outcome = await service.consolidate({ scopeKey: SCOPE })
  assert.equal(outcome.ok, true, JSON.stringify(outcome))
  assert.equal(outcome.consolidated, 1)
  assert.equal(calls, 1)
  assert.equal(outcome.created[0].supportCount, 2)
  assert.deepEqual([...outcome.created[0].fromClaimIds].sort(), [sourceA.id, sourceB.id].sort())

  const created = service.listClaims().find((entry) => entry.id === outcome.created[0].id)
  assert.equal(created.state, 'candidate')
  assert.equal(created.recordedBy.algorithm, CONSOLIDATION_ALGORITHM)
  assert.equal(created.support.length, 2)
  assert.ok(created._store.links.every((link) => link.type === 'derived_from'))
  assert.deepEqual(
    created._store.links.map((link) => link.claimId).sort(),
    [sourceA.id, sourceB.id].sort(),
  )
  assert.deepEqual([...created._store.consolidation.fromClaimIds].sort(), [sourceA.id, sourceB.id].sort())
  assert.equal(service.listClaims().filter((entry) => entry.scopeKey === SCOPE_B).length, 1)

  const sources = service.listClaims().filter((entry) => entry.id === sourceA.id || entry.id === sourceB.id)
  assert.ok(sources.every((entry) => entry.state === 'observed'))
  assert.equal(service.listClaims().length, 4)

  const second = await service.consolidate({ scopeKey: SCOPE })
  assert.equal(second.ok, true)
  assert.equal(second.consolidated, 0)
  assert.ok(second.skipped.some((entry) => entry.reason === 'already-exists'))
  assert.equal(calls, 1, 'repeat consolidation must not spend another model call')
  assert.equal(service.listClaims().length, 4)
})

test('missing model and malformed or failing model output never fabricate a claim', async () => {
  const core = createContextCore()
  const seed = (service) => {
    service.remember({ text: 'Use pnpm for project tests', kind: 'rule', scopeKey: SCOPE, support: supports(1, 'Use pnpm for project tests') })
    service.remember({ text: 'Always use pnpm for project tests', kind: 'rule', scopeKey: SCOPE, support: supports(2, 'Always use pnpm for project tests') })
  }

  const noModel = createMemoryService({ core, registerPhase: false })
  seed(noModel)
  const withoutModel = await noModel.consolidate({ scopeKey: SCOPE })
  assert.equal(withoutModel.ok, true)
  assert.equal(withoutModel.consolidated, 0)
  assert.equal(withoutModel.skipped[0].reason, 'no-model')
  assert.equal(noModel.listClaims().length, 2)

  const malformed = createMemoryService({
    core,
    registerPhase: false,
    ports: { model: { complete: async () => '{"foo":1}' } },
  })
  seed(malformed)
  const bad = await malformed.consolidate({ scopeKey: SCOPE })
  assert.equal(bad.consolidated, 0)
  assert.ok(bad.skipped.some((entry) => entry.reason === 'empty-summary'))
  assert.equal(malformed.listClaims().length, 2)

  const failing = createMemoryService({
    core,
    registerPhase: false,
    ports: { model: { complete: async () => { throw new Error('model-down') } } },
  })
  seed(failing)
  const failed = await failing.consolidate({ scopeKey: SCOPE })
  assert.equal(failed.consolidated, 0)
  assert.ok(failed.skipped.some((entry) => entry.reason === 'model-error'))
  assert.equal(failing.listClaims().length, 2)
})

test('consolidation honors writer conflict/busy and rolls back a failed commit', async () => {
  const fakeModel = { complete: async () => '{"text":"Use pnpm consistently for project tests"}' }
  const seed = (service) => {
    service.remember({ text: 'Use pnpm for project tests', kind: 'rule', scopeKey: SCOPE, support: supports(1, 'Use pnpm for project tests') })
    service.remember({ text: 'Always use pnpm for project tests', kind: 'rule', scopeKey: SCOPE, support: supports(2, 'Always use pnpm for project tests') })
  }

  const conflictCore = createContextCore()
  const conflictService = createMemoryService({ core: conflictCore, ports: { model: fakeModel }, registerPhase: false })
  seed(conflictService)
  const other = conflictCore.writers.acquire('memory', 'another-writer', { sessionId: 's-conflict' })
  assert.equal(other.ok, true)
  const conflict = await conflictService.consolidate({ scopeKey: SCOPE, sessionId: 's-conflict' })
  assert.equal(conflict.ok, false)
  assert.equal(conflict.error, 'writer-conflict')
  assert.equal(conflictService.listClaims().length, 2)
  conflictCore.writers.release('memory', 'another-writer', 's-conflict')
  assert.equal(conflictCore.writers.snapshot().length, 0)

  const busyCore = createContextCore()
  const busyService = createMemoryService({ core: busyCore, ports: { model: fakeModel }, registerPhase: false })
  seed(busyService)
  const busyLease = busyCore.writers.beginLease('memory', MEMORY_OWNER, { sessionId: 's-busy' })
  assert.equal(busyLease.ok, true)
  const busy = await busyService.consolidate({ scopeKey: SCOPE, sessionId: 's-busy' })
  assert.equal(busy.ok, false)
  assert.equal(busy.error, 'writer-busy')
  busyLease.lease.end()
  assert.equal(busyCore.writers.snapshot().length, 0)

  const rollbackCore = createContextCore()
  const rollbackService = createMemoryService({ core: rollbackCore, ports: { model: fakeModel }, registerPhase: false })
  seed(rollbackService)
  const originalCommit = rollbackService.store.commit.bind(rollbackService.store)
  rollbackService.store.commit = () => { throw new Error('commit-boom') }
  const rolledBack = await rollbackService.consolidate({ scopeKey: SCOPE, sessionId: 's-rollback' })
  rollbackService.store.commit = originalCommit
  assert.equal(rolledBack.ok, false)
  assert.equal(rolledBack.error, 'commit-boom')
  assert.equal(rolledBack.consolidated, 0)
  assert.equal(rollbackService.listClaims().length, 2)
  assert.equal(rollbackCore.writers.snapshot().length, 0)
  assert.equal(rollbackCore.writers.leasesSnapshot().length, 0)
})

test('sources invalidated while the model runs are revalidated and not consolidated', async () => {
  const core = createContextCore()
  let service
  let firstId
  const model = {
    async complete() {
      service.store.update(firstId, { state: 'invalidated' })
      return '{"text":"Use pnpm consistently for project tests"}'
    },
  }
  service = createMemoryService({ core, ports: { model }, registerPhase: false })
  firstId = service.remember({ text: 'Use pnpm for project tests', kind: 'rule', scopeKey: SCOPE, support: supports(1, 'Use pnpm for project tests') }).id
  service.remember({ text: 'Always use pnpm for project tests', kind: 'rule', scopeKey: SCOPE, support: supports(2, 'Always use pnpm for project tests') })
  const outcome = await service.consolidate({ scopeKey: SCOPE })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.consolidated, 0)
  assert.ok(outcome.skipped.some((entry) => entry.reason === 'source-changed'))
  assert.equal(service.listClaims().length, 2)
})

test('planConsolidations exposes a pure no-store plan for custom hosts', async () => {
  const existing = [
    claim('p1', 'Use pnpm for project tests', 'rule', SCOPE, 1),
    claim('p2', 'Always use pnpm for project tests', 'rule', SCOPE, 2),
  ]
  const plan = await planConsolidations({
    scopeKey: SCOPE,
    claims: existing,
    existingClaims: existing,
    model: { complete: () => '{"text":"Use pnpm consistently for project tests"}' },
    now: 1234,
    threshold: 0.4,
  })
  assert.equal(plan.created.length, 1)
  assert.equal(plan.created[0].state, 'candidate')
  assert.equal(plan.created[0].createdAt, 1234)
  assert.equal(plan.created[0]._store.consolidation.at, 1234)
})
