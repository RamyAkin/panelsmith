import { loadProject } from '../../../../../../../core/storage'
import { finishPanel } from '../../../../../../../pipeline/crowd'
import { drawPanel } from '../../../../../../../pipeline/panel'
import { guard, json, readBody } from '../../../../../../../server/http'
import { picksSchema, resolveImage, tryResolveLLM } from '../../../../../../../server/providers'
import { view } from '../../../../../../../server/view'

type Ctx = { params: Promise<{ id: string; pid: string }> }

/**
 * Step 3: draw or regenerate one panel, then check it: find the heads, and draw again if the
 * picture shows more figures than the cast. The old images stay in imageHistory.
 */
export function POST(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, pid } = await params
    const picks = picksSchema.parse(await readBody(req))
    const image = resolveImage(picks)
    await drawPanel(id, pid, image)
    const { topic } = await loadProject(id)
    await finishPanel(id, pid, tryResolveLLM(picks, { topic }), image)
    return json(view(await loadProject(id)))
  })
}
