export const name = 'dsh-context-suite'

/**
 * The umbrella bundle currently mounts no internal plugins.
 * It exists so the one-install entry point is stable while
 * context-compression / context-memory / context-provider are added.
 */
export function apply(ctx: unknown): void {
  void ctx
}
