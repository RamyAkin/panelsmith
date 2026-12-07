import { readImage } from '../core/storage'
import type { Page, Panel, Project } from '../core/types'
import { getTemplate, PAGE_H, PAGE_W, BORDER, slotRects, type PxRect } from '../layout/templates'
import { loadFont, textPath, textWidth, LINE_HEIGHT } from '../lettering/fonts'
import { placeBubbles, type PlacedBubble } from '../lettering/placement'

export const FOOTER_TEXT = 'Made with Panelsmith · AI-generated images'

export interface RenderOptions {
  /** 'url' links to the images route (editor preview). 'dataUri' embeds the files (export). */
  images: 'url' | 'dataUri'
}

const f = (n: number) => String(Math.round(n * 10) / 10)
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_')

async function imageHref(project: Project, ref: string, mode: RenderOptions['images']): Promise<string> {
  if (mode === 'url') return `/api/projects/${project.id}/images/${ref}`
  const buf = await readImage(project.id, ref)
  return `data:image/png;base64,${buf.toString('base64')}`
}

/** One bubble: outline paths, then its text as a single glyph path. */
function bubbleSvg(p: PlacedBubble): string {
  const font = loadFont(p.font)
  const lineH = p.fontSize * LINE_HEIGHT
  const cx = p.boxPx.x + p.boxPx.w / 2
  const cy = p.boxPx.y + p.boxPx.h / 2
  const top = cy - (p.lines.length * lineH) / 2
  const baselineShift = ((font.ascender + font.descender) / 2 / font.unitsPerEm) * p.fontSize
  const d = p.lines
    .map((line, i) => {
      const x = cx - textWidth(font, line, p.fontSize) / 2
      return textPath(font, line, x, top + lineH * (i + 0.5) + baselineShift, p.fontSize)
    })
    .join('')
  const outline = p.paths
    .map((pd) => `<path d="${pd}" fill="#fff" stroke="#000" stroke-width="4" stroke-linejoin="round"/>`)
    .join('')
  const textAttrs = p.bubble.kind === 'sfx' ? 'fill="#d4202a" stroke="#000" stroke-width="3" stroke-linejoin="round"' : 'fill="#111"'
  return `<g data-bubble="${attr(p.bubble.id)}">${outline}<path d="${d}" ${textAttrs}/></g>`
}

async function panelSvg(project: Project, panel: Panel, slot: PxRect, opts: RenderOptions): Promise<string> {
  const id = `clip-${safeId(panel.id)}`
  const parts = [
    `<clipPath id="${id}"><rect x="${f(slot.x)}" y="${f(slot.y)}" width="${f(slot.w)}" height="${f(slot.h)}"/></clipPath>`,
  ]
  if (panel.image) {
    const href = await imageHref(project, panel.image, opts.images)
    parts.push(
      `<image href="${attr(href)}" x="${f(slot.x)}" y="${f(slot.y)}" width="${f(slot.w)}" height="${f(slot.h)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`,
    )
  } else {
    parts.push(`<rect x="${f(slot.x)}" y="${f(slot.y)}" width="${f(slot.w)}" height="${f(slot.h)}" fill="#e6e6e6"/>`)
  }
  parts.push(
    `<rect x="${f(slot.x)}" y="${f(slot.y)}" width="${f(slot.w)}" height="${f(slot.h)}" fill="none" stroke="#000" stroke-width="${BORDER}"/>`,
  )
  const placed = placeBubbles(panel, slot, {
    dir: project.readingDirection,
    upper: project.letteringCase === 'upper',
  })
  parts.push(`<g transform="translate(${f(slot.x)} ${f(slot.y)})">${placed.map(bubbleSvg).join('')}</g>`)
  return `<g data-panel="${attr(panel.id)}">${parts.join('')}</g>`
}

function footerSvg(): string {
  const font = loadFont('dialogue')
  const size = 26
  const x = PAGE_W / 2 - textWidth(font, FOOTER_TEXT, size) / 2
  return `<path data-footer="1" d="${textPath(font, FOOTER_TEXT, x, PAGE_H - 70 + 38, size)}" fill="#444"/>`
}

/** The single source of truth for a page: preview and PNG export both come from this string. */
export async function renderPageSvg(project: Project, page: Page, opts: RenderOptions): Promise<string> {
  const slots = slotRects(getTemplate(page.templateId))
  const panels: string[] = []
  for (const panel of page.panels) {
    const slot = slots[panel.slot]
    if (!slot) throw new Error(`Panel ${panel.id} has no slot ${panel.slot} in ${page.templateId}`)
    panels.push(await panelSvg(project, panel, slot, opts))
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}">` +
    `<rect width="${PAGE_W}" height="${PAGE_H}" fill="#fff"/>` +
    panels.join('') +
    (project.showFooter ? footerSvg() : '') +
    `</svg>`
  )
}
