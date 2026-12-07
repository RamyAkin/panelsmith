import { loadProject } from '../core/storage'
import type { Project } from '../core/types'
import { assignTemplate } from '../layout/assign'
import type { ImageProvider, LLMProvider } from '../providers/types'
import { checkPanel } from './check'
import { extraFigures, redrawCrowded } from './crowd'
import { drawPanel } from './panel'
import { pagesWanted, remainingSteps, pool } from './steps'
import { runScript } from './script'
import { drawSheet } from './sheet'

export interface RunProgress {
  step: 'script' | 'sheet' | 'panel' | 'check'
  done: number
  total: number
}

export interface RunOptions {
  /** One-page comics only; pages of a longer comic get 4 to 6 panels as the story needs. */
  panelCount?: number
  /** Pages in the whole comic. Default 1. */
  pageCount?: number
  /** Write and draw only this many pages now. A later run picks up from there. */
  pages?: number
  /** Image calls in flight at once. Default 2. */
  concurrency?: number
  /** Extra draws for a panel that shows more figures than its cast. 0 turns it off. */
  redraws?: number
  onProgress?: (p: RunProgress) => void
}

/**
 * Whole pipeline, headless: script, then every sheet, then every panel. Resumable: finished steps are skipped.
 * The browser runs the same order one call at a time through the API routes.
 */
export async function runPipeline(
  projectId: string,
  llm: LLMProvider,
  image: ImageProvider,
  opts: RunOptions = {},
): Promise<Project> {
  const limit = opts.concurrency ?? 2
  const report = (step: RunProgress['step'], done: number, total: number) => opts.onProgress?.({ step, done, total })

  // One script call per step: the one-page script, or the outline and then each page in turn.
  let project = await loadProject(projectId)
  const multi = Boolean(project.outline) || (opts.pageCount ?? 1) > 1
  // Multi-page: the outline is one step, then one per page.
  const stepsDone = (p: Project) => (multi ? (p.outline ? 1 : 0) + p.pages.length : 0)
  const target = multi ? 1 + pagesWanted({ outline: project.outline ?? Array.from({ length: opts.pageCount ?? 1 }) }, opts.pages) : 1
  while (remainingSteps(project, opts.pages).script) {
    const before = stepsDone(project)
    report('script', before, target)
    project = await runScript(projectId, llm, { panelCount: opts.panelCount, pageCount: opts.pageCount, assign: assignTemplate })
    if (multi && stepsDone(project) === before) throw new Error('The script step made no progress')
    if (!multi) break
  }
  report('script', target, target)

  const { sheets } = remainingSteps(project)
  let done = 0
  report('sheet', 0, sheets.length)
  await pool(sheets, limit, async (id) => {
    await drawSheet(projectId, id, image)
    report('sheet', ++done, sheets.length)
  })

  const { panels } = remainingSteps(await loadProject(projectId))
  done = 0
  report('panel', 0, panels.length)
  await pool(panels, limit, async (id) => {
    await drawPanel(projectId, id, image)
    report('panel', ++done, panels.length)
  })

  // Find heads so lettering keeps off faces. One at a time: these are cheap text-model calls.
  const unchecked = (await loadProject(projectId)).pages
    .flatMap((p) => p.panels)
    .filter((p) => p.image && !p.check && p.characterIds.length > 0)
  done = 0
  report('check', 0, unchecked.length)
  for (const p of unchecked) {
    await checkPanel(projectId, p.id, llm)
    report('check', ++done, unchecked.length)
  }

  // A panel with more figures than its cast usually shows a character twice: draw it again.
  const crowded = (await loadProject(projectId)).pages.flatMap((p) => p.panels).filter((p) => extraFigures(p) > 0)
  done = 0
  if (crowded.length) report('panel', 0, crowded.length)
  for (const p of crowded) {
    await redrawCrowded(projectId, p.id, llm, image, opts.redraws ?? 2)
    report('panel', ++done, crowded.length)
  }
  return loadProject(projectId)
}
