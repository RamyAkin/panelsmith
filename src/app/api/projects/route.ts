import { z } from 'zod'
import { createProject, listProjects } from '../../../core/storage'
import { guard, json, readBody } from '../../../server/http'
import { view } from '../../../server/view'

const STYLES = ['manga-bw', 'western-ink', 'webtoon-soft', 'storybook', 'noir'] as const

const createSchema = z.object({
  topic: z.string().trim().min(1).max(2000),
  presetId: z.enum(STYLES).default('manga-bw'),
  extra: z.string().max(300).default(''),
  showFooter: z.boolean().default(true),
  budgetUsd: z.number().positive().max(1000).nullable().default(null),
})

export function GET(): Promise<Response> {
  return guard(async () => {
    const projects = await listProjects()
    return json({ projects: projects.map((p) => ({ id: p.id, title: p.title, topic: p.topic, createdAt: p.createdAt })) })
  })
}

export function POST(req: Request): Promise<Response> {
  return guard(async () => {
    const b = createSchema.parse(await readBody(req))
    const project = await createProject({
      title: b.topic.slice(0, 60),
      topic: b.topic,
      style: { presetId: b.presetId, extra: b.extra },
      showFooter: b.showFooter,
      budgetUsd: b.budgetUsd,
    })
    return json(view(project), 201)
  })
}
