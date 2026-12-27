import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export type PathExists = (path: string) => boolean

function walkUp(start: string, isMarker: (dir: string) => boolean): string | undefined {
  let dir = resolve(start)
  for (let depth = 0; depth < 100; depth += 1) {
    if (isMarker(dir)) return dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

/** Nearest ancestor containing a `.git` marker (file or directory). */
export function findGitRoot(start: string, exists: PathExists = existsSync): string | undefined {
  return walkUp(start, (dir) => exists(join(dir, '.git')))
}

/** Serena root: nearest ancestor with .serena/project.yml or .git, else start. */
export function findSerenaRoot(start: string, exists: PathExists = existsSync): string | undefined {
  return walkUp(start, (dir) => exists(join(dir, '.serena', 'project.yml')) || exists(join(dir, '.git')))
}

/** Bootstrap/project root resolution matching the provider's upstream semantics. */
export function resolveBootstrapRoot(providerId: string, start: string, exists: PathExists = existsSync): string {
  if (providerId === 'codegraph') return findGitRoot(start, exists) ?? start
  if (providerId === 'serena') return findSerenaRoot(start, exists) ?? start
  if (providerId === 'sidegraph' || providerId === 'cocoindex-code') return findGitRoot(start, exists) ?? start
  return start
}
