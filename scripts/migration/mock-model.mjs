// Deterministic local integration fixture; never represents model quality or cost.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const DUMMY_KEY = 'migration-local-dummy';
export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, /authorization|api.?key|password|secret|access.?token/i.test(k) ? '[REDACTED]' : redact(v)]));
  return typeof value === 'string' ? value.replace(/Bearer\s+[^\s"]+/gi, 'Bearer [REDACTED]').replaceAll(DUMMY_KEY, '[DUMMY]') : value;
}
export function messageText(message) {
  return typeof message?.content === 'string' ? message.content : (Array.isArray(message?.content)
    ? message.content.map(p => typeof p?.text === 'string' ? p.text : '').join('\n') : '');
}
export function toolResponse(name, args, id = `call_${randomUUID()}`) {
  return { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }] };
}
export function fixtureDecision(request, number, options = {}) {
  if (Array.isArray(options.steps)) {
    const step = options.steps[number - 1];
    if (!step) return { content: options.finalText ?? 'MIGRATION_STEPS_DONE' };
    if (step.tool) return toolResponse(step.tool, step.arguments ?? {});
    return { content: step.content ?? '', usage: step.usage };
  }
  const texts = (request.messages ?? []).filter(m => m.role === 'tool').map(messageText);
  const tools = (request.tools ?? []).map(t => t.function?.name ?? t.name);
  const marker = options.marker ?? 'MIGRATION_ORIGINAL_MARKER';
  if (options.scenario === 'tool') {
    const original = texts.find(t => t.includes(marker));
    if (original) return { content: `MIGRATION_RETRIEVE_OK ${marker}` };
    const pointer = texts.find(t => t.includes('[context-store]'));
    const match = pointer && /"id"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(pointer);
    if (match && tools.includes('context_retrieve')) return toolResponse('context_retrieve', { id: JSON.parse(match[1]) });
    if (number === 1 && tools.includes('read') && options.filePath) return toolResponse('read', { file_path: options.filePath });
    return { content: 'MIGRATION_SETUP_NOT_READY' };
  }
  return { content: options.finalText ?? 'MIGRATION_MOCK_OK' };
}
function usageOf(input) {
  const prompt_tokens = input?.prompt_tokens ?? 2000;
  const completion_tokens = input?.completion_tokens ?? 40;
  if (![prompt_tokens, completion_tokens].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error('invalid mock usage');
  return { ...input, prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens };
}

/** In-process fixture with an ephemeral loopback port by default. close() is idempotent. */
export async function startMock(options = {}) {
  const port = options.port ?? 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535 || [3100, 63394].includes(port)) throw new Error('reserved/invalid mock port');
  const identity = options.identity ?? randomUUID();
  const logFile = options.logFile && path.resolve(options.logFile);
  if (logFile) {
    if (!options.runDir || !path.isAbsolute(options.runDir)) throw new Error('mock log needs absolute runDir');
    const rel = path.relative(options.runDir, logFile);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('mock log outside run');
    // Callers cannot redirect logs through an existing symbolic-link parent.
    let parent = path.dirname(logFile);
    while (parent !== path.dirname(options.runDir)) {
      if (fs.existsSync(parent) && fs.lstatSync(parent).isSymbolicLink()) throw new Error('mock log symlink boundary');
      if (parent === options.runDir) break;
      parent = path.dirname(parent);
    }
    if (fs.existsSync(logFile) && fs.lstatSync(logFile).isSymbolicLink()) throw new Error('mock log symlink');
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
  }
  let counter = 0;
  let closed = false;
  const requests = [];
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, kind: 'migration-mock', identity, pid: process.pid })); return;
    }
    if (req.method !== 'POST' || !['/v1/chat/completions', '/chat/completions'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    if (options.requireAuth !== false && req.headers.authorization !== `Bearer ${DUMMY_KEY}`) { res.writeHead(401); res.end('dummy credential required'); return; }
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > (options.maxBodyBytes ?? 2 * 1024 * 1024)) { res.writeHead(413); res.end(); return; }
      }
      let request;
      try { request = JSON.parse(body); } catch { res.writeHead(400); res.end('invalid JSON'); return; }
      if (!Array.isArray(request.messages)) { res.writeHead(400); res.end('messages required'); return; }
      const number = ++counter;
      const entry = { at: new Date().toISOString(), identity, requestNumber: number, modelMode: 'mock', request: redact(request),
        tools: (request.tools ?? []).map(t => t.function?.name ?? t.name), messages: request.messages.map(m => ({ role: m.role, text: redact(messageText(m)) })) };
      requests.push(entry);
      if (logFile) fs.appendFileSync(logFile, `${JSON.stringify(entry)}\n`);
      if (number > (options.maxRequests ?? 32)) { res.writeHead(429); res.end('mock loop guard'); return; }
      const answer = options.decide ? await options.decide(request, number) : fixtureDecision(request, number, options);
      if (answer?.error) { res.writeHead(answer.status ?? 500); res.end(JSON.stringify({ error: answer.error })); return; }
      const usage = usageOf(answer?.usage ?? options.usage);
      const message = { role: 'assistant', content: answer?.content ?? (answer?.tool_calls ? null : ''), ...(answer?.tool_calls ? { tool_calls: answer.tool_calls } : {}) };
      // Refuse to hallucinate a tool not exposed by the actual host request.
      for (const call of message.tool_calls ?? []) if (!entry.tools.includes(call.function.name)) throw new Error(`tool not advertised: ${call.function.name}`);
      const base = { id: `chatcmpl-migration-${number}`, created: Math.floor(Date.now() / 1000), model: request.model ?? 'migration-mock' };
      const finish = message.tool_calls?.length ? 'tool_calls' : 'stop';
      if (request.stream === true) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        const emit = (delta, finish_reason, extra = {}) => res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }], ...extra })}\n\n`);
        emit({ role: 'assistant' }, null);
        if (message.tool_calls?.length) emit({ tool_calls: message.tool_calls.map((c, index) => ({ index, ...c })) }, null);
        else emit({ content: message.content }, null);
        emit({}, finish);
        res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [], usage })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ...base, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage }));
      }
    } catch (error) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: error.message, type: 'mock_fixture_error' } }));
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const address = server.address();
  return { identity, pid: process.pid, port: address.port, url: `http://127.0.0.1:${address.port}`, baseURL: `http://127.0.0.1:${address.port}/v1`, requests, logFile,
    fingerprint: () => logFile && fs.existsSync(logFile) ? createHash('sha256').update(fs.readFileSync(logFile)).digest('hex') : null,
    close: async () => { if (closed) return; closed = true; server.closeAllConnections(); await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
  try {
    const runDir = path.resolve(arg('--run') ?? '.');
    const fixture = arg('--fixture') ? JSON.parse(fs.readFileSync(path.resolve(arg('--fixture')), 'utf8')) : {};
    const mock = await startMock({ ...fixture, runDir, logFile: path.join(runDir, 'mock.requests.ndjson'), port: Number(arg('--port') ?? 0), identity: arg('--identity') });
    console.log(JSON.stringify({ kind: 'migration-mock', pid: mock.pid, port: mock.port, identity: mock.identity, modelMode: 'mock' }));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { mock.close().catch(e => { console.error(e.message); process.exitCode = 1; }); });
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
