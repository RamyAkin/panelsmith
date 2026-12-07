import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FOOTER_TEXT, renderPageSvg } from '../src/render/page'
import { makeProject } from './page-fixture'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-'))
  process.env.DATA_DIR = dir
})

afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length

describe('renderPageSvg', () => {
  it('draws 4 to 6 images, one bubble path per line of dialogue, and no <text>', async () => {
    for (const n of [4, 5, 6]) {
      const { project, page } = await makeProject(n)
      const svg = await renderPageSvg(project, page, { images: 'url' })
      const lines = page.panels.reduce((s, p) => s + p.bubbles.length, 0)
      expect(count(svg, /<image /g)).toBe(n)
      expect(count(svg, /<g data-bubble=/g)).toBe(lines)
      expect(svg).not.toContain('<text')
      expect(count(svg, /<g data-bubble="[^"]*"><path d="M/g)).toBeGreaterThanOrEqual(lines)
    }
  })

  it('uses links in url mode and embeds files in dataUri mode', async () => {
    const { project, page } = await makeProject(4)
    const url = await renderPageSvg(project, page, { images: 'url' })
    expect(url).toContain('href="/api/projects/demo/images/p0-1.png"')
    const data = await renderPageSvg(project, page, { images: 'dataUri' })
    expect(count(data, /href="data:image\/png;base64,/g)).toBe(4)
  })

  it('draws the footer as a path, and omits it when switched off', async () => {
    const { project, page } = await makeProject(4)
    expect(FOOTER_TEXT).toContain('AI-generated images')
    expect(await renderPageSvg(project, page, { images: 'url' })).toContain('data-footer="1"')
    project.showFooter = false
    expect(await renderPageSvg(project, page, { images: 'url' })).not.toContain('data-footer')
  })

  it('shows a grey placeholder for a panel with no image', async () => {
    const { project, page } = await makeProject(4)
    page.panels[1]!.image = null
    const svg = await renderPageSvg(project, page, { images: 'url' })
    expect(count(svg, /<image /g)).toBe(3)
    expect(svg).toContain('fill="#e6e6e6"')
  })

  it('is deterministic and matches its snapshot', async () => {
    const { project, page } = await makeProject(5)
    const a = await renderPageSvg(project, page, { images: 'url' })
    expect(await renderPageSvg(project, page, { images: 'url' })).toBe(a)
    expect(a).toMatchSnapshot()
  })
})
