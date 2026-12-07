import { loadProject } from '../../../../../../../core/storage'
import { finishPanel } from '../../../../../../../pipeline/crowd'
import { guard, json, readBody } from '../../../../../../../server/http'
import { picksSchema, resolveImage, tryResolveLLM } from '../../../../../../../server/providers'
import { view } from '../../../../../../../server/view'

type Ctx = { params: Promise<{ id: string; pid: string }> }

/** Checks a drawn panel that has no check yet (an older project, or a check that failed), as the render route does. */
export function POST(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, pid } = await params
    const picks = picksSchema.parse(await readBody(req))
    const { topic } = await loadProject(id)
    await finishPanel(id, pid, tryResolveLLM(picks, { topic }), resolveImage(picks))
    return json(view(await loadProject(id)))
  })
}
