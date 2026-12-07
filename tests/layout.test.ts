import { describe, expect, it } from 'vitest'
import { assignTemplate } from '../src/layout/assign'
import { GUTTER, MARGIN, PAGE_H, PAGE_W, TEMPLATES, getTemplate, slotRects, templatesFor } from '../src/layout/templates'
import type { Page, ShotType } from '../src/core/types'
import { panel } from './page-fixture'

const pageOf = (shots: ShotType[]): Page => ({
  id: 'pg',
  index: 0,
  templateId: '',
  panels: shots.map((s, i) => panel(`p${i}`, s, [])),
})

describe('templates', () => {
  it('has 2 or 3 variants for each of 3, 4, 5 and 6 panels', () => {
    for (const n of [3, 4, 5, 6]) expect(templatesFor(n).length).toBeGreaterThanOrEqual(2)
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length)
  })

  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s: slots sit inside the margins with gaps of at least 30', (_id, t) => {
    const slots = slotRects(t)
    expect(slots).toHaveLength(t.count)
    for (const s of slots) {
      expect(s.x).toBeGreaterThanOrEqual(MARGIN)
      expect(s.y).toBeGreaterThanOrEqual(MARGIN)
      expect(s.x + s.w).toBeLessThanOrEqual(PAGE_W - MARGIN + 1e-6)
      expect(s.y + s.h).toBeLessThanOrEqual(PAGE_H - MARGIN + 1e-6)
    }
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i]!
        const b = slots[j]!
        const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
        const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
        expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(GUTTER - 1e-6)
      }
    }
  })
})

describe('assignTemplate', () => {
  it.each([3, 4, 5, 6])('returns a template with %i slots', (n) => {
    const out = assignTemplate(pageOf(Array<ShotType>(n).fill('medium')))
    expect(getTemplate(out.templateId).count).toBe(n)
    expect(out.panels.map((p) => p.slot)).toEqual([...Array(n).keys()])
  })

  it('rejects counts outside 3 to 6', () => {
    expect(() => assignTemplate(pageOf(['wide', 'wide']))).toThrow(RangeError)
    expect(() => assignTemplate(pageOf(Array<ShotType>(7).fill('wide')))).toThrow(RangeError)
  })

  it('puts a wide shot in a wider slot than a close-up', () => {
    const out = assignTemplate(pageOf(['establishing', 'close-up', 'close-up', 'medium']))
    const slots = slotRects(getTemplate(out.templateId))
    const ratio = (i: number) => slots[i]!.w / slots[i]!.h
    expect(ratio(0)).toBeGreaterThan(ratio(1))
  })

  it('sets the aspect from the slot shape and does not change its input', () => {
    const input = pageOf(['wide', 'medium', 'close-up'])
    const out = assignTemplate(input)
    expect(input.templateId).toBe('')
    expect(input.panels[0]!.aspect).toBe('1:1')
    const slots = slotRects(getTemplate(out.templateId))
    const first = slots[0]!
    if (first.w > first.h) expect(['3:2', '4:3', '16:9']).toContain(out.panels[0]!.aspect)
  })

  it('is deterministic', () => {
    const shots: ShotType[] = ['wide', 'medium', 'close-up', 'wide', 'medium']
    expect(assignTemplate(pageOf(shots))).toEqual(assignTemplate(pageOf(shots)))
  })
})
