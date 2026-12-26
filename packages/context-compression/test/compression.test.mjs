import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextCore } from '@morning-start/dsh-context-core'
import {
  apply,
  CompressionAlgorithmRegistry,
  CompressionEngine,
  DEFAULT_COMPRESSION_POLICY,
  evaluateCompressionPolicy,
  readCompressionPolicy,
  windowDigestAlgorithm,
  createCompressionService,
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
  assert.deepEqual(service.listAlgorithms().map((a) => a.id), ['window-digest'])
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
  services.set('contextCore', core)
  apply(ctx, { policy: { triggerRatio: 0.5 } })
  const provided = services.get('contextCompression')
  assert.ok(provided)
  assert.equal(provided.policy.triggerRatio, 0.5)
})
