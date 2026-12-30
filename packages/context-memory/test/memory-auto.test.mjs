import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_MEMORY_AUTO_POLICY,
  applyMemoryAutoOutcome,
  emptyMemoryAutoState,
  memoryAutoDue,
  normalizeMemoryAutoState,
  resolveMemoryAutoPolicy,
  tickMemoryAutoCounter,
} from '@morning-start/dsh-context-memory'

test('memory auto defaults restore forge thresholds and honor the legacy enable switch', () => {
  assert.deepEqual(DEFAULT_MEMORY_AUTO_POLICY, {
    enabled: true,
    afterTurns: 10,
    afterSteps: 100,
    afterCompressions: 5,
    afterMinutes: 0,
    onSessionEnd: true,
    onAgentCall: true,
  })
  assert.deepEqual(resolveMemoryAutoPolicy({ afterTurns: 3 }), {
    ...DEFAULT_MEMORY_AUTO_POLICY,
    afterTurns: 3,
  })
  assert.equal(resolveMemoryAutoPolicy(undefined, false).enabled, false)
  assert.equal(resolveMemoryAutoPolicy({ enabled: true }, false).enabled, true)
  assert.deepEqual(resolveMemoryAutoPolicy({ afterTurns: -1 }), DEFAULT_MEMORY_AUTO_POLICY)
  assert.deepEqual(resolveMemoryAutoPolicy({ onSessionEnd: 'yes' }), DEFAULT_MEMORY_AUTO_POLICY)
})

test('memory auto triggers on any enabled threshold and all-zero disables every condition', () => {
  const turns = { ...emptyMemoryAutoState(), sinceLast: { turns: 10, steps: 0, compressions: 0 } }
  assert.deepEqual(memoryAutoDue(turns.sinceLast, { policy: DEFAULT_MEMORY_AUTO_POLICY }), {
    due: true,
    reasons: ['turns'],
  })
  const steps = { turns: 0, steps: 100, compressions: 0 }
  assert.deepEqual(memoryAutoDue(steps, { policy: DEFAULT_MEMORY_AUTO_POLICY }).reasons, ['steps'])
  const compressions = { turns: 0, steps: 0, compressions: 5 }
  assert.deepEqual(memoryAutoDue(compressions, { policy: DEFAULT_MEMORY_AUTO_POLICY }).reasons, ['compressions'])
  const minutes = memoryAutoDue({ ...compressions, compressions: 0 }, {
    policy: { ...DEFAULT_MEMORY_AUTO_POLICY, afterCompressions: 0, afterMinutes: 2 },
    now: 120_000,
    lastRunAt: 0,
  })
  assert.deepEqual(minutes, { due: true, reasons: ['minutes'] })
  const off = resolveMemoryAutoPolicy({
    enabled: true,
    afterTurns: 0,
    afterSteps: 0,
    afterCompressions: 0,
    afterMinutes: 0,
  })
  assert.deepEqual(memoryAutoDue({ turns: 99, steps: 99, compressions: 99 }, { policy: off }), {
    due: false,
    reasons: [],
  })
  assert.equal(memoryAutoDue({ turns: 99, steps: 99, compressions: 99 }, {
    policy: { ...DEFAULT_MEMORY_AUTO_POLICY, enabled: false },
  }).due, false)
})

test('memory auto state advances only on success and resets counters after a successful run', () => {
  let state = emptyMemoryAutoState()
  state = tickMemoryAutoCounter(state, 'turns')
  state = tickMemoryAutoCounter(state, 'steps')
  state = tickMemoryAutoCounter(state, 'compressions')
  const failed = applyMemoryAutoOutcome(state, { ok: false, at: 500, lastSeq: 99 })
  assert.equal(failed.lastSeq, null)
  assert.equal(failed.lastRunAt, null)
  assert.deepEqual(failed.sinceLast, { turns: 1, steps: 1, compressions: 1 })
  const succeeded = applyMemoryAutoOutcome(failed, { ok: true, at: 500, lastSeq: 12 })
  assert.equal(succeeded.lastSeq, 12)
  assert.equal(succeeded.lastRunAt, 500)
  assert.deepEqual(succeeded.sinceLast, { turns: 0, steps: 0, compressions: 0 })
  const monotonic = applyMemoryAutoOutcome(succeeded, { ok: true, at: 600, lastSeq: 3 })
  assert.equal(monotonic.lastSeq, 12, 'a late smaller cursor cannot move the success cursor backwards')
})

test('memory auto state rejects unknown versions and repairs malformed counters', () => {
  assert.deepEqual(normalizeMemoryAutoState({ version: 2, lastSeq: 8 }), emptyMemoryAutoState())
  const normalized = normalizeMemoryAutoState({
    lastSeq: -4,
    sinceLast: { turns: -1, steps: 3.5, compressions: 2 },
    lastRunAt: 'yesterday',
  })
  assert.equal(normalized.lastSeq, null)
  assert.equal(normalized.lastRunAt, null)
  assert.deepEqual(normalized.sinceLast, { turns: 0, steps: 0, compressions: 2 })
})
