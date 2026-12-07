import { z } from 'zod'
import { MAX_BUBBLE_CHARS } from '../../../../../../core/schema'
import { withProject } from '../../../../../../core/storage'
import { RouteError, guard, json, readBody } from '../../../../../../server/http'
import { findPanel } from '../../../../../../server/panels'
import { view } from '../../../../../../server/view'

type Ctx = { params: Promise<{ id: string; pid: string }> }

const patchSchema = z.object({
  description: z.string().trim().min(1).max(1000).optional(),
  bubbles: z.array(z.object({ id: z.string().min(1), text: z.string().trim().min(1).max(MAX_BUBBLE_CHARS) })).max(10).optional(),
})

/** Edits the panel description and the text of existing bubbles. */
export function PATCH(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, pid } = await params
    const b = patchSchema.parse(await readBody(req))
    const project = await withProject(id, (p) => {
      const panel = findPanel(p, pid)
      if (b.description !== undefined) panel.description = b.description
      for (const edit of b.bubbles ?? []) {
        const bubble = panel.bubbles.find((x) => x.id === edit.id)
        if (!bubble) throw new RouteError(404, 'not-found', `No bubble ${edit.id} in panel ${pid}`)
        bubble.text = edit.text
      }
      return p
    })
    return json(view(project))
  })
}
