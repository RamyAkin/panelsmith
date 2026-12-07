// Re-letters and exports page 1 of a saved project. Draws no images.
// With --check, first finds heads in panels that have none (one text-model vision call each).
// Usage: node --env-file=.env.local --import tsx scripts/export-page.ts <project-id> [out.png] [--check]
import { writeFileSync } from 'node:fs'
import { loadProject } from '../src/core/storage'
import { exportPng } from '../src/export/png'
import { checkPanel } from '../src/pipeline/check'
import { renderPageSvg } from '../src/render/page'
import { resolveLLM } from '../src/server/providers'

const args = process.argv.slice(2)
const check = args.includes('--check')
const [id, out = 'page.png'] = args.filter((a) => a !== '--check')
if (!id) throw new Error('usage: export-page.ts <project-id> [out.png]')
let project = await loadProject(id)
if (check) {
  const llm = resolveLLM({}, { topic: project.topic })
  for (const p of project.pages.flatMap((x) => x.panels)) {
    if (!p.image || p.check || p.characterIds.length === 0) continue
    const r = await checkPanel(id, p.id, llm)
    console.error(`check ${p.id}: ${r ? `${r.heads.length} head(s)` : 'no result'}`)
  }
  project = await loadProject(id)
}
const page = project.pages[0]
if (!page) throw new Error(`project ${id} has no page`)
writeFileSync(out, exportPng(await renderPageSvg(project, page, { images: 'dataUri' })))
console.log(out)
