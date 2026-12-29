import { readFileSync, existsSync, realpathSync, statSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const implementationStatuses = ['已实现', '部分实现', '未实现', '兼容保留', '未来扩展', '待决']
export const acceptanceStatuses = ['未验证', '通过', '失败', '阻塞']
export const sha256 = data => createHash('sha256').update(data).digest('hex')
export const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
const inside = (root, path) => { const rel = relative(root, path); return rel !== '..' && !rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && !isAbsolute(rel) }

/** Pure validation plus injectable file access; static anchors never count as host execution. */
export function validate({ catalog, summary, run, root = process.cwd(), runDir, complete = false, readText = path => readFileSync(resolve(root, path), 'utf8') }) {
  const errors = []
  const fail = (code, subject, detail) => errors.push({ code, subject, detail })
  if (catalog.schemaVersion !== 1 || summary.schemaVersion !== 1) fail('version-mismatch', 'schema', 'expected version 1')
  const ids = new Set()
  for (const item of summary.items ?? []) {
    if (ids.has(item.id)) fail('invalid-status', item.id, 'duplicate item')
    ids.add(item.id)
    const definition = catalog.items.find(entry => entry.id === item.id)
    if (!definition) { fail('invalid-status', item.id, 'unknown item'); continue }
    if (!implementationStatuses.includes(item.implementationStatus) || !acceptanceStatuses.includes(item.acceptanceStatus)) fail('invalid-status', item.id, 'unknown status')
    if (item.implementationStatus !== definition.implementationStatus || item.milestone !== definition.milestone) fail('invalid-status', item.id, 'baseline mismatch')
    if (!item.nextStep || !Array.isArray(item.evidence)) fail('missing-evidence', item.id, 'nextStep and evidence required')
    if (['待决', '未来扩展'].includes(definition.implementationStatus) && (item.acceptanceStatus === '通过' || item.complete === true)) fail('pending-marked-complete', item.id, 'excluded capability cannot be completed')
    if (item.acceptanceStatus === '通过' && (!complete || !run)) fail('unexecuted-pass', item.id, 'static declarations cannot pass acceptance')
  }
  for (const item of catalog.items) if (!ids.has(item.id)) fail('missing-evidence', item.id, 'missing baseline item')
  for (const requirement of catalog.requirements) if (!catalog.items.some(item => item.requirements.includes(requirement))) fail('missing-evidence', requirement, 'unmapped requirement')
  for (const anchor of catalog.wiring) {
    let text
    try { text = readText(anchor.path) } catch { fail('missing-wiring', anchor.path, 'file absent'); continue }
    for (const token of anchor.contains) if (!text.includes(token)) fail('missing-wiring', anchor.path, token)
  }
  if (!complete) return errors
  if (!run || !runDir || !existsSync(runDir)) { fail('missing-evidence', 'run', 'raw run directory required'); return errors }
  for (const field of ['runId', 'codeRevision', 'hostVersion', 'configFingerprint', 'modelMode']) if (!run[field]) fail('missing-evidence', 'run', field)
  if (run.modelMode !== 'mock') fail('invalid-status', 'modelMode', 'this acceptance requires explicit mock labeling')
  if (summary.runId !== run.runId || summary.codeRevision !== run.codeRevision || summary.hostVersion !== run.hostVersion || summary.configFingerprint !== run.configFingerprint) fail('version-mismatch', 'run', 'summary does not match raw run identity')
  const records = run.cases ?? []
  for (const definition of catalog.cases) {
    const matches = records.filter(entry => entry.caseId === definition.id)
    if (matches.length !== 1) { fail('missing-evidence', definition.id, 'exactly one result required'); continue }
    const record = matches[0]
    if (record.status !== '通过') fail('invalid-status', definition.id, record.status ?? 'missing status')
    if (record.executed !== true || !record.command || !record.expected || !record.actual) fail('unexecuted-pass', definition.id, 'executed command, expected and actual required')
    for (const field of ['runId', 'codeRevision', 'hostVersion', 'configFingerprint', 'modelMode']) if (record[field] !== run[field]) fail('version-mismatch', definition.id, field)
    if (definition.scope && record.scope !== definition.scope) fail('scope-mismatch', definition.id, `expected ${definition.scope}`)
    if (record.kind !== definition.kind) fail('unexecuted-pass', definition.id, 'evidence kind mismatch')
    if (['host', 'ui'].includes(definition.kind) && (!record.operations?.length || !record.operations.every(op => op.executed === true && typeof op.name === 'string' && op.name.length > 0))) fail('unexecuted-pass', definition.id, 'actual host/tool/UI operations required')
    if (!record.evidence?.length) fail('missing-evidence', definition.id, 'raw evidence required')
    for (const evidence of record.evidence ?? []) {
      if (typeof evidence.path !== 'string') { fail('missing-evidence', definition.id, 'invalid path'); continue }
      const path = resolve(runDir, evidence.path)
      if (isAbsolute(evidence.path) || !inside(resolve(runDir), path) || !existsSync(path) || !statSync(path).isFile() || !inside(realpathSync(runDir), realpathSync(path))) { fail('missing-evidence', definition.id, 'unsafe or absent evidence'); continue }
      if (sha256(readFileSync(path)) !== evidence.sha256) fail('missing-evidence', definition.id, 'SHA-256 mismatch')
    }
  }
  for (const item of summary.items) {
    const definition = catalog.items.find(entry => entry.id === item.id)
    if (!definition?.cases.length) continue
    if (item.acceptanceStatus !== '通过' || !definition.cases.every(id => item.evidence.includes(id))) fail('missing-evidence', item.id, 'all mapped cases must pass and be cited')
  }
  return errors
}

export function main(args = process.argv.slice(2)) {
  const complete = args.includes('--complete')
  if (!complete && !args.includes('--static')) throw new Error('use --static or --complete --run <directory>')
  const index = args.indexOf('--run')
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const runDir = index >= 0 && args[index + 1] ? resolve(root, args[index + 1]) : undefined
  const catalog = readJson(resolve(root, 'scripts/migration/cases.json'))
  const summary = readJson(resolve(root, 'docs/verification/migration-closure.json'))
  const run = runDir && existsSync(resolve(runDir, 'run.json')) ? readJson(resolve(runDir, 'run.json')) : undefined
  const errors = validate({ catalog, summary, run, root, runDir, complete })
  console.log(JSON.stringify({ mode: complete ? 'complete' : 'static', note: complete ? 'mock host integration, not model quality' : 'source declarations only; host/UI unverified', items: catalog.items.length, cases: catalog.cases.length, errors }, null, 2))
  return errors.length ? 1 : 0
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main() } catch (error) { console.error(error.message); process.exitCode = 1 }
}
