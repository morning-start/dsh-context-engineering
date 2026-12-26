import {
  runToolOutputInterceptor,
  validateToolOutputInterceptor,
  type ToolOutputInput,
  type ToolOutputInterceptor,
  type ToolOutputResult,
} from '@morning-start/dsh-context-tool-output-sdk'

export type { ToolOutputInput, ToolOutputInterceptor, ToolOutputResult }

export interface PipelineApplyResult {
  readonly text: string
  readonly changed: boolean
  readonly errors: readonly { readonly interceptorId: string; readonly message: string }[]
}

/** Interceptors run in ascending order; one failure is recorded and skipped. */
export class ToolOutputPipeline {
  private readonly interceptors: { interceptor: ToolOutputInterceptor; sequence: number }[] = []
  private sequence = 0

  register(interceptor: ToolOutputInterceptor): () => void {
    const valid = validateToolOutputInterceptor(interceptor)
    if (!valid.ok) {
      const first = valid.errors[0]
      throw new Error(first?.message ?? 'invalid tool-output interceptor')
    }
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
      const outcome = await runToolOutputInterceptor(interceptor, {
        toolName: input.toolName,
        text,
        ...(input.meta !== undefined ? { meta: input.meta } : {}),
      })
      if (!outcome.ok) {
        errors.push({ interceptorId: interceptor.id, message: outcome.message })
        continue
      }
      const result = outcome.result
      if (result !== undefined) {
        if (result.text !== text) changed = true
        text = result.text
      }
    }
    return { text, changed, errors }
  }
}
