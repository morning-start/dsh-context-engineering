export interface ContextModeHookRun {
  readonly sessionId: string
  readonly event: string
  readonly fields?: Readonly<Record<string, unknown>>
  readonly cwd?: string
}

export type ContextModeHookRunner = (input: ContextModeHookRun) => Promise<string>

export interface ContextModeToolCall {
  readonly sessionId: string
  readonly toolName: string
  readonly arguments: Readonly<Record<string, unknown>>
  readonly agent?: unknown
}

export type ContextModeSessionCallTool = (input: ContextModeToolCall) => Promise<string>

export interface ContextModeSessionStats {
  readonly prompts: number
  readonly compactions: number
  readonly resumed: number
  readonly sessions: number
  readonly sessionStarted: number
  readonly compactionPending: number
}

interface SessionState {
  sessionStarted: boolean
  compactionPending: boolean
  prompts: number
  compactions: number
  resumed: number
  cwd: string | undefined
}

export interface ContextModeSessionHooks {
  /** Fire-and-forget UserPromptSubmit journal. */
  onPrompt(sessionId: string, prompt: string, cwd?: string): void
  /** Mark that the next pre-step should bring the journal back (SessionStart compact / ctx_resume). */
  onCompaction(sessionId: string, cwd?: string): void
  /** Text blocks to inject into the entering step (once-per-session notice + post-compaction resume). */
  messagesFor(sessionId: string, context?: { readonly cwd?: string; readonly agent?: unknown }): Promise<string[]>
  stats(): ContextModeSessionStats
  sessionStats(sessionId: string): Omit<ContextModeSessionStats, 'sessions'> | null
}

export function createContextModeSessionHooks(options: {
  readonly runHook?: ContextModeHookRunner
  readonly callTool?: ContextModeSessionCallTool
} = {}): ContextModeSessionHooks {
  const sessions = new Map<string, SessionState>()
  const stateOf = (sessionId: string, cwd?: string): SessionState => {
    let state = sessions.get(sessionId)
    if (state === undefined) {
      state = { sessionStarted: false, compactionPending: false, prompts: 0, compactions: 0, resumed: 0, cwd: undefined }
      sessions.set(sessionId, state)
    }
    if (typeof cwd === 'string' && cwd !== '') state.cwd = cwd
    if (sessions.size > 100) {
      const oldest = sessions.keys().next().value
      if (oldest !== undefined && oldest !== sessionId) sessions.delete(oldest)
    }
    return state
  }
  const runHook = options.runHook
  const callTool = options.callTool

  return {
    onPrompt(sessionId: string, prompt: string, cwd?: string): void {
      if (sessionId === '' || typeof prompt !== 'string' || prompt.trim() === '') return
      const state = stateOf(sessionId, cwd)
      state.prompts += 1
      if (runHook === undefined) return
      void Promise.resolve(runHook({
        sessionId,
        event: 'UserPromptSubmit',
        fields: { prompt },
        ...(state.cwd !== undefined ? { cwd: state.cwd } : {}),
      })).catch(() => undefined)
    },
    onCompaction(sessionId: string, cwd?: string): void {
      if (sessionId === '') return
      const state = stateOf(sessionId, cwd)
      state.compactions += 1
      state.compactionPending = true
    },
    async messagesFor(sessionId: string, context = {}): Promise<string[]> {
      if (sessionId === '') return []
      const state = stateOf(sessionId, context.cwd)
      const out: string[] = []
      if (!state.sessionStarted) {
        state.sessionStarted = true
        if (runHook !== undefined) {
          try {
            const notice = await runHook({
              sessionId,
              event: 'SessionStart',
              fields: { source: 'startup' },
              ...(state.cwd !== undefined ? { cwd: state.cwd } : {}),
            })
            if (typeof notice === 'string' && notice !== '') out.push(notice)
          } catch { /* fail-open */ }
        }
      }
      if (state.compactionPending) {
        state.compactionPending = false
        let block = ''
        if (runHook !== undefined) {
          try {
            block = await runHook({
              sessionId,
              event: 'SessionStart',
              fields: { source: 'compact' },
              ...(state.cwd !== undefined ? { cwd: state.cwd } : {}),
            })
          } catch { block = '' }
        }
        if (block === '' && callTool !== undefined) {
          try {
            block = await callTool({
              sessionId,
              toolName: 'ctx_resume',
              arguments: {},
              ...(context.agent !== undefined ? { agent: context.agent } : {}),
            })
          } catch { block = '' }
        }
        if (typeof block === 'string' && block !== '') {
          state.resumed += 1
          out.push(block)
        }
      }
      return out
    },
    stats(): ContextModeSessionStats {
      let prompts = 0
      let compactions = 0
      let resumed = 0
      let sessionStarted = 0
      let compactionPending = 0
      for (const state of sessions.values()) {
        prompts += state.prompts
        compactions += state.compactions
        resumed += state.resumed
        if (state.sessionStarted) sessionStarted += 1
        if (state.compactionPending) compactionPending += 1
      }
      return { prompts, compactions, resumed, sessions: sessions.size, sessionStarted, compactionPending }
    },
    sessionStats(sessionId: string): Omit<ContextModeSessionStats, 'sessions'> | null {
      const state = sessions.get(sessionId)
      if (state === undefined) return null
      return {
        prompts: state.prompts,
        compactions: state.compactions,
        resumed: state.resumed,
        sessionStarted: state.sessionStarted ? 1 : 0,
        compactionPending: state.compactionPending ? 1 : 0,
      }
    },
  }
}
