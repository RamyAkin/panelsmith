// Dev helper: renders the test fixture page to a PNG so layout changes can be eyeballed.
import { writeFileSync } from 'node:fs'
import { makeProject } from '../tests/page-fixture'
import { renderPageSvg } from '../src/render/page'
import { exportPng } from '../src/export/png'

const out = process.argv[2] ?? '.swarm/panelsmith/sample-page.png'
const { project, page } = await makeProject()
writeFileSync(out, exportPng(await renderPageSvg(project, page, { images: "dataUri" })))
console.log(out)
