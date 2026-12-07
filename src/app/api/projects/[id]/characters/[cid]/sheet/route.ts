import { drawSheet } from '../../../../../../../pipeline/sheet'
import { loadProject } from '../../../../../../../core/storage'
import { guard, json, readBody } from '../../../../../../../server/http'
import { picksSchema, resolveImage } from '../../../../../../../server/providers'
import { view } from '../../../../../../../server/view'

type Ctx = { params: Promise<{ id: string; cid: string }> }

/** Step 2: draw (or redraw) one character sheet. */
export function POST(req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, cid } = await params
    const picks = picksSchema.parse(await readBody(req))
    await drawSheet(id, cid, resolveImage(picks))
    return json(view(await loadProject(id)))
  })
}
