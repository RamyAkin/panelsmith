import { assertProjectId, readImage, assertImageRef } from '../../../../../../core/storage'
import { guard } from '../../../../../../server/http'

type Ctx = { params: Promise<{ id: string; file: string }> }

export function GET(_req: Request, { params }: Ctx): Promise<Response> {
  return guard(async () => {
    const { id, file } = await params
    assertProjectId(id)
    assertImageRef(file)
    const png = await readImage(id, file)
    return new Response(new Uint8Array(png), {
      headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable' },
    })
  })
}
