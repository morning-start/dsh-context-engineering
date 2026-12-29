/**
 * Plugins known to own the same two writers (compression / memory) as the bundle.
 * The bundle reports them as conflicts so the user can disable one side instead
 * of running two automatic writers in one session.
 */
export interface CompetingPluginDefinition {
  readonly id: string
  readonly reason: string
}

export const COMPETING_CONTEXT_PLUGINS: readonly CompetingPluginDefinition[] = Object.freeze([
  { id: 'dsh-headroom', reason: 'owns session-history compression (proxy / compression writer)' },
  { id: 'dsh-active-compression', reason: 'owns automatic session-history compression' },
  { id: 'dsh-gokifu-compact', reason: 'writes compressed digests into session history' },
  { id: 'dsh-gokifu-longmemory', reason: 'writes its own long-term memory claims' },
  { id: 'dsh-context-forge', reason: 'previous compression + memory project; the bundle replaces it' },
  { id: 'dsh-context-enhance', reason: 'previous provider center; the bundle replaces it' },
])

export interface CompetingPluginHit {
  readonly active: string
  readonly known: string
  readonly reason: string
}

function normalizePluginId(value: string): string {
  const trimmed = value.trim().toLowerCase()
  const at = trimmed.lastIndexOf('/')
  return at >= 0 ? trimmed.slice(at + 1) : trimmed
}

/** Compare installed/active plugin ids against the known writers, including scoped package names. */
export function detectCompetingPlugins(activePluginIds: readonly string[]): readonly CompetingPluginHit[] {
  const hits: CompetingPluginHit[] = []
  const seen = new Set<string>()
  for (const active of Array.isArray(activePluginIds) ? activePluginIds : []) {
    if (typeof active !== 'string' || active.trim() === '') continue
    const normalized = normalizePluginId(active)
    const known = COMPETING_CONTEXT_PLUGINS.find((candidate) => candidate.id === normalized || candidate.id === active.trim().toLowerCase())
    if (known === undefined) continue
    const key = `${active}|${known.id}`
    if (seen.has(key)) continue
    seen.add(key)
    hits.push({ active, known: known.id, reason: known.reason })
  }
  return hits
}
