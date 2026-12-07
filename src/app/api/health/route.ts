import { json } from '../../../server/http'

export function GET(): Response {
  return json({ ok: true })
}
