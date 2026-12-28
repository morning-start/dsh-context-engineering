import test from 'node:test'
import assert from 'node:assert/strict'
import {
  loadContextStrategyPackage,
  loadContextStrategyPackages,
  registerContextStrategyPackages,
  validateContextStrategyPackage,
} from '../dist/index.js'

const exampleUrl = new URL('../../context-strategy-example/dist/index.js', import.meta.url).href

test('loader imports a community package by URL and exposes its manifest and strategies', async () => {
  const result = await loadContextStrategyPackage(exampleUrl)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.package.manifest.id, 'context-strategy-example')
  assert.equal(result.package.strategies[0].id, 'tool-output-secret-redaction')
  assert.equal(result.package.specifier, exampleUrl)
})

test('loader isolates a missing package and still loads the valid one', async () => {
  const result = await loadContextStrategyPackages([exampleUrl, './does-not-exist.mjs'], { baseDir: process.cwd() })
  assert.equal(result.loaded.length, 1)
  assert.equal(result.loaded[0].manifest.id, 'context-strategy-example')
  assert.equal(result.failures.length, 1)
  assert.equal(result.failures[0].reason, 'import-failed')
})

test('invalid manifest and strategy packages are rejected with a path', async () => {
  const invalid = await loadContextStrategyPackage('data:text/javascript,' + encodeURIComponent(`
    export const contextStrategyPackage = {
      manifest: { id: '', title: 'bad', version: '0.1.0' },
      strategies: []
    }
  `))
  assert.equal(invalid.ok, false)
  if (!invalid.ok) {
    assert.equal(invalid.failure.reason, 'invalid-manifest')
    assert.match(invalid.failure.message, /manifest\.id|strategies/)
  }
  assert.equal(validateContextStrategyPackage({ manifest: { id: 'x', title: 'X', version: '1' }, strategies: [] }).ok, false)
})

test('registration isolates duplicate strategy ids and reports successful strategies', async () => {
  const registered = []
  const registrar = {
    registerStrategy: (strategy) => {
      if (registered.some((entry) => entry.id === strategy.id)) throw new Error(`duplicate: ${strategy.id}`)
      registered.push(strategy)
      return () => {}
    },
  }
  const first = await registerContextStrategyPackages(registrar, [exampleUrl])
  assert.deepEqual(first.registered.map((entry) => entry.strategyId), ['tool-output-secret-redaction'])
  const second = await registerContextStrategyPackages(registrar, [exampleUrl])
  assert.equal(second.registered.length, 0)
  assert.equal(second.failures[0].reason, 'register-failed')
})
