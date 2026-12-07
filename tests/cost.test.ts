import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chooseProviders } from '../src/config'
import { createProject, loadProject } from '../src/core/storage'
import { costUsd, ledgerTotal, recordUsage, wouldExceedBudget } from '../src/providers/ledger'
import { fakeImage, fakeLLM } from '../src/providers/fake'
import type { FakeCallLog } from '../src/providers/fake'
import { getImage, getLLM } from '../src/providers/registry'

let dir: string
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-'))
  process.env.DATA_DIR = dir
})
afterEach(async () => {
  delete process.env.DATA_DIR
  await fs.rm(dir, { recursive: true, force: true })
})

describe('cost', () => {
  it('computes cost for a known model', () => {
    const usd = costUsd('claude-sonnet-4-5', { inTokens: 1_000_000, outTokens: 100_000, images: 0 })
    expect(usd).toBeCloseTo(3 + 1.5)
    expect(costUsd('gemini-2.5-flash-image', { inTokens: 0, outTokens: 0, images: 2 })).toBeCloseTo(0.078)
  })

  it('gives null, not 0, for an unknown model', () => {
    expect(costUsd('mystery-model', { inTokens: 10, outTokens: 10, images: 0 })).toBeNull()
  })

  it('gives null when the price table lacks a price for what the call used', () => {
    expect(costUsd('claude-sonnet-4-5', { inTokens: 0, outTokens: 0, images: 1 })).toBeNull()
  })

  it('records entries and totals them, counting unknowns apart', async () => {
    const p = await createProject({ title: 't', topic: 't' })
    const llm = fakeLLM()
    const { usage } = await llm.generate({ system: 's', prompt: 'p', maxTokens: 10 })
    await recordUsage(p.id, { step: 'script', targetId: p.id, provider: llm.id, model: llm.model, usage })
    await recordUsage(p.id, {
      step: 'panel',
      targetId: 'panel-1',
      provider: 'x',
      model: 'mystery-model',
      usage: { inTokens: 0, outTokens: 0, images: 1 },
    })
    const loaded = await loadProject(p.id)
    expect(loaded.ledger).toHaveLength(2)
    expect(loaded.ledger[0].usd).toBe(0)
    expect(loaded.ledger[1].usd).toBeNull()
    expect(ledgerTotal(loaded.ledger)).toEqual({ usd: 0, unknown: 1 })
  })

  it('checks the budget', async () => {
    const p = await createProject({ title: 't', topic: 't', budgetUsd: 1 })
    expect(wouldExceedBudget(p, 1.5)).toBe(true)
    expect(wouldExceedBudget(p, 0.5)).toBe(false)
    expect(wouldExceedBudget(p, null)).toBe(false)
    expect(wouldExceedBudget({ ...p, budgetUsd: null }, 99)).toBe(false)
  })
})

describe('fake providers', () => {
  it('log calls in order and render a PNG at the requested aspect', async () => {
    const log: FakeCallLog = []
    const img = fakeImage({ log })
    const a = await img.generate({ prompt: 'sheet', refs: [], aspect: '2:3' })
    await img.generate({ prompt: 'panel', refs: [a.png], aspect: '16:9' })
    expect(log.map((c) => c.kind)).toEqual(['image', 'image'])
    expect(a.png.subarray(1, 4).toString()).toBe('PNG')
    expect(a.png.readUInt32BE(16)).toBe(512)
    expect(a.png.readUInt32BE(20)).toBe(768)
    expect(a.usage.images).toBe(1)
  })

  it('registry returns fakes when PROVIDERS=fake', () => {
    expect(chooseProviders({ PROVIDERS: 'fake', ANTHROPIC_API_KEY: 'x' })).toEqual({ llm: 'fake', image: 'fake' })
    // Saved local weights win the image default over a paid key.
    expect(chooseProviders({ GEMINI_API_KEY: 'x', MFLUX_MODEL: '/m' })).toEqual({ llm: 'gemini', image: 'mflux' })
    expect(getLLM().id).toBe('fake')
    expect(getImage().id).toBe('fake')
  })
})
