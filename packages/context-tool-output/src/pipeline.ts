export interface ToolOutputInput {
  readonly toolName: string
  readonly text: string
  readonly meta?: Readonly<Record<string, unknown>>
}

export interface ToolOutputResult {
  readonly text: string
  readonly changed: boolean
  readonly notes?: readonly string[]
}

export interface ToolOutputInterceptor {
  readonly id: string
  readonly order: number
  intercept(input: ToolOutputInput): ToolOutputResult | undefined | void | Promise<ToolOutputResult | undefined | void>
}

export interface PipelineApplyResult {
  readonly text: string
  readonly changed: boolean
  readonly errors: readonly { readonly interceptorId: string; readonly message: string }[]
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Interceptors run in ascending order; one failure is recorded and skipped. */
export class ToolOutputPipeline {
  private readonly interceptors: { interceptor: ToolOutputInterceptor; sequence: number }[] = []
  private sequence = 0

  register(interceptor: ToolOutputInterceptor): () => void {
    if (typeof interceptor?.id !== 'string' || interceptor.id.trim() === '') throw new Error('interceptor id must be a non-empty string')
    if (typeof interceptor.order !== 'number' || !Number.isFinite(interceptor.order)) throw new Error('interceptor order must be a finite number')
    if (typeof interceptor.intercept !== 'function') throw new Error('interceptor intercept must be a function')
    if (this.interceptors.some((entry) => entry.interceptor.id === interceptor.id)) throw new Error(`duplicate interceptor id: ${interceptor.id}`)
    const entry = { interceptor, sequence: this.sequence++ }
    this.interceptors.push(entry)
    return () => {
      const index = this.interceptors.indexOf(entry)
      if (index >= 0) this.interceptors.splice(index, 1)
    }
  }

  list(): readonly ToolOutputInterceptor[] {
    return this.interceptors
      .slice()
      .sort((a, b) => a.interceptor.order - b.interceptor.order || a.sequence - b.sequence)
      .map((entry) => entry.interceptor)
  }

  async apply(input: ToolOutputInput): Promise<PipelineApplyResult> {
    let text = input.text
    let changed = false
    const errors: { interceptorId: string; message: string }[] = []
    for (const interceptor of this.list()) {
      try {
        const result = await interceptor.intercept({ toolName: input.toolName, text, ...(input.meta !== undefined ? { meta: input.meta } : {}) })
        if (result !== undefined && typeof result.text === 'string') {
          if (result.text !== text) changed = true
          text = result.text
        }
      } catch (error) {
        errors.push({ interceptorId: interceptor.id, message: describeError(error) })
      }
    }
    return { text, changed, errors }
  }
}
