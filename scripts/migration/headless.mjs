// Real DSH headless acceptance. The only model is a deterministic local mock.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import {
  ROOT, openRun, preflight, createMock, renderOverlay, runCLI, cleanup,
  writeEvidence, evidence, readSandbox, runPath, runCommand,
} from './runtime.mjs'
import { messageText, toolResponse } from './mock-model.mjs'

const arg = name => {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}
const rel = (run, file) => path.relative(run.directory, file).split(path.sep).join('/')

function loadCases(run) {
  const file = runPath(run, 'run.json')
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  return { schemaVersion: 1, cases: [] }
}

function emitCase(ctx, spec) {
  const { run, summary } = ctx
  const resultFile = `cases/${spec.caseId}.json`
  const result = {
    caseId: spec.caseId, command: spec.command, expected: spec.expected, actual: spec.actual,
    status: spec.status, operations: spec.operations, modelMode: 'mock',
  }
  writeEvidence(run, resultFile, result)
  const evidenceFiles = [...new Set([...spec.evidence, resultFile])]
  const record = {
    runId: run.runId, codeRevision: summary.codeRevision, hostVersion: summary.hostVersion,
    configFingerprint: summary.configFingerprint, modelMode: 'mock',
    caseId: spec.caseId, kind: spec.kind, scope: spec.scope, status: spec.status,
    executed: true, command: spec.command, expected: spec.expected, actual: spec.actual,
    operations: spec.operations, evidence: evidenceFiles.map(file => evidence(run, file)),
  }
  const check = runPath(run, 'run.json')
  const output = fs.existsSync(check) ? loadCases(run) : {
    schemaVersion: 1, runId: run.runId, codeRevision: summary.codeRevision,
    hostVersion: summary.hostVersion, configFingerprint: summary.configFingerprint, modelMode: 'mock', cases: [],
  }
  output.cases = output.cases.filter(entry => entry.caseId !== spec.caseId)
  output.cases.push(record)
  fs.writeFileSync(check, `${JSON.stringify(output, null, 2)}\n`)
  return record
}

function markGroupFailed(ctx, ids, kind, command, expected, error, evidenceFiles, operations) {
  for (const id of ids) {
    emitCase(ctx, {
      caseId: id, kind, scope: id.includes('memory') ? 'project' : 'session',
      status: '失败', command, expected, actual: { error: String(error?.stack ?? error) },
      operations: operations.length ? operations : [{ name: 'headless-scenario', executed: true, status: 'failed' }],
      evidence: evidenceFiles.filter(Boolean),
    })
  }
}

function parseEvents(text) {
  const events = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('{')) continue
    try { events.push(JSON.parse(line)) } catch { /* diagnostics stay in raw log */ }
  }
  return events
}

async function runHeadless(ctx, { label, patch, args, timeoutMs = 120000, dshHome }) {
  const unique = `${label}-${randomUUID().slice(0, 8)}`
  const result = await runCLI(ctx, args, {
    profile: 'sb-headless', patch, label: unique, timeoutMs, allowNonzero: true,
    ...(dshHome ? { dshHome } : {}),
  })
  const stdout = fs.readFileSync(result.stdout, 'utf8')
  const stderr = fs.readFileSync(result.stderr, 'utf8')
  const events = parseEvents(stdout)
  const session = events.find(event => event.type === 'session')
  return {
    label: unique, exitCode: result.code, stdoutFile: result.stdout, stderrFile: result.stderr,
    stdout, stderr, events, sessionId: session?.sessionId,
    toolCalls: events.filter(event => event.type === 'tool_call'),
    toolResults: events.filter(event => event.type === 'tool_result'),
  }
}

const toolYaml = `
- id: dsh-context-memory
  name: "@morning-start/dsh-context-memory"
  config:
    recall:
      enabled: false
    extractOnTurnEnd: false
- id: dsh-context-compression
  name: "@morning-start/dsh-context-compression"
  config:
    policy:
      enabled: false
`

function appendOverlay(run, file, yaml) {
  fs.appendFileSync(file, yaml)
  return rel(run, file)
}

function toolPayload(text) {
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && typeof parsed.item?.content === 'string') return parsed.item.content
  } catch { /* pointer or plain text */ }
  return text
}

async function toolScenario(ctx) {
  const { run, sandbox } = ctx
  const runId = run.runId
  const marker = `MIGRATION_TOOL_TAIL_${runId}`
  const common = `MIGRATION_COMMON_SCOPE_QUERY_${runId}`
  const forbiddenMarker = `MIGRATION_FORBIDDEN_${runId}`
  const forbiddenId = `migration:forbidden:${runId}`
  const probeFile = runPath(run, 'tool-probe.txt')
  fs.writeFileSync(probeFile, `TOOL_PREFIX ${common} ${'x'.repeat(700)} ${marker}\n`)
  const storeRoot = path.join(sandbox.home, 'context-engineering', 'context-store')
  fs.mkdirSync(storeRoot, { recursive: true })
  const forbiddenFile = path.join(storeRoot, `${createHash('sha256').update(forbiddenId).digest('hex')}.json`)
  const forbiddenItem = {
    id: forbiddenId, source: 'tool', kind: 'tool-output',
    content: `${forbiddenMarker} ${common}`, tokens: 20, priority: 0,
    scope: 'migration-forbidden-session', recoverable: true,
  }
  fs.writeFileSync(forbiddenFile, `${JSON.stringify(forbiddenItem, null, 2)}\n`)
  const mock = await createMock(run, {
    log: `logs/tool-${randomUUID().slice(0, 8)}.ndjson`,
    scenario: 'migration-tool',
    maxRequests: 16,
    decide: (request) => {
      const tools = (request.tools ?? []).map(tool => tool.function?.name ?? tool.name)
      const messages = Array.isArray(request.messages) ? request.messages : []
      const lastUser = messages.filter(message => message.role === 'user').map(messageText).join('\n')
      const toolTexts = messages.filter(message => message.role === 'tool').map(messageText)
      const pointer = toolTexts.find(text => text.includes('[context-store]') && text.includes('context_retrieve'))
      const retrieveDone = toolTexts.some(text => !text.includes('[context-store]') && toolPayload(text).includes(marker))
      const searchPointer = toolTexts.find(text => text.includes('[context-store] context_search output'))
      const searchDone = toolTexts.some(text => !text.includes('[context-store]') && toolPayload(text).includes('"items"'))
      const forbiddenDone = toolTexts.some(text => /"reason"\s*:\s*"forbidden"/.test(text))
      if (!lastUser.includes('TOOL_CHAIN_PROBE')) return { content: 'MIGRATION_AUX_OK' }
      if (!pointer) {
        return tools.includes('read')
          ? toolResponse('read', { file_path: probeFile })
          : { content: 'MIGRATION_TOOL_MISSING_READ_TOOL' }
      }
      const saved = /saved as ([^\s]+)/.exec(pointer)?.[1]
      if (!saved) return { content: 'MIGRATION_TOOL_MISSING_POINTER_ID' }
      if (!retrieveDone) {
        return tools.includes('context_retrieve')
          ? toolResponse('context_retrieve', { id: saved })
          : { content: 'MIGRATION_TOOL_MISSING_RETRIEVE_TOOL' }
      }
      if (!searchPointer) {
        return tools.includes('context_search')
          ? toolResponse('context_search', { query: common, limit: 10 })
          : { content: 'MIGRATION_TOOL_MISSING_SEARCH_TOOL' }
      }
      if (!searchDone) {
        const searchSaved = /saved as ([^\s]+)/.exec(searchPointer)?.[1]
        return searchSaved
          ? toolResponse('context_retrieve', { id: searchSaved })
          : { content: 'MIGRATION_TOOL_MISSING_SEARCH_POINTER_ID' }
      }
      if (!forbiddenDone) {
        return toolResponse('context_retrieve', { id: forbiddenId })
      }
      return { content: 'MIGRATION_TOOL_CHAIN_COMPLETE', usage: { prompt_tokens: 2000, completion_tokens: 40 } }
    },
  })
  const overlay = renderOverlay(run, { baseURL: mock.baseURL, contextWindow: 20000, relative: 'overlays/tool.patch.yml' })
  appendOverlay(run, overlay, toolYaml)
  const command = 'dsh --profile sb-headless --json tool chain probe'
  const expected = '真实 read 指针进入后续请求；context_retrieve 返回尾部原文；context_search 只返回当前 scope；跨 scope retrieve 为 forbidden'
  let result
  let evidenceFiles = []
  try {
    result = await runHeadless(ctx, {
      label: 'tool-chain', patch: overlay, timeoutMs: 90000,
      args: ['--json', 'TOOL_CHAIN_PROBE read the migration probe and follow the context tools'],
    })
    evidenceFiles = [rel(run, mock.logFile), rel(run, result.stdoutFile), rel(run, result.stderrFile), rel(run, probeFile)]
    assert.equal(result.exitCode, 0, `headless tool exit ${result.exitCode}`)
    assert.equal(result.events.at(-1)?.type, 'final')
    assert.ok(result.sessionId)
    assert.deepEqual(mock.requests[0]?.tools?.filter(name => ['read', 'context_retrieve', 'context_search'].includes(name)).sort(), ['context_retrieve', 'context_search', 'read'])
    const pointerRequests = mock.requests.filter(entry => entry.messages.some(message => message.role === 'tool' && message.text.includes('[context-store]') && message.text.includes('context_retrieve')))
    assert.ok(pointerRequests.length > 0, 'pointer never reached a later model request')
    const pointerMessage = pointerRequests[0].messages.find(message => message.role === 'tool' && message.text.includes('[context-store]'))
    assert.ok(pointerMessage)
    assert.equal(pointerMessage.text.includes(marker), false, 'tail marker leaked into preview')
    const saved = /saved as ([^\s]+)/.exec(pointerMessage.text)?.[1]
    assert.ok(saved)
    const callNames = new Map(result.toolCalls.map(call => [call.callId, call.tool]))
    const resultsWithTool = result.toolResults.map(entry => ({ ...entry, tool: callNames.get(entry.callId) }))
    const retrieve = resultsWithTool.find(entry => entry.tool === 'context_retrieve' && String(entry.result).includes(marker))
    assert.ok(retrieve, 'original tail marker was not returned by context_retrieve')
    assert.equal(String(retrieve.result).includes(saved), true, 'retrieve did not return the saved item')
    const search = resultsWithTool.find(entry => entry.tool === 'context_retrieve' && toolPayload(String(entry.result)).includes('"items"'))
    assert.ok(search, 'full context_search result was not retrieved')
    const searchText = toolPayload(String(search.result))
    assert.equal(searchText.includes(saved), true, 'allowed item missing from search')
    assert.equal(searchText.includes(forbiddenId), false, 'cross-scope item appeared in search')
    assert.equal(searchText.includes(forbiddenMarker), false, 'cross-scope marker leaked in search')
    const forbidden = resultsWithTool.find(entry => entry.tool === 'context_retrieve' && String(entry.result).includes('forbidden'))
    assert.ok(forbidden, 'cross-scope retrieve was not rejected')
    const forbiddenText = String(forbidden.result)
    assert.equal(forbiddenText.includes(forbiddenMarker), false, 'cross-scope marker leaked in retrieve')
    const storedFile = path.join(storeRoot, `${createHash('sha256').update(saved).digest('hex')}.json`)
    const stored = JSON.parse(fs.readFileSync(storedFile, 'utf8'))
    assert.equal(stored.scope, result.sessionId)
    assert.equal(stored.content.includes(marker), true)
    const operations = result.toolCalls.map(call => ({ name: call.tool, executed: true, callId: call.callId }))
    const evidencePaths = evidenceFiles
    for (const [caseId, operationName] of [['tool-pointer', 'tool_call:read'], ['tool-retrieve', 'tool_call:context_retrieve'], ['tool-search-scope', 'tool_call:context_search']]) {
      emitCase(ctx, {
        caseId, kind: 'host', scope: 'session', status: '通过', command,
        expected, actual: {
          sessionId: result.sessionId, toolCalls: result.toolCalls.map(call => call.tool),
          pointerPreviewLength: pointerMessage.text.length, tailMarkerInPreview: false,
          retrieveReturnedTailMarker: true, searchReturnedStoredId: true,
          searchExcludedForbidden: true, retrieveForbidden: true,
        },
        operations: [{ name: operationName, executed: true, sessionId: result.sessionId }, ...operations],
        evidence: evidencePaths,
      })
    }
  } catch (error) {
    if (result) evidenceFiles.push(rel(run, result.stdoutFile), rel(run, result.stderrFile))
    if (mock.logFile && fs.existsSync(mock.logFile)) evidenceFiles.push(rel(run, mock.logFile))
    evidenceFiles = [...new Set(evidenceFiles.filter(Boolean))]
    markGroupFailed(ctx, ['tool-pointer', 'tool-retrieve', 'tool-search-scope'], 'host', command, expected, error, evidenceFiles, [])
    throw error
  } finally {
    await mock.close()
  }
}

function copySandboxHome(ctx, label) {
  const source = ctx.sandbox.home
  const destination = runPath(ctx.run, `copies/${label}/home`)
  if (fs.existsSync(destination)) throw new Error(`copy fixture already exists: ${destination}`)
  fs.mkdirSync(destination, { recursive: true })
  for (const name of ['.anonymous-user-id', '.credentials.yaml', 'settings.yaml.imported', 'profiles', 'storages', 'sessions', 'context-engineering']) {
    const from = path.join(source, name)
    if (!fs.existsSync(from)) continue
    fs.cpSync(from, path.join(destination, name), { recursive: true, dereference: false, force: false })
  }
  return destination
}

function memoryYaml(ctx, storagePath, scopeId, extra = '') {
  return `
- id: dsh-context-memory
  name: "@morning-start/dsh-context-memory"
  config:
    storagePath: ${JSON.stringify(storagePath)}
    scopeKey: ${JSON.stringify(scopeId)}
    extractorId: user-constraint-extractive
    recallerId: tiered-verified-recall
    extractOnTurnEnd: true
    recall:
      enabled: true
      budgetTokens: 1600
    recallerSettingsById:
      tiered-verified-recall:
        verifyEnabled: true
        verifyLimit: 3
        verifyMaxChars: 800
${extra}
- id: dsh-context-compression
  name: "@morning-start/dsh-context-compression"
  config:
    policy:
      enabled: false
`
}

async function memoryScenario(ctx) {
  const { run, sandbox } = ctx
  const runId = run.runId
  const scopeId = `project:migration-closure-${runId}`
  const marker = `MIGRATION_MEMORY_SOURCE_${runId}`
  const claimsPath = runPath(run, `memory/claims-${randomUUID().slice(0, 8)}.json`)
  fs.mkdirSync(path.dirname(claimsPath), { recursive: true })
  const commandSource = 'dsh --profile sb-headless --json memory source probe'
  const commandRecall = 'dsh --profile sb-headless --json memory cross-session recall probe'
  const commandMissing = 'dsh --profile sb-headless --with-copied-home --json memory missing evidence probe'
  const expected = '会话 A 真实提取并保存 support，新的进程会话 B 从共享 Store 取回原文证据；移除副本证据后显示需要核对原文'
  const evidenceFiles = []
  let sourceId
  let seq
  const mockA = await createMock(run, {
    log: `logs/memory-source-${randomUUID().slice(0, 8)}.ndjson`,
    usage: { prompt_tokens: 1200, completion_tokens: 20 }, maxRequests: 8,
    decide: request => {
      const lastUser = (request.messages ?? []).filter(message => message.role === 'user').map(messageText).join('\n')
      return { content: lastUser.includes('MEMORY_SOURCE_PROBE') ? 'MIGRATION_MEMORY_SOURCE_ACCEPTED' : 'MIGRATION_AUX_OK' }
    },
  })
  const overlayA = renderOverlay(run, { baseURL: mockA.baseURL, contextWindow: 20000, relative: 'overlays/memory-a.patch.yml' })
  appendOverlay(run, overlayA, memoryYaml(ctx, claimsPath, scopeId))
  try {
    const a = await runHeadless(ctx, {
      label: 'memory-source', patch: overlayA, timeoutMs: 90000,
      args: ['--json', `MEMORY_SOURCE_PROBE 务必在发布前执行迁移验收并保留原始证据 ${marker}`],
    })
    evidenceFiles.push(rel(run, mockA.logFile), rel(run, a.stdoutFile), rel(run, a.stderrFile))
    assert.equal(a.exitCode, 0, `memory source headless exit ${a.exitCode}`)
    sourceId = a.sessionId
    assert.ok(sourceId)
    const storedClaims = JSON.parse(fs.readFileSync(claimsPath, 'utf8'))
    const claim = storedClaims.claims.find(entry => entry.text.includes(marker))
    assert.ok(claim, 'automatic turn-stopping extraction did not persist a claim with the marker')
    assert.equal(claim.scopeKey, scopeId)
    assert.equal(claim.support?.[0]?.episode, sourceId)
    seq = claim.support?.[0]?.seq
    assert.ok(Number.isInteger(seq))
    assert.equal(claim.support[0].quote.includes(marker), true)
    const evidenceId = `memory:evidence:${sourceId}:${seq}`
    const evidenceFile = path.join(sandbox.home, 'context-engineering', 'context-store', `${createHash('sha256').update(evidenceId).digest('hex')}.json`)
    assert.ok(fs.existsSync(evidenceFile), 'extraction did not mirror raw evidence to the shared Store')
    const rawEvidence = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'))
    assert.equal(rawEvidence.id, evidenceId)
    assert.equal(rawEvidence.content.includes(marker), true)
    const copiedEvidence = runPath(run, 'memory/raw-evidence.json')
    fs.copyFileSync(evidenceFile, copiedEvidence)
    evidenceFiles.push(rel(run, claimsPath), rel(run, copiedEvidence))
  } catch (error) {
    if (mockA.logFile && fs.existsSync(mockA.logFile)) evidenceFiles.push(rel(run, mockA.logFile))
    await mockA.close()
    markGroupFailed(ctx, ['memory-extract-recall', 'memory-store-fallback', 'memory-missing'], 'host', commandSource, expected, error,
      [...new Set(evidenceFiles.filter(file => fs.existsSync(runPath(run, file))))], [])
    throw error
  }
  await mockA.close()

  const mockB = await createMock(run, {
    log: `logs/memory-recall-${randomUUID().slice(0, 8)}.ndjson`,
    usage: { prompt_tokens: 1200, completion_tokens: 20 }, maxRequests: 8,
    decide: request => {
      const lastUser = (request.messages ?? []).filter(message => message.role === 'user').map(messageText).join('\n')
      return { content: lastUser.includes('MEMORY_RECALL_PROBE') ? 'MIGRATION_MEMORY_RECALL_ACCEPTED' : 'MIGRATION_AUX_OK' }
    },
  })
  const overlayB = renderOverlay(run, { baseURL: mockB.baseURL, contextWindow: 20000, relative: 'overlays/memory-b.patch.yml' })
  appendOverlay(run, overlayB, memoryYaml(ctx, claimsPath, scopeId))
  try {
    const b = await runHeadless(ctx, {
      label: 'memory-recall', patch: overlayB, timeoutMs: 90000,
      args: ['--json', `MEMORY_RECALL_PROBE 请核对 src/app.ts 的迁移验收 ${marker}`],
    })
    evidenceFiles.push(rel(run, mockB.logFile), rel(run, b.stdoutFile), rel(run, b.stderrFile))
    assert.equal(b.exitCode, 0, `memory recall headless exit ${b.exitCode}`)
    assert.ok(b.sessionId)
    assert.notEqual(b.sessionId, sourceId)
    const injected = mockB.requests.flatMap(entry => entry.messages).find(message => message.text.includes('[context-memory · recall'))
    assert.ok(injected, 'cross-session memory recall was not injected into the model request')
    assert.equal(injected.text.includes(`scope=${scopeId}`), true)
    assert.equal(injected.text.includes(marker), true, 'recalled claim marker missing')
    assert.equal(injected.text.includes(`原文证据 seq=${seq}`), true, 'Store-backed original evidence missing')
    assert.equal(injected.text.includes('需要核对原文'), false, 'available Store evidence was falsely marked missing')
    const operations = [
      { name: 'headless:memory_source', executed: true, sessionId: sourceId },
      { name: 'headless:memory_recall', executed: true, sessionId: b.sessionId },
      { name: 'context-store:evidence', executed: true, id: `memory:evidence:${sourceId}:${seq}` },
    ]
    const uniqueEvidence = [...new Set(evidenceFiles.filter(file => fs.existsSync(runPath(run, file))))]
    emitCase(ctx, {
      caseId: 'memory-extract-recall', kind: 'host', scope: 'project', status: '通过',
      command: `${commandSource} && ${commandRecall}`, expected,
      actual: { sourceSessionId: sourceId, recallSessionId: b.sessionId, scopeId, supportSeq: seq, recalledFromSharedStore: true },
      operations, evidence: uniqueEvidence,
    })
    emitCase(ctx, {
      caseId: 'memory-store-fallback', kind: 'host', scope: 'project', status: '通过',
      command: commandRecall, expected,
      actual: { sourceProcessExited: true, recallSessionId: b.sessionId, rawEvidenceId: `memory:evidence:${sourceId}:${seq}`, evidenceInjected: true },
      operations, evidence: uniqueEvidence,
    })
  } catch (error) {
    if (mockB.logFile && fs.existsSync(mockB.logFile)) evidenceFiles.push(rel(run, mockB.logFile))
    await mockB.close()
    markGroupFailed(ctx, ['memory-extract-recall', 'memory-store-fallback'], 'host', commandRecall, expected, error,
      [...new Set(evidenceFiles.filter(file => fs.existsSync(runPath(run, file))))], [])
    throw error
  }
  await mockB.close()

  const copyHome = copySandboxHome(ctx, `memory-missing-${randomUUID().slice(0, 6)}`)
  const copyStore = path.join(copyHome, 'context-engineering', 'context-store')
  for (const name of fs.readdirSync(copyStore)) {
    const file = path.join(copyStore, name)
    if (!name.endsWith('.json') || !fs.statSync(file).isFile()) continue
    try {
      const item = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (item.id?.startsWith(`memory:evidence:${sourceId}:`)) fs.rmSync(file)
    } catch { /* copy-only irrelevant file */ }
  }
  const missingClaims = runPath(run, 'memory/claims-missing.json')
  fs.copyFileSync(claimsPath, missingClaims)
  const mockC = await createMock(run, {
    log: `logs/memory-missing-${randomUUID().slice(0, 8)}.ndjson`,
    usage: { prompt_tokens: 1200, completion_tokens: 20 }, maxRequests: 8,
    decide: request => {
      const lastUser = (request.messages ?? []).filter(message => message.role === 'user').map(messageText).join('\n')
      return { content: lastUser.includes('MEMORY_MISSING_PROBE') ? 'MIGRATION_MEMORY_MISSING_OBSERVED' : 'MIGRATION_AUX_OK' }
    },
  })
  const overlayC = renderOverlay(run, { baseURL: mockC.baseURL, contextWindow: 20000, relative: 'overlays/memory-missing.patch.yml' })
  appendOverlay(run, overlayC, memoryYaml(ctx, missingClaims, scopeId))
  try {
    const c = await runHeadless(ctx, {
      label: 'memory-missing', patch: overlayC, timeoutMs: 90000, dshHome: copyHome,
      args: ['--json', `MEMORY_MISSING_PROBE 请核对 src/app.ts 的迁移验收 ${marker}`],
    })
    const caseEvidence = [...new Set([...evidenceFiles.filter(file => fs.existsSync(runPath(run, file))),
      rel(run, mockC.logFile), rel(run, c.stdoutFile), rel(run, c.stderrFile), rel(run, missingClaims)])]
    assert.equal(c.exitCode, 0, `memory missing-evidence headless exit ${c.exitCode}`)
    const injected = mockC.requests.flatMap(entry => entry.messages).find(message => message.text.includes('[context-memory · recall'))
    assert.ok(injected, 'copied-home recall was not injected')
    assert.equal(injected.text.includes(marker), true)
    assert.equal(injected.text.includes('需要核对原文'), true, 'missing evidence did not produce an explicit verification marker')
    assert.equal(injected.text.includes('原文证据 seq='), false, 'missing evidence was presented as raw evidence')
    emitCase(ctx, {
      caseId: 'memory-missing', kind: 'host', scope: 'project', status: '通过',
      command: commandMissing, expected,
      actual: { copiedHome: rel(run, copyHome), sourceEvidenceRemovedFromCopyOnly: true, recallSessionId: c.sessionId, needsVerification: true, rawEvidenceInjected: false },
      operations: [
        { name: 'copy:isolated-home-and-remove-copy-evidence', executed: true },
        { name: 'headless:memory_missing_evidence', executed: true, sessionId: c.sessionId },
      ],
      evidence: caseEvidence,
    })
  } catch (error) {
    const failedEvidence = [...new Set([...evidenceFiles.filter(file => fs.existsSync(runPath(run, file))),
      ...(mockC.logFile && fs.existsSync(mockC.logFile) ? [rel(run, mockC.logFile)] : []),
      rel(run, missingClaims)])]
    await mockC.close()
    markGroupFailed(ctx, ['memory-missing'], 'host', commandMissing, expected, error, failedEvidence, [])
    throw error
  }
  await mockC.close()
}

function compressionYaml(enabled) {
  return `
- id: dsh-context-memory
  name: "@morning-start/dsh-context-memory"
  config:
    persist: false
    recall:
      enabled: false
    extractOnTurnEnd: false
- id: dsh-context-compression
  name: "@morning-start/dsh-context-compression"
  config:
    policy:
      enabled: ${enabled ? 'true' : 'false'}
      triggerRatio: 0.1
      targetRatio: 0.5
      cooldownMs: 0
    keepRecentTurns: 0
    tailProtectMessages: 1
    minNetSavingTokens: 0
    minNetSavingRatio: 0
    debug: true
    algorithmId: recoverable-cascade
    algorithmSettingsById:
      recoverable-cascade:
        recentDecisions: 0
        keepRecentToolEvents: 0
        recentUserMessages: 1
        maxBookmarks: 10
        budgetTokens: 2000
`
}

function latestProbe(request) {
  const users = (request.messages ?? []).filter(message => message.role === 'user').map(messageText).filter(text => text.includes('_PROBE'))
  return users.at(-1) ?? ''
}

function compressionToolResult(request, marker) {
  const messages = Array.isArray(request.messages) ? request.messages : []
  const toolNames = new Map()
  for (const message of messages) {
    for (const call of message.tool_calls ?? []) toolNames.set(call.id, call.function?.name)
  }
  return messages
    .filter(message => message.role === 'tool' && toolNames.get(message.tool_call_id) === 'context_restore')
    .map(messageText)
    .find(text => text.includes(marker) || /"reason"\s*:\s*"not-found"/.test(text))
}

async function compressionScenario(ctx) {
  const { run } = ctx
  const runId = run.runId
  const seedMarker = `COMPRESSION_SEED_MARKER_${runId}`
  const replyMarker = `COMPRESSION_REPLY_MARKER_${runId}`
  const longReply = `${replyMarker} ` + 'compressible detail '.repeat(260)
  const command = 'dsh --profile sb-headless --json (seed, restore, resume) compression chain probe'
  const expected = '受控 usage 触发真实压缩；后续请求含 digest/bookmark；context_restore 返回原文标记；session-id 续跑读取压缩上下文；副本分别验证 Store fallback 与双缺失 not-found'
  let sessionId
  let bookmarkSeq
  let evidenceFiles = []
  let digestRequestText = ''
  let mock
  try {
    mock = await createMock(run, {
      log: `logs/compression-main-${randomUUID().slice(0, 8)}.ndjson`,
      usage: { prompt_tokens: 9000, completion_tokens: 50 }, maxRequests: 40,
      decide: request => {
        const probe = latestProbe(request)
        if (probe.includes('COMPRESSION_SEED_PROBE')) {
          return { content: longReply, usage: { prompt_tokens: 9000, completion_tokens: 50 } }
        }
        if (probe.includes('COMPRESSION_RESTORE_PROBE')) {
          const restored = compressionToolResult(request, replyMarker) || compressionToolResult(request, seedMarker)
          if (restored && /"ok"\s*:\s*true/.test(restored)) return { content: 'COMPRESSION_RESTORE_COMPLETE' }
          const texts = (request.messages ?? []).map(messageText)
          const digest = texts.find(text => text.includes('[bookmarks]') && text.includes('p'))
          const match = digest && /p(\d+)\.[a-z]=(\d+)/i.exec(digest)
          if (!match) return { content: 'COMPRESSION_DIGEST_NOT_READY' }
          bookmarkSeq = Number(match[2])
          return toolResponse('context_restore', { seq: bookmarkSeq })
        }
        if (probe.includes('COMPRESSION_RESUME_PROBE')) return { content: 'COMPRESSION_RESUME_OBSERVED' }
        return { content: 'MIGRATION_AUX_OK' }
      },
    })
    const enabledOverlay = renderOverlay(run, { baseURL: mock.baseURL, contextWindow: 10000, relative: 'overlays/compression-enabled.patch.yml' })
    appendOverlay(run, enabledOverlay, compressionYaml(true))
    const disabledOverlay = renderOverlay(run, { baseURL: mock.baseURL, contextWindow: 10000, relative: 'overlays/compression-disabled.patch.yml' })
    appendOverlay(run, disabledOverlay, compressionYaml(false))

    const seed = await runHeadless(ctx, {
      label: 'compression-seed', patch: enabledOverlay, timeoutMs: 90000,
      args: ['--json', `COMPRESSION_SEED_PROBE keep this original ${seedMarker}`],
    })
    sessionId = seed.sessionId
    evidenceFiles = [rel(run, mock.logFile), rel(run, seed.stdoutFile), rel(run, seed.stderrFile)]
    assert.equal(seed.exitCode, 0, `compression seed exit ${seed.exitCode}`)
    assert.ok(sessionId)
    const seedRequest = mock.requests.find(entry => entry.messages.some(message => message.text.includes('COMPRESSION_SEED_PROBE')))
    assert.ok(seedRequest)
    const restore = await runHeadless(ctx, {
      label: 'compression-restore', patch: enabledOverlay, timeoutMs: 90000,
      args: ['--json', '--session-id', sessionId, 'COMPRESSION_RESTORE_PROBE restore the compressed original'],
    })
    evidenceFiles.push(rel(run, restore.stdoutFile), rel(run, restore.stderrFile))
    assert.equal(restore.exitCode, 0, `compression restore exit ${restore.exitCode}`)
    assert.equal(restore.sessionId, sessionId)
    const digestEntry = mock.requests.find(entry => entry.messages.some(message => message.text.includes('[bookmarks]') && message.text.includes('p')))
    assert.ok(digestEntry, 'no compressed digest reached the next model request')
    digestRequestText = digestEntry.messages.map(message => message.text).join('\n')
    const match = /\[bookmarks\][^\n]*?p(\d+)\.[a-z]=(\d+)/i.exec(digestRequestText)
    assert.ok(match, 'bookmark seq missing from digest request')
    bookmarkSeq ??= Number(match[2])
    assert.ok(Number.isInteger(bookmarkSeq))
    const callNames = new Map(restore.toolCalls.map(call => [call.callId, call.tool]))
    const restoreResults = restore.toolResults.map(entry => ({ ...entry, tool: callNames.get(entry.callId) }))
    const restored = restoreResults.find(entry => entry.tool === 'context_restore')
    assert.ok(restored, 'context_restore did not execute')
    const restoredText = String(restored.result)
    assert.ok(/\"ok\"\\s*:\\s*true/.test(restoredText) || /"ok"\s*:\s*true/.test(restoredText), 'restore did not report success')
    assert.equal(restoredText.includes(seedMarker) || restoredText.includes(replyMarker), true, 'restored original marker missing')
    const resume = await runHeadless(ctx, {
      label: 'compression-resume', patch: disabledOverlay, timeoutMs: 90000,
      args: ['--json', '--session-id', sessionId, 'COMPRESSION_RESUME_PROBE continue with compressed context'],
    })
    evidenceFiles.push(rel(run, resume.stdoutFile), rel(run, resume.stderrFile))
    assert.equal(resume.exitCode, 0, `compression resume exit ${resume.exitCode}`)
    assert.equal(resume.sessionId, sessionId)
    const resumeRequests = mock.requests.slice(mock.requests.findIndex(entry => entry.messages.some(message => message.text.includes('COMPRESSION_RESTORE_PROBE'))))
    const resumeEntry = resumeRequests.find(entry => entry.messages.some(message => message.text.includes('COMPRESSION_RESUME_PROBE')))
    assert.ok(resumeEntry, 'resumed turn did not reach the model')
    const resumeText = resumeEntry.messages.map(message => message.text).join('\n')
    assert.equal(resumeText.includes('[bookmarks]'), true, 'resumed request did not carry compressed context')
    assert.equal(resumeText.includes('COMPRESSION_RESUME_PROBE'), true)
    const operations = [
      { name: 'headless:compression_seed', executed: true, sessionId },
      { name: 'headless:compression_restore', executed: true, sessionId },
      { name: 'tool_call:context_restore', executed: true, sessionId, seq: bookmarkSeq },
      { name: 'headless:compression_resume', executed: true, sessionId },
    ]
    const uniqueEvidence = [...new Set(evidenceFiles.filter(file => fs.existsSync(runPath(run, file))))]
    emitCase(ctx, {
      caseId: 'compression-stage', kind: 'host', scope: 'session', status: '通过', command, expected,
      actual: { sessionId, digestInNextRequest: true, bookmarkSeq, toolCall: 'context_restore', resumedWithSessionId: true },
      operations, evidence: uniqueEvidence,
    })
    emitCase(ctx, {
      caseId: 'compression-restore-resume', kind: 'host', scope: 'session', status: '通过', command, expected,
      actual: { sessionId, restoreOk: true, restoredContainsOriginal: true, resumeCarriedDigest: true },
      operations, evidence: uniqueEvidence,
    })
  } catch (error) {
    if (mock?.logFile && fs.existsSync(mock.logFile)) evidenceFiles.push(rel(run, mock.logFile))
    await mock?.close()
    markGroupFailed(ctx, ['compression-stage', 'compression-restore-resume'], 'host', command, expected, error,
      [...new Set(evidenceFiles.filter(file => file && fs.existsSync(runPath(run, file))))], [])
    throw error
  }
  await mock.close()

  const makeCopy = async (label, keepStore) => {
    const home = copySandboxHome(ctx, `${label}-${randomUUID().slice(0, 6)}`)
    const bookmarksFile = path.join(home, 'context-engineering', 'compression', 'bookmarks.json')
    const bookmarks = JSON.parse(fs.readFileSync(bookmarksFile, 'utf8'))
    assert.ok(bookmarks.sessions?.[sessionId]?.[String(bookmarkSeq)], 'original bookmark missing before copy test')
    delete bookmarks.sessions[sessionId]
    fs.writeFileSync(bookmarksFile, `${JSON.stringify(bookmarks, null, 2)}\n`)
    const storeRoot = path.join(home, 'context-engineering', 'context-store')
    if (!keepStore) {
      for (const name of fs.readdirSync(storeRoot)) {
        const file = path.join(storeRoot, name)
        if (!name.endsWith('.json') || !fs.statSync(file).isFile()) continue
        try {
          const item = JSON.parse(fs.readFileSync(file, 'utf8'))
          if (item.id?.startsWith(`compression:bookmark:${sessionId}:`)) fs.rmSync(file)
        } catch { /* copy-only */ }
      }
    }
    return home
  }

  const runRestoreOnly = async (label, home, probe) => {
    let called = false
    const restoreMock = await createMock(run, {
      log: `logs/${label}-${randomUUID().slice(0, 8)}.ndjson`,
      usage: { prompt_tokens: 9000, completion_tokens: 50 }, maxRequests: 12,
      decide: request => {
        if (!latestProbe(request).includes(probe)) return { content: 'MIGRATION_AUX_OK' }
        if (called) return { content: 'COMPRESSION_RESTORE_ONLY_DONE' }
        called = true
        return toolResponse('context_restore', { seq: bookmarkSeq })
      },
    })
    const overlay = renderOverlay(run, { baseURL: restoreMock.baseURL, contextWindow: 10000, relative: `overlays/${label}.patch.yml` })
    appendOverlay(run, overlay, compressionYaml(false))
    const result = await runHeadless(ctx, {
      label, patch: overlay, timeoutMs: 90000, dshHome: home,
      args: ['--json', '--session-id', sessionId, `${probe} restore original in copied home`],
    })
    return { result, mock: restoreMock, overlay }
  }

  const fallbackHome = await makeCopy('compression-fallback', true)
  let fallbackMock
  try {
    const fallback = await runRestoreOnly('compression-fallback', fallbackHome, 'COMPRESSION_STORE_FALLBACK_PROBE')
    fallbackMock = fallback.mock
    const result = fallback.result
    assert.equal(result.exitCode, 0, `compression fallback exit ${result.exitCode}`)
    const callNames = new Map(result.toolCalls.map(call => [call.callId, call.tool]))
    const restoreResult = result.toolResults.map(entry => ({ ...entry, tool: callNames.get(entry.callId) })).find(entry => entry.tool === 'context_restore')
    assert.ok(restoreResult, 'fallback restore did not execute')
    const text = String(restoreResult.result)
    assert.ok(text.includes(seedMarker) || text.includes(replyMarker), 'Store fallback did not return original marker')
    assert.ok(text.includes('"ok":true') || /\"ok\"\\s*:\\s*true/.test(text), 'Store fallback was not successful')
    const evidencePaths = [...new Set([...evidenceFiles.filter(file => fs.existsSync(runPath(run, file))), rel(run, result.stdoutFile), rel(run, result.stderrFile), rel(run, fallbackMock.logFile)])]
    emitCase(ctx, {
      caseId: 'compression-store-fallback', kind: 'host', scope: 'session', status: '通过',
      command: `dsh --profile sb-headless --patch (copied-home) --json --session-id ${sessionId} compression fallback probe`,
      expected,
      actual: { copiedHome: rel(run, fallbackHome), bookmarkRemovedFromCopyOnly: true, storeEvidencePresent: true, restoreOk: true, originalMarkerReturned: true },
      operations: [
        { name: 'copy:remove-bookmark-keep-store', executed: true },
        { name: 'headless:compression_store_fallback', executed: true, sessionId },
        { name: 'tool_call:context_restore', executed: true, sessionId, seq: bookmarkSeq },
      ],
      evidence: evidencePaths,
    })
  } catch (error) {
    if (fallbackMock?.logFile && fs.existsSync(fallbackMock.logFile)) evidenceFiles.push(rel(run, fallbackMock.logFile))
    await fallbackMock?.close()
    markGroupFailed(ctx, ['compression-store-fallback'], 'host', 'copied-home restore', expected, error,
      [...new Set(evidenceFiles.filter(file => file && fs.existsSync(runPath(run, file))))], [])
    throw error
  }
  await fallbackMock?.close()

  const missingHome = await makeCopy('compression-missing', false)
  let missingMock
  try {
    const missing = await runRestoreOnly('compression-missing', missingHome, 'COMPRESSION_NEITHER_PROBE')
    missingMock = missing.mock
    const result = missing.result
    assert.equal(result.exitCode, 0, `compression missing exit ${result.exitCode}`)
    const callNames = new Map(result.toolCalls.map(call => [call.callId, call.tool]))
    const restoreResult = result.toolResults.map(entry => ({ ...entry, tool: callNames.get(entry.callId) })).find(entry => entry.tool === 'context_restore')
    assert.ok(restoreResult, 'double-missing restore did not execute')
    const text = String(restoreResult.result)
    assert.ok(text.includes('not-found'), 'double-missing restore did not report not-found')
    assert.equal(text.includes(seedMarker) || text.includes(replyMarker), false, 'double-missing restore leaked an original marker')
    const evidencePaths = [...new Set([...evidenceFiles.filter(file => fs.existsSync(runPath(run, file))), rel(run, result.stdoutFile), rel(run, result.stderrFile), rel(run, missingMock.logFile)])]
    emitCase(ctx, {
      caseId: 'compression-missing', kind: 'host', scope: 'session', status: '通过',
      command: `dsh --profile sb-headless --patch (copied-home) --json --session-id ${sessionId} compression double-missing probe`,
      expected,
      actual: { copiedHome: rel(run, missingHome), bookmarkRemovedFromCopyOnly: true, storeEvidenceRemovedFromCopyOnly: true, restoreOk: false, reason: 'not-found', markerLeaked: false },
      operations: [
        { name: 'copy:remove-bookmark-and-store-evidence', executed: true },
        { name: 'headless:compression_double_missing', executed: true, sessionId },
        { name: 'tool_call:context_restore', executed: true, sessionId, seq: bookmarkSeq },
      ],
      evidence: evidencePaths,
    })
  } catch (error) {
    if (missingMock?.logFile && fs.existsSync(missingMock.logFile)) evidenceFiles.push(rel(run, missingMock.logFile))
    await missingMock?.close()
    markGroupFailed(ctx, ['compression-missing'], 'host', 'copied-home restore', expected, error,
      [...new Set(evidenceFiles.filter(file => file && fs.existsSync(runPath(run, file))))], [])
    throw error
  }
  await missingMock?.close()
}

async function deterministicScenarios(ctx) {
  const { run } = ctx
  const specs = [
    {
      caseId: 'budget-final',
      files: ['packages/context-core/test/core.test.mjs'],
      pattern: 'final quota snapshot',
      expected: '最终配额快照只统计保留项，slot/配额丢弃不计入 used，按会话隔离',
    },
    {
      caseId: 'writer-conflict-busy-release',
      files: [
        'packages/context-core/test/core.test.mjs',
        'packages/context-memory/test/memory.test.mjs',
        'packages/context-compression/test/compression.test.mjs',
      ],
      pattern: 'writer leases|M4e|extractor and claim Store exceptions|failed multi-draft ingest|failed ingest rolls back|apply and planning exceptions',
      expected: 'writer conflict/busy/异常释放符合契约；预持有 claim 不被误删；失败操作不留下部分 claim',
    },
    {
      caseId: 'tool-fallback',
      files: ['packages/context-tool-output/test/tool-output.test.mjs'],
      pattern: 'contextStore opt-out|Store pointers preserve',
      expected: 'opt-out 关闭与策略失败回退旧截断；非文本块保留；retrieve 结果不循环指针化',
    },
    {
      caseId: 'legacy-data',
      files: ['packages/context-memory/test/memory.test.mjs', 'packages/context-compression/test/compression.test.mjs'],
      pattern: 'legacy bare claims|legacy state and bookmarks',
      expected: '旧 claims/算法选择/compression state/bookmarks 无需破坏性迁移可读并保持 scope',
    },
    {
      caseId: 'existing-adapters',
      files: ['packages/context-tool-output/test/tool-output.test.mjs', 'packages/context-memory/test/memory.test.mjs'],
      pattern: 'Context Mode hook answer parsing|Context Mode session hooks|plugin registers Context Mode|HTTP memory adapters',
      expected: '已有 Context Mode 与 HTTP embedding/rerank adapter 运行与失败回退保持可用',
    },
  ]
  const failures = []
  for (const spec of specs) {
    const label = `deterministic-${spec.caseId}-${randomUUID().slice(0, 8)}`
    const args = ['--test', `--test-name-pattern=${spec.pattern}`, ...spec.files]
    const command = `node ${args.join(' ')}`
    try {
      const result = await runCommand(run, process.execPath, args, { label, timeoutMs: 120000, cwd: ROOT })
      const stdout = fs.readFileSync(result.stdout, 'utf8')
      const stderr = fs.readFileSync(result.stderr, 'utf8')
      const count = name => Number(new RegExp(`ℹ ${name} (\\d+)`).exec(stdout)?.[1] ?? NaN)
      const tests = count('tests')
      const pass = count('pass')
      const fail = count('fail')
      assert.ok(Number.isInteger(tests) && tests > 0, `no tests matched for ${spec.caseId}`)
      assert.equal(fail, 0, `${spec.caseId} had ${fail} failing tests`)
      assert.equal(pass, tests, `${spec.caseId} pass count mismatch`)
      const evidenceFiles = [rel(run, result.stdout), rel(run, result.stderr)]
      emitCase(ctx, {
        caseId: spec.caseId, kind: 'test', status: '通过',
        command, expected: spec.expected,
        actual: { tests, pass, fail, files: spec.files, exitCode: result.code },
        operations: [], evidence: evidenceFiles,
      })
    } catch (error) {
      const failedEvidence = [label]
      for (const suffix of ['.stdout.log', '.stderr.log']) {
        const file = `${label}${suffix}`
        if (fs.existsSync(runPath(run, file))) failedEvidence.push(file)
      }
      emitCase(ctx, {
        caseId: spec.caseId, kind: 'test', status: '失败',
        command, expected: spec.expected, actual: { error: String(error?.stack ?? error) },
        operations: [], evidence: failedEvidence.filter(file => file !== label),
      })
      failures.push(`${spec.caseId}: ${error.message}`)
    }
  }
  if (failures.length) throw new Error(failures.join('; '))
}

async function main() {
  const runInput = arg('--run')
  if (!runInput) throw new Error('usage: node scripts/migration/headless.mjs --sandbox engineering-check --run tmp/migration-closure/<run-id>')
  const sandboxName = arg('--sandbox') ?? 'engineering-check'
  const run = openRun(runInput)
  const ctx = await preflight({ sandbox: sandboxName, run })
  ctx.sandbox = readSandbox(sandboxName, run.root)
  const only = arg('--only')
  const failures = []
  if (!only || only === 'tool') {
    try { await toolScenario(ctx) } catch (error) { failures.push(`tool: ${error.message}`) }
  }
  if (!only || only === 'memory') {
    try { await memoryScenario(ctx) } catch (error) { failures.push(`memory: ${error.message}`) }
  }
  if (!only || only === 'compression') {
    try { await compressionScenario(ctx) } catch (error) { failures.push(`compression: ${error.message}`) }
  }
  if (!only) {
    try { await deterministicScenarios(ctx) } catch (error) { failures.push(`deterministic: ${error.message}`) }
  }
  await cleanup(run)
  if (failures.length) {
    console.error(JSON.stringify({ status: '失败', runId: run.runId, failures }, null, 2))
    process.exitCode = 1
  } else {
    console.log(JSON.stringify({ status: '通过', runId: run.runId, modelMode: 'mock', note: 'host integration only, not model quality' }))
  }
}
main().catch(error => { console.error(error.stack ?? error); process.exitCode = 1 })
