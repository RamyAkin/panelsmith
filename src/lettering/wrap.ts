import type { Font } from 'opentype.js'
import { LINE_HEIGHT, textWidth } from './fonts'

export interface Wrapped {
  lines: string[]
  /** Width of the widest line. */
  width: number
  height: number
  /** True when a single word is wider than maxWidth. */
  overflow: boolean
}

const TARGET_ASPECT = 1.5

function greedy(words: string[], font: Font, size: number, limit: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (cur && textWidth(font, next, size) > limit) {
      lines.push(cur)
      cur = w
    } else {
      cur = next
    }
  }
  if (cur) lines.push(cur)
  return lines
}

/**
 * Greedy line breaks. Tries every useful target width and keeps the one whose text block
 * is nearest to 1.5:1 (width : height). Ties go to the narrower block. maxWidth caps the width.
 */
export function wrapText(text: string, font: Font, size: number, maxWidth = Infinity): Wrapped {
  const words = text.split(/\s+/).filter(Boolean)
  const lineH = size * LINE_HEIGHT
  if (words.length === 0) return { lines: [], width: 0, height: 0, overflow: false }

  const widest = Math.max(...words.map((w) => textWidth(font, w, size)))
  const whole = textWidth(font, words.join(' '), size)
  const lo = widest
  const hi = Math.max(lo, Math.min(whole, maxWidth))

  let best: Wrapped | null = null
  let bestDiff = Infinity
  const steps = 24
  for (let i = 0; i <= steps; i++) {
    const limit = lo + ((hi - lo) * i) / steps
    const lines = greedy(words, font, size, limit)
    const width = Math.max(...lines.map((l) => textWidth(font, l, size)))
    const height = lines.length * lineH
    const diff = Math.abs(width / height - TARGET_ASPECT)
    if (diff < bestDiff - 1e-9) {
      bestDiff = diff
      best = { lines, width, height, overflow: false }
    }
  }
  const out = best!
  out.overflow = widest > maxWidth
  return out
}
