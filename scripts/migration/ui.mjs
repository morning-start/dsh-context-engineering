// Real browser acceptance against the isolated engineering-check host. No production or desktop GUI is touched.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  ROOT, openRun, preflight, createMock, renderOverlay, runPath, writeEvidence, evidence,
  spawnOwned, cleanup, listenerIdentity, sandboxFetch, stopRecordedSandboxHost, readSandbox,
} from './runtime.mjs'
import { DUMMY_KEY } from './mock-model.mjs'

const arg = name => {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}
const rel = (run, file) => path.relative(run.directory, file).split(path.sep).join('/')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function readRunCases(run) {
  const file = runPath(run, 'run.json')
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { schemaVersion: 1, cases: [] }
}

function emitCase(ctx, spec) {
  const { run, summary } = ctx
  const resultFile = `ui/${spec.caseId}.json`
  writeEvidence(run, resultFile, {
    caseId: spec.caseId, command: spec.command, expected: spec.expected, actual: spec.actual,
    status: spec.status, operations: spec.operations, modelMode: 'mock',
  })
  const evidenceFiles = [...new Set([...spec.evidence, resultFile])]
  const record = {
    runId: run.runId, codeRevision: summary.codeRevision, hostVersion: summary.hostVersion,
    configFingerprint: summary.configFingerprint, modelMode: 'mock',
    caseId: spec.caseId, kind: 'ui', scope: 'session', status: spec.status,
    executed: true, command: spec.command, expected: spec.expected, actual: spec.actual,
    operations: spec.operations, evidence: evidenceFiles.map(file => evidence(run, file)),
  }
  const output = readRunCases(run)
  output.schemaVersion = 1
  output.runId = run.runId
  output.codeRevision = summary.codeRevision
  output.hostVersion = summary.hostVersion
  output.configFingerprint = summary.configFingerprint
  output.modelMode = 'mock'
  output.cases = (output.cases ?? []).filter(entry => entry.caseId !== spec.caseId)
  output.cases.push(record)
  fs.writeFileSync(runPath(run, 'run.json'), `${JSON.stringify(output, null, 2)}\n`)
}

function makeFindClaims(run) {
  const marker = `MIGRATION_MEMORY_SOURCE_${run.runId}`
  const dir = runPath(run, 'memory')
  const candidates = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter(name => /^claims-.*\.json$/.test(name)).map(name => path.join(dir, name))
    : []
  candidates.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
  for (const file of candidates) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(data.claims) && data.claims.some(claim => typeof claim.text === 'string' && claim.text.includes(marker))) return file
    } catch { /* ignore unrelated fixture */ }
  }
  throw new Error(`no B3 memory claims file with marker ${marker}; run headless first`)
}

function uiYaml(storagePath, scopeId) {
  return `
- id: dsh-context-tool-output
  name: "@morning-start/dsh-context-tool-output"
  config:
    contextStore:
      enabled: true
      minChars: 100
      previewChars: 80
      maxInlineTokens: 2000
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
- id: dsh-context-compression
  name: "@morning-start/dsh-context-compression"
  config:
    policy:
      enabled: false
`
}

function parseHostUrl(text) {
  const matches = [...text.matchAll(/dsh web: (http:\/\/127\.0\.0\.1:3100\/\?token=[^\s]+)/g)]
  if (!matches.length) return null
  const url = matches.at(-1)[1]
  return { url, token: new URL(url).searchParams.get('token') }
}

async function waitForHost(run, label) {
  const log = runPath(run, `${label}.stdout.log`)
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (fs.existsSync(log)) {
      const parsed = parseHostUrl(fs.readFileSync(log, 'utf8'))
      if (parsed) return parsed
    }
    await sleep(200)
  }
  throw new Error(`UI host did not print its authenticated URL; see ${log}`)
}

async function login(cookieState) {
  const response = await sandboxFetch(cookieState.sb, '/', { token: cookieState.token, redirect: 'manual', timeoutMs: 4000 })
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0]
  if (!cookie) throw new Error(`sandbox login failed (${response.status})`)
  const home = await sandboxFetch(cookieState.sb, '/', { headers: { cookie }, timeoutMs: 4000 })
  const body = await home.text()
  if (!home.ok || !body.includes('__DSH_BOOT__')) throw new Error(`sandbox home failed (${home.status})`)
  return cookie
}

async function apiJson(cookieState, resource) {
  const response = await sandboxFetch(cookieState.sb, resource, { headers: { cookie: cookieState.cookie }, timeoutMs: 8000 })
  const text = await response.text()
  if (!response.ok) throw new Error(`bundle API ${resource} failed (${response.status}): ${text.slice(0, 200)}`)
  return JSON.parse(text)
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.events = []
    this.exceptions = []
    this.consoleErrors = []
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        const waiter = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (message.error) waiter.reject(new Error(JSON.stringify(message.error)))
        else waiter.resolve(message.result)
        return
      }
      this.events.push(message)
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails
        this.exceptions.push({ text: details.text, description: details.exception?.description, url: details.url })
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.consoleErrors.push(message.params.args?.map(arg => arg.value ?? arg.description).join(' '))
      }
      if (message.method === 'Log.entryAdded' && message.params.entry?.level === 'error') {
        this.consoleErrors.push(message.params.entry.text)
      }
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result?.value
  }
  async waitFor(label, predicate, timeoutMs = 25000) {
    const until = Date.now() + timeoutMs
    let lastError
    while (Date.now() < until) {
      try {
        if (await predicate()) return true
      } catch (error) { lastError = error }
      await sleep(150)
    }
    throw new Error(`timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`)
  }
  async clickExpression(expression) {
    const point = await this.evaluate(`(() => {
      const el = ${expression};
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = el.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: rect.width, height: rect.height };
    })()`)
    if (!point || !(point.width > 0) || !(point.height > 0)) throw new Error(`click target missing: ${expression}`)
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await sleep(400)
  }
  async clickText(text, role = 'button') {
    this.lastClicked = null
    await this.clickExpression(`Array.from(document.querySelectorAll(${JSON.stringify(role)})).find(el => el.innerText.trim() === ${JSON.stringify(text)})`)
  }
}

async function connectCdp(port) {
  let targets
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      if (Array.isArray(targets)) break
    } catch { /* browser still starting */ }
    await sleep(100)
  }
  const target = targets?.find(entry => entry.type === 'page')
  if (!target) throw new Error('dedicated browser page target not found')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', reject)
  })
  const cdp = new Cdp(ws)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Log.enable')
  return cdp
}

async function setTheme(cdp, label) {
  await cdp.clickExpression(`document.querySelector('button[aria-label="账号菜单"]')`)
  await cdp.waitFor('settings entry', () => cdp.evaluate(`Array.from(document.querySelectorAll('button')).some(b => b.innerText.trim().startsWith('设置'))`))
  await cdp.clickExpression(`Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim().startsWith('设置'))`)
  await cdp.waitFor('appearance controls', () => cdp.evaluate(`Array.from(document.querySelectorAll('button[aria-pressed]')).some(b => b.innerText.trim() === '浅色')`))
  await cdp.clickExpression(`Array.from(document.querySelectorAll('button[aria-pressed]')).find(b => b.innerText.trim() === ${JSON.stringify(label)})`)
  await sleep(300)
  const pressed = await cdp.evaluate(`Array.from(document.querySelectorAll('button[aria-pressed]')).filter(b => ['浅色','深色','跟随系统'].includes(b.innerText.trim())).find(b => b.innerText.trim() === ${JSON.stringify(label)})?.getAttribute('aria-pressed')`)
  assert.equal(pressed, 'true', `theme button ${label} was not pressed`)
  await cdp.clickText('关闭')
  await cdp.waitFor('settings closed', () => cdp.evaluate(`!Array.from(document.querySelectorAll('button[aria-pressed]')).some(b => b.innerText.trim() === '浅色')`))
  await sleep(250)
}

async function ensureSessionRow(cdp, workspaceId, sessionId) {
  const selector = `[data-row-key="session:${sessionId}"]`
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (await cdp.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return
    if (!(await cdp.evaluate(`Boolean(document.querySelector('[data-row-key="overflow:${workspaceId}"]'))`))) break
    await cdp.clickExpression(`document.querySelector('[data-row-key="overflow:${workspaceId}"]')`)
    await sleep(500)
  }
  if (!(await cdp.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`))) throw new Error(`session row not visible: ${sessionId}`)
}

async function openSession(cdp, workspaceId, sessionId) {
  await ensureSessionRow(cdp, workspaceId, sessionId)
  await cdp.clickExpression(`document.querySelector('[data-row-key="session:${sessionId}"]')`)
  await cdp.waitFor('conversation tabs', () => cdp.evaluate(`Array.from(document.querySelectorAll('button[role="tab"]')).some(b => b.innerText.trim() === 'Context')`), 20000)
  await sleep(600)
}

async function clickContextTab(cdp) {
  await cdp.waitFor('Context tab', () => cdp.evaluate(`Array.from(document.querySelectorAll('button[role="tab"]')).some(b => b.innerText.trim() === 'Context')`))
  await cdp.clickExpression(`Array.from(document.querySelectorAll('button[role="tab"]')).find(b => b.innerText.trim() === 'Context')`)
  await cdp.waitFor('Context view', () => cdp.evaluate(`Boolean(document.querySelector('.cs-ui-root'))`))
  await sleep(500)
}

async function clickConversationTab(cdp) {
  await cdp.waitFor('conversation tab', () => cdp.evaluate(`Array.from(document.querySelectorAll('button[role="tab"]')).some(b => b.innerText.trim() === '对话')`))
  await cdp.clickExpression(`Array.from(document.querySelectorAll('button[role="tab"]')).find(b => b.innerText.trim() === '对话')`)
  await sleep(400)
}

async function sendPrompt(cdp, text) {
  const editable = `Array.from(document.querySelectorAll('div[contenteditable="true"], textarea')).find(el => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 10 })`
  await cdp.waitFor('message composer', () => cdp.evaluate(`Boolean(${editable})`))
  await cdp.clickExpression(editable)
  await cdp.send('Input.insertText', { text })
  await cdp.waitFor('typed prompt', () => cdp.evaluate(`(${editable})?.innerText?.includes(${JSON.stringify(text)}) || (${editable})?.value?.includes(${JSON.stringify(text)})`), 10000)
  await cdp.clickExpression(`document.querySelector('button[aria-label="发送消息"]')`)
  await sleep(500)
}

async function snapshotUi(cdp, cookieState, sessionId, width, height) {
  const dom = await cdp.evaluate(`(() => {
    const cards = Object.fromEntries(Array.from(document.querySelectorAll('[data-engineering-card]')).map(el => [el.getAttribute('data-engineering-card'), el.innerText]));
    const root = document.querySelector('.cs-ui-root');
    const rootRect = root ? root.getBoundingClientRect() : null;
    const budget = document.querySelector('[data-engineering-card="budget"]');
    const pipeline = document.querySelector('[data-engineering-card="pipeline"]');
    const budgetRect = budget ? budget.getBoundingClientRect() : null;
    const pipelineRect = pipeline ? pipeline.getBoundingClientRect() : null;
    return {
      title: document.title,
      cardIds: Object.keys(cards),
      budgetText: cards.budget ?? null,
      pipelineText: cards.pipeline ?? null,
      viewText: root ? root.innerText.slice(0, 1600) : null,
      themeSource: document.documentElement.getAttribute('data-ds-theme-source'),
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      background: getComputedStyle(document.body).backgroundColor,
      overflow: {
        viewport: window.innerWidth, docScroll: document.documentElement.scrollWidth,
        docClient: document.documentElement.clientWidth, bodyScroll: document.body.scrollWidth,
      },
      rootWidth: rootRect ? rootRect.width : null, budgetWidth: budgetRect ? budgetRect.width : null,
      pipelineWidth: pipelineRect ? pipelineRect.width : null,
      hasEngineeringView: Boolean(root),
    };
  })()`)
  const session = await apiJson(cookieState, `/context-engineering/api/session?sessionId=${encodeURIComponent(sessionId)}`)
  return { dom, api: session, width, height }
}

async function main() {
  const runInput = arg('--run')
  if (!runInput) throw new Error('usage: node scripts/migration/ui.mjs --sandbox engineering-check --run tmp/migration-closure/<run-id>')
  const sandboxName = arg('--sandbox') ?? 'engineering-check'
  const run = openRun(runInput)
  const ctx = await preflight({ sandbox: sandboxName, run })
  ctx.sandbox = readSandbox(sandboxName, run.root)
  const cookieState = { sb: ctx.sandbox, token: ctx.token, cookie: await login({ sb: ctx.sandbox, token: ctx.token }) }
  const cases = ['ui-session-empty', 'ui-1440-light', 'ui-1440-dark', 'ui-390-light', 'ui-390-dark']
  const emitted = new Set()
  let hostChild
  let chromeChild
  let cdp
  try {
    const runData = readRunCases(run)
    const recallCase = runData.cases.find(entry => entry.caseId === 'memory-extract-recall')
    const toolCase = runData.cases.find(entry => entry.caseId === 'tool-pointer')
    const targetSessionId = recallCase?.actual?.recallSessionId
    const emptySessionId = toolCase?.actual?.sessionId
    assert.ok(targetSessionId, 'B3 memory recall session id missing from run.json')
    assert.ok(emptySessionId && emptySessionId !== targetSessionId, 'B3 empty session id missing')
    const claimsSource = makeFindClaims(run)
    const claimsCopy = runPath(run, 'ui/ui-claims.json')
    fs.mkdirSync(path.dirname(claimsCopy), { recursive: true })
    fs.copyFileSync(claimsSource, claimsCopy)
    const scopeId = `project:migration-closure-${run.runId}`
    const mock = await createMock(run, {
      log: `logs/ui-model-${randomUUID().slice(0, 8)}.ndjson`,
      maxRequests: 64,
      usage: { prompt_tokens: 1200, completion_tokens: 20 },
      decide: request => {
        const lastUser = (request.messages ?? []).filter(message => message.role === 'user').map(message => typeof message.content === 'string' ? message.content : '').join('\n')
        return { content: lastUser.includes('UI_CONTEXT_PROBE') ? 'UI_MOCK_CONTEXT_FINAL' : 'UI_MOCK_AUX_FINAL', usage: { prompt_tokens: 1200, completion_tokens: 20 } }
      },
    })
    const overlay = renderOverlay(run, { baseURL: mock.baseURL, contextWindow: 20000, relative: 'overlays/ui.patch.yml' })
    fs.appendFileSync(overlay, uiYaml(claimsCopy, scopeId))
    await stopRecordedSandboxHost(run)
    const workspaceFile = path.join(ctx.sandbox.home, 'storages', 'workspace.json')
    const workspaceBefore = JSON.parse(fs.readFileSync(workspaceFile, 'utf8'))
    fs.copyFileSync(workspaceFile, runPath(run, 'ui/workspace-before.json'))
    workspaceBefore.global.initialized = false
    fs.writeFileSync(workspaceFile, `${JSON.stringify(workspaceBefore, null, 2)}\n`)
    const hostLabel = `ui-web-host-${randomUUID().slice(0, 8)}`
    hostChild = spawnOwned(run, ctx.host.executable, [
      '--expose-internals', ctx.host.cli, '--profile', ctx.sandbox.profile,
      '--patch', overlay, '--no-open', '--port', '3100',
    ], {
      label: hostLabel, cwd: ctx.sandbox.workspace,
      env: { DSH_HOME: ctx.sandbox.home, ELECTRON_RUN_AS_NODE: '1', MIGRATION_MOCK_KEY: DUMMY_KEY },
    })
    const hostUrl = await waitForHost(run, hostLabel)
    cookieState.token = hostUrl.token
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try { cookieState.cookie = await login(cookieState); break } catch (error) { if (attempt === 99) throw error; await sleep(200) }
    }
    const listeners = await listenerIdentity(run)
    assert.equal(listeners.length, 1)
    assert.equal(listeners[0].pid, hostChild.pid)
    const workspace = JSON.parse(fs.readFileSync(workspaceFile, 'utf8'))
    const workspaceEntry = Object.values(workspace.tables?.workspaces ?? {}).find(entry => entry.path?.toLowerCase() === ctx.sandbox.workspace.toLowerCase())
    assert.ok(workspaceEntry, 'bootstrap did not register the sandbox workspace')
    const workspaceId = Object.keys(workspace.tables.workspaces).find(key => workspace.tables.workspaces[key].path?.toLowerCase() === ctx.sandbox.workspace.toLowerCase())

    const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    if (!fs.existsSync(chrome)) throw new Error('dedicated headless Chrome is unavailable')
    const profileDir = runPath(run, `ui-chrome-profile-${randomUUID().slice(0, 8)}`)
    fs.mkdirSync(profileDir, { recursive: true })
    chromeChild = spawnOwned(run, chrome, [
      `--user-data-dir=${profileDir}`, '--headless=new', '--remote-debugging-port=0',
      '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
      '--disable-sync', '--window-size=1440,1000', 'about:blank',
    ], { label: `ui-chrome-${randomUUID().slice(0, 8)}`, cwd: run.directory, env: {} })
    const portFile = path.join(profileDir, 'DevToolsActivePort')
    for (let attempt = 0; attempt < 100 && !fs.existsSync(portFile); attempt += 1) await sleep(100)
    if (!fs.existsSync(portFile)) throw new Error('dedicated browser DevTools port missing')
    const port = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0])
    cdp = await connectCdp(port)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await cdp.send('Page.navigate', { url: hostUrl.url })
    await cdp.waitFor('bundle page boot', () => cdp.evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('button[aria-label="新建会话"]'))`), 30000)
    await cdp.waitFor('session rows', () => cdp.evaluate(`Boolean(document.querySelector('[data-row-key^="session:"]'))`), 30000)
    await setTheme(cdp, '浅色')

    await openSession(cdp, workspaceId, targetSessionId)
    await clickContextTab(cdp)
    const before = await apiJson(cookieState, `/context-engineering/api/session?sessionId=${encodeURIComponent(targetSessionId)}`)
    assert.equal(before.budget, null, 'fresh web host should not inherit another process budget')
    await clickConversationTab(cdp)
    await sendPrompt(cdp, `UI_CONTEXT_PROBE 请核对 src/app.ts 的迁移验收 MIGRATION_MEMORY_SOURCE_${run.runId}`)
    let after
    let uiApproved = false
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await sleep(150)
      after = await apiJson(cookieState, `/context-engineering/api/session?sessionId=${encodeURIComponent(targetSessionId)}`)
      if (after.budget && after.budget.usedTokens > 0 && after.pipeline?.global === true && after.pipeline.traces.length > 0) { uiApproved = true; break }
      if (after.budget && after.budget.usedTokens >= 0 && after.pipeline?.traces?.length > 0) uiApproved = true
      if (await cdp.evaluate(`document.body.innerText.includes('UI_MOCK_CONTEXT_FINAL')`) && after.budget) { uiApproved = true; break }
    }
    assert.ok(uiApproved, 'UI prompt did not produce a real pre-step budget and trace in the web host')
    const mockObserved = mock.requests.some(entry => entry.messages.some(message => message.text.includes('UI_CONTEXT_PROBE')))
    assert.ok(mockObserved, 'the browser prompt never reached the mock model')
    await clickContextTab(cdp)
    await sleep(800)
    const dataSnapshot = await snapshotUi(cdp, cookieState, targetSessionId, 1440, 1000)
    assert.ok(dataSnapshot.api.budget && typeof dataSnapshot.api.budget.usedTokens === 'number')
    assert.equal(dataSnapshot.api.pipeline.global, true)
    assert.ok(dataSnapshot.api.pipeline.traces.length > 0)
    assert.ok(dataSnapshot.dom.budgetText?.includes('注入预算'))
    assert.ok(dataSnapshot.dom.budgetText?.includes(`${dataSnapshot.api.budget.usedTokens} / ${dataSnapshot.api.budget.limitTokens}`), 'budget DOM does not match API used/limit')
    assert.ok(dataSnapshot.dom.budgetText?.includes(String(dataSnapshot.api.budget.remainingTokens)), 'budget DOM does not match API remaining')
    assert.ok(dataSnapshot.dom.pipelineText?.includes('全局统计'), 'pipeline card does not label global scope')
    assert.ok(dataSnapshot.dom.pipelineText?.includes(String(dataSnapshot.api.pipeline.traces.length)))
    assert.ok(dataSnapshot.dom.hasEngineeringView)
    assert.ok(dataSnapshot.dom.rootWidth > 0)
    writeEvidence(run, 'ui/data-session.json', dataSnapshot)

    await openSession(cdp, workspaceId, emptySessionId)
    await clickContextTab(cdp)
    const emptySnapshot = await snapshotUi(cdp, cookieState, emptySessionId, 1440, 1000)
    assert.equal(emptySnapshot.api.budget, null, 'empty session unexpectedly fabricated a budget')
    assert.equal(emptySnapshot.api.pipeline.global, true)
    assert.ok(emptySnapshot.dom.budgetText?.includes('暂无记录'), 'empty budget state not shown')
    assert.ok(emptySnapshot.dom.pipelineText?.includes('全局统计') || emptySnapshot.dom.pipelineText?.includes('暂无策略运行记录'))
    writeEvidence(run, 'ui/empty-session.json', emptySnapshot)

    await cdp.clickExpression(`Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === '新建会话')`)
    await sleep(900)
    const blank = await cdp.evaluate(`(() => ({
      hasEngineeringView: Boolean(document.querySelector('.cs-ui-root')),
      hasCard: Boolean(document.querySelector('[data-engineering-card]')),
      oldMarker: document.body.innerText.includes('注入预算') && document.body.innerText.includes('最近一次 pre-step 注入预算'),
      tabs: Array.from(document.querySelectorAll('button[role="tab"]')).map(b => b.innerText.trim()),
    }))()`)
    assert.equal(blank.hasEngineeringView, false, 'blank session leaked Context view')
    assert.equal(blank.hasCard, false, 'blank session leaked cards')
    writeEvidence(run, 'ui/blank-session.json', blank)
    const sessionEmptyEvidence = ['ui/data-session.json', 'ui/empty-session.json', 'ui/blank-session.json']
    writeEvidence(run, 'ui/session-empty-summary.json', {
      targetSessionId, emptySessionId, beforeBudget: before.budget, afterBudget: after.budget,
      dataPipelineGlobal: dataSnapshot.api.pipeline.global, emptyBudget: emptySnapshot.api.budget,
      blank, modelMode: 'mock', actualTheme: dataSnapshot.dom.themeSource,
    })
    sessionEmptyEvidence.push('ui/session-empty-summary.json')
    emitCase(ctx, {
      caseId: 'ui-session-empty', kind: 'ui', scope: 'session', status: '通过',
      command: `dedicated Chrome/CDP against engineering-check / session ${targetSessionId} and ${emptySessionId}`,
      expected: 'Context 卡读取当前会话最新预算；切换空会话显示真实空态；全局 trace 标为全局；新空白会话不泄漏旧卡片',
      actual: {
        targetSessionId, emptySessionId, beforeBudgetNull: before.budget === null,
        afterBudget: after.budget, dataSessionView: true, emptyBudgetNull: true,
        pipelineGlobal: dataSnapshot.api.pipeline.global, blank,
      },
      operations: [
        { name: 'ui:open-session', executed: true, sessionId: targetSessionId },
        { name: 'ui:send-message', executed: true, sessionId: targetSessionId },
        { name: 'ui:open-context-tab', executed: true, sessionId: targetSessionId },
        { name: 'ui:switch-empty-session', executed: true, sessionId: emptySessionId },
        { name: 'ui:create-blank-session', executed: true },
      ],
      evidence: sessionEmptyEvidence.map(file => rel(run, runPath(run, file))),
    })
    emitted.add('ui-session-empty')

    cdp.approvedSnapshot = dataSnapshot
    const groupEvidence = []
    for (const theme of ['light', 'dark']) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
      await sleep(400)
      await openSession(cdp, workspaceId, targetSessionId)
      await clickContextTab(cdp)
      await setTheme(cdp, theme === 'light' ? '浅色' : '深色')
      for (const width of [1440, 390]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 900 : 1000, deviceScaleFactor: 1, mobile: width === 390 })
        await sleep(700)
        if (!(await cdp.evaluate(`Boolean(document.querySelector('.cs-ui-root'))`))) await clickContextTab(cdp)
        const snap = await snapshotUi(cdp, cookieState, targetSessionId, width, width === 390 ? 900 : 1000)
        const tag = `${width}-${theme}`
        assert.equal(snap.dom.themeSource, theme, `actual theme not applied: expected ${theme}, got ${snap.dom.themeSource}`)
        assert.equal(snap.dom.colorScheme, theme)
        assert.ok(snap.dom.cardIds.includes('budget'))
        assert.ok(snap.dom.cardIds.includes('pipeline'))
        assert.ok(snap.dom.budgetText?.includes(`${snap.api.budget.usedTokens} / ${snap.api.budget.limitTokens}`), `${tag}: budget mismatch`)
        assert.ok(snap.dom.pipelineText?.includes('全局统计'), `${tag}: pipeline global label missing`)
        assert.ok(snap.dom.overflow.docScroll <= snap.dom.overflow.docClient + 1, `${tag}: document horizontal overflow: ${JSON.stringify(snap.dom.overflow)}`)
        assert.ok(snap.dom.overflow.bodyScroll <= snap.dom.overflow.viewport + 1, `${tag}: body horizontal overflow: ${JSON.stringify(snap.dom.overflow)}`)
        assert.ok(snap.dom.budgetWidth > 0 && snap.dom.pipelineWidth > 0, `${tag}: a Context card has no width`)
        assert.equal(cdp.exceptions.length, 0, `${tag}: uncaught page exceptions: ${JSON.stringify(cdp.exceptions)}`)
        writeEvidence(run, `ui/${tag}-dom.json`, snap)
        const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
        const shotRel = `ui/${tag}.png`
        fs.writeFileSync(runPath(run, shotRel), Buffer.from(screenshot.data, 'base64'))
        const caseId = `ui-${tag}`
        const evidencePaths = [shotRel, `ui/${tag}-dom.json`]
        const result = {
          caseId, kind: 'ui', scope: 'session', status: '通过',
          command: `dedicated Chrome/CDP ${width}x${width === 390 ? 900 : 1000} ${theme} on engineering-check`,
          expected: 'Context 卡片可读且 DOM 与 API 预算一致；全局 trace 标示；实际浅/深主题生效；无横向溢出与未捕获异常',
          actual: {
            width, height: width === 390 ? 900 : 1000, themeSource: snap.dom.themeSource,
            colorScheme: snap.dom.colorScheme, budgetUsed: snap.api.budget.usedTokens,
            budgetLimit: snap.api.budget.limitTokens, budgetRemaining: snap.api.budget.remainingTokens,
            pipelineGlobal: snap.api.pipeline.global, pipelineTraceCount: snap.api.pipeline.traces.length,
            docOverflow: snap.dom.overflow.docScroll - snap.dom.overflow.docClient,
            bodyOverflow: snap.dom.overflow.bodyScroll - snap.dom.overflow.viewport,
            uncaughtExceptions: cdp.exceptions.length,
            consoleErrorCount: cdp.consoleErrors.length,
          },
          operations: [
            { name: 'ui:theme-settings', executed: true, theme },
            { name: 'ui:viewport', executed: true, width, height: width === 390 ? 900 : 1000 },
            { name: 'ui:open-context-tab', executed: true, sessionId: targetSessionId },
            { name: 'ui:screenshot', executed: true, file: shotRel },
          ],
          evidence: evidencePaths.map(file => rel(run, runPath(run, file))),
        }
        emitCase(ctx, result)
        emitted.add(caseId)
        groupEvidence.push(shotRel)
      }
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await sleep(300)
    try { await setTheme(cdp, '跟随系统') } catch { /* restore preference is best effort; evidence already captured */ }
    writeEvidence(run, 'ui/console-summary.json', { uncaughtExceptions: cdp.exceptions, consoleErrors: cdp.consoleErrors })
    if (cdp.exceptions.length > 0) assert.fail(`uncaught page exceptions: ${JSON.stringify(cdp.exceptions)}`)
  } catch (error) {
    const errorEvidence = []
    try {
      const file = 'ui/error.json'
      writeEvidence(run, file, { error: String(error?.stack ?? error), cases: [...emitted] })
      errorEvidence.push(rel(run, runPath(run, file)))
    } catch { /* evidence collection is best effort */ }
    for (const caseId of cases) {
      if (emitted.has(caseId)) continue
      const kind = caseId === 'ui-session-empty' ? 'session-switch' : 'viewport-theme'
      emitCase(ctx, {
        caseId, kind: 'ui', scope: 'session', status: '失败',
        command: `dedicated Chrome/CDP ${caseId} on engineering-check`,
        expected: '真实浏览器验收通过且提供截图、DOM 与 API 证据',
        actual: { error: String(error?.stack ?? error) },
        operations: [{ name: `ui:${kind}`, executed: true, status: 'failed' }],
        evidence: errorEvidence.length ? errorEvidence : [],
      })
      emitted.add(caseId)
    }
    throw error
  } finally {
    try { if (cdp) { await cdp.send('Browser.close') } } catch { /* browser may have disconnected */ }
    try { if (cdp?.ws) cdp.ws.close() } catch { /* ignore */ }
    await sleep(500)
    try { await cleanup(run) } catch (error) { console.error(error.message) }
  }
}

main().catch(error => { console.error(error.stack ?? error); process.exitCode = 1 })
