import { describe, expect, it } from 'vitest'
import { placeBubbles, readsBefore, scoreBubbleSlot, type PlacementContext } from '../src/lettering/placement'
import { bubble, panel } from './page-fixture'
import type { Rect } from '../src/core/types'

const ctx = (over: Partial<PlacementContext> = {}): PlacementContext => ({
  anchor: null,
  placed: [],
  order: 0,
  total: 1,
  dir: 'ltr',
  faces: [],
  ...over,
})
const box = (x: number, y: number): Rect => ({ x, y, w: 0.3, h: 0.15 })

describe('scoreBubbleSlot', () => {
  it('prefers the slot nearer the speaker', () => {
    const c = ctx({ anchor: { x: 0.8, y: 0.6 } })
    expect(scoreBubbleSlot(box(0.55, 0.3), c)).toBeGreaterThan(scoreBubbleSlot(box(0.05, 0.3), c))
  })

  it('penalises a box that sits on the speaker', () => {
    const c = ctx({ anchor: { x: 0.5, y: 0.3 } })
    expect(scoreBubbleSlot(box(0.35, 0.05), c)).toBeGreaterThan(scoreBubbleSlot(box(0.35, 0.25), c))
  })

  it('penalises covering a face', () => {
    const face: Rect = { x: 0.05, y: 0.05, w: 0.3, h: 0.2 }
    const withFace = ctx({ faces: [face] })
    expect(scoreBubbleSlot(box(0.05, 0.05), withFace)).toBeLessThan(scoreBubbleSlot(box(0.05, 0.05), ctx()))
    expect(scoreBubbleSlot(box(0.4, 0.05), withFace)).toBeGreaterThan(scoreBubbleSlot(box(0.05, 0.05), withFace))
  })

  it('keeps earlier lines higher and to the left in ltr', () => {
    const first = ctx({ order: 0, total: 3 })
    expect(scoreBubbleSlot(box(0.05, 0.05), first)).toBeGreaterThan(scoreBubbleSlot(box(0.6, 0.5), first))
    const last = ctx({ order: 2, total: 3 })
    expect(scoreBubbleSlot(box(0.6, 0.3), last)).toBeGreaterThan(scoreBubbleSlot(box(0.05, 0.05), last))
  })

  it('keeps the first line to the right in rtl', () => {
    const c = ctx({ dir: 'rtl', total: 2 })
    expect(scoreBubbleSlot(box(0.65, 0.05), c)).toBeGreaterThan(scoreBubbleSlot(box(0.05, 0.05), c))
  })

  it('scores a slot with no anchor on reading order alone', () => {
    const a = scoreBubbleSlot(box(0.1, 0.045), ctx())
    expect(a).toBeCloseTo(0, 5) // centre (0.25, 0.12) is exactly the target for a lone line
  })

  it('mirrors exactly between ltr and rtl', () => {
    const l = scoreBubbleSlot(box(0.1, 0.2), ctx({ dir: 'ltr', order: 1, total: 3 }))
    const r = scoreBubbleSlot(box(0.6, 0.2), ctx({ dir: 'rtl', order: 1, total: 3 }))
    expect(l).toBeCloseTo(r, 9)
  })

  it('penalises covering a hand or prop, less than a face', () => {
    const thing: Rect = { x: 0.05, y: 0.05, w: 0.3, h: 0.15 }
    const onProp = scoreBubbleSlot(box(0.05, 0.05), ctx({ avoid: [thing] }))
    const onFace = scoreBubbleSlot(box(0.05, 0.05), ctx({ faces: [thing] }))
    expect(onProp).toBeLessThan(scoreBubbleSlot(box(0.05, 0.05), ctx()))
    expect(onProp).toBeGreaterThan(onFace)
  })

  it('loses a slot that would be read before an earlier bubble', () => {
    const first = box(0.38, 0.02)
    const c = ctx({ order: 1, total: 2, before: [first] })
    expect(readsBefore(box(0.02, 0.02), first, 'ltr')).toBe(true)
    expect(readsBefore(box(0.02, 0.02), first, 'rtl')).toBe(false)
    expect(scoreBubbleSlot(box(0.02, 0.02), c)).toBeLessThan(scoreBubbleSlot(box(0.6, 0.3), c))
  })
})

describe('placeBubbles reading order', () => {
  it('keeps the second line after the first when its speaker stands on the left (wide panel)', () => {
    const p = panel('p', 'wide', [bubble('b0', 0, 'You came back.', { characterId: 'b' }), bubble('b1', 1, 'I always do.', { characterId: 'a' })], {
      characterIds: ['a', 'b'],
    })
    const [b0, b1] = placeBubbles(p, { w: 900, h: 450 }, { dir: 'ltr', upper: true })
    expect(readsBefore(b1!.box, b0!.box, 'ltr')).toBe(false)
  })
})
