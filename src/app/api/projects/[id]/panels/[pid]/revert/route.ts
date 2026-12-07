import { z } from 'zod'
import { imageRefSchema } from '../../../../../../../core/schema'
import { loadProject, withProject } from '../../../../../../../core/storage'
import { checkPanel } from '../../../../../../../pipeline/check'
import { RouteError, guard, json, readBody } from '../../../../../../../server/http'
import { findPanel } from '../../../../../../../server/panels'
import { picksSchema, tryResolveLLM } from '../../../../../../../server/providers'
import { view } from '../../../../../../../server/view'

type Ctx = { params: Promise<{ id: string; pid: string }> }

/** `image` here is the picture to go back to; `llm` is the text model for the check. */
const bodySchema = z.object({ image: imageRefSchema.optional(), llm: picksSchema.shape.llm })

/** Makes an earlier image current again: the one named in `image`, or the one before the current. History is kept. Checks it again. */
export function POST(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, pid } = await params
    const b = bodySchema.parse(await readBody(req))
    const project = await withProject(id, (p) => {
      const panel = findPanel(p, pid)
      const target = b.image ?? panel.imageHistory[panel.imageHistory.indexOf(panel.image ?? '') - 1]
      if (!target || !panel.imageHistory.includes(target)) {
        throw new RouteError(400, 'no-earlier-image', 'There is no earlier image to go back to.')
      }
      panel.image = target
      panel.check = null // found on the newer picture
      panel.status = 'done'
      return p
    })
    const llm = tryResolveLLM({ llm: b.llm }, { topic: project.topic })
    if (llm) await checkPanel(id, pid, llm)
    return json(view(await loadProject(id)))
  })
}
