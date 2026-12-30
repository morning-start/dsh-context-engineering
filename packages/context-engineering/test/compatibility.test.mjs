import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const adapterDir = join(packageDir, '..', 'context-dsh-adapter')
const supported = '>=0.3.0-rc.3 <1.0.0'
// DSH's plugin compatibility gate uses includePrerelease: true.
const options = { includePrerelease: true }

function manifest(directory) {
  return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
}

test('bundle and adapter use the same explicit DSH range', () => {
  assert.equal(manifest(packageDir).engines.dsh, supported)
  assert.equal(manifest(adapterDir).peerDependencies['@deepseek-ai/dsh-scope'], supported)
  assert.equal(semver.validRange(supported, options), supported)
})

test('project checks reject drift from the supported DSH range', () => {
  const checks = JSON.parse(readFileSync(join(packageDir, 'checks.json'), 'utf8'))
  const rule = checks.rules.find(({ id }) => id === 'manifest:dsh-version')
  assert.deepEqual(rule, {
    id: 'manifest:dsh-version',
    type: 'json-field',
    path: 'package.json',
    field: 'engines.dsh',
    equals: supported,
  })
})

test('the supported range accepts later prereleases and stays below 1.0.0', () => {
  for (const version of ['0.3.0-rc.3', '0.3.0-rc.5', '0.3.0', '0.3.9', '0.4.0-rc.2', '0.4.0', '0.99.0']) {
    assert.equal(semver.satisfies(version, supported, options), true, `${version} should be supported`)
  }
  // In SemVer, a prerelease of 1.0.0 sorts before 1.0.0. The literal upper
  // bound therefore admits it when the host enables prerelease matching.
  assert.equal(semver.satisfies('1.0.0-rc.1', supported, options), true)
  for (const version of ['0.3.0-rc.2', '0.2.99', '1.0.0', '1.1.0']) {
    assert.equal(semver.satisfies(version, supported, options), false, `${version} should be rejected`)
  }
})
