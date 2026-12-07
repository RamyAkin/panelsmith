import { listProjects } from '../../../core/storage'
import { compileBook } from '../../../export/book'
import { RouteError, guard } from '../../../server/http'
import { isFake } from '../../../server/providers'

/** One PDF with every finished comic, oldest first. Unfinished and placeholder (fake-drawn) comics are left out. */
export function GET(): Promise<Response> {
  return guard(async () => {
    const book = await compileBook(await listProjects(), { includePlaceholders: isFake() })
    if (book.pages === 0) throw new RouteError(409, 'nothing-ready', 'No finished comics yet. Finish one before you export.')
    return new Response(new Uint8Array(book.pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': 'attachment; filename="panelsmith-comics.pdf"',
        'x-panelsmith-pages': String(book.pages),
        'x-panelsmith-skipped': String(book.skipped.length),
      },
    })
  })
}
