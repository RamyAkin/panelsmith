import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { main } from '../src/cli'
import { createProject } from '../src/core/storage'

let dir: string
let out: string[]
let err: string[]
const io = () => ({ log: (s: string) => void out.push(s), err: (s: string) => void err.push(s) })

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panelsmith-cli-'))
  process.env.DATA_DIR = path.join(dir, 'projects')
  out = []
  err = []
})
afterEach(async () => {
  delete process.env.DATA_DIR
  delete process.env.PANELSMITH_FAKE
  await fs.rm(dir, { recursive: true, force: true })
})

describe('cli', () => {
  it('makes a 2000x3000 PNG with fake providers (M3)', async () => {
    const file = path.join(dir, 'nested', 'page.png')
    const code = await main(['a cat learns to fly', '--out', file, '--panels', '4'], io())
    expect(code).toBe(0)
    const png = await fs.readFile(file)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(2000)
    expect(png.readUInt32BE(20)).toBe(3000)
    expect(out.join('\n')).toContain('cost $0.000')
    expect(err.some((l) => l.startsWith('panel 4/4'))).toBe(true)
  })

  it('accepts --topic and --fake without PROVIDERS', async () => {
    delete process.env.PROVIDERS
    const file = path.join(dir, 'p.png')
    expect(await main(['--topic', 'robot gardener', '--fake', '--out', file, '--no-footer'], io())).toBe(0)
    expect((await fs.stat(file)).size).toBeGreaterThan(1000)
  })

  it('exits 2 with usage on bad input', async () => {
    expect(await main([], io())).toBe(2)
    expect(await main(['topic', '--panels', '9'], io())).toBe(2)
    expect(await main(['topic', '--style', 'nope'], io())).toBe(2)
    expect(await main(['topic', '--llm', 'nope'], io())).toBe(2)
    expect(err.join('\n')).toContain('Usage: panelsmith')
  })

  it('reports a missing key as a friendly error, exit 1', async () => {
    delete process.env.PROVIDERS
    const code = await main(['topic', '--llm', 'gemini', '--out', path.join(dir, 'x.png')], io())
    expect(code).toBe(1)
    expect(err.join('\n')).toMatch(/No API key for gemini/)
  })

  it('runs from a directory outside the repo (bin, fonts found by module path)', async () => {
    const { execFile } = await import('node:child_process')
    const bin = path.resolve(__dirname, '..', 'bin', 'panelsmith.mjs')
    const file = path.join(dir, 'outside.png')
    const code = await new Promise<number>((resolve) => {
      execFile(process.execPath, [bin, 'a cat', '--fake', '--out', file], { cwd: dir, env: { ...process.env, DATA_DIR: path.join(dir, 'projects') } }, (e) =>
        resolve(e ? ((e as { code?: number }).code ?? 1) : 0),
      )
    })
    expect(code).toBe(0)
    expect((await fs.readFile(file)).subarray(1, 4).toString()).toBe('PNG')
  }, 60_000)

  it('checks fonts before any provider call', async () => {
    process.env.FONTS_DIR = path.join(dir, 'no-fonts')
    try {
      expect(await main(['a cat', '--fake', '--out', path.join(dir, 'x.png')], io())).toBe(1)
      expect(err.join('\n')).toContain('font')
      expect(await fs.readdir(path.join(dir, 'projects')).catch(() => [])).toEqual([])
    } finally {
      delete process.env.FONTS_DIR
    }
  })

  it('compiles every finished comic into one PDF and skips unfinished ones', async () => {
    expect(await main(['a cat learns to fly', '--out', path.join(dir, 'a.png'), '--panels', '4'], io())).toBe(0)
    expect(await main(['robot gardener', '--out', path.join(dir, 'b.png'), '--panels', '5'], io())).toBe(0)
    await createProject({ title: 'Not drawn yet', topic: 'x' })
    out = []
    const file = path.join(dir, 'book', 'all.pdf')
    expect(await main(['compile', '--out', file], io())).toBe(0)
    const pdf = await PDFDocument.load(await fs.readFile(file))
    expect(pdf.getPageCount()).toBe(2)
    const { width, height } = pdf.getPage(0).getSize()
    expect(width / height).toBeCloseTo(2 / 3)
    expect(out.join('\n')).toContain('2 page(s); left out 1 unfinished')

    // Outside fake mode, comics the fake provider drew are placeholders and stay out.
    delete process.env.PROVIDERS
    expect(await main(['compile', '--out', file], io())).toBe(1)
    expect(err.join('\n')).toContain('No finished comics yet')
  })

  it('writes a multi-page comic as one PDF, drawing only --draw pages', async () => {
    const file = path.join(dir, 'manga.pdf')
    const code = await main(['a samurai opens a ramen stall', '--fake', '--pages', '5', '--draw', '2', '--out', file], io())
    expect(code).toBe(0)
    const pdf = await PDFDocument.load(await fs.readFile(file))
    expect(pdf.getPageCount()).toBe(2)
    expect(out.join('\n')).toContain('2 of 5 pages drawn')
  })

  it('refuses a PNG name or a bad page count for a multi-page comic', async () => {
    expect(await main(['x', '--fake', '--pages', '3', '--out', path.join(dir, 'a.png')], io())).toBe(2)
    expect(await main(['x', '--fake', '--pages', '31'], io())).toBe(2)
    expect(await main(['x', '--fake', '--pages', '3', '--draw', '4'], io())).toBe(2)
  })

  it('compile fails cleanly when nothing is finished', async () => {
    expect(await main(['compile', '--out', path.join(dir, 'x.pdf')], io())).toBe(1)
    expect(err.join('\n')).toContain('No finished comics yet')
  })
})

describe('loadLocalEnv', () => {
  it('reads .env.local without overriding variables already set', async () => {
    const { loadLocalEnv } = await import('../src/cli')
    const file = path.join(dir, '.env.local')
    await fs.writeFile(file, 'PANELSMITH_T1=from-file\nPANELSMITH_T2=from-file\n')
    process.env.PANELSMITH_T1 = 'already'
    try {
      loadLocalEnv(file)
      loadLocalEnv(path.join(dir, 'missing.env'))
      expect(process.env.PANELSMITH_T1).toBe('already')
      expect(process.env.PANELSMITH_T2).toBe('from-file')
    } finally {
      delete process.env.PANELSMITH_T1
      delete process.env.PANELSMITH_T2
    }
  })
})
