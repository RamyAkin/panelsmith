import { loadProject, readImage, saveImage, withProject } from '../core/storage'
import type { Panel, Project } from '../core/types'
import { recordUsage } from '../providers/ledger'
import type { ImageProvider } from '../providers/types'
import { ESTIMATE, reserveBudget } from './budget'
import { claimDraw } from './inflight'
import { forStyle } from './monochrome'
import { panelPrompt } from './prompts'

function findPanel(project: Project, panelId: string): Panel {
  for (const page of project.pages) {
    const p = page.panels.find((x) => x.id === panelId)
    if (p) return p
  }
  throw new Error(`No panel ${panelId} in project ${project.id}`)
}

/**
 * Step 4: draws one panel with the sheets of its characters as references, at the panel's aspect.
 * Drawing it again is the same call: the new image becomes current and the old one stays in imageHistory.
 */
export async function drawPanel(projectId: string, panelId: string, image: ImageProvider): Promise<Panel> {
  const project = await loadProject(projectId)
  const panel = findPanel(project, panelId)
  const unclaim = claimDraw(projectId, panelId)
  try {
    const release = await reserveBudget(projectId, image.model, ESTIMATE.image)
    try {
      const cast = panel.characterIds.map((id) => project.characters.find((c) => c.id === id)!).filter(Boolean)
      const referenced = cast.filter((c) => c.sheet).slice(0, image.maxRefs)
      const refs = await Promise.all(referenced.map((c) => readImage(projectId, c.sheet!)))

      await withProject(projectId, (p) => {
        findPanel(p, panelId).status = 'drawing'
      })
      try {
        const { png, usage } = await image.generate({ prompt: panelPrompt(panel, cast, project, referenced), refs, aspect: panel.aspect })
        const ref = await saveImage(projectId, panelId, forStyle(png, project.style.presetId))
        await recordUsage(projectId, { step: 'panel', targetId: panelId, provider: image.id, model: image.model, usage })
        return await withProject(projectId, (p) => {
          const x = findPanel(p, panelId)
          x.image = ref
          x.imageHistory.push(ref)
          x.check = null // found on the old picture
          x.status = 'done'
          return x
        })
      } catch (e) {
        await withProject(projectId, (p) => {
          findPanel(p, panelId).status = 'error'
        })
        throw e
      }
    } finally {
      await release()
    }
  } finally {
    unclaim()
  }
}
