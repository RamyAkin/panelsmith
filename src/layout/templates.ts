import type { Aspect } from '../core/types'

export const PAGE_W = 2000
export const PAGE_H = 3000
export const MARGIN = 60
export const GUTTER = 30
export const BORDER = 6
/** Space under the panels for the footer line. */
export const FOOTER_H = 50

/** Pixel rectangle on the page. */
export interface PxRect {
  x: number
  y: number
  w: number
  h: number
}

/** A row of the template: relative height, and relative widths of its panels (left to right). */
interface Row {
  h: number
  cols: number[]
}

export interface Template {
  id: string
  count: number
  rows: Row[]
}

const row = (h: number, ...cols: number[]): Row => ({ h, cols })

export const TEMPLATES: Template[] = [
  { id: 't3-stack', count: 3, rows: [row(1, 1), row(1, 1), row(1, 1)] },
  { id: 't3-wide-top', count: 3, rows: [row(1, 1), row(1.2, 1, 1)] },
  { id: 't3-wide-bottom', count: 3, rows: [row(1.2, 1, 1), row(1, 1)] },
  { id: 't4-grid', count: 4, rows: [row(1, 1, 1), row(1, 1, 1)] },
  { id: 't4-bands', count: 4, rows: [row(0.8, 1), row(1, 1, 1), row(0.8, 1)] },
  { id: 't4-triptych', count: 4, rows: [row(1, 1), row(1, 1, 1, 1)] },
  { id: 't5-top', count: 5, rows: [row(1, 1), row(1, 1, 1), row(1, 1, 1)] },
  { id: 't5-middle', count: 5, rows: [row(1, 1, 1), row(1.2, 1), row(1, 1, 1)] },
  { id: 't5-stagger', count: 5, rows: [row(1, 2, 1), row(1, 1, 2), row(0.8, 1)] },
  { id: 't6-grid', count: 6, rows: [row(1, 1, 1), row(1, 1, 1), row(1, 1, 1)] },
  { id: 't6-bands', count: 6, rows: [row(0.8, 1), row(1, 1, 1), row(1, 1, 1), row(0.8, 1)] },
  { id: 't6-columns', count: 6, rows: [row(1, 1, 1, 1), row(1, 1, 1, 1)] },
]

export function getTemplate(id: string): Template {
  const t = TEMPLATES.find((x) => x.id === id)
  if (!t) throw new Error(`Unknown template: ${id}`)
  return t
}

export function templatesFor(count: number): Template[] {
  return TEMPLATES.filter((t) => t.count === count)
}

/** Slot rectangles in pixels, in reading order (rows top to bottom, left to right). */
export function slotRects(template: Template): PxRect[] {
  const areaX = MARGIN
  const areaY = MARGIN
  const areaW = PAGE_W - 2 * MARGIN
  const areaH = PAGE_H - 2 * MARGIN - FOOTER_H
  const rowSpace = areaH - GUTTER * (template.rows.length - 1)
  const totalH = template.rows.reduce((s, r) => s + r.h, 0)
  const out: PxRect[] = []
  let y = areaY
  for (const r of template.rows) {
    const h = (rowSpace * r.h) / totalH
    const colSpace = areaW - GUTTER * (r.cols.length - 1)
    const totalW = r.cols.reduce((s, c) => s + c, 0)
    let x = areaX
    for (const c of r.cols) {
      const w = (colSpace * c) / totalW
      out.push({ x, y, w, h })
      x += w + GUTTER
    }
    y += h + GUTTER
  }
  return out
}

const ASPECT_RATIOS: [Aspect, number][] = [
  ['1:1', 1],
  ['2:3', 2 / 3],
  ['3:2', 3 / 2],
  ['3:4', 3 / 4],
  ['4:3', 4 / 3],
  ['9:16', 9 / 16],
  ['16:9', 16 / 9],
]

/** Nearest provider aspect to a slot's shape, by log ratio. Ties go to the earlier entry. */
export function nearestAspect(w: number, h: number): Aspect {
  const r = Math.log(w / h)
  let best = ASPECT_RATIOS[0]!
  for (const a of ASPECT_RATIOS) {
    if (Math.abs(Math.log(a[1]) - r) < Math.abs(Math.log(best[1]) - r)) best = a
  }
  return best[0]
}
