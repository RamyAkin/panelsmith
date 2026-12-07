import type { Bubble, Panel, Point, ReadingDirection, Rect } from '../core/types'
import type { PxRect } from '../layout/templates'
import { LINE_HEIGHT, loadFont, type FontKind } from './fonts'
import { bubbleShape, tailGeometry, type TailGeometry } from './shapes'
import { wrapText } from './wrap'

export const BASE_FONT_PX = 38
export const MIN_FONT_PX = 22
/** Keep bubbles this far (panel-normalised) from the panel edge and from each other. */
const EDGE = 0.02
const GAP = 0.01
const GRID = 6
const PAD = 16
const SHRINK = 0.92

export interface PlacementContext {
  /** Speaker's head, panel-normalised. null for captions, sound effects, or an unknown speaker. */
  anchor: Point | null
  /** Boxes of the bubbles already placed in this panel, panel-normalised. */
  placed: Rect[]
  /** This bubble's index in reading order (0 = read first). */
  order: number
  /** How many bubbles the panel has. */
  total: number
  /** ltr reads left to right; rtl (manga) reads right to left. */
  dir: ReadingDirection
  /** Face boxes in the panel, panel-normalised. Empty when no detector has run. */
  faces: Rect[]
  /** Hands and props the scene is about, panel-normalised. Covering them costs less than a face. */
  avoid?: Rect[]
  /** Boxes of the bubbles read before this one. A slot that would be read ahead of them loses. */
  before?: Rect[]
}

/**
 * True when a reader would reach `a` before `b`: `a` starts higher than `b`'s top edge, or the two
 * share a row and `a` comes first in reading direction.
 */
export function readsBefore(a: Rect, b: Rect, dir: ReadingDirection): boolean {
  if (a.y + a.h / 2 < b.y) return true
  if (b.y + b.h / 2 < a.y) return false
  const ax = a.x + a.w / 2
  const bx = b.x + b.w / 2
  return dir === 'ltr' ? ax < bx : ax > bx
}

/**
 * Scores one candidate slot for a bubble. Candidates that leave the panel or overlap a placed
 * bubble are dropped before this is called, so only legal slots are scored.
 * The slot with the highest score wins; equal scores go to the earliest candidate, which
 * scans the panel top to bottom and, within a row, in reading direction.
 *
 * @param _slot Candidate box for the bubble, panel-normalised (0..1). The bubble's size is fixed by its text.
 * @param _ctx  anchor: speaker head position, if known, to measure tail length against.
 *              placed: the other bubbles already placed.
 *              order, total, dir: where this line falls in the reading sequence.
 *              faces: face boxes the bubble should avoid covering, if any.
 * @returns A number where higher means a better slot. Any scale works, as scores are only compared.
 */
export function scoreBubbleSlot(slot: Rect, ctx: PlacementContext): number {
  const cx = slot.x + slot.w / 2
  const cy = slot.y + slot.h / 2
  // Reading order: line 0 aims top-left (top-right in rtl); later lines step across and down.
  const t = ctx.total > 1 ? ctx.order / (ctx.total - 1) : 0
  const wantX = ctx.dir === 'ltr' ? 0.25 + 0.5 * t : 0.75 - 0.5 * t
  const wantY = 0.12 + 0.12 * t
  let score = -Math.hypot(cx - wantX, cy - wantY)
  if (ctx.anchor) {
    // Tail length: gap from the box edge to the speaker's head.
    const dx = Math.max(slot.x - ctx.anchor.x, 0, ctx.anchor.x - (slot.x + slot.w))
    const dy = Math.max(slot.y - ctx.anchor.y, 0, ctx.anchor.y - (slot.y + slot.h))
    score -= 1.5 * Math.hypot(dx, dy)
    // The further a box reaches below the head, the more of the speaker it hides. Graded, not a
    // flat penalty: in short panels every slot crosses the head line and must still be ranked.
    score -= 3 * Math.max(0, slot.y + slot.h - ctx.anchor.y)
  }
  for (const f of ctx.faces) score -= (4 * overlapArea(slot, f)) / (slot.w * slot.h)
  for (const a of ctx.avoid ?? []) score -= (2 * overlapArea(slot, a)) / (slot.w * slot.h)
  // Out of order is worse than any distance term: a line read too early changes the meaning.
  for (const b of ctx.before ?? []) if (readsBefore(slot, b, ctx.dir)) score -= 3
  return score
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

export interface PlacedBubble {
  bubble: Bubble
  /** Lettering lines after case change and wrapping. */
  lines: string[]
  font: FontKind
  fontSize: number
  /** Bubble box, panel-normalised. */
  box: Rect
  /** Bubble box in panel pixels. */
  boxPx: PxRect
  /** Anchor in panel-normalised coordinates, null when the bubble has no tail target. */
  anchor: Point | null
  tail: TailGeometry | null
  paths: string[]
  /** True when the text could not be fitted, even at the smallest font. */
  overflow: boolean
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

/** True when the segment a-b (panel-normalised) passes through the rectangle. */
function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  for (let i = 0; i <= 24; i++) {
    const x = a.x + ((b.x - a.x) * i) / 24
    const y = a.y + ((b.y - a.y) * i) / 24
    if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true
  }
  return false
}

function insidePanel(r: Rect): boolean {
  return r.x >= EDGE - 1e-9 && r.y >= EDGE - 1e-9 && r.x + r.w <= 1 - EDGE + 1e-9 && r.y + r.h <= 1 - EDGE + 1e-9
}

const clamp = (n: number) => Math.min(0.98, Math.max(0.02, n))

/** Where a bubble's tail should point: manual tail, else the checked head, else left-to-right order. */
function anchorFor(bubble: Bubble, panel: Panel): Point | null {
  if (bubble.kind === 'caption' || bubble.kind === 'sfx') return null
  if (bubble.tail) return bubble.tail
  if (bubble.characterId === null) return null
  const head = panel.check?.heads.find((h) => h.characterId === bubble.characterId)
  if (head) return { x: clamp(head.x), y: clamp(head.y) }
  const i = panel.characterIds.indexOf(bubble.characterId)
  if (i < 0) return null
  return { x: clamp((i + 0.5) / panel.characterIds.length), y: 0.3 }
}

function fontKind(b: Bubble): FontKind {
  return b.kind === 'shout' || b.kind === 'sfx' ? 'shout' : 'dialogue'
}

function lettering(b: Bubble, upper: boolean): string {
  return upper || b.kind === 'shout' || b.kind === 'sfx' ? b.text.toUpperCase() : b.text
}

interface Measured {
  lines: string[]
  w: number
  h: number
  overflow: boolean
}

/** Size in panel pixels of the bubble that holds the text at this font size. */
function measure(b: Bubble, text: string, size: number, panelW: number): Measured {
  const font = loadFont(fontKind(b))
  const wrapped = wrapText(text, font, size, panelW * 0.55)
  const round = b.kind === 'speech' || b.kind === 'thought' || b.kind === 'shout'
  const k = round ? Math.SQRT2 : 1
  const pad = b.kind === 'sfx' ? 0 : PAD * 2
  return {
    lines: wrapped.lines,
    w: wrapped.width * k + pad,
    h: wrapped.lines.length * size * LINE_HEIGHT * k + pad,
    overflow: wrapped.overflow,
  }
}

function candidates(w: number, h: number, dir: ReadingDirection): Rect[] {
  const maxX = 1 - EDGE - w
  const maxY = 1 - EDGE - h
  if (maxX < EDGE - 1e-9 || maxY < EDGE - 1e-9) return []
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i < GRID; i++) {
    xs.push(EDGE + ((maxX - EDGE) * i) / (GRID - 1))
    ys.push(EDGE + ((maxY - EDGE) * i) / (GRID - 1))
  }
  if (dir === 'rtl') xs.reverse()
  const out: Rect[] = []
  for (const y of ys) for (const x of xs) out.push({ x, y, w, h })
  return out
}

/**
 * Places every bubble of a panel. Bubbles with a manual box keep it. The others are placed in
 * reading order: candidate slots are filtered (inside the panel, clear of placed bubbles and tails,
 * with a tail that crosses no placed bubble), the
 * best by scoreBubbleSlot wins. If nothing fits, the font shrinks down to MIN_FONT_PX; after that
 * the bubble goes in the panel corner, marked overflow. Result is in reading order.
 */
export function placeBubbles(
  panel: Panel,
  size: { w: number; h: number },
  opts: { dir: ReadingDirection; upper: boolean },
): PlacedBubble[] {
  const ordered = [...panel.bubbles].sort((a, b) => a.order - b.order)
  const placed: Rect[] = []
  /** Tails already drawn, as panel-normalised segments. New bubbles must not sit on them. */
  const tails: [Point, Point][] = []
  const result = new Map<string, PlacedBubble>()
  /** Heads found by the panel check, padded a little: bubbles score worse the more of them they cover. */
  const faces: Rect[] = (panel.check?.heads ?? []).flatMap((h) =>
    h.box ? [{ x: h.box.x - 0.02, y: h.box.y - 0.02, w: h.box.w + 0.04, h: h.box.h + 0.04 }] : [],
  )
  const avoid = panel.check?.avoid ?? []

  const finish = (b: Bubble, m: Measured, fontSize: number, box: Rect, overflow: boolean) => {
    const boxPx: PxRect = { x: box.x * size.w, y: box.y * size.h, w: box.w * size.w, h: box.h * size.h }
    const anchor = anchorFor(b, panel)
    const shape = bubbleShape(b.kind, boxPx, anchor && { x: anchor.x * size.w, y: anchor.y * size.h })
    placed.push(box)
    if (shape.tail) {
      tails.push([
        { x: shape.tail.base.x / size.w, y: shape.tail.base.y / size.h },
        { x: shape.tail.tip.x / size.w, y: shape.tail.tip.y / size.h },
      ])
    }
    result.set(b.id, {
      bubble: b,
      lines: m.lines,
      font: fontKind(b),
      fontSize,
      box,
      boxPx,
      anchor,
      tail: shape.tail,
      paths: shape.paths,
      overflow,
    })
  }

  // Manual boxes first: they are fixed obstacles.
  for (const b of ordered) {
    if (!b.box) continue
    const text = lettering(b, opts.upper)
    let fs = b.fontSize ?? BASE_FONT_PX
    let m = measure(b, text, fs, size.w)
    while ((m.w > b.box.w * size.w || m.h > b.box.h * size.h) && fs * SHRINK >= MIN_FONT_PX) {
      fs *= SHRINK
      m = measure(b, text, fs, size.w)
    }
    finish(b, m, fs, b.box, m.w > b.box.w * size.w || m.h > b.box.h * size.h)
  }

  ordered.forEach((b, index) => {
    if (b.box) return
    const text = lettering(b, opts.upper)
    const anchor = anchorFor(b, panel)
    let fs = b.fontSize ?? BASE_FONT_PX
    for (;;) {
      const m = measure(b, text, fs, size.w)
      const w = m.w / size.w
      const h = m.h / size.h
      let best: Rect | null = null
      let bestScore = -Infinity
      /** Best slot that covers a known head: used only once the font cannot shrink further. */
      let onFace: Rect | null = null
      let onFaceScore = -Infinity
      for (const c of candidates(w, h, opts.dir)) {
        if (!insidePanel(c) || placed.some((p) => rectsOverlap(c, p, GAP))) continue
        if (tails.some(([a, z]) => segmentHitsRect(a, z, c))) continue
        if (anchor) {
          const t = tailGeometry(
            { x: c.x * size.w, y: c.y * size.h, w: c.w * size.w, h: c.h * size.h },
            { x: anchor.x * size.w, y: anchor.y * size.h },
          )
          if (t) {
            const a = { x: t.base.x / size.w, y: t.base.y / size.h }
            const z = { x: t.tip.x / size.w, y: t.tip.y / size.h }
            if (placed.some((p) => segmentHitsRect(a, z, p))) continue
          }
        }
        const s = scoreBubbleSlot(c, {
          anchor,
          placed: [...placed],
          order: index,
          total: ordered.length,
          dir: opts.dir,
          faces,
          avoid,
          before: ordered.slice(0, index).flatMap((x) => result.get(x.id)?.box ?? []),
        })
        // A hidden face is worse than a smaller font or a bubble over the body, so it is a hard
        // rule like the overlap check above, not a weight that distance terms can outvote.
        if (faces.some((f) => rectsOverlap(c, f))) {
          if (s > onFaceScore) {
            onFace = c
            onFaceScore = s
          }
          continue
        }
        if (s > bestScore) {
          best = c
          bestScore = s
        }
      }
      if (best) {
        finish(b, m, fs, best, m.overflow)
        return
      }
      if (fs * SHRINK < MIN_FONT_PX && onFace) {
        finish(b, m, fs, onFace, m.overflow)
        return
      }
      if (fs * SHRINK < MIN_FONT_PX) {
        const w2 = Math.min(w, 1 - 2 * EDGE)
        const h2 = Math.min(h, 1 - 2 * EDGE)
        finish(b, m, fs, { x: EDGE, y: EDGE, w: w2, h: h2 }, true)
        return
      }
      fs *= SHRINK
    }
  })

  return ordered.map((b) => result.get(b.id)!)
}
