import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { GET as exportPage } from '../src/app/api/projects/[id]/export/route'
import { createProject, loadProject } from '../src/core/storage'
import { pagePrompt } from '../src/pipeline/prompts'
import { runPipeline } from '../src/pipeline/run'
import { ScriptError, runScript, writeOutline } from '../src/pipeline/script'
import { remainingSteps } from '../src/pipeline/steps'
import { fakeImage, fakeLLM } from '../src/providers/fake'
import type { FakeCallLog } from '../src/providers/fake'
import { fakeScriptReply } from '../src/server/fake-script'

let dir: string
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-multi-'))
  process.env.DATA_DIR = dir
})
afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

const cast = [{ name: 'Kenji', role: 'cook', hair: 'grey topknot', build: 'wiry', outfit: 'apron', colours: 'white, indigo' }]
const outline = (n: number) => JSON.stringify({ title: 'Broth', characters: cast, pages: Array.from({ length: n }, (_, i) => `beat ${i + 1}`) })
const panel = (who: string) => ({ shot: 'medium', description: 'At the stall.', characters: [who], bubbles: [{ kind: 'speech', speaker: who, text: 'Hi.' }] })

describe('outline', () => {
  it('keeps the first N beats when the model writes more, and repairs too few', async () => {
    const extra = await writeOutline(fakeLLM({ respond: outline(6) }), 'ramen', 4)
    expect(extra.outline.pages).toEqual(['beat 1', 'beat 2', 'beat 3', 'beat 4'])
    const log: FakeCallLog = []
    const fixed = await writeOutline(fakeLLM({ respond: [outline(2), outline(4)], log }), 'ramen', 4)
    expect(fixed.outline.pages).toHaveLength(4)
    expect((log[1]!.req as { prompt: string }).prompt).toContain('need exactly 4 page beats')
  })
})

describe('runScript, multi-page', () => {
  it('writes the outline first, then one page per call, each with its own template', async () => {
    const { id } = await createProject({ title: 't', topic: 'ramen' })
    const log: FakeCallLog = []
    const llm = fakeLLM({ respond: [outline(3), JSON.stringify({ panels: [panel('Kenji'), panel('Kenji'), panel('Kenji'), panel('Kenji')] })], log })
    let p = await runScript(id, llm, { pageCount: 3, assign: (pg) => ({ ...pg, templateId: 'picked' }) })
    expect(p.outline).toEqual(['beat 1', 'beat 2', 'beat 3'])
    expect(p.pages).toHaveLength(0)
    expect(remainingSteps(p).script).toBe(true)
    p = await runScript(id, llm, { pageCount: 3 })
    expect(p.pages).toHaveLength(1)
    expect(p.pages[0]!.templateId).toBe('unassigned')
    expect(p.pages[0]!.panels[0]!.characterIds).toEqual([p.characters[0]!.id])
    // The page call sees the whole outline and which page it is writing.
    const prompt = (log[1]!.req as { prompt: string }).prompt
    expect(prompt).toMatch(/^Write page 1 of 3/)
    expect(prompt).toContain('3. beat 3')
    expect(p.ledger.filter((e) => e.step === 'script')).toHaveLength(2)
  })

  it('rejects a page that names someone outside the cast', async () => {
    const { id } = await createProject({ title: 't', topic: 'ramen' })
    const bad = JSON.stringify({ panels: [panel('Kenji'), panel('Stranger'), panel('Kenji'), panel('Kenji')] })
    await runScript(id, fakeLLM({ respond: outline(2) }), { pageCount: 2 })
    await expect(runScript(id, fakeLLM({ respond: bad }))).rejects.toBeInstanceOf(ScriptError)
    expect((await loadProject(id)).pages).toHaveLength(0)
  })

  it('stops once every outlined page is written', async () => {
    const { id } = await createProject({ title: 't', topic: 'ramen' })
    const page = JSON.stringify({ panels: [panel('Kenji'), panel('Kenji'), panel('Kenji'), panel('Kenji')] })
    const llm = fakeLLM({ respond: [outline(1 + 1), page, page, page] })
    for (let i = 0; i < 3; i++) await runScript(id, llm, { pageCount: 2 })
    const p = await runScript(id, llm, { pageCount: 2 })
    expect(p.pages).toHaveLength(2)
    expect(remainingSteps(p).script).toBe(false)
  })
})

describe('pagePrompt', () => {
  it('carries the previous page, with speaker names, and ends the story on the last page', () => {
    const base = { topic: 'ramen', title: 'Broth', characters: [{ name: 'Kenji', role: 'cook' }], outline: ['a', 'b'] }
    const previous = [{ description: 'Steam rises.', characterIds: ['c1'], bubbles: [{ id: 'b', kind: 'speech' as const, characterId: 'c1', text: 'Open!', order: 0, box: null, tail: null, fontSize: null }] }]
    const p = pagePrompt({ ...base, index: 1, previous, names: { c1: 'Kenji' } })
    expect(p).toContain('- Panel 1: Steam rises. Kenji: "Open!"')
    expect(p).toContain('This is the last page: end the story.')
    expect(pagePrompt({ ...base, index: 0, previous: null })).toContain('makes the reader turn the page')
  })
})

describe('runPipeline, multi-page', () => {
  it('draws only the pages asked for, then resumes from there', async () => {
    const { id } = await createProject({ title: 't', topic: 'ramen' })
    const llm = fakeLLM({ respond: fakeScriptReply('ramen', 5) })
    const image = fakeImage()
    let p = await runPipeline(id, llm, image, { pageCount: 4, pages: 2 })
    expect(p.outline).toHaveLength(4)
    expect(p.pages.map((pg) => pg.panels.length)).toEqual([4, 5])
    expect(p.pages.every((pg) => pg.templateId !== 'unassigned' && pg.panels.every((x) => x.image))).toBe(true)
    expect(remainingSteps(p).script).toBe(true)
    expect(remainingSteps(p, 2).script).toBe(false)

    p = await runPipeline(id, llm, image, { pageCount: 4 })
    expect(p.pages.map((pg) => pg.index)).toEqual([0, 1, 2, 3])
    expect(p.characters).toHaveLength(2)
    expect(remainingSteps(p).panels).toEqual([])

    // One PDF of this comic, a page per comic page.
    const res = await exportPage(new Request(`http://127.0.0.1:3000/x?format=pdf`), { params: Promise.resolve({ id }) })
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect((await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))).getPageCount()).toBe(4)
  }, 60_000)
})

describe('panelCast', () => {
  it('adds cast members the description names but the list leaves out, in order of mention', async () => {
    const { panelCast } = await import('../src/pipeline/script')
    const names = ['Kenji', 'Ren', 'Old Mae']
    expect(panelCast({ characters: ['Kenji'], description: "Kenji's eyes lock onto Ren." }, names)).toEqual(['Kenji', 'Ren'])
    expect(panelCast({ characters: [], description: 'Old Mae waves at Ren.' }, names)).toEqual(['Old Mae', 'Ren'])
    // Whole words only: "Rennet" is not Ren.
    expect(panelCast({ characters: ['Kenji'], description: 'Kenji adds rennet. Rennet!' }, names)).toEqual(['Kenji'])
  })
})
