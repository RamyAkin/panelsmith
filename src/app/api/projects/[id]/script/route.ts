import { z } from 'zod'
import { PAGE_COUNT, PAGE_PANELS } from '../../../../../config'
import { loadProject, withProject } from '../../../../../core/storage'
import { assignTemplate } from '../../../../../layout/assign'
import { runScript } from '../../../../../pipeline/script'
import { guard, json, readBody } from '../../../../../server/http'
import { defaultPicks, picksSchema, resolveLLM } from '../../../../../server/providers'
import { view } from '../../../../../server/view'

type Ctx = { params: Promise<{ id: string }> }

const bodySchema = picksSchema.extend({
  panelCount: z.number().int().min(PAGE_PANELS.min).max(PAGE_PANELS.max).default(5),
  pageCount: z.number().int().min(PAGE_COUNT.min).max(PAGE_COUNT.max).default(1),
})

/**
 * Step 1. One page: topic to script, characters and a page with a template, replacing any earlier script.
 * Multi-page (`pageCount` above 1, or a project that has an outline): the next step only, the outline or one more page.
 */
export function POST(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id } = await params
    const b = bodySchema.parse(await readBody(req))
    const { topic } = await loadProject(id)
    const llm = resolveLLM(b, { topic, panelCount: b.panelCount })
    await runScript(id, llm, { panelCount: b.panelCount, pageCount: b.pageCount, assign: assignTemplate })
    // Remember the models, so a reopened project draws and checks with the same ones.
    const picked = defaultPicks()
    const project = await withProject(id, (p) => {
      p.providers = { llm: b.llm ?? picked.llm, image: b.image ?? picked.image }
      return p
    })
    return json(view(project))
  })
}
