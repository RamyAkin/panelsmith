import { loadProject, withProject } from '../core/storage'
import type { Panel, Project } from '../core/types'
import type { ImageProvider, LLMProvider } from '../providers/types'
import { BudgetError, PriceUnknownError } from './budget'
import { checkPanel } from './check'
import { drawPanel } from './panel'

function findPanel(project: Project, panelId: string): Panel {
  for (const page of project.pages) {
    const p = page.panels.find((x) => x.id === panelId)
    if (p) return p
  }
  throw new Error(`No panel ${panelId} in project ${project.id}`)
}

/**
 * Extra copies of cast members, by the panel's check: a character drawn twice counts 1. Bystanders
 * a scene asks for ("a crowd of villagers") are not copies. 0 when unchecked or uncounted.
 */
export function extraFigures(panel: Panel): number {
  const copies = panel.check?.copies
  if (!copies) return 0
  return Object.values(copies).reduce((sum, n) => sum + Math.max(0, n - 1), 0)
}

/**
 * Small image models often draw a referenced character twice: once from the reference and once
 * from the scene text. When the check finds a cast member more than once, this draws the panel
 * again, up to `tries` times, and keeps whichever picture had the fewest extras. Every attempt
 * stays in imageHistory.
 */
export async function redrawCrowded(
  projectId: string,
  panelId: string,
  llm: LLMProvider,
  image: ImageProvider,
  tries = 2,
): Promise<Panel> {
  const first = findPanel(await loadProject(projectId), panelId)
  let best = { image: first.image, check: first.check, extra: extraFigures(first) }
  for (let i = 0; i < tries && best.extra > 0; i++) {
    await drawPanel(projectId, panelId, image)
    // A failed check says nothing about the new picture, so it can't beat a counted one.
    if (!(await checkPanel(projectId, panelId, llm))) continue
    const p = findPanel(await loadProject(projectId), panelId)
    const extra = extraFigures(p)
    if (extra < best.extra) best = { image: p.image, check: p.check, extra }
  }
  return withProject(projectId, (p) => {
    const x = findPanel(p, panelId)
    x.image = best.image
    x.check = best.check
    return x
  })
}

/**
 * What follows a panel draw, for the web routes and the CLI alike: find the heads (so bubbles keep
 * off faces) and, if the check finds a cast member drawn twice, draw again via redrawCrowded.
 * With no text model (`llm` null) the panel keeps check = null and lettering guesses.
 */
export async function finishPanel(
  projectId: string,
  panelId: string,
  llm: LLMProvider | null,
  image: ImageProvider,
  redraws = 2,
): Promise<void> {
  if (!llm) return
  const panel = findPanel(await loadProject(projectId), panelId)
  try {
    if (!panel.check) await checkPanel(projectId, panelId, llm)
  } catch (e) {
    // The budget refused the check. The picture is drawn and kept; lettering guesses instead.
    if (e instanceof BudgetError || e instanceof PriceUnknownError) return
    throw e
  }
  const checked = findPanel(await loadProject(projectId), panelId)
  if (redraws > 0 && extraFigures(checked) > 0) await redrawCrowded(projectId, panelId, llm, image, redraws)
}
