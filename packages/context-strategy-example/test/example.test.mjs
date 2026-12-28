import test from 'node:test'
import assert from 'node:assert/strict'
import { contextStrategyPackage, toolOutputSecretRedaction } from '../dist/index.js'

test('example package exposes a manifest and a strategy that redacts without direct writes', async () => {
  assert.equal(contextStrategyPackage.manifest.id, 'context-strategy-example')
  assert.equal(contextStrategyPackage.strategies[0].id, 'tool-output-secret-redaction')
  const input = {
    id: 'tool:session:call',
    source: 'tool',
    kind: 'tool-output',
    content: 'token=SECRET_ABC123 and secret=SECRET_XYZ',
    tokens: 10,
    priority: 50,
    scope: 'session',
    recoverable: true,
  }
  const proposal = await toolOutputSecretRedaction.plan({ stage: 'tool-output', item: input, budget: { limitTokens: 100 } }, {})
  assert.equal(proposal.ops.length, 1)
  const op = proposal.ops[0]
  assert.equal(op.type, 'replace')
  assert.equal(op.item.content, 'token=[REDACTED] and secret=[REDACTED]')
  assert.deepEqual(op.item.derivedFrom, [input.id])
  assert.equal(op.item.id, `${input.id}:redacted`)
  // context-store runs at order 10; redaction must happen before it so the
  // pointer preview is produced from redacted content.
  assert.ok(toolOutputSecretRedaction.order < 10)

  const custom = await toolOutputSecretRedaction.plan({
    stage: 'tool-output',
    item: input,
    settings: { replacement: '***' },
    budget: { limitTokens: 100 },
  }, {})
  assert.equal(custom.ops[0].item.content, 'token=*** and secret=***')
})
