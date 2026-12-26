import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ContractError,
  TOOL_OUTPUT_SDK_VERSION,
  defineToolOutputInterceptor,
  runToolOutputInterceptor,
  validateToolOutputInterceptor,
  validateToolOutputResult,
} from '../dist/index.js'

const valid = {
  id: 'shout',
  version: 1,
  title: 'Shout',
  description: 'Append a marker.',
  order: 10,
  intercept: (input) => ({ text: `${input.text}!`, changed: true }),
}

test('defineToolOutputInterceptor accepts a valid descriptor and freezes it', () => {
  const interceptor = defineToolOutputInterceptor(valid)
  assert.equal(interceptor.id, 'shout')
  assert.equal(TOOL_OUTPUT_SDK_VERSION, '0.1.0')
  assert.ok(Object.isFrozen(interceptor))
})

test('validation reports id, order and intercept problems with paths', () => {
  const check = validateToolOutputInterceptor({ ...valid, id: '', order: Number.NaN, intercept: null })
  assert.equal(check.ok, false)
  assert.deepEqual(check.errors.map((issue) => issue.path).sort(), ['id', 'intercept', 'order'])
  assert.throws(() => defineToolOutputInterceptor({ ...valid, order: Number.POSITIVE_INFINITY }), (error) => {
    assert.ok(error instanceof ContractError)
    assert.equal(error.path, 'order')
    return true
  })
})

test('runToolOutputInterceptor isolates throws and validates result shape', async () => {
  const throwing = defineToolOutputInterceptor({ ...valid, intercept: () => { throw new Error('boom') } })
  assert.deepEqual(await runToolOutputInterceptor(throwing, { toolName: 'read', text: 'x' }), {
    ok: false,
    reason: 'algorithm-error',
    message: 'boom',
  })

  const invalid = defineToolOutputInterceptor({ ...valid, intercept: () => ({ text: 42 }) })
  const bad = await runToolOutputInterceptor(invalid, { toolName: 'read', text: 'x' })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.reason, 'invalid-result')

  const noChange = defineToolOutputInterceptor({ ...valid, intercept: () => undefined })
  assert.deepEqual(await runToolOutputInterceptor(noChange, { toolName: 'read', text: 'x' }), { ok: true, result: undefined })

  const asyncResult = defineToolOutputInterceptor({ ...valid, intercept: async (input) => ({ text: `${input.text}?`, changed: true }) })
  const good = await runToolOutputInterceptor(asyncResult, { toolName: 'read', text: 'x' })
  assert.equal(good.ok, true)
  if (good.ok) assert.equal(good.result.text, 'x?')
})

test('result validation accepts optional advisory fields and empty results', () => {
  assert.equal(validateToolOutputResult(undefined).ok, true)
  assert.equal(validateToolOutputResult(null).ok, true)
  assert.equal(validateToolOutputResult({ text: 'x', changed: false, notes: ['n'] }).ok, true)
  assert.equal(validateToolOutputResult({ text: 'x', notes: [1] }).ok, false)
})
