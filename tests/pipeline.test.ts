import fs from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createProject, loadProject, readImage, withProject } from '../src/core/storage'
import { fakeImage, fakeLLM } from '../src/providers/fake'
import type { FakeCallLog } from '../src/providers/fake'
import { BudgetError, PriceUnknownError } from '../src/pipeline/budget'
import { drawPanel } from '../src/pipeline/panel'
import { panelPrompt } from '../src/pipeline/prompts'
import { ScriptError, runScript } from '../src/pipeline/script'
import { RouteError } from '../src/server/http'
import { drawSheet } from '../src/pipeline/sheet'
import { checkPanel } from '../src/pipeline/check'
import { extraFigures, finishPanel, redrawCrowded } from '../src/pipeline/crowd'

const valid = readFileSync(path.join(__dirname, 'fixtures', 'script-valid.json'), 'utf8')
let dir: string
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-'))
  process.env.DATA_DIR = dir
})
afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

async function runAll(log: FakeCallLog, budgetUsd: number | null = null) {
  const { id } = await createProject({ title: 'Cat', topic: 'a cat learns to fly', budgetUsd })
  const llm = fakeLLM({ respond: valid, log })
  const image = fakeImage({ log })
  let p = await runScript(id, llm)
  for (const c of p.characters) await drawSheet(id, c.id, image)
  for (const panel of p.pages[0]!.panels) await drawPanel(id, panel.id, image)
  p = await loadProject(id)
  return { id, p, image }
}

describe('pipeline', () => {
  it('draws every sheet before any panel, and gives each panel its characters sheets', async () => {
    const log: FakeCallLog = []
    const { id, p } = await runAll(log)
    const images = log.filter((c) => c.kind === 'image')
    const nChars = p.characters.length
    expect(nChars).toBe(2)
    // sheets (no refs) come first, then panels
    expect(images.slice(0, nChars).every((c) => c.req.refs.length === 0)).toBe(true)
    const panelCalls = images.slice(nChars)
    expect(panelCalls).toHaveLength(5)
    const panels = p.pages[0]!.panels
    for (const [i, panel] of panels.entries()) {
      const expected = await Promise.all(
        panel.characterIds.map((cid) => readImage(id, p.characters.find((c) => c.id === cid)!.sheet!)),
      )
      const got = panelCalls[i]!.req.refs
      expect(got.map((b) => b.toString('base64'))).toEqual(expected.map((b) => b.toString('base64')))
      expect(panelCalls[i]!.req.prompt).toMatch(/no text, no speech bubbles/i)
      expect(panelCalls[i]!.req.aspect).toBe(panel.aspect)
    }
  })

  it('saves after each step and records one ledger entry per call', async () => {
    const { p } = await runAll([])
    expect(p.title).toBe('Kit Learns To Fly')
    expect(p.pages[0]!.panels.every((x) => x.status === 'done' && x.image && x.imageHistory.length === 1)).toBe(true)
    expect(p.characters.every((c) => c.sheet && c.sheetHistory.length === 1)).toBe(true)
    const steps = p.ledger.map((e) => e.step)
    expect(steps.filter((s) => s === 'script')).toHaveLength(1)
    expect(steps.filter((s) => s === 'sheet')).toHaveLength(2)
    expect(steps.filter((s) => s === 'panel')).toHaveLength(5)
  })

  it('drawing a panel again keeps history', async () => {
    const { id, p, image } = await runAll([])
    const panel = p.pages[0]!.panels[0]!
    await drawPanel(id, panel.id, image)
    const after = (await loadProject(id)).pages[0]!.panels[0]!
    expect(after.imageHistory).toHaveLength(2)
    expect(after.image).toBe(after.imageHistory[1])
  })

  it('applies the caller-supplied template step', async () => {
    const { id } = await createProject({ title: 'Cat', topic: 't' })
    const p = await runScript(id, fakeLLM({ respond: valid }), {
      assign: (page) => ({ ...page, templateId: 'T', panels: page.panels.map((x) => ({ ...x, aspect: '16:9' as const })) }),
    })
    expect(p.pages[0]!.templateId).toBe('T')
    expect(p.pages[0]!.panels.every((x) => x.aspect === '16:9')).toBe(true)
  })

  it('stops before a call that would pass the budget, and marks nothing drawn', async () => {
    const { id } = await createProject({ title: 'Cat', topic: 't', budgetUsd: 0.05 })
    await runScript(id, fakeLLM({ respond: valid }))
    const cheap = fakeImage()
    // A priced model: gemini-2.5-flash-image costs 0.039 per image plus input tokens.
    const priced = { ...cheap, model: 'gemini-2.5-flash-image' }
    const p = await loadProject(id)
    await drawSheet(id, p.characters[0]!.id, priced)
    await expect(drawSheet(id, p.characters[1]!.id, priced)).rejects.toBeInstanceOf(BudgetError)
    const after = await loadProject(id)
    expect(after.characters[1]!.sheet).toBeNull()
    expect(after.ledger.filter((e) => e.step === 'sheet')).toHaveLength(1)
  })

  it('marks a panel as error when the provider fails', async () => {
    const { id, p } = await runAll([])
    const bad = { ...fakeImage(), generate: async () => { throw new Error('boom') } }
    await expect(drawPanel(id, p.pages[0]!.panels[0]!.id, bad)).rejects.toThrow('boom')
    expect((await loadProject(id)).pages[0]!.panels[0]!.status).toBe('error')
  })

  it('refuses a priced-budget call for a model with no price, unless allowed', async () => {
    const { id } = await createProject({ title: 'Cat', topic: 't', budgetUsd: 5 })
    await runScript(id, fakeLLM({ respond: valid }))
    const p = await loadProject(id)
    const unpriced = { ...fakeImage(), model: 'gpt-image-1' }
    await expect(drawSheet(id, p.characters[0]!.id, unpriced)).rejects.toBeInstanceOf(PriceUnknownError)
    expect((await loadProject(id)).ledger.filter((e) => e.step === 'sheet')).toHaveLength(0)
    process.env.PANELSMITH_ALLOW_UNPRICED = '1'
    try {
      await drawSheet(id, p.characters[0]!.id, unpriced)
    } finally {
      delete process.env.PANELSMITH_ALLOW_UNPRICED
    }
  })

  it('does not let concurrent calls pass the budget', async () => {
    const { id } = await createProject({ title: 'Cat', topic: 't', budgetUsd: 0.05 })
    await runScript(id, fakeLLM({ respond: valid }))
    const p = await loadProject(id)
    const priced = { ...fakeImage(), model: 'gemini-2.5-flash-image' }
    const results = await Promise.allSettled(p.characters.concat(p.characters).map((c) => drawSheet(id, c.id, priced)))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await loadProject(id)).ledger.filter((e) => e.step === 'sheet')).toHaveLength(1)
  })

  it('answers 409 for a second draw of the same panel and sheet, and keeps all images', async () => {
    const { id, p, image } = await runAll([])
    const panel = p.pages[0]!.panels[0]!
    const slow = { ...image, generate: async (a: Parameters<typeof image.generate>[0]) => (await new Promise((r) => setTimeout(r, 20)), image.generate(a)) }
    const [a, b] = await Promise.allSettled([drawPanel(id, panel.id, slow), drawPanel(id, panel.id, slow)])
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected'])
    const err = (a.status === 'rejected' ? a : (b as PromiseRejectedResult)).reason
    expect(err).toBeInstanceOf(RouteError)
    expect(err.status).toBe(409)
    const c = p.characters[0]!
    const sheets = await Promise.allSettled([drawSheet(id, c.id, slow), drawSheet(id, c.id, slow)])
    expect(sheets.map((s) => s.status).sort()).toEqual(['fulfilled', 'rejected'])
    const after = await loadProject(id)
    expect(after.pages[0]!.panels[0]!.imageHistory).toHaveLength(2)
    expect(after.characters[0]!.sheetHistory).toHaveLength(2)
  })

  it('records usage of billed calls when the script fails', async () => {
    const { id } = await createProject({ title: 'Cat', topic: 't' })
    await expect(runScript(id, fakeLLM({ respond: 'not json at all' }))).rejects.toBeInstanceOf(ScriptError)
    const ledger = (await loadProject(id)).ledger
    // One line per paid call: the first try and the repair.
    expect(ledger).toHaveLength(2)
    expect(ledger.every((e) => e.step === 'script' && e.inTokens + e.outTokens > 0)).toBe(true)
  })

  it('checks the budget again before the repair call', async () => {
    // The script estimate for claude-sonnet-5-5 is $0.034; the first reply alone costs about $0.01.
    const { id } = await createProject({ title: 'Cat', topic: 't', budgetUsd: 0.04 })
    const log: FakeCallLog = []
    const llm = { ...fakeLLM({ respond: 'x'.repeat(4000), log }), model: 'claude-sonnet-5-5' }
    await expect(runScript(id, llm)).rejects.toBeInstanceOf(BudgetError)
    expect(log).toHaveLength(1)
    expect((await loadProject(id)).ledger).toHaveLength(1)
  })
})

describe('crowded panels', () => {
  /**
   * A checker that reports the given total figure counts, one per call, and finds no heads.
   * Figures beyond the cast come back as extra copies of the first character.
   */
  const counter = (counts: number[]) =>
    fakeLLM({
      respond: (req, n) => {
        const names = /exactly one of: (.*)\./.exec(req.prompt)![1]!.split(', ')
        const extra = counts[Math.min(n, counts.length - 1)]! - names.length
        const copies = Object.fromEntries(names.map((name, i) => [name, i === 0 ? 1 + extra : 1]))
        return JSON.stringify({ heads: [], text: false, copies })
      },
    })

  async function castPanel() {
    const { id, p, image } = await runAll([])
    const panel = p.pages[0]!.panels.find((x) => x.characterIds.length > 0)!
    return { id, panel, image, cast: panel.characterIds.length }
  }

  it('marks a panel that shows a cast member twice', async () => {
    const { id, panel, cast } = await castPanel()
    const r = (await checkPanel(id, panel.id, counter([cast + 1])))!
    expect(Object.values(r.copies!)).toContain(2)
    expect(r.ok).toBe(false)
    expect(r.issues[0]).toMatch(/drawn 2 times/)
  })

  it('redraws until the extras go, keeping the attempt with the fewest', async () => {
    const { id, panel, image, cast } = await castPanel()
    const llm = counter([cast + 2, cast + 1, cast + 2])
    await checkPanel(id, panel.id, llm)
    const after = await redrawCrowded(id, panel.id, llm, image, 2)
    expect(after.imageHistory).toHaveLength(3)
    expect(after.image).toBe(after.imageHistory[1])
    expect(extraFigures(after)).toBe(1)
  })

  it('finishPanel checks a fresh panel and redraws it when crowded, as the web route does', async () => {
    const { id, panel, image, cast } = await castPanel()
    await finishPanel(id, panel.id, counter([cast + 1, cast]), image)
    const after = (await loadProject(id)).pages[0]!.panels.find((x) => x.id === panel.id)!
    expect(after.imageHistory).toHaveLength(2)
    expect(extraFigures(after)).toBe(0)
    // A check the budget refuses leaves the drawn panel as it is.
    await withProject(id, (x) => {
      x.budgetUsd = 1
      x.pages[0]!.panels.find((y) => y.id === panel.id)!.check = null
    })
    await finishPanel(id, panel.id, { ...counter([cast]), model: 'unpriced-model' }, image)
    expect((await loadProject(id)).pages[0]!.panels.find((x) => x.id === panel.id)!.check).toBeNull()
    // No text model: nothing to check with, so nothing happens.
    await finishPanel(id, panel.id, null, image)
    expect((await loadProject(id)).pages[0]!.panels.find((x) => x.id === panel.id)!.imageHistory).toHaveLength(2)
  })

  it('leaves a panel alone when the count matches its cast', async () => {
    const { id, panel, image, cast } = await castPanel()
    const llm = counter([cast])
    await checkPanel(id, panel.id, llm)
    const after = await redrawCrowded(id, panel.id, llm, image, 2)
    expect(after.imageHistory).toHaveLength(1)
  })

  it('drops the check when the panel is drawn again', async () => {
    const { id, panel, image, cast } = await castPanel()
    await checkPanel(id, panel.id, counter([cast]))
    const p = await drawPanel(id, panel.id, image)
    expect(p.check).toBeNull()
  })
})

describe('panelPrompt', () => {
  const look = { hair: 'woven lightning', build: 'a humanoid made of wind', outfit: 'cloak of mist', colours: 'blue' }
  const gale = { id: 'g', name: 'Gale', role: 'spirit', look, sheet: 'g.png', sheetHistory: [] }
  const silas = { id: 's', name: 'Silas', role: 'keeper', look: { ...look, build: 'lean' }, sheet: null, sheetHistory: [] }
  const panel = { shot: 'wide', description: 'Gale hovers over the waves.' } as Parameters<typeof panelPrompt>[0]
  const style = { style: { presetId: 'webtoon-soft', extra: '' } } as Parameters<typeof panelPrompt>[2]

  it('takes a referenced character from the image and describes the rest in text', () => {
    const p = panelPrompt(panel, [gale, silas], style, [gale])
    expect(p).toMatch(/Gale is the person in reference image 1/)
    expect(p).not.toMatch(/made of wind/)
    expect(p).toMatch(/Silas \(keeper\): woven lightning; lean/)
    expect(p).toMatch(/each appear exactly once/)
    expect(p).not.toMatch(/people/)
  })

  it('says a single character appears once', () => {
    expect(panelPrompt(panel, [gale], style, [gale])).toMatch(/Gale appears exactly once/)
  })
})
