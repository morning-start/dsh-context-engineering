import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONTEXT_SDK_VERSION,
  ContractError,
  defineContextStrategy,
  runContextStrategy,
  validateContextItem,
  validateContextProposal,
} from '../dist/index.js'

const item = {
  id: 'ctx-1',
  source: 'tool',
  kind: 'tool-output',
  content: 'hello',
  tokens: 2,
  priority: 50,
  scope: 'session-1',
  recoverable: true,
}

test('context item validation accepts the minimal shape and reports field paths', () => {
  assert.equal(CONTEXT_SDK_VERSION, '0.1.0')
  assert.equal(validateContextItem(item).ok, true)
  const invalid = validateContextItem({ ...item, id: '', tokens: -1, recoverable: 'yes', metadata: [] })
  assert.equal(invalid.ok, false)
  assert.deepEqual(invalid.errors.map((issue) => issue.path).sort(), ['item.id', 'item.metadata', 'item.recoverable', 'item.tokens'])
})

test('proposal validation accepts the five operation shapes and rejects unknown ones', () => {
  const replacement = { ...item, id: 'ctx-1:pointer', kind: 'pointer', derivedFrom: ['ctx-1'] }
  assert.equal(validateContextProposal({
    ops: [
      { type: 'add', item },
      { type: 'replace', itemId: 'ctx-1', item: replacement },
      { type: 'remove', itemId: 'old' },
      { type: 'reorder', itemIds: ['ctx-1'] },
      { type: 'annotate', itemId: 'ctx-1', metadata: { note: true } },
    ],
  }).ok, true)
  assert.equal(validateContextProposal({ ops: [{ type: 'explode' }] }).ok, false)
  assert.equal(validateContextProposal({ ops: [{ type: 'replace', itemId: '', item: replacement }] }).ok, false)
})

test('strategy definition freezes valid descriptors and rejects invalid ones', () => {
  const strategy = defineContextStrategy({
    id: 'test-strategy',
    version: 1,
    stage: 'tool-output',
    title: 'Test strategy',
    deterministic: true,
    usesModel: false,
    plan: () => ({ ops: [] }),
  })
  assert.ok(Object.isFrozen(strategy))
  assert.throws(() => defineContextStrategy({ ...strategy, id: '' }), (error) => {
    assert.ok(error instanceof ContractError)
    assert.equal(error.path, 'strategy.id')
    return true
  })
})

test('strategy runner isolates throws and validates proposals', async () => {
  const input = { stage: 'tool-output', item, budget: { limitTokens: 100 } }
  const throwing = defineContextStrategy({
    id: 'throwing',
    version: 1,
    stage: 'tool-output',
    title: 'Throwing',
    deterministic: true,
    usesModel: false,
    plan: () => { throw new Error('boom') },
  })
  assert.deepEqual(await runContextStrategy(throwing, input), {
    ok: false,
    reason: 'strategy-error',
    message: 'boom',
  })

  const invalid = defineContextStrategy({
    id: 'invalid',
    version: 1,
    stage: 'tool-output',
    title: 'Invalid',
    deterministic: true,
    usesModel: false,
    plan: () => ({ ops: [{ type: 'explode' }] }),
  })
  const bad = await runContextStrategy(invalid, input)
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.reason, 'invalid-proposal')

  const good = defineContextStrategy({
    id: 'good',
    version: 1,
    stage: 'tool-output',
    title: 'Good',
    deterministic: true,
    usesModel: false,
    plan: () => ({ ops: [] }),
  })
  assert.deepEqual(await runContextStrategy(good, input), { ok: true, proposal: { ops: [] } })
})
