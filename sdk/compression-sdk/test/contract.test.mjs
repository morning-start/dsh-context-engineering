import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ContractError,
  defineCompressionAlgorithm,
  normalizeSettings,
  runCompressionAlgorithm,
  validateCompressionAlgorithm,
  validateSettings,
} from '../dist/index.js'

const valid = {
  id: 'keep-recent',
  version: 1,
  title: 'Keep recent',
  deterministic: true,
  usesModel: false,
  settings: { fields: { keepRecent: { type: 'number', default: 4, min: 0, max: 10 } } },
  run: () => ({ digest: 'd', replacedSeqs: [1] }),
}

test('defineCompressionAlgorithm accepts a valid descriptor and freezes it', () => {
  const algo = defineCompressionAlgorithm(valid)
  assert.equal(algo.id, 'keep-recent')
  assert.ok(Object.isFrozen(algo))
  assert.ok(Object.isFrozen(algo.settings))
})

test('compression lifecycle metadata is validated and preserved', () => {
  const algo = defineCompressionAlgorithm({
    ...valid,
    lifecycle: { stage: 'recommended', since: '0.2.0', default: true, replacedBy: null, removeAfter: null, note: 'daily default' },
  })
  assert.equal(algo.lifecycle?.stage, 'recommended')
  assert.equal(algo.lifecycle?.default, true)
  assert.equal(algo.lifecycle?.note, 'daily default')
  assert.equal(validateCompressionAlgorithm({ ...valid, lifecycle: { stage: 'beta', since: '' } }).ok, false)
  const deprecated = validateCompressionAlgorithm({ ...valid, lifecycle: { stage: 'deprecated', since: '0.2.0' } })
  assert.equal(deprecated.ok, false)
  assert.ok(deprecated.errors.some((error) => error.path === 'lifecycle.replacedBy'))
  const stableDefault = validateCompressionAlgorithm({ ...valid, lifecycle: { stage: 'stable', since: '0.2.0', default: true } })
  assert.equal(stableDefault.ok, false)
  assert.ok(stableDefault.errors.some((error) => error.path === 'lifecycle.default'))
  const nonBooleanDefault = validateCompressionAlgorithm({ ...valid, lifecycle: { stage: 'recommended', since: '0.2.0', default: 'yes' } })
  assert.equal(nonBooleanDefault.ok, false)
})

test('compression autoTrigger metadata is validated and preserved', () => {
  const algo = defineCompressionAlgorithm({
    ...valid,
    autoTrigger: { pressureThreshold: 0.42, growthFloorTokens: 500 },
  })
  assert.equal(algo.autoTrigger?.pressureThreshold, 0.42)
  assert.equal(algo.autoTrigger?.growthFloorTokens, 500)
  assert.equal(validateCompressionAlgorithm({ ...valid, autoTrigger: { pressureThreshold: 1 } }).ok, false)
  assert.equal(validateCompressionAlgorithm({ ...valid, autoTrigger: { pressureThreshold: 0 } }).ok, false)
  assert.equal(validateCompressionAlgorithm({ ...valid, autoTrigger: { growthFloorTokens: -1 } }).ok, false)
  assert.equal(validateCompressionAlgorithm({ ...valid, autoTrigger: { growthFloorTokens: 1.5 } }).ok, false)
  assert.equal(validateCompressionAlgorithm({ ...valid, autoTrigger: 'bad' }).ok, false)
  assert.equal(validateCompressionAlgorithm({ ...valid, autoTrigger: { pressureThreshold: 0.4, growthFloorTokens: 0 } }).ok, true)
})

test('invalid ids and versions are reported with paths', () => {
  const check = validateCompressionAlgorithm({ ...valid, id: 'Bad_ID', version: 0 })
  assert.equal(check.ok, false)
  assert.deepEqual(check.errors.map((e) => e.path).sort(), ['id', 'version'])
})

test('defineCompressionAlgorithm throws ContractError', () => {
  assert.throws(() => defineCompressionAlgorithm({ ...valid, run: undefined }), (error) => {
    assert.ok(error instanceof ContractError)
    assert.equal(error.path, 'run')
    return true
  })
})

test('settings validation enforces type, bounds, enum and unknown keys', () => {
  const schema = {
    fields: {
      keepRecent: { type: 'number', default: 4, min: 0, max: 10 },
      mode: { type: 'string', default: 'head', enum: ['head', 'tail'] },
    },
  }
  assert.equal(validateSettings(schema, { keepRecent: 2, mode: 'tail' }).ok, true)
  assert.deepEqual(
    validateSettings(schema, { keepRecent: 99, mode: 'middle', nope: 1 }).errors.map((e) => e.path).sort(),
    ['settings.keepRecent', 'settings.mode', 'settings.nope'],
  )
  assert.deepEqual(normalizeSettings(schema, { keepRecent: 2 }), { keepRecent: 2, mode: 'head' })
})

test('runCompressionAlgorithm turns throws into ok:false and validates results', async () => {
  const throwing = defineCompressionAlgorithm({ ...valid, run: () => { throw new Error('boom') } })
  const failed = await runCompressionAlgorithm(throwing, { sessionId: 's', messages: [] })
  assert.deepEqual(failed, { ok: false, reason: 'algorithm-error', message: 'boom' })

  const badResult = defineCompressionAlgorithm({ ...valid, run: () => ({ digest: 42, replacedSeqs: 'x' }) })
  const invalid = await runCompressionAlgorithm(badResult, { sessionId: 's', messages: [] })
  assert.equal(invalid.ok, false)
  if (!invalid.ok) assert.equal(invalid.reason, 'invalid-result')

  const ok = await runCompressionAlgorithm(defineCompressionAlgorithm(valid), { sessionId: 's', messages: [] })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.equal(ok.result.digest, 'd')
})
