import { Resvg } from '@resvg/resvg-js'
import { PAGE_W } from '../layout/templates'
import { addAiLabel } from './png-meta'

/**
 * Rasterises a page SVG at 2000 px wide and adds the AI label. The SVG must embed its images
 * (renderPageSvg with images: 'dataUri'); linked images are not fetched. Page text is already
 * glyph paths, so no fonts are loaded.
 */
export function exportPng(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: PAGE_W },
    font: { loadSystemFonts: false },
  })
  return addAiLabel(Buffer.from(resvg.render().asPng()))
}
