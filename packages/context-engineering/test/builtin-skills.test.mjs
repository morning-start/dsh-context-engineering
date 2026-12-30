import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BUILTIN_PROVIDER_IDS,
  BUILTIN_PROVIDER_PACKS,
  registerDeclaredSkills,
} from '@morning-start/dsh-context-engineering/provider'

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const providersRoot = join(packageDir, 'providers')
const providerManifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))

test('bundle metadata ships migrated provider skills and their notices', () => {
  for (const entry of ['dist', 'providers', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(providerManifest.files.includes(entry), `files is missing ${entry}`)
  }
  assert.equal(providerManifest.license, 'MIT')
  assert.ok(existsSync(join(packageDir, 'LICENSE')))
  assert.match(readFileSync(join(packageDir, 'THIRD_PARTY_NOTICES.md'), 'utf8'), /Apache License 2\.0[\s\S]*Sidegraph/)
  assert.ok(existsSync(join(providersRoot, 'sidegraph', 'LICENSE')))
  assert.ok(existsSync(join(providersRoot, 'codegraph', 'LICENSE')))
})

test('compiled bundle catalog resolves all built-in skills from the package asset root', async () => {
  assert.equal(BUILTIN_PROVIDER_IDS.length, 8)
  assert.equal(BUILTIN_PROVIDER_PACKS.length, 8)
  assert.equal(BUILTIN_PROVIDER_PACKS.reduce((total, entry) => total + (entry.manifest.skills?.length ?? 0), 0), 21)

  const expected = new Map([
    ['context-mode', 1],
    ['codegraph', 1],
    ['context7', 1],
    ['deepwiki', 1],
    ['serena', 1],
    ['sidegraph', 14],
    ['cocoindex-code', 1],
    ['context-engineering', 1],
  ])
  for (const [id, count] of expected) {
    assert.equal(BUILTIN_PROVIDER_IDS.includes(id), true, id)
    assert.equal(BUILTIN_PROVIDER_PACKS.find((entry) => entry.manifest.id === id)?.manifest.skills?.length, count, id)
  }

  let files = 0
  for (const entry of BUILTIN_PROVIDER_PACKS) {
    for (const skillPath of entry.manifest.skills ?? []) {
      const pathFromRoot = relative(providersRoot, skillPath)
      assert.equal(isAbsolute(pathFromRoot), false, skillPath)
      assert.equal(pathFromRoot.startsWith('..'), false, `${skillPath} escapes ${providersRoot}`)
      assert.equal(existsSync(join(skillPath, 'SKILL.md')), true, skillPath)
      files += 1
    }
  }
  assert.equal(files, 21)

  const sidegraph = BUILTIN_PROVIDER_PACKS.find((entry) => entry.manifest.id === 'sidegraph')
  assert.equal(readdirSync(join(providersRoot, 'sidegraph', 'skills')).filter((name) => existsSync(join(providersRoot, 'sidegraph', 'skills', name, 'SKILL.md'))).length, 14)
  assert.equal(sidegraph.manifest.skillPrefix, 'sidegraph-')
  assert.match(sidegraph.manifest.skillNote, /\{\{server\}\}/)

  const registered = []
  for (const entry of BUILTIN_PROVIDER_PACKS) {
    await registerDeclaredSkills(
      entry,
      { register: (skill) => { registered.push(skill); return () => {} } },
      [],
      false,
    )
  }
  assert.equal(registered.length, 21)
  assert.equal(new Set(registered.map((skill) => skill.name)).size, 21)
  assert.ok(registered.every((skill) => skill.path === undefined || existsSync(skill.path)))
  assert.ok(registered.every((skill) => !/\{\{(?:server|tool:[A-Za-z0-9_.-]+)\}\}/.test(skill.content)))
})
