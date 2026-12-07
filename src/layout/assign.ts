import type { Page, ShotType } from '../core/types'
import { nearestAspect, slotRects, templatesFor } from './templates'

/** Width / height each shot type looks best in. */
const TARGET_RATIO: Record<ShotType, number> = {
  establishing: 1.8,
  wide: 1.5,
  'over-shoulder': 1.2,
  medium: 1,
  'close-up': 0.7,
  'extreme-close-up': 0.6,
}

/**
 * Picks the template whose slots best fit the panels' shot types, and sets each panel's
 * slot and aspect. Panels keep story order: panel i fills slot i. Ties go to the first template.
 * Returns a new page; the input is not changed.
 */
export function assignTemplate(page: Page): Page {
  const n = page.panels.length
  const candidates = templatesFor(n)
  if (candidates.length === 0) throw new RangeError(`No template for ${n} panels (need 3 to 6)`)

  let best = candidates[0]!
  let bestScore = -Infinity
  for (const t of candidates) {
    const slots = slotRects(t)
    let score = 0
    page.panels.forEach((p, i) => {
      const s = slots[i]!
      score -= Math.abs(Math.log(s.w / s.h / TARGET_RATIO[p.shot]))
    })
    if (score > bestScore) {
      best = t
      bestScore = score
    }
  }

  const slots = slotRects(best)
  return {
    ...page,
    templateId: best.id,
    panels: page.panels.map((p, i) => ({
      ...p,
      slot: i,
      aspect: nearestAspect(slots[i]!.w, slots[i]!.h),
    })),
  }
}
