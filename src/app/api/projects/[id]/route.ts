import { loadProject } from '../../../../core/storage'
import { guard, json } from '../../../../server/http'
import { view } from '../../../../server/view'

type Ctx = { params: Promise<{ id: string }> }

export function GET(_req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => json(view(await loadProject((await params).id))))
}
