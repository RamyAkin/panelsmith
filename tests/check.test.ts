import { describe, expect, it } from 'vitest'
import type { Character } from '../src/core/types'
import { placeBubbles, rectsOverlap } from '../src/lettering/placement'
import { parseCheck } from '../src/pipeline/check'
import { bubble, panel } from './page-fixture'

const look = { hair: 'grey', build: 'slim', outfit: 'yellow coat', colours: 'yellow' }
const cast: Character[] = [
  { id: 'a', name: 'Keeper', role: 'lead', look, sheet: null, sheetHistory: [] },
  { id: 'b', name: 'Storm', role: 'foil', look, sheet: null, sheetHistory: [] },
]

describe('parseCheck', () => {
  it('maps names to ids and converts [ymin, xmin, ymax, xmax] boxes', () => {
    const r = parseCheck(
      '```json\n{"heads":[{"name":"keeper ","box":[100,200,300,400]},{"name":"Nobody","box":[0,0,10,10]},' +
        '{"name":"Keeper","box":[0,0,50,50]}],"text":true}\n```',
      cast,
    )
    expect(r.textDetected).toBe(true)
    expect(r.heads).toHaveLength(1)
    const h = r.heads[0]!
    expect(h.characterId).toBe('a')
    expect(h.box!.x).toBeCloseTo(0.2)
    expect(h.box!.y).toBeCloseTo(0.1)
    expect(h.box!.w).toBeCloseTo(0.2)
    expect(h.box!.h).toBeCloseTo(0.2)
    expect(h.x).toBeCloseTo(0.3)
    expect(h.y).toBeCloseTo(0.2)
  })

  it('matches a name echoed with its description, and keeps the larger of two boxes', () => {
    const r = parseCheck(
      '{"heads":[{"box":[87,196,281,349],"name":"Storm: woven lightning; cloak of mist"},' +
        '{"box":[0,649,368,1000],"name":"Storm: woven lightning; cloak of mist"},' +
        '{"box":[0,0,100,100],"name":"Stormy Petrel"}]}',
      cast,
    )
    expect(r.heads).toHaveLength(1)
    expect(r.heads[0]!.characterId).toBe('b')
    expect(r.heads[0]!.box!.x).toBeCloseTo(0.649)
  })

  it('keeps hand and prop boxes, dropping empty and oversized ones', () => {
    const r = parseCheck(
      '{"heads":[],"figures":1,"avoid":[[500,300,700,500],[10,10,10,90],[0,0,1000,1000]]}',
      cast,
    )
    expect(r.avoid).toHaveLength(1)
    expect(r.avoid![0]!.x).toBeCloseTo(0.3)
    expect(r.avoid![0]!.h).toBeCloseTo(0.2)
  })

  it('counts copies of cast members, not bystanders', () => {
    const crowd = parseCheck('{"heads":[],"copies":{"Keeper":1,"Storm: woven lightning":1,"Villager":12}}', cast)
    expect(crowd.ok).toBe(true)
    expect(crowd.copies).toEqual({ a: 1, b: 1 })
    const twice = parseCheck('{"heads":[],"copies":{"Keeper":1,"Storm":2}}', cast)
    expect(twice.ok).toBe(false)
    expect(twice.issues).toEqual(['Storm drawn 2 times'])
  })

  it('throws on a reply that is not the expected JSON', () => {
    expect(() => parseCheck('I cannot see any characters.', cast)).toThrow()
  })
})

describe('placement with a checked head', () => {
  // The live page's failure: the speaker's head sits top-left, above the 30% guess.
  const head = { x: 0.08, y: 0.06, w: 0.26, h: 0.24 }
  const make = (checked: boolean) =>
    panel('p', 'medium', [bubble('b1', 0, 'Rough night out there, old friend! Come in from the chill!')], {
      characterIds: ['a'],
      check: checked
        ? { ok: true, issues: [], textDetected: false, heads: [{ characterId: 'a', x: 0.21, y: 0.18, box: head }] }
        : null,
    })

  it('covered the head when guessing', () => {
    const [b] = placeBubbles(make(false), { w: 900, h: 1000 }, { dir: 'ltr', upper: true })
    expect(rectsOverlap(b!.box, head)).toBe(true)
  })

  it('keeps a wide bubble off a centred head instead of trading it for distance', () => {
    // Live panel 2: head box at x 0.40-0.54, too narrow a gap on either side for the bubble.
    const centred = { x: 0.401, y: 0.053, w: 0.136, h: 0.162 }
    const p = panel('p', 'medium', [bubble('b1', 0, 'Rough night out there, old friend! Come in from the chill!')], {
      characterIds: ['a'],
      check: { ok: true, issues: [], textDetected: false, heads: [{ characterId: 'a', x: 0.469, y: 0.134, box: centred }] },
    })
    const [b] = placeBubbles(p, { w: 940, h: 940 }, { dir: 'ltr', upper: true })
    expect(rectsOverlap(b!.box, centred)).toBe(false)
    expect(b!.overflow).toBe(false)
  })

  it('keeps off the head once it is known, and points the tail at it', () => {
    const [b] = placeBubbles(make(true), { w: 900, h: 1000 }, { dir: 'ltr', upper: true })
    expect(rectsOverlap(b!.box, head)).toBe(false)
    expect(b!.anchor).toEqual({ x: 0.21, y: 0.18 })
  })

  it('reads x-first boxes from Qwen-style models and drops malformed ones', () => {
    const xy = parseCheck('{"heads":[{"name":"Keeper","box":[100,200,300,600]},{"name":"Storm","box":[1,2,3]}],"avoid":[[0,0,500]]}', cast, 'xy')
    expect(xy.heads).toHaveLength(1)
    const b = xy.heads[0]!.box!
    expect([b.x, b.y, b.w, b.h].map((n) => Math.round(n * 100) / 100)).toEqual([0.1, 0.2, 0.2, 0.4])
    expect(xy.avoid).toBeUndefined()
    const yx = parseCheck('{"heads":[{"name":"Keeper","box":[100,200,300,600]}]}', cast)
    const c = yx.heads[0]!.box!
    expect([c.x, c.y, c.w, c.h].map((n) => Math.round(n * 100) / 100)).toEqual([0.2, 0.1, 0.4, 0.2])
  })
})
