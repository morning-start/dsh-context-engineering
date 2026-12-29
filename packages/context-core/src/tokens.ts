/**
 * The one token estimation rule for the bundle. It is an estimate, not a tokenizer:
 * CJK text is counted at 3 characters per token. Every field is named *Estimate
 * and must never be reported as real usage.
 */
export function estimateTokens(text: unknown): number {
  const chars = [...String(text ?? '')].length
  return chars === 0 ? 0 : Math.ceil(chars / 3)
}
