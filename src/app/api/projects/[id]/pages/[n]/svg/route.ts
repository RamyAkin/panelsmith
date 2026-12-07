import { loadProject } from '../../../../../../../core/storage'
import { renderPageSvg } from '../../../../../../../render/page'
import { RouteError, guard } from '../../../../../../../server/http'

type Ctx = { params: Promise<{ id: string; n: string }> }

/** Live preview: the page SVG with images linked through the images route. */
export function GET(_req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, n } = await params
    const project = await loadProject(id)
    const page = project.pages[Number(n)]
    if (!/^\d+$/.test(n) || !page) throw new RouteError(404, 'not-found', `No page ${n}`)
    const svg = await renderPageSvg(project, page, { images: 'url' })
    return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' } })
  })
}
