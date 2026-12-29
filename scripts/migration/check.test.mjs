import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validate, sha256 } from './check.mjs'

const fixture = () => {
  const runDir = mkdtempSync(join(tmpdir(), 'migration-check-'))
  writeFileSync(join(runDir, 'proof.json'), '{"actual":"tool executed"}')
  const identity = { runId: 'probe', codeRevision: 'abc', hostVersion: '1', configFingerprint: 'hash', modelMode: 'mock' }
  const catalog = { schemaVersion: 1, requirements: ['host'], items: [{ id: 'A', milestone: 'M4', implementationStatus: '已实现', requirements: ['host'], cases: ['tool'] }], wiring: [{ path: 'index.ts', contains: ['register(realTool)'] }], cases: [{ id: 'tool', kind: 'host', scope: 'session' }] }
  const summary = { schemaVersion: 1, ...identity, items: [{ id: 'A', milestone: 'M4', implementationStatus: '已实现', acceptanceStatus: '通过', nextStep: '保留兼容', evidence: ['tool'] }] }
  const run = { ...identity, cases: [{ ...identity, caseId: 'tool', kind: 'host', scope: 'session', status: '通过', executed: true, command: 'dsh probe', expected: 'pointer', actual: 'pointer and tool result', operations: [{ name: 'context_retrieve', executed: true }], evidence: [{ path: 'proof.json', sha256: sha256('{"actual":"tool executed"}') }] }] }
  return { catalog, summary, run, runDir, complete: true, readText: () => 'register(realTool)' }
}
const check = (mutate, expected) => {
  const input = fixture()
  const originalRunDir = input.runDir
  try {
    assert.deepEqual(validate(input), [], 'control must be green')
    mutate(input)
    const errors = validate(input)
    assert.ok(errors.some(error => error.code === expected), JSON.stringify(errors))
  } finally { rmSync(originalRunDir, { recursive: true }) }
}
test('complete valid evidence is accepted', () => { const input = fixture(); try { assert.deepEqual(validate(input), []) } finally { rmSync(input.runDir, { recursive: true }) } })
test('missing registration rejected', () => check(input => { input.readText = () => 'export realTool' }, 'missing-wiring'))
test('missing raw evidence rejected', () => check(input => { input.run.cases[0].evidence = [] }, 'missing-evidence'))
test('missing run result rejected', () => check(input => { input.run.cases = [] }, 'missing-evidence'))
test('host version mismatch rejected', () => check(input => { input.run.cases[0].hostVersion = 'old' }, 'version-mismatch'))
test('summary revision mismatch rejected', () => check(input => { input.summary.codeRevision = 'old' }, 'version-mismatch'))
test('scope mismatch rejected', () => check(input => { input.run.cases[0].scope = 'global' }, 'scope-mismatch'))
test('unexecuted pass rejected', () => check(input => { input.run.cases[0].executed = false }, 'unexecuted-pass'))
test('mock final text without tool execution rejected', () => check(input => { input.run.cases[0].operations = [] }, 'unexecuted-pass'))
test('static anchors cannot pass host acceptance', () => check(input => { input.complete = false }, 'unexecuted-pass'))
test('pending capability cannot be completed', () => check(input => { input.catalog.items[0].implementationStatus = '待决'; input.summary.items[0].implementationStatus = '待决' }, 'pending-marked-complete'))
test('unknown status rejected', () => check(input => { input.summary.items[0].acceptanceStatus = 'done' }, 'invalid-status'))
test('altered evidence hash rejected', () => check(input => { writeFileSync(join(input.runDir, 'proof.json'), 'changed') }, 'missing-evidence'))
test('path traversal rejected', () => check(input => { input.run.cases[0].evidence[0].path = '../outside.json' }, 'missing-evidence'))
test('missing directory rejects completion', () => check(input => { input.runDir = join(input.runDir, 'absent') }, 'missing-evidence'))
test('duplicate case rejected', () => check(input => { input.run.cases.push(input.run.cases[0]) }, 'missing-evidence'))
