import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  apply,
  CompressionAlgorithmRegistry,
  CompressionEngine,
  COMPRESSION_OWNER,
  FileCompressionBookmarkStore,
  FileCompressionStateStore,
  HIERARCHY_TREE_STATE_KEY,
  InMemoryCompressionBookmarkStore,
  InMemoryCompressionStateStore,
  createCompressNowTool,
  createRestoreTool,
  createCompressionService,
  compressionBookmarkContextId,
  DEFAULT_COMPRESSION_POLICY,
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
  planSurfaceReplacement,
  readCompressionPolicy,
  readCompressionServiceConfig,
  userConstraintFirstAlgorithm,
  windowDigestAlgorithm,
  toolOutputCompactAlgorithm,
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

test('hierarchical-summary reinjects only upper-level nodes for the selected HS algorithm through a core phase', async () => {
  const core = createContextCore()
  const stateStore = new InMemoryCompressionStateStore()
  const service = createCompressionService({
    core,
    stateStore,
    config: { policy: { enabled: false }, algorithmId: 'hierarchical-summary', minNetSavingTokens: 0, minNetSavingRatio: 0 },
  })
  for (const base of [10, 20, 30]) {
    const outcome = await service.compressNow({
      sessionId: 'inject-session',
      messages: [
        { seq: base, role: 'user', text: `Goal ${base}: finish the migration. Must keep the API stable.` },
        { seq: base + 1, role: 'assistant', text: `Decision ${base}: keep the staged rollout.` },
      ],
      settings: { modelItems: false, summaryChars: 300, budgetTokens: 2000 },
    }, { algorithmId: 'hierarchical-summary' })
    assert.equal(outcome.ok, true)
  }
  const injections = service.hierarchyInjections('inject-session')
  assert.equal(injections.length, 1)
  assert.equal(injections[0].slot, 'compression:hierarchy')
  assert.equal(injections[0].form, 'hierarchy')
  assert.equal(injections[0].kind, 'dsh-context-compression')
  assert.equal(injections[0].priority, 3)
  assert.match(injections[0].text, /\[level 2 · covers 10-31\]/)
  assert.deepEqual(service.hierarchyInjections('unknown-session'), [])

  const report = await core.runPhases({
    sessionId: 'inject-session',
    session: null,
    payload: null,
    claimed: null,
    decisionMessages: [],
    query: '',
    usage: null,
  })
  assert.ok(report.phasesRun >= 2)
  assert.ok(report.injections.some((injection) => injection.slot === 'compression:hierarchy'))

  const other = createCompressionService({
    core: createContextCore(),
    stateStore,
    config: { policy: { enabled: false }, algorithmId: 'goal-failure-constraint' },
  })
  assert.deepEqual(other.hierarchyInjections('inject-session'), [])
  service.dispose()
  other.dispose()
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

test('successful recoverable-cascade compression persists bookmark sources and restoreBookmark returns the original text', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  const core = createContextCore()
  const service = createCompressionService({
    core,
    bookmarkStore: store,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
      algorithmId: 'recoverable-cascade',
      algorithmSettingsById: {
        'recoverable-cascade': {
          keepRecentToolEvents: 1,
          recentDecisions: 1,
          recentUserMessages: 1,
          budgetTokens: 2000,
          maxBookmarks: 10,
        },
      },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session } = fakeRcSession()
  const outcome = await service.autoCompressSession({
    sessionId: 'rc-session',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.algorithm, 'recoverable-cascade')
  const restoredTool = service.restoreBookmark('rc-session', 2)
  assert.equal(restoredTool?.seq, 2)
  assert.equal(restoredTool?.role, 'tool')
  assert.equal(restoredTool?.bookmark, 'p2.s')
  assert.match(restoredTool?.text ?? '', /^search results: old-file\.ts/)
  assert.ok(store.list('rc-session').some((record) => record.seq === 1 && record.role === 'assistant'))
  assert.ok(store.list('rc-session').some((record) => record.seq === 4 && record.role === 'tool'))
  assert.equal(service.restoreBookmark('rc-session', 999), null)

  const shared = await core.context.retrieve(compressionBookmarkContextId('rc-session', 2))
  assert.equal(shared?.source, 'compression')
  assert.equal(shared?.kind, 'bookmark')
  assert.equal(shared?.content, restoredTool?.text)
  assert.equal(shared?.scope, 'rc-session')

  const fallback = createCompressionService({
    core,
    bookmarkStore: new InMemoryCompressionBookmarkStore(),
    registerPhase: false,
  })
  const fromShared = await fallback.restoreOriginal('rc-session', 2)
  assert.equal(fromShared?.seq, 2)
  assert.equal(fromShared?.bookmark, 'p2.s')
  assert.equal(fromShared?.text, restoredTool?.text)
  fallback.dispose()
})

test('failed recoverable-cascade compression does not persist bookmarks', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  const service = createCompressionService({
    core: createContextCore(),
    bookmarkStore: store,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
      algorithmId: 'recoverable-cascade',
      algorithmSettingsById: { 'recoverable-cascade': { keepRecentToolEvents: 1, recentDecisions: 1, budgetTokens: 2000 } },
      minNetSavingTokens: 1_000_000,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session, appends } = fakeRcSession()
  const outcome = await service.autoCompressSession({
    sessionId: 'rc-failed',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.reason, 'not-enough-net-saving')
  assert.equal(appends.length, 0)
  assert.deepEqual(store.list('rc-failed'), [])
  assert.equal(service.restoreBookmark('rc-failed', 2), null)
})

test('successful self-governing-context compression persists bookmark sources for the shared restore path', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  const service = createCompressionService({
    core: createContextCore(),
    bookmarkStore: store,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
      algorithmId: 'self-governing-context',
      algorithmSettingsById: {
        'self-governing-context': {
          keepRecentTurns: 0,
          keepRecentToolObjects: 1,
          maxBookmarks: 10,
          budgetTokens: 2000,
        },
      },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session } = fakeRcSession()
  const outcome = await service.autoCompressSession({
    sessionId: 'sgc-session',
    session,
    usage: { promptTokens: 9000, windowTokens: 10000 },
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.algorithm, 'self-governing-context')
  const restored = service.restoreBookmark('sgc-session', 2)
  assert.equal(restored?.seq, 2)
  assert.equal(restored?.role, 'tool')
  assert.equal(restored?.bookmark, 'p2.s')
  assert.match(restored?.text ?? '', /^search results: old-file\.ts/)
  assert.ok(store.list('sgc-session').some((record) => record.seq === 1 && record.role === 'assistant'))
})

test('context_restore tool returns persisted source by seq or bookmark and reports precise failures', async () => {
  const store = new InMemoryCompressionBookmarkStore()
  store.save('restore-session', [{
    seq: 7,
    role: 'tool',
    text: 'full original tool output',
    bookmark: 'p7.t',
    capturedAt: 1,
  }])
  const service = createCompressionService({ core: createContextCore(), bookmarkStore: store })
  const tool = createRestoreTool(service)
  const exec = { agent: { id: 'restore-session', session: { id: 'restore-session' } } }
  assert.deepEqual(await tool.execute({ seq: 7 }, exec), {
    ok: true,
    seq: 7,
    role: 'tool',
    bookmark: 'p7.t',
    text: 'full original tool output',
  })
  assert.equal((await tool.execute({ bookmark: 'p7.t' }, exec)).text, 'full original tool output')
  assert.equal((await tool.execute({ seq: 7, bookmark: 'p7.t' }, exec)).ok, true)
  assert.deepEqual(await tool.execute({ seq: 8 }, exec), { ok: false, reason: 'not-found', seq: 8 })
  assert.deepEqual(await tool.execute({ seq: 7 }, {}), { ok: false, reason: 'no-session' })
  assert.deepEqual(await tool.execute({}, exec), { ok: false, reason: 'missing-seq' })
  assert.deepEqual(await tool.execute({ seq: -1 }, exec), { ok: false, reason: 'invalid-seq' })
  assert.deepEqual(await tool.execute({ bookmark: 'nope' }, exec), { ok: false, reason: 'invalid-bookmark' })
  assert.deepEqual(await tool.execute({ seq: 8, bookmark: 'p7.t' }, exec), { ok: false, reason: 'bookmark-seq-mismatch' })
})

test('compression service forwards ports to model-summary', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    ports: { model: { complete: async () => 'SERVICE-MODEL-SUMMARY' } },
  })
  const outcome = await service.compressNow(
    { sessionId: 's', messages: [{ seq: 1, role: 'user', text: 'hello' }] },
    { algorithmId: 'model-summary' },
  )
  assert.equal(outcome.ok, true)
  if (outcome.ok) {
    assert.match(outcome.result.digest, /SERVICE-MODEL-SUMMARY/)
    assert.equal(outcome.result.meta.usedModel, true)
  }
  service.dispose()
})

test('policy: disabled / no usage / below trigger / cooldown / triggered', () => {
  const usage = { promptTokens: 4000, windowTokens: 10000 }
  assert.equal(evaluateCompressionPolicy({ usage, policy: { ...DEFAULT_COMPRESSION_POLICY, enabled: false }, now: 0 }).reason, 'disabled')
  assert.equal(evaluateCompressionPolicy({ usage: null, policy: DEFAULT_COMPRESSION_POLICY, now: 0 }).reason, 'usage-unavailable')
  assert.equal(evaluateCompressionPolicy({ usage: { promptTokens: 1000, windowTokens: 10000 }, policy: DEFAULT_COMPRESSION_POLICY, now: 0 }).reason, 'below-trigger')
  assert.equal(evaluateCompressionPolicy({ usage, policy: DEFAULT_COMPRESSION_POLICY, lastCompressedAt: 1000, now: 2000 }).reason, 'cooldown')
  const hit = evaluateCompressionPolicy({ usage, policy: DEFAULT_COMPRESSION_POLICY, lastCompressedAt: 1000, now: 61_001 })
  assert.equal(hit.compress, true)
  assert.equal(hit.targetTokens, 5000)
  assert.equal(readCompressionPolicy({ triggerRatio: 9, targetRatio: 'x' }).triggerRatio, DEFAULT_COMPRESSION_POLICY.triggerRatio)
})

test('registry validates, rejects duplicate ids, selects preferred or first', () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register(windowDigestAlgorithm)
  assert.equal(registry.get('window-digest')?.id, 'window-digest')
  assert.throws(() => registry.register(windowDigestAlgorithm), /already registered/)
  assert.equal(registry.select('missing')?.id, 'window-digest')
  registry.register({ ...windowDigestAlgorithm, id: 'custom' })
  assert.deepEqual(registry.summaries().map((s) => s.id), ['window-digest', 'custom'])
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

test('service registers built-ins, claims the compression writer, and the plugin row provides the service', () => {
  const core = createContextCore()
  const service = createCompressionService({ core })
  assert.deepEqual(service.listAlgorithms().map((a) => a.id), ['window-digest', 'user-constraint-first', 'failure-first-extractive', 'tool-output-compact', 'observation-masking', 'goal-and-recent-decisions', 'goal-failure-constraint', 'model-summary', 'structured-handoff', 'recoverable-cascade', 'self-governing-context', 'self-governing-context-model', 'hierarchical-summary'])
  const claim = service.claimWriter('s1')
  assert.equal(claim.ok, true)
  const conflict = core.writers.acquire('compression', 'another-plugin', { sessionId: 's1' })
  assert.equal(conflict.ok, false)
  assert.equal(service.releaseWriter('s1'), true)

  const services = new Map()
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
  }
  services.set('contextCore', createContextCore())
  apply(ctx, { policy: { triggerRatio: 0.5 } })
  const provided = services.get('contextCompression')
  assert.ok(provided)
  assert.equal(provided.policy.triggerRatio, 0.5)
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

function fakeSession() {
  const nodes = [0, 1, 2, 3, 4, 5]
  const events = new Map(
    nodes.map((seq) => [
      seq,
      seq % 2 === 0
        ? { type: 'user/message', seq, data: { role: 'user', content: [{ type: 'text', text: `message ${seq} `.repeat(40).trim() }], source: { kind: 'user' } } }
        : { type: 'assistant/message', seq, data: { message: { role: 'assistant', content: [{ type: 'text', text: `reply ${seq} `.repeat(40).trim() }] } } },
    ]),
  )
  const appends = []
  return {
    appends,
    session: {
      id: 's',
      surface: { nodes },
      eventAt: (seq) => events.get(seq),
      append: (type, message, options) => {
        appends.push({ type, message, options })
      },
    },
  }
}

function fakeRcSession() {
  const nodes = [0, 1, 2, 3, 4, 5, 6]
  const text = (label) => `${label} `.repeat(40).trim()
  const events = new Map([
    [0, { type: 'user/message', seq: 0, data: { role: 'user', content: [{ type: 'text', text: text('goal migrate storage') }], source: { kind: 'user' } } }],
    [1, { type: 'assistant/message', seq: 1, data: { message: { role: 'assistant', content: [{ type: 'text', text: text('older assistant decision') }, { type: 'tool-call', id: 'call-old', name: 'search', arguments: {} }] } } }],
    [2, { type: 'tool/result', seq: 2, data: { message: { role: 'tool', content: [{ type: 'text', text: `search results: old-file.ts matched migration notes ${text('old tool')}` }] } } }],
    [3, { type: 'assistant/message', seq: 3, data: { message: { role: 'assistant', content: [{ type: 'text', text: text('recent assistant decision') }, { type: 'tool-call', id: 'call-recent', name: 'test', arguments: {} }] } } }],
    [4, { type: 'tool/result', seq: 4, data: { message: { role: 'tool', content: [{ type: 'text', text: `Error: tests failed in migration.test.ts\n${text('recent tool')}` }] } } }],
    [5, { type: 'user/message', seq: 5, data: { role: 'user', content: [{ type: 'text', text: text('recent user request') }], source: { kind: 'user' } } }],
    [6, { type: 'assistant/message', seq: 6, data: { message: { role: 'assistant', content: [{ type: 'text', text: text('tail reply') }] } } }],
  ])
  const appends = []
  return {
    appends,
    session: {
      id: 'rc',
      surface: { nodes },
      eventAt: (seq) => events.get(seq),
      append: (type, message, options) => {
        appends.push({ type, message, options })
      },
    },
  }
}

test('per-algorithm compression settings apply at runtime', async () => {
  const baseConfig = {
    policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
    minNetSavingTokens: 0,
    minNetSavingRatio: 0,
    keepRecentTurns: 1,
  }
  const digestFor = async (algorithmSettingsById) => {
    const service = createCompressionService({
      core: createContextCore(),
      now: () => 1000,
      config: { ...baseConfig, ...(algorithmSettingsById ? { algorithmSettingsById } : {}) },
    })
    const { session, appends } = fakeSession()
    const outcome = await service.autoCompressSession({
      sessionId: 's1',
      session,
      usage: { promptTokens: 9000, windowTokens: 10000 },
    })
    assert.equal(outcome.ok, true)
    return { digest: appends[0].message.content[0].text, config: service.status().config }
  }

  const defaults = await digestFor(undefined)
  assert.match(defaults.digest, /\[seq 2 · user\]/)
  const overridden = await digestFor({ 'goal-failure-constraint': { recentUserMessages: 0 } })
  assert.doesNotMatch(overridden.digest, /\[seq 2 · user\]/)
  assert.match(overridden.digest, /kept 1 item/)
  assert.deepEqual(overridden.config.algorithmSettingsById['goal-failure-constraint'], { recentUserMessages: 0 })
})

test('auto compression digests the planned range and replaces it in place with cooldown', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session, appends } = fakeSession()
  const first = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
  assert.equal(first.ok, true)
  assert.equal(first.reason, 'compressed')
  assert.equal(first.algorithm, 'goal-failure-constraint')
  assert.deepEqual(first.replacedSeqs, [0, 1, 2, 3])
  assert.equal(appends.length, 1)
  const call = appends[0]
  assert.equal(call.type, 'user/message')
  assert.equal(call.message.source.kind, 'dsh-context-compression')
  assert.equal(call.message.source.form, 'digest')
  assert.match(call.message.id, /^digest-/)
  assert.deepEqual(call.options.surfaceOp, { op: 'replace', startSeq: 0, endSeq: 3 })
  assert.deepEqual(call.options.sourceEventSeqs, [0, 1, 2, 3])
  assert.match(call.message.content[0].text, /goal-failure-constraint/)

  const second = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
  assert.equal(second.ok, false)
  assert.equal(second.reason, 'cooldown')
  assert.equal(appends.length, 1)
  assert.equal(service.recentRuns().length, 2)
})

test('auto compression phase runs through contextCore.applyPreStep', async () => {
  const core = createContextCore({ readUsage: () => ({ promptTokens: 9000, windowTokens: 10000 }) })
  const service = createCompressionService({
    core,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  const { session, appends } = fakeSession()
  try {
    const decision = { kind: 'enter', messages: [] }
    const out = await core.applyPreStep({ agent: { id: 's1', session }, messages: [] }, decision)
    assert.equal(out, decision, 'automatic compression is a side effect and does not rewrite this decision')
    assert.equal(appends.length, 1)
    assert.equal(appends[0].type, 'user/message')
    assert.equal(appends[0].message.source.kind, 'dsh-context-compression')
    assert.equal(appends[0].message.source.form, 'digest')
    assert.deepEqual(appends[0].options.surfaceOp, { op: 'replace', startSeq: 0, endSeq: 3 })
    assert.equal(service.recentRuns()[0].result.reason, 'compressed')
  } finally {
    service.dispose()
  }
})

test('M4a: session compression runs through the core compression strategy and traces the proposal', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1000,
    config: {
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 60_000, targetRatio: 0.5 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  try {
    assert.deepEqual(core.context.listStrategies('compression').map((strategy) => strategy.id), ['compression:digest'])
    const { session, appends } = fakeSession()
    const outcome = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
    assert.equal(outcome.ok, true)
    assert.equal(outcome.reason, 'compressed')
    assert.equal(outcome.algorithm, 'goal-failure-constraint')
    assert.equal(appends.length, 1)
    const traces = core.context.traces({ stage: 'compression' })
    assert.equal(traces.length, 1)
    assert.equal(traces[0].decision, 'commit')
    assert.deepEqual(traces[0].strategyIds, ['compression:digest'])
    assert.ok(traces[0].events.some((event) => event.type === 'commit'))
    const stored = await core.context.search({ idPrefix: 'compression:digest:', kind: 'digest', scope: 's1' })
    assert.equal(stored.length, 1)
    assert.equal(stored[0].source, 'compression')
    assert.match(stored[0].content, /goal-failure-constraint/)
  } finally {
    service.dispose()
  }
})

test('M4a: a failing compression algorithm surfaces its engine reason through the strategy trace', async () => {
  const registry = new CompressionAlgorithmRegistry()
  registry.register({
    ...windowDigestAlgorithm,
    id: 'exploding',
    run: () => {
      throw new Error('boom')
    },
  })
  const core = createContextCore()
  const service = createCompressionService({
    core,
    registry,
    config: {
      algorithmId: 'exploding',
      policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 0, targetRatio: 0.5 },
      minNetSavingTokens: 0,
      minNetSavingRatio: 0,
      keepRecentTurns: 1,
    },
  })
  try {
    const { session, appends } = fakeSession()
    const outcome = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
    assert.equal(outcome.ok, false)
    assert.equal(outcome.reason, 'algorithm-failed')
    assert.equal(appends.length, 0)
    const traces = core.context.traces({ stage: 'compression' })
    assert.equal(traces.length, 1)
    assert.ok(traces[0].events.some((event) => event.type === 'strategy-error' && /compression-failed:algorithm-failed/.test(event.message ?? '')))
  } finally {
    service.dispose()
  }
})

test('M4e: a compression attempt is refused while another lease of the same owner is active', async () => {
  const core = createContextCore()
  const service = createCompressionService({ core })
  try {
    const lease = core.writers.beginLease('compression', COMPRESSION_OWNER, { sessionId: 's1' })
    assert.equal(lease.ok, true)
    const { session } = fakeSession()
    const outcome = await service.autoCompressSession({ sessionId: 's1', session, usage: { promptTokens: 9000, windowTokens: 10000 } })
    assert.equal(outcome.ok, false)
    assert.equal(outcome.reason, 'writer-busy')
    if (lease.ok) lease.lease.end()
  } finally {
    service.dispose()
  }
})

test('manual compression tool reads tokenMeter usage and ignores the disabled policy', async () => {
  const core = createContextCore()
  const service = createCompressionService({
    core,
    now: () => 1,
    config: { policy: { enabled: false }, minNetSavingTokens: 0, minNetSavingRatio: 0, keepRecentTurns: 1 },
  })
  const { session, appends } = fakeSession()
  const withMeter = {
    get: (name) => (name === 'tokenMeter' ? { contextPressure: () => ({ pressureTokens: 9000, contextWindow: 10000 }) } : undefined),
  }
  const result = await createCompressNowTool(service, withMeter).execute({}, { agent: { id: 's9', session } })
  assert.equal(result.ok, true)
  assert.equal(result.reason, 'compressed')
  assert.equal(appends.length, 1)

  const withoutMeter = createCompressNowTool(service, { get: () => undefined })
  const noUsage = await withoutMeter.execute({}, { agent: { id: 's9', session } })
  assert.equal(noUsage.ok, false)
  assert.equal(noUsage.reason, 'usage-unavailable')
})

test('surface planning never cuts between a tool call and its result', () => {
  const events = new Map([
    [0, { type: 'user/message', seq: 0, data: { role: 'user', content: [{ type: 'text', text: 'u0' }], source: { kind: 'user' } } }],
    [1, { type: 'assistant/message', seq: 1, data: { message: { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read' }, { type: 'text', text: 'calling' }] } } }],
    [2, { type: 'tool/result', seq: 2, data: { message: { role: 'tool', content: [{ type: 'text', text: 'result' }] } } }],
    [3, { type: 'user/message', seq: 3, data: { role: 'user', content: [{ type: 'text', text: 'u3' }], source: { kind: 'user' } } }],
    [4, { type: 'assistant/message', seq: 4, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'a4' }] } } }],
  ])
  const session = { surface: { nodes: [0, 1, 2, 3, 4] }, eventAt: (seq) => events.get(seq) }
  const plan = planSurfaceReplacement(session, { keepRecentTurns: 1 })
  assert.equal(plan.ok, true)
  if (plan.ok) assert.deepEqual(plan.shadowedSeqs, [0, 1, 2])
})

test('compress tool waits for a tools service that activates after the row', () => {
  const core = createContextCore()
  const services = new Map([['contextCore', core]])
  const deferred = []
  const tools = []
  const ctx = {
    get: (name) => services.get(name),
    provide: (name, value) => services.set(name, value),
    inject: (_deps, callback) => {
      deferred.push(callback)
    },
  }
  apply(ctx, {})
  services.set('tools', { register: (tool) => { tools.push(tool) } })
  for (const callback of deferred) callback({ get: (name) => services.get(name), provide: (name, value) => services.set(name, value) })
  assert.deepEqual(tools.map((tool) => tool.name), ['context_compress_now', 'context_restore'])
})

test('compression service dispose releases its phase so a replacement row can register', () => {
  const core = createContextCore()
  const first = createCompressionService({ core })
  first.dispose()
  const second = createCompressionService({ core })
  assert.deepEqual(core.listPhases().map((phase) => phase.id), ['compression:auto', 'compression:hierarchy'])
  second.dispose()
  assert.deepEqual(core.listPhases(), [])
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

test('legacy state and bookmarks are readable without shared Store data and keep session scope', async () => {
  const dir = mkdtempSync(join(fileURLToPath(new URL('../../../tmp/', import.meta.url)), 'b1-legacy-compression-'))
  try {
    const stateFile = join(dir, 'state.json')
    const bookmarkFile = join(dir, 'bookmarks.json')
    const tree = [{ id: 'old-tree', level: 2, text: 'legacy hierarchy', covers: { startSeq: 1, endSeq: 7 }, children: [] }]
    writeFileSync(stateFile, JSON.stringify({ version: 1, sessions: { legacy: { [HIERARCHY_TREE_STATE_KEY]: tree } } }))
    writeFileSync(bookmarkFile, JSON.stringify({ version: 1, sessions: { legacy: { 7: { seq: 7, role: 'tool', text: 'legacy full original', bookmark: 'p7.t', capturedAt: 1 } } } }))
    const core = createContextCore()
    const service = createCompressionService({ core, stateStore: new FileCompressionStateStore(stateFile), bookmarkStore: new FileCompressionBookmarkStore(bookmarkFile), registerPhase: false, config: { algorithmId: 'hierarchical-summary', policy: { enabled: false } } })
    try {
      assert.deepEqual(new FileCompressionStateStore(stateFile).load('legacy', HIERARCHY_TREE_STATE_KEY), tree)
      assert.equal(service.hierarchyInjections('legacy').length, 1)
      assert.match(service.hierarchyInjections('legacy')[0].text, /legacy hierarchy/)
      assert.equal((await service.restoreOriginal('legacy', 7)).text, 'legacy full original')
      assert.equal(await core.context.retrieve(compressionBookmarkContextId('legacy', 7)), undefined)
      assert.equal(await service.restoreOriginal('other-session', 7), null)
      assert.equal(await service.restoreOriginal('legacy', 999), null)
      assert.deepEqual(await createRestoreTool(service).execute({ seq: 7 }, { agent: { id: 'other-session', session: {} } }), { ok: false, reason: 'not-found', seq: 7 })
      assert.deepEqual(service.hierarchyInjections('other-session'), [])
    } finally { service.dispose() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('apply and planning exceptions release attempt leases and preserve pre-existing ownership', async () => {
  for (const failure of ['apply', 'plan']) {
    const core = createContextCore()
    const service = createCompressionService({ core, config: { policy: { enabled: true, triggerRatio: 0.1, cooldownMs: 0, targetRatio: 0.5 }, minNetSavingTokens: 0, minNetSavingRatio: 0, keepRecentTurns: 1 } })
    try {
      assert.equal(core.writers.acquire('compression', COMPRESSION_OWNER, { sessionId: 'failure' }).ok, true)
      const { session } = fakeSession()
      if (failure === 'apply') session.append = () => { throw new Error('append failed') }
      else Object.defineProperty(session, 'surface', { get() { throw new Error('snapshot failed') } })
      const input = { sessionId: 'failure', session, usage: { promptTokens: 9000, windowTokens: 10000 } }
      {
        const outcome = await service.autoCompressSession(input)
        assert.equal(outcome.ok, false)
        assert.equal(outcome.reason, failure === 'apply' ? 'apply-failed' : 'plan:surface-read-failed')
      }
      assert.equal(core.writers.leasesSnapshot().length, 0)
      assert.equal(core.writers.hasOwner('compression', COMPRESSION_OWNER), true)
      const retry = await service.autoCompressSession({ ...input, session: fakeSession().session })
      assert.equal(retry.ok, true)
      assert.equal(core.writers.leasesSnapshot().length, 0)
      assert.equal(core.writers.hasOwner('compression', COMPRESSION_OWNER), true)
    } finally { service.dispose() }
  }
})
