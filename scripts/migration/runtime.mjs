// B2 safety boundary. Importable by headless/ui; importing never boots a host.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { startMock, DUMMY_KEY } from './mock-model.mjs';

export const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const RUN_ROOT = path.join(ROOT, 'tmp', 'migration-closure');
export const sha256 = data => createHash('sha256').update(data).digest('hex');
const OWNED = new WeakMap();
const fail = (code, message) => Object.assign(new Error(message), { code });
const readJSON = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const canonical = p => fs.realpathSync.native(path.resolve(p));
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Reject traversal, root itself, symlinks/junctions, and indirect escapes before IO. */
export function assertWithin(root, target, { allowRoot = false } = {}) {
  root = path.resolve(root); target = path.resolve(target);
  const rel = path.relative(root, target);
  if ((!rel && !allowRoot) || rel.startsWith(`..${path.sep}`) || rel === '..' || path.isAbsolute(rel)) throw fail('directory-boundary', `outside owned directory: ${target}`);
  let current = target;
  while (true) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw fail('directory-boundary', `symbolic link boundary: ${current}`);
    if (same(current, root)) break;
    const parent = path.dirname(current);
    if (same(parent, current)) throw fail('directory-boundary', 'invalid root');
    current = parent;
  }
  if (fs.existsSync(root)) {
    const actualRoot = canonical(root);
    let existing = target;
    while (!fs.existsSync(existing)) existing = path.dirname(existing);
    const real = canonical(existing);
    const rr = path.relative(actualRoot, real);
    if (rr === '..' || rr.startsWith(`..${path.sep}`) || path.isAbsolute(rr)) throw fail('directory-boundary', 'realpath escaped root');
  }
  return target;
}

export function createRun({ run, runId, root = ROOT } = {}) {
  root = canonical(root);
  const base = path.join(root, 'tmp', 'migration-closure');
  // Verify every parent from workspace, including tmp, before mkdir.
  assertWithin(root, base);
  fs.mkdirSync(base, { recursive: true });
  const id = runId ?? `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/.test(id)) throw fail('run-identity', 'invalid run ID');
  const directory = assertWithin(base, run ? path.resolve(root, run) : path.join(base, id));
  if (fs.existsSync(directory)) throw fail('run-identity', 'run exists; use openRun to verify existing identity');
  fs.mkdirSync(directory);
  const identity = { schemaVersion: 1, runId: path.basename(directory), nonce: randomUUID(), root, directory, createdAt: new Date().toISOString(), ownerPid: process.pid, modelMode: 'mock' };
  fs.writeFileSync(path.join(directory, 'identity.json'), JSON.stringify(identity, null, 2), { flag: 'wx' });
  return { ...identity, records: [], children: new Set(), resources: new Set() };
}

export function openRun(run, { root = ROOT, nonce } = {}) {
  const base = path.join(canonical(root), 'tmp', 'migration-closure');
  const directory = assertWithin(base, path.resolve(root, run));
  const identityFile = assertWithin(directory, path.join(directory, 'identity.json'));
  const identity = readJSON(identityFile);
  if (identity.schemaVersion !== 1 || identity.runId !== path.basename(directory) || !same(identity.directory, directory) || !same(identity.root, canonical(root)) || !identity.nonce || (nonce && nonce !== identity.nonce)) throw fail('run-identity', 'run identity mismatch');
  return { ...identity, records: [], children: new Set(), resources: new Set() };
}
export function verifyRun(run) {
  openRun(run.directory, { root: run.root, nonce: run.nonce });
  return run;
}
export function runPath(run, relative) {
  verifyRun(run);
  if (typeof relative !== 'string' || path.isAbsolute(relative)) throw fail('directory-boundary', 'relative evidence path required');
  return assertWithin(run.directory, path.join(run.directory, relative));
}
export function writeEvidence(run, relative, data) {
  const target = runPath(run, relative);
  if (relative === 'identity.json') throw fail('run-identity', 'identity is immutable');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, typeof data === 'string' || Buffer.isBuffer(data) ? data : `${JSON.stringify(data, null, 2)}\n`);
  return evidence(run, relative);
}
export function evidence(run, relative) {
  const target = runPath(run, relative);
  if (!fs.statSync(target).isFile()) throw fail('missing-evidence', 'evidence is not a file');
  return { path: relative.split(path.sep).join('/'), sha256: sha256(fs.readFileSync(target)), bytes: fs.statSync(target).size };
}
export function record(run, entry) {
  verifyRun(run);
  const row = { runId: run.runId, modelMode: 'mock', at: new Date().toISOString(), ...entry };
  if (row.runId !== run.runId || !['pass', 'fail', 'blocked', 'info'].includes(row.status)) throw fail('run-identity', 'invalid record identity/status');
  // Evidence hashes are computed from actual files, never trusted caller hashes.
  row.evidence = (entry.evidence ?? []).map(e => evidence(run, typeof e === 'string' ? e : e.path));
  fs.appendFileSync(runPath(run, 'records.ndjson'), `${JSON.stringify(row)}\n`);
  run.records.push(row);
  return row;
}

export async function withTimeout(operation, ms, label = 'operation', onTimeout) {
  if (!Number.isFinite(ms) || ms <= 0) throw fail('timeout', 'positive timeout required');
  let timer;
  let settled = false;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        settled = true;
        Promise.resolve().then(() => onTimeout?.()).then(() => reject(fail('timeout', `${label} timed out after ${ms}ms`)), reject);
      }, ms);
      Promise.resolve().then(() => typeof operation === 'function' ? operation() : operation).then(
        value => { if (!settled) { settled = true; resolve(value); } },
        error => { if (!settled) { settled = true; reject(error); } }
      );
    });
  } finally { clearTimeout(timer); }
}

/** Always explicit fd/inherit stdio. Ownership is an unforgeable live ChildProcess reference. */
export function spawnOwned(run, executable, args = [], options = {}) {
  verifyRun(run);
  const label = options.label ?? `child-${randomUUID().slice(0, 8)}`;
  if (!/^[a-zA-Z0-9._-]+$/.test(label)) throw fail('run-identity', 'invalid child label');
  if (options.shell) throw fail('process-ownership', 'shell wrappers hide child ownership; launch executable directly');
  const stdout = runPath(run, `${label}.stdout.log`);
  const stderr = runPath(run, `${label}.stderr.log`);
  const outFd = fs.openSync(stdout, 'a'); const errFd = fs.openSync(stderr, 'a');
  let child;
  try { child = spawn(executable, args, { cwd: options.cwd ?? run.root, env: { ...process.env, ...options.env, MIGRATION_RUN_ID: run.runId, MIGRATION_RUN_NONCE: run.nonce }, windowsHide: true, stdio: ['ignore', outFd, errFd], shell: false }); }
  finally { fs.closeSync(outFd); fs.closeSync(errFd); }
  let settle;
  const completion = new Promise(resolve => { settle = resolve; });
  const owner = { runId: run.runId, nonce: run.nonce, child, pid: child.pid, executable, args, startedAt: new Date().toISOString(), exited: false, completion, stdout, stderr };
  OWNED.set(child, owner); run.children.add(child);
  child.once('error', error => { owner.exited = true; settle({ code: null, signal: null, error }); });
  child.once('exit', (code, signal) => { owner.exited = true; settle({ code, signal }); });
  writeEvidence(run, `${label}.process.json`, { runId: run.runId, nonce: run.nonce, pid: child.pid, executable, args, startedAt: owner.startedAt });
  return child;
}
export async function stopOwned(run, child, { timeoutMs = 5000 } = {}) {
  verifyRun(run);
  const owner = OWNED.get(child);
  if (!owner || owner.child !== child || owner.runId !== run.runId || owner.nonce !== run.nonce || owner.pid !== child.pid || !run.children.has(child)) throw fail('process-ownership', 'not a child owned by this run');
  if (!owner.exited) {
    if (!Number.isSafeInteger(child.pid) || child.pid === process.pid) throw fail('process-ownership', 'unsafe PID');
    // Never kill an index PID or a process tree. Live handle must still be unresolved.
    child.kill('SIGTERM');
    try { await withTimeout(owner.completion, timeoutMs, 'owned child shutdown'); }
    catch (error) {
      if (error.code !== 'timeout') throw error;
      if (!owner.exited) child.kill('SIGKILL');
      await withTimeout(owner.completion, timeoutMs, 'owned child forced shutdown');
    }
  }
  run.children.delete(child);
}
export async function waitOwned(run, child, { timeoutMs = 60000, allowNonzero = false } = {}) {
  const owner = OWNED.get(child);
  if (!owner || owner.nonce !== run.nonce || !run.children.has(child)) throw fail('process-ownership', 'unknown child');
  const result = await withTimeout(owner.completion, timeoutMs, 'child', () => stopOwned(run, child));
  if (result.error) throw result.error;
  if (!allowNonzero && result.code !== 0) throw fail('child-exit', `child exited ${result.code ?? result.signal}; logs: ${owner.stderr}`);
  return { ...result, stdout: owner.stdout, stderr: owner.stderr, pid: owner.pid };
}
export async function runCommand(run, executable, args, options = {}) {
  return waitOwned(run, spawnOwned(run, executable, args, options), options);
}
export async function cleanup(run, { remove = [] } = {}) {
  verifyRun(run);
  const errors = [];
  for (const resource of [...run.resources].reverse()) { try { await resource.close(); run.resources.delete(resource); } catch (e) { errors.push(e); } }
  for (const child of [...run.children]) { try { await stopOwned(run, child); } catch (e) { errors.push(e); } }
  for (const relative of remove) {
    try { const target = runPath(run, relative); if (relative === 'identity.json') throw fail('run-identity', 'cannot remove identity'); fs.rmSync(target, { recursive: true, force: true }); }
    catch (e) { errors.push(e); }
  }
  if (errors.length) throw new AggregateError(errors, 'cleanup failed');
}
export function installCleanup(run) {
  const handlers = new Map();
  for (const signal of ['SIGINT', 'SIGTERM']) { const handler = () => { cleanup(run).catch(e => console.error(e.message)).finally(() => { process.exitCode = 1; }); }; handlers.set(signal, handler); process.once(signal, handler); }
  return () => { for (const [signal, handler] of handlers) process.removeListener(signal, handler); };
}
export async function createMock(run, options = {}) {
  verifyRun(run);
  const mock = await startMock({ ...options, identity: `${run.runId}:${run.nonce}`, runDir: run.directory, logFile: runPath(run, options.log ?? 'mock.requests.ndjson') });
  run.resources.add(mock); return mock;
}
export function renderOverlay(run, { baseURL, contextWindow = 20000, relative = 'profile.patch.yml' } = {}) {
  const url = new URL(baseURL);
  if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:' || !url.port || [3100, 63394].includes(Number(url.port)) || url.pathname !== '/v1' || url.username || url.password || url.search || url.hash) throw fail('mock-url', 'only dedicated loopback mock /v1 URL allowed');
  if (!Number.isSafeInteger(contextWindow) || contextWindow < 1024) throw fail('overlay', 'invalid context window');
  const template = fs.readFileSync(path.join(ROOT, 'scripts', 'migration', 'profile.patch.yml'), 'utf8');
  const text = template.replaceAll('{{MOCK_BASE_URL}}', url.href.replace(/\/$/, '')).replaceAll('{{CONTEXT_WINDOW}}', String(contextWindow));
  if (/\{\{/.test(text)) throw fail('overlay', 'unresolved overlay placeholder');
  writeEvidence(run, relative, text); return runPath(run, relative);
}

export function readSandbox(name = 'engineering-check', root = ROOT) {
  if (name !== 'engineering-check') throw fail('sandbox-identity', 'only approved engineering-check sandbox allowed');
  const index = readJSON(path.join(root, '.dsh-sandbox.json'));
  const sb = index.sandboxes?.[name];
  if (!sb || sb.id !== name || sb.profile !== 'sb-engineering-check' || sb.port !== 3100) throw fail('sandbox-identity', 'sandbox index identity mismatch');
  for (const key of ['home', 'workspace', 'plugin']) if (!path.isAbsolute(sb[key] ?? '') || !fs.statSync(sb[key]).isDirectory()) throw fail('sandbox-identity', `invalid actual ${key}`);
  const expectedHome = path.join(os.tmpdir(), 'dsh-sandboxes', 'engineering-check', 'home');
  if (!same(canonical(sb.home), canonical(expectedHome))) throw fail('sandbox-identity', 'unexpected sandbox home');
  const profileDir = path.join(sb.home, 'profiles', sb.profile);
  const pkg = readJSON(path.join(profileDir, 'package.json'));
  const spec = pkg.dependencies?.['@morning-start/dsh-context-engineering'];
  if (!spec?.startsWith('link:')) throw fail('sandbox-link', 'bundle dependency is not workspace link');
  const link = path.resolve(profileDir, spec.slice(5));
  const expected = path.join(root, 'packages', 'context-engineering');
  if (!same(canonical(link), canonical(expected)) || !same(canonical(sb.plugin), canonical(expected))) throw fail('sandbox-link', 'index/profile package link mismatch');
  const installed = path.join(profileDir, 'node_modules', '@morning-start', 'dsh-context-engineering');
  if (!same(canonical(installed), canonical(expected))) throw fail('sandbox-link', 'actual node_modules link is stale');
  const bundle = readJSON(path.join(expected, 'package.json'));
  const files = [path.join(profileDir, 'package.json'), path.join(profileDir, 'cordis.yml'), path.join(profileDir, 'cordis.patch.yml')];
  return { ...sb, profileDir, packageVersion: bundle.version, actualLink: canonical(installed), configFingerprint: sha256(Buffer.concat(files.map(f => fs.readFileSync(f)))), ignoredIndexPid: sb.listenerPid };
}

// Windows command metadata is collected via explicit files, not default child pipe.
async function powershellJSON(run, script, label) {
  const result = await runCommand(run, 'powershell.exe', ['-NoProfile', '-Command', script], { label: `${label}-${randomUUID().slice(0, 8)}`, timeoutMs: 15000 });
  const text = fs.readFileSync(result.stdout, 'utf8').trim().replace(/^\uFEFF/, '');
  return text ? JSON.parse(text) : null;
}
export async function discoverHost(run) {
  if (process.platform !== 'win32') throw fail('host-platform', 'this approved runner targets installed Windows DSH');
  const source = await powershellJSON(run, '(Get-Command dsh -ErrorAction Stop).Source | ConvertTo-Json -Compress', 'host-command');
  const cmd = fs.readFileSync(source, 'utf8');
  if (!cmd.includes('ELECTRON_RUN_AS_NODE=1') || !cmd.includes('dsh-desktop-host\\lib\\cli.js')) throw fail('host-launcher', 'unknown installed DSH launcher');
  const base = path.dirname(source);
  const executable = path.resolve(base, '..', '..', '..', '..', 'DeepSeek Harness.exe');
  const cli = path.resolve(base, '..', '..', '..', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
  if (!fs.statSync(executable).isFile()) throw fail('host-launcher', 'missing installed executable');
  const result = await runCommand(run, executable, ['--expose-internals', cli, '--version'], { label: `host-version-${randomUUID().slice(0, 8)}`, env: { ELECTRON_RUN_AS_NODE: '1' }, timeoutMs: 15000 });
  const version = fs.readFileSync(result.stdout, 'utf8').trim();
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw fail('host-version', 'invalid host version output');
  return { executable, cli, version, source };
}
export async function listenerIdentity(run, port = 3100) {
  if (port !== 3100) throw fail('listener-boundary', 'only sandbox listener can be inspected');
  const data = await powershellJSON(run, `$c = @(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue); @($c | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_.OwningProcess); [pscustomobject]@{ pid=$p.ProcessId; commandLine=$p.CommandLine; executable=$p.ExecutablePath; createdAt=$p.CreationDate; address=$_.LocalAddress } }) | ConvertTo-Json -Compress`, 'listener-identity');
  return Array.isArray(data) ? data : data ? [data] : [];
}
export async function sandboxFetch(sandbox, resource = '/', { timeoutMs = 10000, token, redirect = 'error', ...options } = {}) {
  if (sandbox.id !== 'engineering-check' || sandbox.port !== 3100 || !resource.startsWith('/') || resource.startsWith('//')) throw fail('http-boundary', 'not an approved sandbox route');
  const url = new URL(resource, 'http://127.0.0.1:3100');
  if (url.origin !== 'http://127.0.0.1:3100') throw fail('http-boundary', 'route escaped sandbox');
  if (token) url.searchParams.set('token', token);
  return fetch(url, { ...options, redirect, signal: AbortSignal.timeout(timeoutMs) });
}

function hostTokenFromOutput(text) {
  const matches = [...text.matchAll(/dsh web: (http:\/\/127\.0\.0\.1:3100\/\?token=[^\s]+)/g)]
  return matches.length ? new URL(matches.at(-1)[1]).searchParams.get('token') : undefined
}

/** Never prints or records the token in evidence summaries. */
export function readSandboxHostToken(run) {
  const log = runPath(run, 'sandbox-host.stdout.log')
  return fs.existsSync(log) ? hostTokenFromOutput(fs.readFileSync(log, 'utf8')) : undefined
}

async function startSandboxHost(run, sb, host) {
  const stdout = runPath(run, 'sandbox-host.stdout.log')
  const stderr = runPath(run, 'sandbox-host.stderr.log')
  fs.writeFileSync(stdout, '')
  fs.writeFileSync(stderr, '')
  const outFd = fs.openSync(stdout, 'a')
  const errFd = fs.openSync(stderr, 'a')
  const args = ['--expose-internals', host.cli, '--profile', sb.profile, '--no-open', '--port', String(sb.port)]
  let child
  try {
    child = spawn(host.executable, args, {
      cwd: sb.workspace,
      env: { ...process.env, DSH_HOME: sb.home, ELECTRON_RUN_AS_NODE: '1' },
      detached: true, windowsHide: true, shell: false, stdio: ['ignore', outFd, errFd],
    })
    child.unref()
  } finally {
    fs.closeSync(outFd)
    fs.closeSync(errFd)
  }
  writeEvidence(run, 'sandbox-host.start.json', {
    runId: run.runId, nonce: run.nonce, pid: child.pid, executable: host.executable,
    args, home: sb.home, profile: sb.profile, port: sb.port, startedAt: new Date().toISOString(),
  })
  let token
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 200))
    token = hostTokenFromOutput(fs.readFileSync(stdout, 'utf8'))
    if (token) break
    if (!Number.isSafeInteger(child.pid) || child.exitCode !== null) break
  }
  if (!token) throw fail('listener-health', `engineering-check did not print an authenticated URL; see ${stdout} and ${stderr}`)
  writeEvidence(run, 'sandbox-host.session.json', { pid: child.pid, token })
  return { token, pid: child.pid }
}

/** Reuse a verified sandbox host; if its port is free, start only this approved isolated profile. */
export async function preflight({ sandbox = 'engineering-check', run, expectedHostVersion, token } = {}) {
  run ??= createRun();
  let launched
  try {
    const sb = readSandbox(sandbox, run.root);
    const host = await discoverHost(run);
    if (expectedHostVersion && expectedHostVersion !== host.version) throw fail('version-mismatch', 'installed host version mismatch');
    let listeners = await listenerIdentity(run);
    let unique = [...new Set(listeners.map(p => p.pid))];
    if (unique.length > 1) throw fail('listener-health', 'ambiguous sandbox listeners');
    if (unique.length === 0) {
      launched = await startSandboxHost(run, sb, host);
      for (let attempt = 0; attempt < 50; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 200))
        listeners = await listenerIdentity(run)
        unique = [...new Set(listeners.map(p => p.pid))]
        if (unique.length === 1) break
      }
    }
    if (unique.length !== 1) throw fail('listener-health', 'approved sandbox listener not found');
    const listener = listeners[0];
    if (!listener.commandLine?.includes(`--profile ${sb.profile}`) || !listener.commandLine.includes(`--port ${sb.port}`) || !listener.executable || !same(canonical(listener.executable), canonical(host.executable))) throw fail('listener-ownership', '3100 belongs to unrelated or unverified process; will not stop it');
    const startFile = runPath(run, 'sandbox-host.start.json');
    if (!fs.existsSync(startFile)) throw fail('listener-provenance', 'no runner launch record for the live host; refusing to trust the sandbox index');
    const start = readJSON(startFile);
    if (start.pid !== listener.pid || !same(start.home, sb.home) || start.profile !== sb.profile || start.port !== sb.port) throw fail('listener-provenance', 'live listener does not match the runner launch record');
    const sessionFile = runPath(run, 'sandbox-host.session.json');
    if (!token && !launched?.token && fs.existsSync(sessionFile)) token = readJSON(sessionFile).token;
    token ??= launched?.token;
    let response
    let body = ''
    let lastError
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const login = await sandboxFetch(sb, '/', { token, redirect: 'manual', timeoutMs: 3000 });
        const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
        if (!cookie) {
          lastError = new Error(`shell login did not issue a session cookie (${login.status})`)
          if (login.status === 401) break
        } else {
          response = await sandboxFetch(sb, '/', { headers: { cookie }, timeoutMs: 3000 });
        }
        if (!response) {
          await new Promise(resolve => setTimeout(resolve, 200));
          continue
        }
        body = await response.text();
        if (response.ok && body.includes('__DSH_BOOT__')) break
        lastError = new Error(`shell returned ${response.status}`)
        if (response.status === 401) break
      } catch (error) {
        lastError = error
      }
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    if (!response) throw lastError ?? fail('listener-health', 'shell did not respond')
    if (!response.ok || !body.includes('__DSH_BOOT__')) throw fail('listener-health', `not a healthy DSH shell (${response.status})`);
    const proof = /globalThis\["__DSH_BOOT__"\]\s*=\s*(\{.*?\})\s*<\/script>/s.exec(body);
    let boot; try { boot = proof && JSON.parse(proof[1]); } catch { /* fail closed below */ }
    const liveVersion = boot?.release?.version;
    if (liveVersion !== host.version) throw fail('version-mismatch', 'live host version missing or differs from installed host');
    if (!Array.isArray(boot.entries) || !boot.entries.some(entry => entry.id === '@morning-start/dsh-context-engineering')) throw fail('listener-provenance', 'live client manifest does not include the bundle bundle');
    const summary = { sandbox: sb.id, home: sb.home, profile: sb.profile, workspace: sb.workspace, actualLink: sb.actualLink, packageVersion: sb.packageVersion, hostVersion: host.version, configFingerprint: sb.configFingerprint, listenerPid: listener.pid, listenerCreatedAt: listener.createdAt, healthy: true, codeRevision: await codeRevision(run) };
    writeEvidence(run, 'preflight.json', summary);
    record(run, { caseId: 'runtime-preflight', status: 'pass', ...summary, evidence: ['preflight.json'] });
    return { run, sandbox: sb, host, summary, token };
  } catch (error) {
    if (launched && Number.isSafeInteger(launched.pid)) {
      try {
        const active = await listenerIdentity(run);
        if (active.length === 1 && active[0].pid === launched.pid) process.kill(launched.pid, 'SIGTERM');
      } catch { /* never stop an unverified PID */ }
    }
    record(run, { caseId: 'runtime-preflight', status: 'blocked', actual: { code: error.code ?? 'preflight', message: error.message } });
    throw error;
  }
}

/** Stop only the host proven by this run's launch record and current listener identity. */
export async function stopRecordedSandboxHost(run) {
  const startFile = runPath(run, 'sandbox-host.start.json')
  if (!fs.existsSync(startFile)) throw fail('listener-provenance', 'no runner launch record for the live host')
  const start = readJSON(startFile)
  let active = await listenerIdentity(run)
  if (active.length === 0) return { stopped: false, pid: start.pid }
  if (active.length !== 1) throw fail('listener-health', 'ambiguous sandbox listeners')
  const listener = active[0]
  if (listener.pid !== start.pid || !listener.commandLine?.includes(`--profile ${start.profile}`) || !listener.commandLine.includes(`--port ${start.port}`) || !listener.executable || !same(canonical(listener.executable), canonical(start.executable))) throw fail('listener-ownership', 'listener does not match the run launch record; will not stop it')
  process.kill(listener.pid, 'SIGTERM')
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 200))
    active = await listenerIdentity(run)
    if (active.length === 0) return { stopped: true, pid: listener.pid }
  }
  throw fail('listener-health', 'recorded sandbox host did not stop')
}
export async function codeRevision(run) {
  const result = await runCommand(run, 'git', ['rev-parse', 'HEAD'], { label: `revision-${randomUUID().slice(0, 6)}`, timeoutMs: 10000 });
  return fs.readFileSync(result.stdout, 'utf8').trim();
}
/** Caller must first obtain successful preflight. No implicit host start or profile creation. */
export async function runCLI(context, args, { profile, patch, timeoutMs = 120000, label = 'headless', dshHome, cwd, ...options } = {}) {
  if (!context?.summary?.healthy || context.sandbox?.id !== 'engineering-check') throw fail('preflight-required', 'successful real preflight required');
  const selected = profile ?? context.sandbox.profile;
  const home = dshHome ? path.resolve(dshHome) : context.sandbox.home;
  if (dshHome) {
    assertWithin(context.run.directory, home, { allowRoot: true });
    if (!fs.existsSync(home) || !fs.statSync(home).isDirectory()) throw fail('profile-missing', 'copied home does not exist inside the run');
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(selected) || !fs.existsSync(path.join(home, 'profiles', selected, 'package.json'))) throw fail('profile-missing', 'requested isolated profile does not exist');
  if (patch) assertWithin(context.run.directory, patch);
  const workDir = cwd ? path.resolve(cwd) : context.sandbox.workspace;
  let insideWorkspace = false
  let insideRun = false
  try { assertWithin(context.sandbox.workspace, workDir, { allowRoot: true }); insideWorkspace = true } catch { /* checked below */ }
  try { assertWithin(context.run.directory, workDir, { allowRoot: true }); insideRun = true } catch { /* checked below */ }
  if (!insideWorkspace && !insideRun) throw fail('directory-boundary', 'CLI cwd must stay inside the sandbox workspace or this run');
  const launcherArgs = ['--expose-internals', context.host.cli, '--profile', selected, ...(patch ? ['--patch', patch] : []), ...args];
  return runCommand(context.run, context.host.executable, launcherArgs, { ...options, label, timeoutMs, cwd: workDir, env: { ...options.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: home, MIGRATION_MOCK_KEY: DUMMY_KEY } });
}

export async function selfTest() {
  const run = createRun({ runId: `self-test-${randomUUID()}` });
  const checks = [];
  const negative = async (name, action, code) => { await assert.rejects(async () => action(), error => !code || error.code === code); checks.push(name); };
  const uninstall = installCleanup(run);
  try {
    await negative('directory traversal', () => runPath(run, '../escape'), 'directory-boundary');
    await negative('directory root', () => assertWithin(run.directory, run.directory), 'directory-boundary');
    await negative('identity forgery', () => openRun(run.directory, { nonce: 'forged' }), 'run-identity');
    await negative('run object forgery', () => verifyRun({ ...run, nonce: 'forged' }), 'run-identity');
    await negative('identity overwrite refused', () => writeEvidence(run, 'identity.json', '{}'), 'run-identity');
    await negative('absolute evidence path refused', () => runPath(run, path.join(run.directory, 'probe')), 'directory-boundary');
    const link = runPath(run, 'escape-link');
    fs.symlinkSync(run.root, link, process.platform === 'win32' ? 'junction' : 'dir');
    await negative('junction escape refused', () => runPath(run, 'escape-link/package.json'), 'directory-boundary');
    fs.unlinkSync(link);
    await negative('PID/index ownership forgery', () => stopOwned(run, { pid: process.pid }), 'process-ownership');
    await negative('unknown child wait', () => waitOwned(run, { pid: 1 }), 'process-ownership');
    await negative('protected user GUI', () => sandboxFetch({ id: 'engineering-check', port: 63394 }), 'http-boundary');
    await negative('reserved mock port', () => startMock({ port: 3100 }));
    await negative('external mock log', () => startMock({ runDir: run.directory, logFile: path.join(run.directory, '..', 'escape.log') }));
    await negative('overlay external URL', () => renderOverlay(run, { baseURL: 'https://example.com/v1' }), 'mock-url');
    const child = spawnOwned(run, process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { label: 'timeout-child' });
    await negative('actual child timeout and cleanup', () => waitOwned(run, child, { timeoutMs: 200 }), 'timeout');
    assert.equal(OWNED.get(child).exited, true); assert.equal(run.children.has(child), false);
    const badChild = spawnOwned(run, process.execPath, ['-e', 'process.exit(7)'], { label: 'nonzero-child' });
    await negative('nonzero exit rejected', () => waitOwned(run, badChild), 'child-exit');
    const mock = await createMock(run, { steps: [{ content: 'NON_SSE_OK', usage: { prompt_tokens: 11, completion_tokens: 3 } }, { tool: 'read', arguments: { file_path: 'probe.txt' } }, { tool: 'not_exposed' }], maxRequests: 3 });
    const request = (body, auth = true) => fetch(`${mock.baseURL}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${DUMMY_KEY}` } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    assert.equal((await request({ messages: [] }, false)).status, 401);
    assert.equal((await request('{bad')).status, 400);
    checks.push('mock rejects auth and malformed JSON');
    const normal = await (await request({ messages: [{ role: 'user', content: 'test' }], model: 'migration-mock' })).json();
    assert.equal(normal.choices[0].message.content, 'NON_SSE_OK'); assert.equal(normal.usage.total_tokens, 14);
    checks.push('non-SSE content and controlled usage');
    const streamed = await (await request({ messages: [], tools: [{ type: 'function', function: { name: 'read' } }], stream: true })).text();
    const events = streamed.split('\n\n').filter(Boolean).map(x => x.slice(6));
    assert.equal(events.at(-1), '[DONE]');
    const chunks = events.slice(0, -1).map(JSON.parse);
    assert.equal(chunks.find(c => c.choices[0]?.delta?.tool_calls)?.choices[0].delta.tool_calls[0].function.name, 'read');
    assert.equal(chunks.at(-1).usage.total_tokens, 2040);
    checks.push('SSE tool calls, finish, usage-only chunk and DONE');
    assert.equal((await request({ messages: [], tools: [] })).status, 500);
    assert.equal((await request({ messages: [] })).status, 429);
    checks.push('unadvertised tool and loop guard rejected');
    const health = await (await fetch(`${mock.url}/health`)).json(); assert.equal(health.identity, `${run.runId}:${run.nonce}`);
    const overlay = renderOverlay(run, { baseURL: mock.baseURL }); assert.ok(fs.readFileSync(overlay, 'utf8').includes(mock.baseURL));
    assert.ok(mock.fingerprint());
    assert.equal(fs.readFileSync(mock.logFile, 'utf8').includes(DUMMY_KEY), false);
    checks.push('mock identity, request log SHA, dummy credential redaction, rendered overlay');
    writeEvidence(run, 'disposable.txt', 'owned');
    await negative('cleanup outside directory refused', () => cleanup(run, { remove: ['../escape'] }));
    await cleanup(run, { remove: ['disposable.txt'] });
    assert.equal(fs.existsSync(runPath(run, 'disposable.txt')), false);
    await assert.rejects(fetch(`${mock.url}/health`, { signal: AbortSignal.timeout(500) }));
    checks.push('cleanup closes listener and only removes owned absolute path');
    writeEvidence(run, 'self-test.json', { status: 'pass', checks });
    record(run, { caseId: 'runtime-self-test', status: 'pass', actual: { checks: checks.length }, evidence: ['self-test.json', 'mock.requests.ndjson', 'profile.patch.yml'] });
    return { status: 'pass', checks: checks.length, run: run.directory, evidence: evidence(run, 'self-test.json') };
  } finally { uninstall(); await cleanup(run); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
  try {
    if (process.argv.includes('--self-test')) console.log(JSON.stringify(await selfTest()));
    else if (process.argv.includes('--preflight')) {
      const run = arg('--run') ? (fs.existsSync(path.resolve(ROOT, arg('--run'))) ? openRun(arg('--run')) : createRun({ run: arg('--run') })) : createRun();
      try { const result = await preflight({ run, sandbox: arg('--sandbox') ?? 'engineering-check', expectedHostVersion: arg('--host-version') }); console.log(JSON.stringify(result.summary)); }
      finally { await cleanup(run); }
    } else throw fail('usage', 'use --self-test or --preflight --sandbox engineering-check [--run <run-dir>]');
  } catch (error) { console.error(JSON.stringify({ status: 'blocked', code: error.code ?? 'runtime', message: error.message })); process.exitCode = 1; }
}
