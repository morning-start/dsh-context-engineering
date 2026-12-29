import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const coreRoots = [
  'packages/context-core/src',
  'packages/context-compression/src',
  'packages/context-memory/src',
  'packages/context-provider/src',
  'packages/context-tool-output/src',
  'packages/context-store/src',
  'packages/context-strategy-loader/src',
  'sdk',
]

function sourceFiles(root) {
  const out = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(path))
    else if (entry.name.endsWith('.ts')) out.push(path)
  }
  return out
}

test('core packages do not import the DSH adapter, DSH runtime or host plugin context', () => {
  const violations = []
  for (const root of coreRoots) {
    for (const file of sourceFiles(resolve(repoRoot, root))) {
      const text = readFileSync(file, 'utf8')
      const name = relative(repoRoot, file)
      if (/DshPluginContext/.test(text)) violations.push(`${name}: DshPluginContext`)
      if (/export\s+(?:async\s+)?function\s+apply\b/.test(text)) violations.push(`${name}: host row apply export`)
      const importPattern = /(?:from\s*|import\s*\()\s*['"]([^'"]+)['"]/g
      for (const match of text.matchAll(importPattern)) {
        const specifier = match[1]
        if (specifier === '@morning-start/dsh-context-dsh-adapter' || specifier.startsWith('@deepseek-ai/')) {
          violations.push(`${name}: import ${specifier}`)
        }
      }
    }
  }
  assert.deepEqual(violations, [])
})

test('adapter owns the DSH-specific strings that must not leak into core packages', () => {
  const adapterRoot = resolve(repoRoot, 'packages/context-dsh-adapter/src')
  const files = sourceFiles(adapterRoot)
  const text = files.map((file) => readFileSync(file, 'utf8')).join('\n')
  assert.match(text, /agent\/pre-step/)
  assert.match(text, /tools\/post-execute/)
  assert.match(text, /DshPluginContext/)
  assert.match(text, /@deepseek-ai\/dsh-scope|mcpClientHost|agent\/turn-stopping/)
})
