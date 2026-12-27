declare module '@deepseek-ai/dsh-scope' {
  export function createScope(
    ctx: unknown,
    key: unknown,
  ): {
    readonly ctx: {
      readonly tools?: { restrict?(constraint: { readonly deny: readonly string[] }): (() => void) | undefined }
      readonly skills?: unknown
    }
    dispose?(): Promise<void> | void
  }
}
