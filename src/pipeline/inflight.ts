import { RouteError } from '../server/http'

const active = new Set<string>()

/**
 * Marks one paid draw (a panel or a sheet) as running in this process. Throws a 409 if one already is.
 * Returns the function that clears the mark. A `drawing` status left on disk by a crash does not block a retry.
 */
export function claimDraw(projectId: string, targetId: string): () => void {
  const key = `${projectId}/${targetId}`
  if (active.has(key)) throw new RouteError(409, 'already-drawing', 'This image is already being drawn. Wait for it to finish.')
  active.add(key)
  return () => void active.delete(key)
}
