import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ContractError,
  ACTIVE_CLAIM_STATES,
  defineMemoryExtractor,
  defineMemoryRecaller,
  estimateTokens,
  isClaimVisible,
  isWorkspaceScopeAncestor,
  runMemoryExtractor,
  runMemoryRecaller,
  validateMemoryExtractor,
  validateMemoryRecaller,
  validateRecallResult,
  workspaceScopeKey,
} from '../dist/index.js'

const extractor = {
  id: 'ruled-extractor',
  version: 1,
  title: 'Ruled extractor',
  deterministic: true,
  usesModel: false,
  run: () => ({ claims: [{ text: 'always use pnpm' }] }),
}

const recaller = {
  id: 'lexical-recall',
  version: 1,
  title: 'Lexical recall',
  deterministic: true,
  usesModel: false,
  run: () => ({ hits: [] }),
}

test('extractor/recaller descriptors validate and freeze', () => {
  const e = defineMemoryExtractor(extractor)
  const r = defineMemoryRecaller(recaller)
  assert.ok(Object.isFrozen(e))
  assert.ok(Object.isFrozen(r))
  assert.equal(validateMemoryExtractor({ ...extractor, version: 0 }).ok, false)
  assert.throws(() => defineMemoryRecaller({ ...recaller, run: undefined }), ContractError)
})

test('memory lifecycle metadata is validated and preserved on extractors and recallers', () => {
  const lifecycle = { stage: 'recommended', since: '0.2.0', default: true, replacedBy: null, removeAfter: null, note: 'daily default' }
  const e = defineMemoryExtractor({ ...extractor, lifecycle })
  const r = defineMemoryRecaller({ ...recaller, lifecycle })
  assert.equal(e.lifecycle?.stage, 'recommended')
  assert.equal(r.lifecycle?.stage, 'recommended')
  assert.equal(e.lifecycle?.default, true)
  assert.equal(r.lifecycle?.default, true)
  assert.equal(validateMemoryExtractor({ ...extractor, lifecycle: { stage: 'beta', since: '' } }).ok, false)
  const deprecated = defineMemoryRecaller({ ...recaller, lifecycle: { stage: 'deprecated', since: '0.2.0', replacedBy: 'lexical-recall' } })
  assert.equal(deprecated.lifecycle?.replacedBy, 'lexical-recall')
  const stableDefault = validateMemoryRecaller({ ...recaller, lifecycle: { stage: 'stable', since: '0.2.0', default: true } })
  assert.equal(stableDefault.ok, false)
  assert.ok(stableDefault.errors.some((error) => error.path === 'lifecycle.default'))
  const nonBooleanDefault = validateMemoryExtractor({ ...extractor, lifecycle: { stage: 'recommended', since: '0.2.0', default: 'yes' } })
  assert.equal(nonBooleanDefault.ok, false)
})

test('workspace scope keys normalize Windows case and separators and keep POSIX case', () => {
  assert.equal(workspaceScopeKey('C:\\Work\\Project\\'), 'w:c:/work/project')
  assert.equal(workspaceScopeKey('c:/work/./project/sub/..'), 'w:c:/work/project')
  assert.equal(workspaceScopeKey('/Users/Me/Project/'), 'w:/Users/Me/Project')
  assert.equal(workspaceScopeKey('  '), undefined)
})

test('scope visibility: global, user, workspace ancestor and exact opaque scopes', () => {
  assert.equal(isClaimVisible({ scopeKey: 'project:a' }, 'project:a'), true)
  assert.equal(isClaimVisible({ scopeKey: '*' }, 'project:a'), true)
  assert.equal(isClaimVisible({ scopeKey: 'project:b' }, 'project:a'), false)
  assert.equal(isClaimVisible({ scopeKey: 'project:a' }, '*'), false)
  assert.equal(isClaimVisible({ scopeKey: 'u:owner' }, 'w:c:/work/project'), true)
  assert.equal(isClaimVisible({ scopeKey: 'u:owner' }, 'u:owner'), true)
  assert.equal(isClaimVisible({ scopeKey: 'u:owner' }, 'u:other'), false)
  assert.equal(isClaimVisible({ scopeKey: 'w:c:/work' }, 'w:c:/work/project'), true)
  assert.equal(isClaimVisible({ scopeKey: 'w:c:/work' }, 'w:c:/workshop'), false)
  assert.equal(isClaimVisible({ scopeKey: 'w:c:/work/project' }, 'w:c:/work'), false)
  assert.equal(isClaimVisible({ scopeKey: 'w:c:/work/project' }, 'w:c:/work/project/sub'), true)
  assert.equal(isClaimVisible({ scopeKey: 'w:c:/work/project' }, 'u:owner'), false)
  assert.equal(isClaimVisible({ scopeKey: 'w:/Users/Me' }, 'w:/Users/Me/project'), true)
  assert.equal(isWorkspaceScopeAncestor('w:/', 'w:/work'), true)
  assert.equal(isWorkspaceScopeAncestor('w:c:/', 'w:c:/work'), true)
  assert.deepEqual(ACTIVE_CLAIM_STATES, ['observed', 'candidate', 'semantic'])
})

test('run wrappers never throw and validate results', async () => {
  const ok = await runMemoryExtractor(defineMemoryExtractor(extractor), { sessionId: 's', scopeKey: 'g', messages: [] })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.equal(ok.result.claims[0]?.text, 'always use pnpm')

  const bad = defineMemoryExtractor({ ...extractor, run: () => ({ claims: [{ text: '' }] }) })
  const invalid = await runMemoryExtractor(bad, { sessionId: 's', scopeKey: 'g', messages: [] })
  assert.equal(invalid.ok, false)
  if (!invalid.ok) assert.equal(invalid.reason, 'invalid-result')

  const thrower = defineMemoryExtractor({ ...extractor, run: () => { throw new Error('boom') } })
  const failed = await runMemoryExtractor(thrower, { sessionId: 's', scopeKey: 'g', messages: [] })
  assert.deepEqual(failed, { ok: false, reason: 'algorithm-error', message: 'boom' })

  const store = { list: () => [] }
  const recall = await runMemoryRecaller(defineMemoryRecaller(recaller), { query: 'x', scopeKey: 'g' }, store)
  assert.equal(recall.ok, true)
})

test('estimateTokens is the shared heuristic', () => {
  assert.equal(estimateTokens(''), 0)
  assert.equal(estimateTokens('abc'), 1)
  assert.equal(estimateTokens('abcd'), 2)
})

test('recall metadata contracts accept signals, intent contributions and verification', () => {
  const result = {
    hits: [
      {
        claim: { id: 'a', text: 'rule', kind: 'rule', state: 'observed', scopeKey: '*', support: [{ episode: 'ep', seq: 1, quote: 'rule', edgeId: 'e1', nodeId: 'n1' }] },
        score: 1,
        signals: { lexical: 1, recency: 0.5, entity: 1 },
        intentSignals: { kindBoost: 0.35, recencyBoost: 0, entityBoost: 0 },
        verification: { enabled: true, status: 'needs-evidence', summaryOnly: false, needsEscalation: true, missingEntities: ['src/app.ts'], candidate: true },
      },
    ],
  }
  assert.equal(validateRecallResult(result).ok, true)
})
