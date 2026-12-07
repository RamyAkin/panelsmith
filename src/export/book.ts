import { PDFDocument } from 'pdf-lib'
import type { Page, Project } from '../core/types'
import { PAGE_H, PAGE_W } from '../layout/templates'
import { renderPageSvg } from '../render/page'
import { exportPng } from './png'

/** PDF points per page pixel: the 2000 x 3000 page prints at 300 dpi (6.67 x 10 in). */
const PT = 72 / 300

/** A page is ready when every one of its panels has a picture. */
export function pageReady(page: Page): boolean {
  return page.panels.length > 0 && page.panels.every((p) => p.image)
}

/** Drawn by the fake provider (tests, demos): flat placeholder panels, not a real comic. */
export function isPlaceholder(project: Project): boolean {
  return project.ledger.some((e) => (e.step === 'panel' || e.step === 'sheet') && e.provider === 'fake')
}

export interface BookResult {
  pdf: Uint8Array
  /** Pages in the file. */
  pages: number
  /** Titles of comics left out because they are not finished. */
  skipped: string[]
  /** Comics left out because the fake provider drew them. */
  placeholders: number
}

/**
 * Puts every finished page of every comic into one PDF, oldest comic first, each page the same
 * picture as its PNG export. Unfinished comics are skipped and named in `skipped`. Comics the fake
 * provider drew are left out unless `includePlaceholders` (fake mode, where nothing else exists).
 * Pages are rendered one at a time, so memory holds one page raster plus the growing file.
 */
export async function compileBook(
  projects: Project[],
  opts: { onPage?: (done: number, total: number) => void; includePlaceholders?: boolean; title?: string } = {},
): Promise<BookResult> {
  const real = opts.includePlaceholders ? projects : projects.filter((p) => !isPlaceholder(p))
  const ordered = [...real].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const work = ordered.flatMap((project) => project.pages.filter(pageReady).map((page) => ({ project, page })))
  const skipped = ordered.filter((p) => !p.pages.some(pageReady)).map((p) => p.title)

  const doc = await PDFDocument.create()
  doc.setTitle(opts.title ?? 'Comics made with Panelsmith')
  doc.setCreator('Panelsmith')
  doc.setProducer('Panelsmith')
  doc.setKeywords(['comic', 'AI-generated images'])
  let done = 0
  for (const { project, page } of work) {
    const png = exportPng(await renderPageSvg(project, page, { images: 'dataUri' }))
    const img = await doc.embedPng(png)
    const pdfPage = doc.addPage([PAGE_W * PT, PAGE_H * PT])
    pdfPage.drawImage(img, { x: 0, y: 0, width: PAGE_W * PT, height: PAGE_H * PT })
    opts.onPage?.(++done, work.length)
  }
  return { pdf: await doc.save(), pages: work.length, skipped, placeholders: projects.length - real.length }
}
