import type { EmbeddingPort, RerankPort } from '@morning-start/dsh-context-memory-sdk'

export interface MemoryHttpAdapterInput {
  readonly config?: unknown
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly fetchImpl?: typeof fetch
}

export interface MemoryHttpPorts {
  readonly embedding?: EmbeddingPort
  readonly rerank?: RerankPort
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function numberOr(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function readConfig(input: MemoryHttpAdapterInput, kind: 'embedding' | 'rerank'): Record<string, unknown> {
  const raw = asObject(input.config)
  const section = asObject(raw[kind])
  const env = input.env ?? process.env
  const prefix = kind === 'embedding' ? 'DSH_CONTEXT_EMBEDDING' : 'DSH_CONTEXT_RERANK'
  const headers = asObject(section['headers'])
  const mergedHeaders: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) if (typeof value === 'string') mergedHeaders[key] = value
  const apiKeyEnv = text(section['apiKeyEnv'])
  const apiKey = text(section['apiKey'])
    || (apiKeyEnv !== '' ? text(env[apiKeyEnv]) : '')
    || text(env[`${prefix}_API_KEY`])
  return {
    url: text(section['url']) || text(env[`${prefix}_URL`]),
    model: text(section['model']) || text(env[`${prefix}_MODEL`]),
    apiKey,
    headers: mergedHeaders,
    timeoutMs: numberOr(section['timeoutMs'], 20_000),
  }
}

async function postJson(fetchImpl: typeof fetch, url: string, config: Record<string, unknown>, body: unknown): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), numberOr(config['timeoutMs'], 20_000))
  timer.unref?.()
  const headers: Record<string, string> = { ...asObject(config['headers']) as Record<string, string>, 'content-type': 'application/json' }
  const apiKey = text(config['apiKey'])
  if (apiKey !== '') headers['authorization'] = `Bearer ${apiKey}`
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`HTTP ${response.status}${detail !== '' ? `: ${detail.slice(0, 300)}` : ''}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

function embeddingVectors(result: unknown): unknown[] {
  if (Array.isArray(result)) return result
  const record = asObject(result)
  if (Array.isArray(record['data'])) {
    return record['data'].map((row) => {
      const entry = asObject(row)
      return entry['embedding'] ?? entry['vector']
    })
  }
  for (const key of ['vectors', 'embeddings']) if (Array.isArray(record[key])) return record[key] as unknown[]
  return []
}

function rerankResults(result: unknown): { results: { index: number; score: number }[] } {
  const record = asObject(result)
  const rows = Array.isArray(result) ? result : Array.isArray(record['results']) ? record['results'] : Array.isArray(record['data']) ? record['data'] : []
  const results: { index: number; score: number }[] = []
  for (let position = 0; position < rows.length; position += 1) {
    const row = asObject(rows[position])
    const index = Number(row['index'] ?? row['id'] ?? position)
    const score = Number(row['relevance_score'] ?? row['score'] ?? row['relevance'] ?? 0)
    if (Number.isInteger(index) && Number.isFinite(score)) results.push({ index, score })
  }
  return { results }
}

/**
 * Optional HTTP adapters for hosts without a native embedding/rerank service.
 * Endpoints are full URLs in config embedding/rerank or DSH_CONTEXT_* env vars.
 * Fetch/parse failures throw; the recaller already treats port failures as absent.
 */
export function createMemoryHttpPorts(input: MemoryHttpAdapterInput = {}): MemoryHttpPorts {
  const fetchImpl = input.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  if (fetchImpl === undefined) return {}
  const embeddingConfig = readConfig(input, 'embedding')
  const rerankConfig = readConfig(input, 'rerank')
  const embedding: EmbeddingPort | undefined = text(embeddingConfig['url']) === ''
    ? undefined
    : {
        async embed(texts, options) {
          const result = await postJson(fetchImpl, text(embeddingConfig['url']), embeddingConfig, {
            ...(text(embeddingConfig['model']) !== '' ? { model: text(embeddingConfig['model']) } : {}),
            input: [...texts],
            ...(options?.purpose !== undefined ? { purpose: options.purpose } : {}),
          })
          return embeddingVectors(result)
        },
      }
  const rerank: RerankPort | undefined = text(rerankConfig['url']) === ''
    ? undefined
    : {
        async rerank(request) {
          const result = await postJson(fetchImpl, text(rerankConfig['url']), rerankConfig, {
            ...(text(rerankConfig['model']) !== '' ? { model: text(rerankConfig['model']) } : {}),
            query: request.query,
            documents: [...request.documents],
            top_k: request.topK,
          })
          return rerankResults(result)
        },
      }
  return {
    ...(embedding !== undefined ? { embedding } : {}),
    ...(rerank !== undefined ? { rerank } : {}),
  }
}
