import { createProject, saveImage } from '../src/core/storage'
import { fakeImage } from '../src/providers/fake'
import { assignTemplate } from '../src/layout/assign'
import type { Bubble, Page, Panel, Project, ShotType } from '../src/core/types'

export function bubble(id: string, order: number, text: string, over: Partial<Bubble> = {}): Bubble {
  return { id, kind: 'speech', characterId: 'a', text, order, box: null, tail: null, fontSize: null, ...over }
}

export function panel(id: string, shot: ShotType, bubbles: Bubble[], over: Partial<Panel> = {}): Panel {
  return {
    id,
    slot: 0,
    shot,
    description: id,
    characterIds: ['a', 'b'],
    aspect: '1:1',
    image: null,
    imageHistory: [],
    status: 'done',
    check: null,
    bubbles,
    ...over,
  }
}

export const THREE_BUBBLES = [
  bubble('b1', 0, 'Look at that, the cat is going to jump off the roof again!', { characterId: 'a' }),
  bubble('b2', 1, 'It will land on its feet. They always do.', { characterId: 'b' }),
  bubble('b3', 2, 'Not this time. Not with those tiny wings.', { characterId: 'a' }),
]

const SHOTS: ShotType[] = ['establishing', 'medium', 'close-up', 'wide', 'medium', 'close-up']

/** A project with one page of n panels, each with a fake image on disk. DATA_DIR must be set. */
export async function makeProject(n = 5): Promise<{ project: Project; page: Page }> {
  const project = await createProject({ id: 'demo', title: 'Demo', topic: 'a cat learns to fly' })
  const img = fakeImage()
  const panels: Panel[] = []
  for (let i = 0; i < n; i++) {
    const { png } = await img.generate({ prompt: `panel ${i}`, refs: [], aspect: '1:1' })
    const ref = await saveImage(project.id, `p${i}`, png)
    const bubbles =
      i === 0
        ? THREE_BUBBLES
        : [bubble(`b${i}`, 0, 'Wait for me!', { characterId: i % 2 ? 'b' : 'a' })]
    panels.push(panel(`p${i}`, SHOTS[i]!, bubbles, { image: ref, imageHistory: [ref] }))
  }
  const page = assignTemplate({ id: 'page1', index: 0, templateId: '', panels })
  project.pages = [page]
  return { project, page }
}
