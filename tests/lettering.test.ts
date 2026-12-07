import { describe, expect, it } from 'vitest'
import { loadFont, textWidth } from '../src/lettering/fonts'
import { placeBubbles, rectsOverlap } from '../src/lettering/placement'
import { tailGeometry } from '../src/lettering/shapes'
import { wrapText } from '../src/lettering/wrap'
import { bubble, panel, THREE_BUBBLES } from './page-fixture'

const SIZE = { w: 900, h: 1000 }
const opts = { dir: 'ltr' as const, upper: true }

describe('wrapText', () => {
  const font = loadFont('dialogue')

  it('no line is wider than the reported width, and nothing is lost', () => {
    const text = 'Look at that, the cat is going to jump off the roof again!'
    const w = wrapText(text, font, 38)
    expect(w.lines.join(' ')).toBe(text)
    for (const l of w.lines) expect(textWidth(font, l, 38)).toBeLessThanOrEqual(w.width + 1e-6)
  })

  it('aims near 1.5:1 for a long line', () => {
    const w = wrapText('Look at that, the cat is going to jump off the roof again!', font, 38)
    expect(w.width / w.height).toBeGreaterThan(1.1)
    expect(w.width / w.height).toBeLessThan(2.2)
  })

  it('respects maxWidth', () => {
    const w = wrapText('one two three four five six seven eight nine ten', font, 38, 200)
    expect(w.width).toBeLessThanOrEqual(200)
    expect(w.overflow).toBe(false)
  })

  it('flags a word wider than maxWidth', () => {
    expect(wrapText('Supercalifragilistic', font, 38, 50).overflow).toBe(true)
  })

  it('handles empty text', () => {
    expect(wrapText('  ', font, 38).lines).toEqual([])
  })
})

describe('placeBubbles', () => {
  const p = panel('p', 'medium', THREE_BUBBLES)
  const placed = placeBubbles(p, SIZE, opts)

  it('returns bubbles in reading order', () => {
    expect(placed.map((b) => b.bubble.id)).toEqual(['b1', 'b2', 'b3'])
  })

  it('keeps every box inside its panel', () => {
    for (const b of placed) {
      expect(b.box.x).toBeGreaterThanOrEqual(0)
      expect(b.box.y).toBeGreaterThanOrEqual(0)
      expect(b.box.x + b.box.w).toBeLessThanOrEqual(1)
      expect(b.box.y + b.box.h).toBeLessThanOrEqual(1)
      expect(b.overflow).toBe(false)
    }
  })

  it('does not overlap bubbles', () => {
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) expect(rectsOverlap(placed[i]!.box, placed[j]!.box)).toBe(false)
  })

  it('keeps wrapped lines inside their boxes', () => {
    const font = loadFont('dialogue')
    for (const b of placed) {
      for (const l of b.lines) expect(textWidth(font, l, b.fontSize)).toBeLessThanOrEqual(b.boxPx.w)
      expect(b.lines.length * b.fontSize * 1.2).toBeLessThanOrEqual(b.boxPx.h)
    }
  })

  it('points each tail toward its anchor', () => {
    for (const b of placed) {
      const anchor = b.anchor!
      const ax = anchor.x * SIZE.w
      const ay = anchor.y * SIZE.h
      const cx = b.boxPx.x + b.boxPx.w / 2
      const cy = b.boxPx.y + b.boxPx.h / 2
      const t = b.tail
      if (!t) continue
      const dot = (t.tip.x - cx) * (ax - cx) + (t.tip.y - cy) * (ay - cy)
      expect(dot).toBeGreaterThan(0)
      // stops short of the anchor
      expect(Math.hypot(t.tip.x - ax, t.tip.y - ay)).toBeGreaterThan(0)
    }
    expect(placed.some((b) => b.tail)).toBe(true)
  })

  it('is deterministic', () => {
    expect(placeBubbles(p, SIZE, opts)).toEqual(placed)
  })

  it('shrinks the font when the panel is tight, then flags overflow', () => {
    const long = 'x'.repeat(6) + ' ' + 'word '.repeat(26).trim()
    const crowded = panel('q', 'medium', [bubble('c1', 0, long), bubble('c2', 1, long), bubble('c3', 2, long)])
    const out = placeBubbles(crowded, { w: 500, h: 400 }, opts)
    expect(out.some((b) => b.fontSize < 38 || b.overflow)).toBe(true)
  })

  it('keeps a manual box', () => {
    const box = { x: 0.5, y: 0.5, w: 0.4, h: 0.3 }
    const out = placeBubbles(panel('m', 'medium', [bubble('m1', 0, 'Hi', { box })]), SIZE, opts)
    expect(out[0]!.box).toEqual(box)
  })

  it('uses a manual tail point as the anchor', () => {
    const tail = { x: 0.9, y: 0.9 }
    const out = placeBubbles(panel('m', 'medium', [bubble('m1', 0, 'Hi', { tail })]), SIZE, opts)
    expect(out[0]!.anchor).toEqual(tail)
  })

  it('gives captions and speakerless bubbles no tail', () => {
    const out = placeBubbles(
      panel('c', 'wide', [bubble('c1', 0, 'Meanwhile', { kind: 'caption', characterId: null })]),
      SIZE,
      opts,
    )
    expect(out[0]!.anchor).toBeNull()
    expect(out[0]!.tail).toBeNull()
  })

  it('reads right to left in rtl', () => {
    const one = panel('r', 'medium', [bubble('r1', 0, 'Hi')])
    const ltr = placeBubbles(one, SIZE, opts)[0]!
    const rtl = placeBubbles(one, SIZE, { dir: 'rtl', upper: true })[0]!
    expect(rtl.box.x).toBeGreaterThan(ltr.box.x)
  })
})

describe('tailGeometry', () => {
  const box = { x: 100, y: 100, w: 200, h: 100 }
  it('stops at 60% of the way from the outline to the anchor', () => {
    const t = tailGeometry(box, { x: 200, y: 400 })!
    const full = Math.hypot(200 - t.base.x, 400 - t.base.y)
    expect(Math.hypot(t.tip.x - t.base.x, t.tip.y - t.base.y)).toBeCloseTo(full * 0.6, 5)
  })
  it('gives no tail when the anchor is inside the bubble', () => {
    expect(tailGeometry(box, { x: 200, y: 150 })).toBeNull()
  })
})

describe('tail collisions', () => {
  it('no tail crosses another bubble', () => {
    const out = placeBubbles(panel('p', 'medium', THREE_BUBBLES), SIZE, opts)
    for (const b of out) {
      if (!b.tail) continue
      for (const o of out) {
        if (o === b) continue
        for (let i = 0; i <= 24; i++) {
          const x = (b.tail.base.x + ((b.tail.tip.x - b.tail.base.x) * i) / 24) / SIZE.w
          const y = (b.tail.base.y + ((b.tail.tip.y - b.tail.base.y) * i) / 24) / SIZE.h
          const inside = x > o.box.x && x < o.box.x + o.box.w && y > o.box.y && y < o.box.y + o.box.h
          expect(inside).toBe(false)
        }
      }
    }
  })
})

describe('fonts', () => {
  // Bangers' ccmp lookup crashed opentype.js 2.0 on any two letters, so every shout failed.
  it('letters shouts and sound effects in every font', () => {
    for (const kind of ['dialogue', 'dialogueBold', 'shout'] as const) {
      const font = loadFont(kind)
      for (const s of ['KI', 'WHO DARES DEFY THE HOWLING DEEP?', 'Kindness... in the eye of the storm?']) {
        expect(textWidth(font, s, 38)).toBeGreaterThan(0)
      }
    }
  })
})
