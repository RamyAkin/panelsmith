import { loadProject } from '../../../../../core/storage'
import { compileBook } from '../../../../../export/book'
import { exportPng } from '../../../../../export/png'
import { renderPageSvg } from '../../../../../render/page'
import { RouteError, guard } from '../../../../../server/http'

type Ctx = { params: Promise<{ id: string }> }

/**
 * PNG download of one page (`?page=0`), same SVG as the preview with images embedded.
 * `?format=pdf` instead gives every finished page of this comic in one PDF.
 */
export function GET(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id } = await params
    const q = new URL(req.url).searchParams
    const project = await loadProject(id)
    if (q.get('format') === 'pdf') {
      const book = await compileBook([project], { includePlaceholders: true, title: project.title })
      if (book.pages === 0) throw new RouteError(409, 'not-ready', 'No page is finished yet.')
      return new Response(new Uint8Array(book.pdf), {
        headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${id}.pdf"` },
      })
    }
    const n = q.get('page') ?? '0'
    const page = /^\d+$/.test(n) ? project.pages[Number(n)] : undefined
    if (!page) throw new RouteError(404, 'not-found', `No page ${n}`)
    if (page.panels.some((p) => !p.image)) {
      throw new RouteError(409, 'not-ready', 'Some panels are not drawn yet. Finish generating before you export.')
    }
    const png = exportPng(await renderPageSvg(project, page, { images: 'dataUri' }))
    return new Response(new Uint8Array(png), {
      headers: { 'content-type': 'image/png', 'content-disposition': `attachment; filename="${id}-page-${Number(n) + 1}.png"` },
    })
  })
}
