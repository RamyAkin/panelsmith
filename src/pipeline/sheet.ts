import { loadProject, saveImage, withProject } from '../core/storage'
import type { Character } from '../core/types'
import { recordUsage } from '../providers/ledger'
import type { ImageProvider } from '../providers/types'
import { ESTIMATE, reserveBudget } from './budget'
import { claimDraw } from './inflight'
import { forStyle } from './monochrome'
import { sheetPrompt } from './prompts'

/** Step 3: one turnaround sheet. Calling it again makes a new version and keeps the old one in sheetHistory. */
export async function drawSheet(projectId: string, characterId: string, image: ImageProvider): Promise<Character> {
  const project = await loadProject(projectId)
  const character = project.characters.find((c) => c.id === characterId)
  if (!character) throw new Error(`No character ${characterId} in project ${projectId}`)
  const unclaim = claimDraw(projectId, characterId)
  try {
    const release = await reserveBudget(projectId, image.model, ESTIMATE.image)
    try {
      const { png, usage } = await image.generate({ prompt: sheetPrompt(character, project), refs: [], aspect: '3:2' })
      const ref = await saveImage(projectId, characterId, forStyle(png, project.style.presetId))
      await recordUsage(projectId, { step: 'sheet', targetId: characterId, provider: image.id, model: image.model, usage })
      return await withProject(projectId, (p) => {
        const c = p.characters.find((x) => x.id === characterId)!
        c.sheet = ref
        c.sheetHistory.push(ref)
        return c
      })
    } finally {
      await release()
    }
  } finally {
    unclaim()
  }
}
