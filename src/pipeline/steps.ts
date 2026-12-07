import type { Project } from '../core/types'

/** What is left to do, in the order it must run: script, then sheets, then panels. Safe to import in the browser. */
export interface Remaining {
  script: boolean
  sheets: string[]
  panels: string[]
}

/** Pages the comic should have once written: the outline's length, capped at `upTo` when given. */
export function pagesWanted(project: Pick<Project, 'outline'>, upTo?: number): number {
  return Math.min(project.outline?.length ?? 1, upTo ?? Infinity)
}

/** `upTo` stops the script at that many pages, so a long comic can be drawn a few pages at a time. */
export function remainingSteps(project: Project, upTo?: number): Remaining {
  return {
    script: project.characters.length === 0 || project.pages.length < pagesWanted(project, upTo),
    sheets: project.characters.filter((c) => !c.sheet).map((c) => c.id),
    panels: project.pages.flatMap((pg) => pg.panels.filter((p) => p.status !== 'done' || !p.image).map((p) => p.id)),
  }
}

/** Runs `fn` over `items`, at most `limit` at a time. Stops starting new items after the first failure. */
export async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  let failed: unknown
  let hasFailed = false
  const worker = async () => {
    while (!hasFailed && next < items.length) {
      const item = items[next++]!
      try {
        await fn(item)
      } catch (e) {
        if (!hasFailed) {
          hasFailed = true
          failed = e
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (hasFailed) throw failed
}
