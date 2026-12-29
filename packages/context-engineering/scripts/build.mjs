/**
 * Build the one published package from the workspace modules.
 *
 * The source packages stay separate for development. The package artifact
 * carries their compiled files under dist/modules/<module>, with every
 * @morning-start/dsh-context-* import rewritten to a relative path inside
 * this package. Consumers therefore install only this package, while the
 * Host rows keep loading as independent DSH plugin modules. The DSH adapter
 * module carries the host layer; the other modules are host-independent core.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(packageDir, '..', '..')
const distDir = join(packageDir, 'dist')
const require = createRequire(import.meta.url)
const tsc = join(dirname(require.resolve('typescript/package.json')), 'lib', 'tsc.js')

/** Built workspace packages that make up the published implementation. */
const modules = [
  { name: 'core', source: 'packages/context-core' },
  { name: 'compression', source: 'packages/context-compression' },
  { name: 'memory', source: 'packages/context-memory' },
  { name: 'provider', source: 'packages/context-provider' },
  { name: 'tool-output', source: 'packages/context-tool-output' },
  { name: 'dsh-adapter', source: 'packages/context-dsh-adapter' },
  { name: 'store', source: 'packages/context-store' },
  { name: 'strategy-loader', source: 'packages/context-strategy-loader' },
  { name: 'sdk', source: 'sdk/context-sdk' },
  { name: 'compression-sdk', source: 'sdk/compression-sdk' },
  { name: 'memory-sdk', source: 'sdk/memory-sdk' },
  { name: 'provider-sdk', source: 'sdk/provider-sdk' },
  { name: 'tool-output-sdk', source: 'sdk/tool-output-sdk' },
]

const packageNames = new Map([
  ['@morning-start/dsh-context-core', 'core'],
  ['@morning-start/dsh-context-compression', 'compression'],
  ['@morning-start/dsh-context-memory', 'memory'],
  ['@morning-start/dsh-context-provider', 'provider'],
  ['@morning-start/dsh-context-tool-output', 'tool-output'],
  ['@morning-start/dsh-context-dsh-adapter', 'dsh-adapter'],
  ['@morning-start/dsh-context-store', 'store'],
  ['@morning-start/dsh-context-strategy-loader', 'strategy-loader'],
  ['@morning-start/dsh-context-sdk', 'sdk'],
  ['@morning-start/dsh-context-compression-sdk', 'compression-sdk'],
  ['@morning-start/dsh-context-memory-sdk', 'memory-sdk'],
  ['@morning-start/dsh-context-provider-sdk', 'provider-sdk'],
  ['@morning-start/dsh-context-tool-output-sdk', 'tool-output-sdk'],
])

const specifierPattern = /(\b(?:from|import)\s*\(?\s*)(['"])(@morning-start\/dsh-context-[a-z-]+)\2/g
const bareInternalImport = /(?:\bfrom\s*\(?|\bimport\s*\(?)\s*['"]@morning-start\/dsh-context-/

for (const module of modules) {
  const entry = join(repoRoot, module.source, 'dist', 'index.js')
  if (!existsSync(entry)) {
    throw new Error(`Missing build output ${entry}. Run "pnpm build" from the repository root first.`)
  }
}

rmSync(distDir, { recursive: true, force: true })
mkdirSync(distDir, { recursive: true })

// Compile the bundle's own entry first, then copy the other modules next to it.
execFileSync(process.execPath, [tsc, '-p', join(packageDir, 'tsconfig.json')], {
  cwd: packageDir,
  stdio: 'inherit',
})

for (const module of modules) {
  const from = join(repoRoot, module.source, 'dist')
  const to = join(distDir, 'modules', module.name)
  cpSync(from, to, {
    recursive: true,
    filter: (source) => !source.endsWith('.map') && !source.endsWith('.tsbuildinfo'),
  })
}

const compiled = [join(distDir, 'modules')]
while (compiled.length > 0) {
  const directory = compiled.pop()
  for (const entry of readdirSync(directory)) {
    const absolute = join(directory, entry)
    const stats = statSync(absolute)
    if (stats.isDirectory()) {
      compiled.push(absolute)
      continue
    }
    if (!absolute.endsWith('.js') && !absolute.endsWith('.d.ts')) continue

    const relativeFile = relative(distDir, absolute).split(sep).join('/')
    const fileDirectory = dirname(relativeFile)
    const source = readFileSync(absolute, 'utf8')
    const rewritten = source.replace(specifierPattern, (match, lead, quote, specifier) => {
      const target = packageNames.get(specifier)
      if (target === undefined) return match
      let relativeSpecifier = relative(fileDirectory, `modules/${target}/index.js`).split(sep).join('/')
      if (!relativeSpecifier.startsWith('.')) relativeSpecifier = `./${relativeSpecifier}`
      return `${lead}${quote}${relativeSpecifier}${quote}`
    })
    if (rewritten !== source) writeFileSync(absolute, rewritten)
    if (bareInternalImport.test(rewritten)) {
      throw new Error(`Unresolved internal package import remains in ${relative(distDir, absolute)}`)
    }
  }
}

const rowFiles = {
  core: join(distDir, 'modules', 'dsh-adapter', 'rows', 'core.js'),
  compression: join(distDir, 'modules', 'dsh-adapter', 'rows', 'compression.js'),
  memory: join(distDir, 'modules', 'dsh-adapter', 'rows', 'memory.js'),
  provider: join(distDir, 'modules', 'dsh-adapter', 'rows', 'provider.js'),
  'tool-output': join(distDir, 'modules', 'dsh-adapter', 'rows', 'tool-output.js'),
}
for (const [subpath, file] of Object.entries(rowFiles)) {
  if (!existsSync(file)) throw new Error(`Missing compiled row module ${subpath}: ${file}`)
}

console.log(`[bundle] built one package with ${modules.length + 1} modules in ${distDir}`)
