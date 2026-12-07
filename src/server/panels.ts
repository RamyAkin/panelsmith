import type { Panel, Project } from '../core/types'
import { RouteError } from './http'

export function findPanel(project: Project, panelId: string): Panel {
  for (const page of project.pages) {
    const p = page.panels.find((x) => x.id === panelId)
    if (p) return p
  }
  throw new RouteError(404, 'not-found', `No panel ${panelId} in project ${project.id}`)
}
