import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CompressionAlgorithmRegistry,
  CompressionEngine,
  FileCompressionBookmarkStore,
  FileCompressionStateStore,
  HIERARCHY_TREE_STATE_KEY,
  InMemoryCompressionStateStore,
  AUTO_COMPRESSION_STATE_KEY,
  DEFAULT_COMPRESSION_POLICY,
  advanceCompressionAutoStep,
  effectiveGrowthFloor,
  effectivePressureThreshold,
  evaluateCompressionPolicy,
  failureFirstExtractiveAlgorithm,
  goalFailureConstraintAlgorithm,
  goalRecentDecisionsAlgorithm,
  hierarchicalSummaryAlgorithm,
  modelSummaryAlgorithm,
  recoverableCascadeAlgorithm,
  selfGoverningContextAlgorithm,
  selfGoverningContextModelAlgorithm,
  structuredHandoffAlgorithm,
  observationMaskingAlgorithm,
  readCompressionPolicy,
  readCompressionAutoState,
  recordCompressionAutoRun,
  readCompressionServiceConfig,
  userConstraintFirstAlgorithm,
  windowDigestAlgorithm,
  toolOutputCompactAlgorithm,
  validateCompressionPolicyInput,
} from '../dist/index.js'

const messages = Array.from({ length: 8 }, (_, index) => ({
  seq: index,
  role: index % 2 === 0 ? 'user' : 'assistant',
  text: `message ${index} `.repeat(10).trim(),
}))

test('window-digest folds the oldest messages and keeps the newest verbatim', async () => {
  const result = await windowDigestAlgorithm.run({ sessionId: 's', messages, settings: { keepRecent: 3 } })
  assert.deepEqual(result.replacedSeqs, [0, 1, 2, 3, 4])
  assert.equal(result.keptSeqs.length, 3)
  assert.equal(result.keptSeqs[0], 5)
  assert.match(result.digest, /window-digest/)
  assert.match(result.digest, /#0 \[user\]/)
})

test('window-digest folds further when a target size is given, but keeps the last message', async () => {
  const result = await windowDigestAlgorithm.run({ sessionId: 's', messages, targetTokens: 1 })
  assert.deepEqual(result.replacedSeqs, [0, 1, 2, 3, 4, 5, 6])
  assert.deepEqual(result.keptSeqs, [7])
})

test('user-constraint-first keeps verbatim user prefixes and drops assistant text', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Must keep the parser deterministic. Build it now.' },
    { seq: 2, role: 'assistant', text: 'Should I do X?' },
    { seq: 3, role: 'user', text: 'Do not change the public API.' },
    { seq: 4, role: 'user', text: '   ' },
  ]
  const result = await userConstraintFirstAlgorithm.run({ sessionId: 's', messages: input, settings: { maxQuoteChars: 100, budgetTokens: 1000 } })
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4])
  assert.match(result.digest, /\[seq 1 · user\] Must keep the parser deterministic/)
  assert.match(result.digest, /\[seq 3 · user\] Do not change the public API/)
  assert.doesNotMatch(result.digest, /assistant|Should I do X/)
  assert.equal(result.meta.userCandidates, 2)
})

test('user-constraint-first keeps the newest constraint when the budget is tight', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Must keep the parser deterministic. Build it now. '.repeat(20) },
    { seq: 3, role: 'user', text: 'Do not change the public API.' },
  ]
  const result = await userConstraintFirstAlgorithm.run({ sessionId: 's', messages: input, settings: { budgetTokens: 40 } })
  assert.match(result.digest, /seq 3 · user/)
  assert.doesNotMatch(result.digest, /seq 1 · user/)
  assert.deepEqual(result.meta.droppedUsers, [1])
})

test('failure-first-extractive keeps error lines and the latest user messages, skipping boilerplate', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Build the project carefully.' },
    { seq: 2, role: 'assistant', text: 'Running build...\n+ CategoryInfo : RemoteException\nError: ENOENT not found\nDone.' },
    { seq: 3, role: 'assistant', text: 'Everything looks fine.' },
    { seq: 4, role: 'user', text: 'Please fix it.' },
  ]
  const result = await failureFirstExtractiveAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { recentUserMessages: 1, budgetTokens: 1000 },
  })
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4])
  assert.match(result.digest, /\[seq 2 · failure\] Error: ENOENT not found/)
  assert.match(result.digest, /\[seq 4 · user\] Please fix it\./)
  assert.doesNotMatch(result.digest, /Everything looks fine|CategoryInfo/)
  assert.equal(result.meta.failureCandidates, 1)
})

test('model-summary uses the model port and falls back deterministically when unavailable or failing', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Keep the deterministic parser.' },
    { seq: 2, role: 'assistant', text: 'Done.' },
  ]
  const calls = []
  const withModel = await modelSummaryAlgorithm.run({ sessionId: 's', messages: input }, {
    model: {
      complete: async (prompt) => {
        calls.push(prompt)
        return 'SUMMARY: deterministic parser kept.'
      },
    },
  })
  assert.equal(withModel.meta.usedModel, true)
  assert.match(withModel.digest, /SUMMARY: deterministic parser kept/)
  assert.deepEqual(withModel.replacedSeqs, [1, 2])
  assert.match(calls[0].user, /\[seq 1 · user\] Keep the deterministic parser/)

  const noModel = await modelSummaryAlgorithm.run({ sessionId: 's', messages: input }, {})
  assert.equal(noModel.meta.usedModel, false)
  assert.equal(noModel.meta.fallback, true)
  assert.match(noModel.digest, /\[seq 1 · user\]/)

  const failed = await modelSummaryAlgorithm.run({ sessionId: 's', messages: input }, {
    model: { complete: async () => { throw new Error('model down') } },
  })
  assert.equal(failed.meta.fallback, true)
  assert.match(failed.meta.error, /model down/)
  assert.match(failed.digest, /\[seq 2 · assistant\] Done\./)
})

test('structured-handoff keeps verbatim goal, constraint, failure and decision anchors without a model', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Ship the migration without breaking the API.' },
    { seq: 2, role: 'tool', text: 'preface\nError: ENOENT missing file\n+ CategoryInfo : RemoteException\nDone.' },
    { seq: 3, role: 'user', text: 'Do not change the public API.' },
    { seq: 4, role: 'assistant', text: 'We decided to keep the existing schema.' },
    { seq: 5, role: 'user', text: 'Please continue with step two.' },
  ]
  const result = await structuredHandoffAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { recentUserMessages: 1, budgetTokens: 1000 },
  }, {})
  assert.equal(result.meta.modelUsed, false)
  assert.equal(result.meta.fallback, true)
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4, 5])
  assert.match(result.digest, /\[seq 1 · goal\] Ship the migration/)
  assert.match(result.digest, /\[seq 2 · failure\] Error: ENOENT missing file/)
  assert.match(result.digest, /\[seq 3 · constraint\] Do not change the public API\./)
  assert.match(result.digest, /\[seq 4 · decision\] We decided to keep/)
  assert.match(result.digest, /\[seq 5 · user\] Please continue with step two\./)
  assert.doesNotMatch(result.digest, /CategoryInfo|preface/)
  assert.ok(result.meta.items.every((item) => item.quoted === true))
})

test('structured-handoff validates model items against real messages and never trusts quoted=true blindly', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Migrate the storage layer.' },
    { seq: 2, role: 'assistant', text: 'We chose SQLite for the local cache.' },
    { seq: 3, role: 'tool', text: 'Error: disk full' },
  ]
  let prompt
  const result = await structuredHandoffAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { budgetTokens: 1000 },
  }, {
    model: {
      complete: async (candidate) => {
        prompt = candidate
        return JSON.stringify([
          { seq: 2, role: 'decision', text: 'SQLite for the local cache', quoted: true, reason: 'not-a-substring' },
          { seq: 1, role: 'unverified', text: 'Need to verify migration cost', quoted: false },
          { seq: 99, role: 'decision', text: 'fabricated seq' },
          { seq: 2, role: 'unknown', text: 'bad role' },
        ])
      },
    },
  })
  assert.equal(result.meta.modelUsed, true)
  assert.equal(result.meta.fallback, false)
  assert.equal(result.meta.modelItems, 2)
  assert.match(prompt.user, /\[seq 1 \| user\] Migrate the storage layer\./)
  const quoted = result.meta.items.find((item) => item.text === 'SQLite for the local cache')
  const summary = result.meta.items.find((item) => item.text === 'Need to verify migration cost')
  assert.equal(quoted?.quoted, true)
  assert.equal(summary?.quoted, false)
  assert.doesNotMatch(result.digest, /fabricated seq|bad role/)
  assert.match(result.digest, /structured-handoff\] kept/)
})

test('structured-handoff falls back to anchors on bad model output, model failure, or modelItems=false', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Keep the API stable.' },
    { seq: 2, role: 'assistant', text: 'Done.' },
  ]
  const malformed = await structuredHandoffAlgorithm.run(
    { sessionId: 's', messages: input },
    { model: { complete: async () => 'not json' } },
  )
  assert.equal(malformed.meta.modelUsed, false)
  assert.equal(malformed.meta.fallback, true)
  assert.equal(malformed.meta.modelError, 'model-output-not-json')
  assert.match(malformed.digest, /\[seq 1 · goal\] Keep the API stable\./)

  let calls = 0
  const disabled = await structuredHandoffAlgorithm.run(
    { sessionId: 's', messages: input, settings: { modelItems: false } },
    { model: { complete: async () => { calls += 1; return '[]' } } },
  )
  assert.equal(calls, 0)
  assert.equal(disabled.meta.fallback, true)
  assert.match(disabled.digest, /\[seq 2 · decision\] Done\./)

  const failed = await structuredHandoffAlgorithm.run(
    { sessionId: 's', messages: input },
    { model: { complete: async () => { throw new Error('model down') } } },
  )
  assert.equal(failed.meta.fallback, true)
  assert.match(failed.meta.modelError, /model down/)
  assert.match(failed.digest, /\[seq 1 · goal\]/)
})

test('recoverable-cascade masks old tools into bookmarks and keeps readable anchors and recent tool lines', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Migrate the storage layer. Must keep the public API stable.' },
    { seq: 2, role: 'tool', text: 'search results: old-file.ts matched migration notes' },
    { seq: 3, role: 'assistant', text: 'We already decided to use SQLite.' },
    { seq: 4, role: 'tool', text: 'Error: tests failed in migration.test.ts\nexit code 1\npassed 5 tests' },
    { seq: 5, role: 'assistant', text: 'Next we will migrate the reader.' },
    { seq: 6, role: 'user', text: 'Please continue and finish the migration.' },
  ]
  const settings = {
    keepRecentToolEvents: 1,
    maxLinesPerRecentEvent: 2,
    recentUserMessages: 1,
    recentDecisions: 1,
    maxBookmarks: 4,
    budgetTokens: 1000,
  }
  const result = await recoverableCascadeAlgorithm.run({ sessionId: 's', messages: input, settings })
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4, 5, 6])
  assert.match(result.digest, /\[seq 1 · goal\] Migrate the storage layer\./)
  assert.match(result.digest, /\[seq 1 · constraint\] Migrate the storage layer\. Must keep the public API stable\./)
  assert.match(result.digest, /\[seq 5 · decision\] Next we will migrate the reader\./)
  assert.match(result.digest, /\[seq 6 · user\] Please continue and finish the migration\./)
  assert.match(result.digest, /\[seq 4 · failure\] Error: tests failed in migration\.test\.ts/)
  assert.match(result.digest, /\[bookmarks\] .*p2\.s=2/)
  assert.ok(result.meta.tokensEstimate <= 1000)
  assert.equal(result.meta.stats.cascade.stage0MaskedTools, 1)
  assert.equal(result.meta.stats.cascade.stage1FoldedAssistants, 1)
  assert.equal(result.meta.stats.bookmarks, result.meta.bookmarks.length)
  assert.ok(result.meta.bookmarks.every((bookmark) => input.some((message) => message.seq === bookmark.seq)))
  assert.ok(result.meta.bookmarks.some((bookmark) => bookmark.seq === 2 && bookmark.kind === 's'))
  assert.ok(result.meta.bookmarks.some((bookmark) => bookmark.seq === 3 && bookmark.kind === 'a'))

  const capped = await recoverableCascadeAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { ...settings, maxBookmarks: 1 },
  })
  assert.equal(capped.meta.bookmarks.length, 1)
})

test('self-governing-context plans turn/tool objects and prunes duplicate tool objects into bookmarks', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Plan the migration. Must keep the API stable.' },
    { seq: 2, role: 'assistant', text: 'We planned the older approach.' },
    { seq: 3, role: 'tool', text: 'search results: archived duplicate details' },
    { seq: 4, role: 'user', text: 'Please continue with the migration.' },
    { seq: 5, role: 'tool', text: 'Error: tests failed in migration.test.ts' },
    { seq: 6, role: 'assistant', text: 'We chose a staged rollout.' },
    { seq: 7, role: 'user', text: 'One final question.' },
    { seq: 8, role: 'tool', text: 'search results: archived duplicate details' },
  ]
  const settings = {
    keepRecentTurns: 2,
    keepRecentToolObjects: 1,
    foldOldTurns: true,
    maskOldTools: true,
    pruneDuplicates: true,
    maxLinesPerTool: 2,
    maxBookmarks: 10,
    budgetTokens: 2000,
  }
  const result = await selfGoverningContextAlgorithm.run({ sessionId: 's', messages: input, settings })
  assert.match(result.digest, /^\[context-compression · self-governing-context\]/)
  assert.match(result.digest, /\[seq 1 · goal\]/)
  assert.match(result.digest, /\[seq 1 · constraint\] Plan the migration\. Must keep the API stable\./)
  assert.match(result.digest, /\[seq 5 · failure\] Error: tests failed in migration\.test\.ts/)
  assert.match(result.digest, /\[bookmarks\] .*p3\.s=3.*p5\.t=5.*p8\.s=8/)
  assert.deepEqual([...new Set(result.meta.bookmarks.map((bookmark) => bookmark.seq))].sort((a, b) => a - b), [2, 3, 5, 8])
  assert.deepEqual(result.meta.stats.objects, { turns: 3, toolSpans: 3, skillStates: 0, total: 6 })
  assert.deepEqual(result.meta.stats.actions, {
    keptTurns: 2,
    foldedTurns: 1,
    keptToolObjects: 1,
    maskedTools: 1,
    prunedDuplicates: 1,
  })
  assert.equal(result.meta.stats.bookmarks, 4)
  assert.ok(result.meta.tokensEstimate <= 2000)
  assert.ok(result.meta.bookmarks.every((bookmark) => input.some((message) => message.seq === bookmark.seq)))
})

test('self-governing-context honors foldOldTurns=false, maskOldTools=false and pruneDuplicates=false', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Start the task.' },
    { seq: 2, role: 'tool', text: 'search results: old details' },
    { seq: 3, role: 'user', text: 'Continue the task.' },
    { seq: 4, role: 'assistant', text: 'We decided on a plan.' },
    { seq: 5, role: 'tool', text: 'search results: old details' },
  ]
  const result = await selfGoverningContextAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: {
      keepRecentTurns: 0,
      keepRecentToolObjects: 0,
      foldOldTurns: false,
      maskOldTools: false,
      pruneDuplicates: false,
      maxLinesPerTool: 2,
      maxBookmarks: 10,
      budgetTokens: 3000,
    },
  })
  assert.deepEqual(result.meta.stats.actions, {
    keptTurns: 2,
    foldedTurns: 0,
    keptToolObjects: 2,
    maskedTools: 0,
    prunedDuplicates: 0,
  })
  assert.deepEqual(result.meta.bookmarks.map((bookmark) => bookmark.seq).sort((a, b) => a - b), [2, 5])
  assert.equal(result.meta.stats.objects.turns, 2)
})

test('self-governing-context-model applies valid model actions and protects the latest tool object', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Plan the migration. Must keep the API stable.' },
    { seq: 2, role: 'assistant', text: 'We planned the older approach.' },
    { seq: 3, role: 'tool', text: 'search results: archived duplicate details' },
    { seq: 4, role: 'user', text: 'Please continue with the migration.' },
    { seq: 5, role: 'tool', text: 'Error: tests failed in migration.test.ts' },
    { seq: 6, role: 'assistant', text: 'We chose a staged rollout.' },
    { seq: 7, role: 'user', text: 'One final question.' },
    { seq: 8, role: 'tool', text: 'search results: archived duplicate details' },
  ]
  const calls = []
  const result = await selfGoverningContextModelAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { maxPlanObjects: 12, maxLinesPerTool: 2, maxBookmarks: 10, budgetTokens: 2000 },
  }, {
    model: {
      complete: async (prompt) => {
        calls.push(prompt)
        return JSON.stringify({
          actions: [
            { id: 'turn-1', action: 'fold' },
            { id: 'turn-4', action: 'keep' },
            { id: 'tool-8', action: 'mask' },
            { id: 'tool-5', action: 'keep' },
            { id: 'tool-3', action: 'prune' },
            { id: 'tool-999', action: 'keep' },
            { id: 'turn-1', action: 'mask' },
          ],
        })
      },
    },
  })
  assert.match(result.digest, /^\[context-compression · self-governing-context-model\]/)
  assert.match(calls[0].system, /turn 只可用 keep\/fold；tool 可用 keep\/mask\/prune/)
  assert.match(calls[0].user, /"id": "tool-8"/)
  const planner = result.meta.stats.planner
  assert.equal(planner.modelUsed, true)
  assert.equal(planner.fallback, false)
  assert.equal(planner.reason, 'applied')
  assert.equal(planner.accepted, 5)
  assert.equal(planner.ignored, 2)
  assert.equal(planner.protected, 1)
  assert.equal(planner.objectsTotal, 6)
  assert.equal(planner.objectsSent, 6)
  assert.equal(result.meta.stats.actions.keptToolObjects, 2)
  assert.equal(result.meta.stats.actions.foldedTurns, 1)
  assert.equal(result.meta.stats.actions.prunedDuplicates, 1)
  assert.ok(result.meta.bookmarks.some((bookmark) => bookmark.seq === 8))
})

test('self-governing-context-model falls back to the rule planner when disabled, unavailable, invalid or without valid actions', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Start the task.' },
    { seq: 2, role: 'tool', text: 'search results: old details' },
    { seq: 3, role: 'user', text: 'Continue the task.' },
  ]
  let disabledCalls = 0
  const disabled = await selfGoverningContextModelAlgorithm.run(
    { sessionId: 's', messages: input, settings: { useModelPlanner: false } },
    { model: { complete: async () => { disabledCalls += 1; return '{}' } } },
  )
  assert.equal(disabledCalls, 0)
  assert.equal(disabled.meta.stats.planner.reason, 'disabled')
  assert.equal(disabled.meta.stats.planner.fallback, true)
  assert.match(disabled.digest, /^\[context-compression · self-governing-context-model\]/)

  const unavailable = await selfGoverningContextModelAlgorithm.run({ sessionId: 's', messages: input }, {})
  assert.equal(unavailable.meta.stats.planner.reason, 'no-model')

  const invalid = await selfGoverningContextModelAlgorithm.run(
    { sessionId: 's', messages: input },
    { model: { complete: async () => 'not json' } },
  )
  assert.equal(invalid.meta.stats.planner.reason, 'model-output-not-json')
  assert.equal(invalid.meta.stats.planner.fallback, true)

  const noValid = await selfGoverningContextModelAlgorithm.run(
    { sessionId: 's', messages: input },
    { model: { complete: async () => JSON.stringify({ actions: [{ id: 'tool-999', action: 'keep' }] }) } },
  )
  assert.equal(noValid.meta.stats.planner.reason, 'no-valid-actions')
  assert.equal(noValid.meta.stats.planner.ignored, 1)
  assert.equal(noValid.meta.stats.planner.fallback, true)

  const failed = await selfGoverningContextModelAlgorithm.run(
    { sessionId: 's', messages: input },
    { model: { complete: async () => { throw new Error('model down') } } },
  )
  assert.equal(failed.meta.stats.planner.reason, 'model-error')
  assert.match(failed.meta.stats.planner.error, /model down/)
  assert.equal(failed.meta.stats.planner.fallback, true)
})

test('file compression state store round-trips per-session values across instances', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-compression-state-'))
  try {
    const file = join(dir, 'state.json')
    const first = new FileCompressionStateStore(file)
    first.save('session-a', 'tree', [{ id: 'n1', level: 1 }])
    const second = new FileCompressionStateStore(file)
    assert.deepEqual(second.load('session-a', 'tree'), [{ id: 'n1', level: 1 }])
    assert.equal(second.load('other-session', 'tree'), undefined)
    assert.equal(second.load('session-a', 'missing'), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('hierarchical-summary builds a per-session tree, collapses three level-1 nodes and merges with a model when available', async () => {
  const store = new InMemoryCompressionStateStore()
  const settings = { modelItems: false, summaryChars: 300, budgetTokens: 2000, maxQuoteChars: 200, maxInputChars: 6000 }
  const runRange = (base) => hierarchicalSummaryAlgorithm.run({
    sessionId: 'hierarchy-session',
    messages: [
      { seq: base, role: 'user', text: `Goal ${base}: finish the migration. Must keep the API stable.` },
      { seq: base + 1, role: 'assistant', text: `Decision ${base}: keep the staged rollout.` },
    ],
    settings,
  }, { state: store })

  const first = await runRange(10)
  assert.equal(first.meta.treeNodes, 1)
  assert.deepEqual(first.meta.treeTopLevels, [1])
  assert.equal((await runRange(20)).meta.treeNodes, 2)
  const third = await runRange(30)
  assert.equal(third.meta.treeNodes, 1)
  assert.deepEqual(third.meta.treeTopLevels, [2])
  const fourth = await runRange(40)
  assert.equal(fourth.meta.treeNodes, 2)
  assert.deepEqual(fourth.meta.treeTopLevels, [2, 1])
  const tree = store.load('hierarchy-session', HIERARCHY_TREE_STATE_KEY)
  assert.equal(tree.length, 2)
  const parent = tree.find((node) => node.level === 2)
  assert.equal(parent.children.length, 3)
  assert.deepEqual(parent.covers, { startSeq: 10, endSeq: 31 })

  const mergeStore = new InMemoryCompressionStateStore()
  let mergeCalls = 0
  for (const base of [10, 20, 30]) {
    await hierarchicalSummaryAlgorithm.run({
      sessionId: 'hierarchy-merge',
      messages: [
        { seq: base, role: 'user', text: `Goal ${base}: finish the migration. Must keep the API stable.` },
        { seq: base + 1, role: 'assistant', text: `Decision ${base}: keep the staged rollout.` },
      ],
      settings,
    }, {
      state: mergeStore,
      model: {
        complete: async (prompt) => {
          mergeCalls += 1
          assert.match(prompt.user, /待合并的摘要/)
          return JSON.stringify({ text: `MERGED-${mergeCalls}` })
        },
      },
    })
  }
  const mergedTree = mergeStore.load('hierarchy-merge', HIERARCHY_TREE_STATE_KEY)
  assert.equal(mergeCalls, 1)
  assert.equal(mergedTree.length, 1)
  assert.equal(mergedTree[0].level, 2)
  assert.equal(mergedTree[0].text, 'MERGED-1')
})


test('file bookmark store round-trips original texts across instances', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-compression-bookmarks-'))
  try {
    const file = join(dir, 'bookmarks.json')
    const first = new FileCompressionBookmarkStore(file)
    assert.equal(first.save('session-a', [{
      seq: 7,
      role: 'tool',
      text: 'full original tool output',
      bookmark: 'p7.t',
      capturedAt: 1234,
    }]), true)
    const second = new FileCompressionBookmarkStore(file)
    assert.deepEqual(second.restore('session-a', 7), {
      seq: 7,
      role: 'tool',
      text: 'full original tool output',
      bookmark: 'p7.t',
      capturedAt: 1234,
    })
    assert.equal(second.restore('other-session', 7), null)
    assert.equal(second.restore('session-a', 8), null)
    assert.equal(second.list('session-a').length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('policy: disabled / no usage / below trigger / cooldown / triggered', () => {
  const usage = { promptTokens: 4000, windowTokens: 10000 }
  assert.equal(evaluateCompressionPolicy({ usage, policy: { ...DEFAULT_COMPRESSION_POLICY, enabled: false }, now: 0 }).reason, 'disabled')
  assert.equal(evaluateCompressionPolicy({ usage: null, policy: DEFAULT_COMPRESSION_POLICY, now: 0 }).reason, 'usage-unavailable')
  assert.equal(evaluateCompressionPolicy({ usage: { promptTokens: 1000, windowTokens: 10000 }, policy: DEFAULT_COMPRESSION_POLICY, now: 0 }).reason, 'below-trigger')
  assert.equal(evaluateCompressionPolicy({ usage, policy: DEFAULT_COMPRESSION_POLICY, lastCompressedAt: 1000, now: 2000 }).reason, 'cooldown')
  const hit = evaluateCompressionPolicy({ usage, policy: DEFAULT_COMPRESSION_POLICY, lastCompressedAt: 1000, now: 61_001 })
  assert.equal(hit.compress, true)
  assert.equal(hit.targetTokens, 3000)
  assert.equal(readCompressionPolicy({ triggerRatio: 9, targetRatio: 'x' }).triggerRatio, DEFAULT_COMPRESSION_POLICY.triggerRatio)
})

test('policy: opt-in growth floor, ceiling and minimum steps preserve the default pace', () => {
  const usage = { promptTokens: 4000, windowTokens: 10000 }
  const state = (overrides = {}) => ({
    autoRuns: 1,
    stepsSinceLast: 5,
    tokensGrownSinceLast: 0,
    ...overrides,
  })
  assert.equal(
    evaluateCompressionPolicy({ usage, policy: DEFAULT_COMPRESSION_POLICY, now: 0, autoState: state() }).reason,
    'triggered',
    'default growthFloorTokens=0 and minStepsBetween=0 must not change the current pace',
  )
  const policy = {
    ...DEFAULT_COMPRESSION_POLICY,
    cooldownMs: 0,
    growthFloorTokens: 1000,
    growthFloorRatio: 0,
    ceilingRatio: 0.5,
    minStepsBetween: 5,
  }
  assert.equal(
    evaluateCompressionPolicy({ usage, policy, now: 0, autoState: state({ stepsSinceLast: 2 }) }).reason,
    'min-steps-cooldown',
  )
  assert.equal(
    evaluateCompressionPolicy({ usage, policy, now: 0, autoState: state() }).reason,
    'growth-floor-not-met',
  )
  const grown = evaluateCompressionPolicy({ usage, policy, now: 0, autoState: state({ tokensGrownSinceLast: 1000 }) })
  assert.equal(grown.compress, true)
  assert.equal(grown.ceilingBypassed, undefined)
  assert.equal(grown.growthFloorTokens, 1000)
  const ceiling = evaluateCompressionPolicy({
    usage: { promptTokens: 5000, windowTokens: 10000 },
    policy,
    now: 0,
    autoState: state(),
  })
  assert.equal(ceiling.compress, true)
  assert.equal(ceiling.ceilingBypassed, true)
  assert.equal(
    evaluateCompressionPolicy({ usage, policy, now: 0 }).reason,
    'triggered',
    'no state means no previous baseline and no opt-in gate',
  )
})

test('policy: per-algorithm autoTrigger overrides pressure and growth floor', () => {
  const policy = {
    ...DEFAULT_COMPRESSION_POLICY,
    cooldownMs: 0,
    triggerRatio: 0.35,
    growthFloorTokens: 0,
    growthFloorRatio: 0.05,
  }
  const usage = { promptTokens: 4000, windowTokens: 10000 }
  assert.equal(effectivePressureThreshold(policy, { pressureThreshold: 0.5 }), 0.5)
  assert.equal(effectivePressureThreshold(policy, { pressureThreshold: 0 }), 0.35)
  assert.equal(effectiveGrowthFloor(policy, 200000, { growthFloorTokens: 40000 }), 10000)
  assert.equal(effectiveGrowthFloor({ ...policy, growthFloorRatio: 0 }, 200000, { growthFloorTokens: 40000 }), 40000)
  assert.equal(
    evaluateCompressionPolicy({ usage, policy, now: 0, algorithmAutoTrigger: { pressureThreshold: 0.5 } }).reason,
    'below-trigger',
  )
  assert.equal(
    evaluateCompressionPolicy({
      usage,
      policy,
      now: 0,
      algorithmAutoTrigger: { pressureThreshold: 0.5, growthFloorTokens: 1000 },
    }).reason,
    'below-trigger',
  )
  assert.equal(
    evaluateCompressionPolicy({
      usage,
      policy,
      now: 0,
      algorithmAutoTrigger: { growthFloorTokens: 1000 },
      autoState: { autoRuns: 1, stepsSinceLast: 5, tokensGrownSinceLast: 300 },
    }).reason,
    'growth-floor-not-met',
  )
})

test('auto state advances step/growth counters and persists the last run baseline', () => {
  let state = readCompressionAutoState(undefined)
  assert.equal(state.autoRuns, 0)
  state = advanceCompressionAutoStep(state, { promptTokens: 4000, windowTokens: 10000 })
  assert.equal(state.stepsSinceLast, 1)
  assert.equal(state.tokensGrownSinceLast, 0)
  state = recordCompressionAutoRun(state, { benefit: false, promptTokens: 4000, now: 10, outcome: 'not-enough-net-saving' })
  assert.equal(state.autoRuns, 1)
  assert.equal(state.stepsSinceLast, 0)
  assert.equal(state.baselinePromptTokens, 4000)
  assert.equal(state.consecutiveNoBenefit, 1)
  state = advanceCompressionAutoStep(state, { promptTokens: 4300, windowTokens: 10000 })
  assert.equal(state.tokensGrownSinceLast, 300)
  state = recordCompressionAutoRun(state, { benefit: true, promptTokens: 4300, now: 20, outcome: 'compressed' })
  assert.equal(state.autoRuns, 2)
  assert.equal(state.consecutiveNoBenefit, 0)
  assert.equal(state.baselinePromptTokens, 4300)
  assert.deepEqual(readCompressionAutoState(state), state)
  assert.equal(AUTO_COMPRESSION_STATE_KEY, 'auto-policy:v1')
  assert.equal(readCompressionAutoState({ autoRuns: -2, baselinePromptTokens: 'bad' }).autoRuns, 0)
})

test('policy: opt-in fields are validated without changing legacy relations', () => {
  assert.equal(DEFAULT_COMPRESSION_POLICY.growthFloorTokens, 0)
  assert.equal(DEFAULT_COMPRESSION_POLICY.minStepsBetween, 0)
  assert.equal(DEFAULT_COMPRESSION_POLICY.ceilingRatio, 0.5)
  const read = readCompressionPolicy({
    growthFloorTokens: 40000,
    growthFloorRatio: 0.1,
    ceilingRatio: 0.55,
    minStepsBetween: 5,
  })
  assert.equal(read.growthFloorTokens, 40000)
  assert.equal(read.growthFloorRatio, 0.1)
  assert.equal(read.ceilingRatio, 0.55)
  assert.equal(read.minStepsBetween, 5)
  assert.deepEqual(validateCompressionPolicyInput({
    growthFloorTokens: 40000,
    growthFloorRatio: 0.05,
    ceilingRatio: 0.5,
    minStepsBetween: 5,
  }), [])
  assert.ok(validateCompressionPolicyInput({ growthFloorTokens: 1.5 }).some((issue) => issue.path === 'growthFloorTokens'))
  assert.ok(validateCompressionPolicyInput({ growthFloorRatio: 2 }).some((issue) => issue.path === 'growthFloorRatio'))
  assert.ok(validateCompressionPolicyInput({ ceilingRatio: 0 }).some((issue) => issue.path === 'ceilingRatio'))
  assert.ok(validateCompressionPolicyInput({ minStepsBetween: 1.5 }).some((issue) => issue.path === 'minStepsBetween'))
})

test('policy: legal defaults, normalized relations and host-compaction handoff', () => {
  assert.equal(DEFAULT_COMPRESSION_POLICY.targetRatio, 0.3)
  assert.equal(DEFAULT_COMPRESSION_POLICY.retainRatio, 0.16)
  assert.equal(DEFAULT_COMPRESSION_POLICY.yieldRatio, 0.8)
  assert.ok(DEFAULT_COMPRESSION_POLICY.retainRatio < DEFAULT_COMPRESSION_POLICY.targetRatio)
  assert.ok(DEFAULT_COMPRESSION_POLICY.targetRatio < DEFAULT_COMPRESSION_POLICY.triggerRatio)
  assert.ok(DEFAULT_COMPRESSION_POLICY.triggerRatio < DEFAULT_COMPRESSION_POLICY.yieldRatio)

  const normalized = readCompressionPolicy({
    triggerRatio: 0.35,
    targetRatio: 0.5,
    retainRatio: 0.4,
    yieldRatio: 0.2,
  })
  assert.ok(normalized.retainRatio > 0 && normalized.retainRatio < normalized.targetRatio)
  assert.ok(normalized.targetRatio < normalized.triggerRatio)
  assert.ok(normalized.yieldRatio > normalized.triggerRatio)

  assert.deepEqual(validateCompressionPolicyInput({}), [])
  assert.ok(validateCompressionPolicyInput({ triggerRatio: 0.35, targetRatio: 0.5 }).some((issue) => issue.path === 'targetRatio'))
  assert.ok(validateCompressionPolicyInput({ triggerRatio: 0.35, targetRatio: 0.3, retainRatio: 0.4 }).some((issue) => issue.path === 'retainRatio'))
  assert.ok(validateCompressionPolicyInput({ triggerRatio: 0.35, yieldRatio: 0.2 }).some((issue) => issue.path === 'yieldRatio'))
  assert.deepEqual(validateCompressionPolicyInput({
    triggerRatio: 0.35,
    targetRatio: 0.3,
    retainRatio: 0.16,
    yieldRatio: 0.8,
  }), [])

  const high = { promptTokens: 9000, windowTokens: 10000 }
  assert.equal(
    evaluateCompressionPolicy({ usage: high, policy: DEFAULT_COMPRESSION_POLICY, now: 0, hostCompaction: false }).reason,
    'triggered',
  )
  assert.equal(
    evaluateCompressionPolicy({ usage: high, policy: DEFAULT_COMPRESSION_POLICY, now: 0, hostCompaction: true }).reason,
    'yield-to-host-compaction',
  )
})

test('registry validates, rejects duplicate ids, selects preferred or first', () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register(windowDigestAlgorithm)
  assert.equal(registry.get('window-digest')?.id, 'window-digest')
  assert.throws(() => registry.register(windowDigestAlgorithm), /already registered/)
  assert.equal(registry.select('missing')?.id, 'window-digest')
  registry.register({
    ...windowDigestAlgorithm,
    id: 'custom',
    autoTrigger: { pressureThreshold: 0.48, growthFloorTokens: 500 },
  })
  assert.deepEqual(registry.summaries().map((s) => s.id), ['window-digest', 'custom'])
  assert.deepEqual(registry.summaries().find((s) => s.id === 'custom')?.autoTrigger, {
    pressureThreshold: 0.48,
    growthFloorTokens: 500,
  })
})

test('lifecycle metadata reaches summaries and recommended wins the default slot', () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register(windowDigestAlgorithm)
  registry.register(goalFailureConstraintAlgorithm)
  const summaries = registry.summaries()
  assert.equal(summaries.find((algorithm) => algorithm.id === 'window-digest')?.lifecycle?.stage, 'stable')
  assert.equal(summaries.find((algorithm) => algorithm.id === 'goal-failure-constraint')?.lifecycle?.stage, 'recommended')
  assert.equal(summaries.find((algorithm) => algorithm.id === 'goal-failure-constraint')?.lifecycle?.note.length > 0, true)
  assert.equal(registry.select('window-digest')?.id, 'window-digest')
  assert.equal(registry.select('missing')?.id, 'goal-failure-constraint')
  assert.equal(registry.select()?.id, 'goal-failure-constraint')
})

test('multiple recommended algorithms keep lifecycle.default as the category default', () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register(toolOutputCompactAlgorithm)
  registry.register(observationMaskingAlgorithm)
  registry.register(goalFailureConstraintAlgorithm)
  const summaries = registry.summaries()
  assert.equal(summaries.find((algorithm) => algorithm.id === 'tool-output-compact')?.lifecycle?.stage, 'recommended')
  assert.equal(summaries.find((algorithm) => algorithm.id === 'observation-masking')?.lifecycle?.stage, 'recommended')
  assert.equal(summaries.find((algorithm) => algorithm.id === 'goal-failure-constraint')?.lifecycle?.default, true)
  assert.equal(summaries.find((algorithm) => algorithm.id === 'tool-output-compact')?.lifecycle?.default, undefined)
  assert.equal(registry.select()?.id, 'goal-failure-constraint')
  assert.equal(registry.select('observation-masking')?.id, 'observation-masking')
})

test('engine: success, empty digest, unknown seqs and the automatic plan', async () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register(windowDigestAlgorithm)
  const engine = new CompressionEngine({ registry, policy: DEFAULT_COMPRESSION_POLICY, now: () => 0 })

  const ok = await engine.compress({ sessionId: 's', messages, targetTokens: 100 })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.equal(ok.algorithm, 'window-digest')

  const empty = await engine.compress({ sessionId: 's', messages: messages.slice(0, 2) })
  assert.equal(empty.ok, false)
  if (!empty.ok) assert.equal(empty.reason, 'empty-digest')

  registry.register({
    ...windowDigestAlgorithm,
    id: 'bad-seqs',
    run: () => ({ digest: 'x', replacedSeqs: [999] }),
  })
  const bad = await engine.compress({ sessionId: 's', messages }, { algorithmId: 'bad-seqs' })
  assert.equal(bad.ok, false)
  if (!bad.ok) assert.equal(bad.reason, 'invalid-replacement')

  const below = await engine.plan({ sessionId: 's', messages, usage: { promptTokens: 100, windowTokens: 10000 } })
  assert.equal(below.ran, false)
  assert.equal(below.reason, 'below-trigger')

  const triggered = await engine.plan({ sessionId: 's', messages, usage: { promptTokens: 8000, windowTokens: 10000 } })
  assert.equal(triggered.ran, true)
  assert.equal(triggered.reason, 'compressed')
  assert.ok(triggered.targetTokens > 0)
  assert.ok(triggered.result.replacedSeqs.length > 0)
})


test('compression summaries expose settings schemas and per-algorithm override maps', () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register(goalFailureConstraintAlgorithm)
  const summary = registry.summaries()[0]
  assert.equal(summary?.settings?.fields?.maxQuoteChars?.type, 'number')
  assert.equal(summary?.settings?.fields?.maxQuoteChars?.default, 200)
  const config = readCompressionServiceConfig({
    algorithmSettingsById: { 'goal-failure-constraint': { maxQuoteChars: 180 } },
  })
  assert.deepEqual(config.algorithmSettingsById['goal-failure-constraint'], { maxQuoteChars: 180 })
})

test('tool-output-compact keeps error, summary and head lines from long tool-role messages', async () => {
  const toolText = ['starting build', 'Error: build failed', 'Tests: 1 failed', 'x'.repeat(120)].join('\n')
  const input = [
    { seq: 1, role: 'user', text: 'fix the build' },
    { seq: 2, role: 'tool', text: toolText },
  ]
  const result = await toolOutputCompactAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { minEventChars: 80, maxLinesPerEvent: 3, budgetTokens: 1000 },
  })
  assert.deepEqual(result.replacedSeqs, [1, 2])
  assert.match(result.digest, /\[seq 2 · failure\] Error: build failed/)
  assert.doesNotMatch(result.digest, /fix the build/)
  assert.equal(result.meta.eventsScanned, 1)
  assert.equal(result.meta.eventsKept, 1)
})

test('observation-masking masks old tool output but keeps anchors and recent failure lines', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Initial goal: fix the failing build and keep pnpm.' },
    { seq: 2, role: 'tool', text: ['old output body', 'Error: old failure', 'z'.repeat(120)].join('\n') },
    { seq: 3, role: 'assistant', text: 'Decision: keep the latest failure line as the anchor.' },
    { seq: 4, role: 'tool', text: ['recent output', 'Error: recent failure', 'y'.repeat(120)].join('\n') },
  ]
  const result = await observationMaskingAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { keepRecentToolEvents: 1, preserveOldFailures: true, maxOldFailureAnchors: 1, minEventChars: 80, budgetTokens: 2000 },
  })
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4])
  assert.match(result.digest, /\[seq 1 · tool\] Initial goal: fix the failing build and keep pnpm\./)
  assert.match(result.digest, /\[seq 2 · failure\] Error: old failure/)
  assert.match(result.digest, /\[seq 4 · failure\] Error: recent failure/)
  assert.doesNotMatch(result.digest, /old output body/)
  assert.equal(result.meta.maskedToolEvents, 1)
  assert.equal(result.meta.oldFailureAnchors, 1)
})

test('goal-and-recent-decisions keeps the initial goal and latest assistant decisions', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Initial goal: migrate the bundle.' },
    { seq: 2, role: 'assistant', text: 'Decision one: keep the contract.' },
    { seq: 3, role: 'assistant', text: 'Decision two: add the tests.' },
    { seq: 4, role: 'user', text: 'Please continue.' },
  ]
  const result = await goalRecentDecisionsAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { recentAssistantMessages: 1, budgetTokens: 1000 },
  })
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4])
  assert.match(result.digest, /\[seq 1 · user\] Initial goal: migrate the bundle\./)
  assert.match(result.digest, /\[seq 3 · decision\] Decision two: add the tests\./)
  assert.doesNotMatch(result.digest, /Decision one/)
})

test('goal-failure-constraint keeps the goal, failure line and recent user message', async () => {
  const input = [
    { seq: 1, role: 'user', text: 'Initial goal: fix the build.' },
    { seq: 2, role: 'assistant', text: 'Run step\nError: ENOENT not found\nDone.' },
    { seq: 3, role: 'user', text: 'Please keep the change small.' },
    { seq: 4, role: 'assistant', text: 'Unrelated chatter.' },
  ]
  const result = await goalFailureConstraintAlgorithm.run({
    sessionId: 's',
    messages: input,
    settings: { recentUserMessages: 1, budgetTokens: 1000 },
  })
  assert.deepEqual(result.replacedSeqs, [1, 2, 3, 4])
  assert.match(result.digest, /\[seq 1 · user\] Initial goal: fix the build\./)
  assert.match(result.digest, /\[seq 2 · failure\] Error: ENOENT not found/)
  assert.match(result.digest, /\[seq 3 · user\] Please keep the change small\./)
  assert.doesNotMatch(result.digest, /Unrelated chatter/)
})
