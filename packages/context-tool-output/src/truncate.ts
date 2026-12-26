export type TruncateMode = 'head' | 'tail' | 'head-tail'

export interface TruncateOptions {
  /** Maximum characters of content to keep. */
  readonly maxChars?: number
  /** Maximum lines of content to keep; applied before the character limit. */
  readonly maxLines?: number
  readonly mode?: TruncateMode
  /** Custom marker, placed where the omitted content was. */
  readonly marker?: (omittedChars: number, omittedLines: number) => string
}

export interface TruncateResult {
  readonly text: string
  readonly truncated: boolean
  readonly originalChars: number
  readonly originalLines: number
  readonly omittedChars: number
  readonly omittedLines: number
}

export const DEFAULT_TRUNCATE_MODE: TruncateMode = 'head-tail'

function defaultMarker(omittedChars: number, omittedLines: number): string {
  return `\n…[tool output truncated: ${omittedChars} chars / ${omittedLines} lines omitted]…\n`
}

function splitByChars(text: string, maxChars: number, mode: TruncateMode): { head: string; tail: string } {
  if (text.length <= maxChars) return { head: text, tail: '' }
  if (mode === 'head') return { head: text.slice(0, maxChars), tail: '' }
  if (mode === 'tail') return { head: '', tail: text.slice(text.length - maxChars) }
  const headLength = Math.ceil(maxChars / 2)
  const tailLength = maxChars - headLength
  return { head: text.slice(0, headLength), tail: tailLength > 0 ? text.slice(text.length - tailLength) : '' }
}

function splitByLines(text: string, maxLines: number, mode: TruncateMode): { head: string; tail: string } {
  const lines = text.split('\n')
  if (lines.length <= maxLines) return { head: text, tail: '' }
  if (mode === 'head') return { head: lines.slice(0, maxLines).join('\n'), tail: '' }
  if (mode === 'tail') return { head: '', tail: lines.slice(lines.length - maxLines).join('\n') }
  const headLines = Math.ceil(maxLines / 2)
  const tailLines = maxLines - headLines
  return {
    head: lines.slice(0, headLines).join('\n'),
    tail: tailLines > 0 ? lines.slice(lines.length - tailLines).join('\n') : '',
  }
}

/**
 * Deterministic truncation: lines first, then characters. Keeps `head`, `tail`
 * or both (`head-tail`), and puts a marker where the content was removed.
 */
export function truncateOutput(text: string, options: TruncateOptions = {}): TruncateResult {
  const input = typeof text === 'string' ? text : String(text ?? '')
  const mode = options.mode ?? DEFAULT_TRUNCATE_MODE
  const maxChars = options.maxChars ?? Number.POSITIVE_INFINITY
  const maxLines = options.maxLines ?? Number.POSITIVE_INFINITY
  const originalLines = input === '' ? 0 : input.split('\n').length
  if (input.length <= maxChars && originalLines <= maxLines) {
    return { text: input, truncated: false, originalChars: input.length, originalLines, omittedChars: 0, omittedLines: 0 }
  }
  let head = input
  let tail = ''
  let lineCut = false
  if (originalLines > maxLines) {
    const byLines = splitByLines(input, Math.max(1, Math.floor(maxLines)), mode)
    head = byLines.head
    tail = byLines.tail
    lineCut = true
  }
  if (head.length + tail.length > maxChars) {
    // Apply the character limit across the whole kept content.
    const combined = head + tail
    const byChars = splitByChars(combined, Math.max(0, Math.floor(maxChars)), mode)
    head = byChars.head
    tail = byChars.tail
  }
  const kept = head + tail
  const omittedChars = Math.max(0, input.length - kept.length)
  const keptLines = kept === '' ? 0 : kept.split('\n').length
  const omittedLines = Math.max(0, originalLines - keptLines)
  if (omittedChars === 0 && !lineCut) {
    return { text: input, truncated: false, originalChars: input.length, originalLines, omittedChars: 0, omittedLines: 0 }
  }
  const marker = (options.marker ?? defaultMarker)(omittedChars, omittedLines)
  const out = mode === 'tail' ? `${marker}${tail}` : mode === 'head' ? `${head}${marker}` : `${head}${marker}${tail}`
  return { text: out, truncated: true, originalChars: input.length, originalLines, omittedChars, omittedLines }
}
